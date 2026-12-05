// Token and cost accounting from Claude Code's local transcripts (~/.claude/projects/**.jsonl).
// Works for every surface (terminal, IDE extension, desktop app) because they all write transcripts.
// Costs are API list prices; subscription plans don't actually bill per token.
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { StringDecoder } from "node:string_decoder";
import { parseQueuedNotification } from "./background.js";

const HOUR = 3600_000;
const BLOCK_MS = 5 * HOUR;
const LOOKBACK_MS = 30 * HOUR;
const CHUNK = 4 * 1024 * 1024;

// USD per million tokens. Cache writes cost 1.25x input (5-minute TTL) or 2x input (1-hour TTL);
// cache reads have their own per-model rate.
const PRICES = {
  "claude-fable-5-2": { in: 8, out: 40, read: 0.2 },
  "claude-mythos-5-2": { in: 8, out: 40, read: 0.2 },
  "claude-fable-5-1": { in: 10, out: 50, read: 0.25 },
  "claude-mythos-5-1": { in: 10, out: 50, read: 0.25 },
  "claude-fable-5": { in: 10, out: 50, read: 1 },
  "claude-mythos-5": { in: 10, out: 50, read: 1 },
  "claude-opus-5-5": { in: 4, out: 20, read: 0.2 },
  "claude-opus-5": { in: 5, out: 25, read: 0.5 },
  "claude-opus-4-8": { in: 5, out: 25, read: 0.5 },
  "claude-opus-4-7": { in: 5, out: 25, read: 0.5 },
  "claude-opus-4-6": { in: 5, out: 25, read: 0.5 },
  "claude-opus-4-5": { in: 5, out: 25, read: 0.5 },
  "claude-sonnet-5-5": { in: 2, out: 10, read: 0.1 },
  "claude-sonnet-5": { in: 2, out: 10, read: 0.2 },
  "claude-sonnet-4-6": { in: 3, out: 15, read: 0.3 },
  "claude-sonnet-4-5": { in: 3, out: 15, read: 0.3 },
  // Haiku 5.5 switches to higher rates for prompts above 100K tokens.
  "claude-haiku-5-5": { in: 0.1, out: 0.5, read: 0.01, longIn: 0.5, longOut: 2.5 },
  "claude-haiku-4-5": { in: 1, out: 5, read: 0.1 },
};

export function priceFor(model) {
  const id = String(model || "").replace(/-\d{8}$/, "").replace(/\[.*\]$/, "");
  if (PRICES[id]) return PRICES[id];
  // Older or unknown ids: fall back by family.
  if (/opus-4$|opus-4-[01]$|3-opus/.test(id)) return { in: 15, out: 75, read: 1.5 };
  if (/opus/.test(id)) return { in: 5, out: 25, read: 0.5 };
  if (/sonnet/.test(id)) return { in: 3, out: 15, read: 0.3 };
  if (/3-5-haiku|3-haiku/.test(id)) return { in: 0.8, out: 4, read: 0.08 };
  if (/haiku/.test(id)) return { in: 1, out: 5, read: 0.1 };
  return null;
}

// Cost of one message split by what it paid for: fresh input, output, cache reads, cache writes.
export function costParts(u) {
  const p = priceFor(u.model);
  if (!p) return { in: 0, out: 0, cr: 0, cw: 0 };
  let inP = p.in, outP = p.out, readP = p.read;
  if (p.longIn && u.in + u.cr + u.cw5 + u.cw1h > 100_000) {
    readP = p.read * (p.longIn / p.in);
    inP = p.longIn;
    outP = p.longOut;
  }
  const k = (u.speed === "fast" ? 2 : 1) / 1e6;
  return { in: k * u.in * inP, out: k * u.out * outP, cr: k * u.cr * readP, cw: k * (u.cw5 * inP * 1.25 + u.cw1h * inP * 2) };
}

export function costOf(u) {
  const c = costParts(u);
  return c.in + c.out + c.cr + c.cw;
}

// Context window by model: current models have 1M, a few older ones 200K.
export function contextWindow(model) {
  const id = String(model || "").replace(/-\d{8}$/, "");
  return /haiku-4-5|haiku-3|3-5-haiku|sonnet-4-5|opus-4-5|opus-4-1|opus-4$|sonnet-4$|3-7-sonnet/.test(id) ? 200_000 : 1_000_000;
}

export function parseUsageLine(line) {
  if (line.indexOf('"usage"') < 0) return null;
  let d;
  try {
    d = JSON.parse(line);
  } catch {
    return null;
  }
  if (!d || d.type !== "assistant") return null;
  const m = d.message;
  if (!m || !m.usage || !m.model || m.model === "<synthetic>") return null;
  const u = m.usage;
  const cw = u.cache_creation_input_tokens || 0;
  const cw1h = (u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0;
  let cw5 = u.cache_creation ? u.cache_creation.ephemeral_5m_input_tokens : undefined;
  if (typeof cw5 !== "number") cw5 = Math.max(0, cw - cw1h);
  return {
    // Streaming writes the same message on several lines; the last one carries the final usage.
    key: `${m.id || d.uuid}:${d.requestId || ""}`,
    ts: Date.parse(d.timestamp) || 0,
    sessionId: String(d.sessionId || ""),
    model: m.model,
    in: u.input_tokens || 0,
    out: u.output_tokens || 0,
    cr: u.cache_read_input_tokens || 0,
    cw5,
    cw1h,
    speed: u.speed || "standard",
  };
}

// Session title and latest prompt, so the console can show what a session is about even when
// the app started after the prompt was sent. These lines carry no timestamp; the last one wins.
export function parseMetaLine(line) {
  if (line.indexOf('"last-prompt"') < 0 && line.indexOf('"custom-title"') < 0) return null;
  let d;
  try {
    d = JSON.parse(line);
  } catch {
    return null;
  }
  if (!d || typeof d.sessionId !== "string") return null;
  if (d.type === "last-prompt" && typeof d.lastPrompt === "string") return { sessionId: d.sessionId, lastPrompt: d.lastPrompt.slice(0, 400) };
  if (d.type === "custom-title" && typeof d.customTitle === "string") return { sessionId: d.sessionId, title: d.customTitle.slice(0, 80) };
  return null;
}

const zero = () => ({ in: 0, out: 0, cr: 0, cw: 0, tokens: 0, cost: 0 });
function add(acc, u, cost) {
  acc.in += u.in;
  acc.out += u.out;
  acc.cr += u.cr;
  acc.cw += u.cw5 + u.cw1h;
  acc.tokens += u.in + u.out + u.cr + u.cw5 + u.cw1h;
  acc.cost += cost;
}

// Aggregate per session, today, and the current 5-hour window.
// The window is estimated the way usage tools commonly do it: it starts at the hour of the first
// message after the previous window ended and lasts five hours. The chain of windows is replayed
// from the last idle gap of 5+ hours, which is a point where a fresh window is certain to begin,
// so the estimate doesn't drift as old messages age out.
export function summarize(messages, meta = new Map(), now = Date.now()) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const today = { ...zero(), costBy: { in: 0, out: 0, cr: 0, cw: 0 }, hours: new Array(24).fill(0) };
  const sessions = {};
  const timeline = [];
  const sessionOf = (id) => sessions[id] || (sessions[id] = { ...zero(), model: "", lastTs: 0, context: 0, window: 1_000_000, title: "", lastPrompt: "" });
  for (const u of messages) {
    if (u.ts > now) continue;
    const parts = costParts(u);
    const cost = parts.in + parts.out + parts.cr + parts.cw;
    const s = sessionOf(u.sessionId);
    add(s, u, cost);
    if (u.ts >= s.lastTs) {
      s.lastTs = u.ts;
      s.model = u.model;
      s.context = u.in + u.cr + u.cw5 + u.cw1h;
      s.window = contextWindow(u.model);
    }
    if (u.ts >= midnight.getTime()) {
      add(today, u, cost);
      for (const k of ["in", "out", "cr", "cw"]) today.costBy[k] += parts[k];
      today.hours[new Date(u.ts).getHours()] += cost;
    }
    timeline.push([u, cost]);
  }
  for (const [id, m] of meta) Object.assign(sessionOf(id), m);

  timeline.sort((a, b) => a[0].ts - b[0].ts);
  let from = 0;
  for (let i = timeline.length - 1; i > 0; i--) {
    if (timeline[i][0].ts - timeline[i - 1][0].ts >= BLOCK_MS) {
      from = i;
      break;
    }
  }
  let block = null;
  for (let i = from; i < timeline.length; i++) {
    const [u, cost] = timeline[i];
    if (!block || u.ts >= block.end) {
      const start = Math.floor(u.ts / HOUR) * HOUR;
      block = { start, end: start + BLOCK_MS, ...zero() };
    }
    add(block, u, cost);
  }
  return { at: now, today, block: block && now < block.end ? block : null, sessions };
}

// Claude Code keeps the last plan-usage reading it fetched (the numbers behind /usage) in ~/.claude.json.
// It only refreshes when Claude Code itself asks for it, so the reading carries its age, and a reading
// whose window has already reset says nothing about the current window.
const PLAN_WINDOWS = [
  ["five_hour", "5 小时额度"],
  ["seven_day", "每周额度"],
  ["seven_day_opus", "每周 Opus 额度"],
  ["seven_day_sonnet", "每周 Sonnet 额度"],
];
export function planFromState(state, now = Date.now()) {
  const c = state && state.cachedUsageUtilization;
  const u = c && c.utilization;
  if (!u || !c.fetchedAtMs) return null;
  const windows = [];
  for (const [key, label] of PLAN_WINDOWS) {
    const w = u[key];
    if (!w || typeof w.utilization !== "number") continue;
    const resetsAt = Date.parse(w.resets_at) || 0;
    if (resetsAt <= now) continue;
    windows.push({ key, label, pct: w.utilization, resetsAt });
  }
  return windows.length ? { fetchedAt: c.fetchedAtMs, windows } : null;
}

export class UsageTracker extends EventEmitter {
  constructor({ root = path.join(os.homedir(), ".claude", "projects"), statePath = path.join(os.homedir(), ".claude.json") } = {}) {
    super();
    this.root = root;
    this.statePath = statePath;
    this.stateMtime = 0;
    this.planState = null;
    this.files = new Map();
    this.messages = new Map();
    this.meta = new Map();
    this.scanned = false; // set after the first pass over existing transcripts
    this.notes = []; // task notifications read this pass
    this.busy = false;
    this.latest = null;
  }

  start(intervalMs = 15_000) {
    this.tick();
    this.timer = setInterval(() => this.tick(), intervalMs);
  }

  stop() {
    clearInterval(this.timer);
  }

  async listFiles() {
    const found = [];
    let dirs = [];
    try {
      dirs = await fsp.readdir(this.root, { withFileTypes: true });
    } catch {
      return found;
    }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const dir = path.join(this.root, d.name);
      let entries = [];
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isFile() && e.name.endsWith(".jsonl")) found.push(p);
        else if (e.isDirectory()) {
          // Subagent transcripts live in <session>/subagents/*.jsonl.
          try {
            for (const f of await fsp.readdir(path.join(p, "subagents"))) if (f.endsWith(".jsonl")) found.push(path.join(p, "subagents", f));
          } catch {
            /* no subagents for this session */
          }
        }
      }
    }
    const cutoff = Date.now() - LOOKBACK_MS;
    const out = [];
    for (const p of found) {
      try {
        const st = await fsp.stat(p);
        if (st.mtimeMs >= cutoff || this.files.has(p)) out.push([p, st]);
      } catch {
        /* file vanished */
      }
    }
    return out;
  }

  async readNew(p, st) {
    let f = this.files.get(p);
    if (!f || st.size < f.offset) {
      f = { offset: 0, rest: "", decoder: new StringDecoder("utf8") };
      this.files.set(p, f);
    }
    if (st.size === f.offset) return false;
    let changed = false;
    const isSubagent = p.includes(`${path.sep}subagents${path.sep}`);
    const fh = await fsp.open(p, "r");
    try {
      while (f.offset < st.size) {
        const len = Math.min(CHUNK, st.size - f.offset);
        const buf = Buffer.alloc(len);
        const { bytesRead } = await fh.read(buf, 0, len, f.offset);
        if (!bytesRead) break;
        f.offset += bytesRead;
        const lines = (f.rest + f.decoder.write(buf.subarray(0, bytesRead))).split("\n");
        f.rest = lines.pop();
        for (const line of lines) {
          const u = parseUsageLine(line);
          if (u) {
            this.messages.set(u.key, u);
            changed = true;
            continue;
          }
          // Background work announcing its end; only lines written after the first scan matter.
          const note = isSubagent || !this.scanned ? null : parseQueuedNotification(line);
          if (note) {
            this.notes.push(note);
            continue;
          }
          const m = isSubagent ? null : parseMetaLine(line);
          if (m) {
            const { sessionId, ...fields } = m;
            this.meta.set(sessionId, { ...this.meta.get(sessionId), ...fields });
            changed = true;
          }
        }
      }
    } finally {
      await fh.close();
    }
    return changed;
  }

  async readPlan() {
    try {
      const st = await fsp.stat(this.statePath);
      if (st.mtimeMs === this.stateMtime) return;
      this.stateMtime = st.mtimeMs;
      const d = JSON.parse(await fsp.readFile(this.statePath, "utf8"));
      this.planState = { cachedUsageUtilization: d.cachedUsageUtilization || null };
    } catch {
      /* missing or mid-write; keep the previous reading */
    }
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const [p, st] of await this.listFiles()) await this.readNew(p, st);
      this.scanned = true;
      for (const note of this.notes.splice(0)) this.emit("task-done", note);
      await this.readPlan();
      this.latest = summarize(this.messages.values(), this.meta);
      this.latest.plan = planFromState(this.planState, this.latest.at);
      this.emit("change", this.latest);
    } catch (err) {
      console.error("[agent-board] usage scan failed:", err.message);
    } finally {
      this.busy = false;
    }
  }
}
