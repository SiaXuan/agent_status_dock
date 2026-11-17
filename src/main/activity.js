// What a session is doing right now, described in each agent's own terms: its own tool names and the
// categories it shows in its own UI, worded in Chinese. Every agent has its own table; nothing is merged
// across agents. `kind` (read / write / run) picks the pet's busy scene.
const obj = (v) => (v && typeof v === "object" ? v : {});
function clip(text, max) {
  if (typeof text !== "string") return "";
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

// Paths come from macOS / Linux ("/a/b") or Windows ("C:\a\b", sometimes "C:/a/b"). They are compared
// the same way wherever this runs, so labels and danger checks don't depend on the platform.
const slashes = (p) => p.replace(/\\/g, "/");
const isWinPath = (p) => /^[a-z]:[\\/]/i.test(p) || p.startsWith("\\\\");
export const isAbsolutePath = (p) => typeof p === "string" && (p.startsWith("/") || isWinPath(p));
export function baseName(p) {
  return typeof p === "string" && p ? slashes(p).replace(/\/+$/, "").split("/").pop() : "";
}
// p relative to cwd (with forward slashes) when it lies inside cwd, otherwise null.
export function insidePath(cwd, p) {
  if (typeof cwd !== "string" || !cwd || typeof p !== "string" || !p) return null;
  const win = isWinPath(cwd);
  const dir = slashes(cwd).replace(/\/+$/, "");
  const file = slashes(p);
  const inside = win ? file.toLowerCase().startsWith(dir.toLowerCase() + "/") : file.startsWith(dir + "/");
  return inside ? file.slice(dir.length + 1) : null;
}
const base = baseName;
function host(u) {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}
// "cd /some/dir && pnpm test" -> "pnpm test": the cd prefix says nothing about the work.
const command = (c) => clip(String(c || "").replace(/^\s*cd\s+\S+\s*&&\s*/, ""), 28);

// Full one-line detail for tooltips and the pet card.
export function summarizeTool(name, input, cwd, source = "claude") {
  const inp = obj(input);
  const rel = (p) => (typeof p === "string" ? (insidePath(cwd, p) ?? p) : "");
  if (source === "codex" && name === "Bash") return clip(codexCommand(inp), 400);
  if (source === "codex" && name === "apply_patch") return clip(patchFiles(inp).map((x) => rel(x.path)).join(", "), 400);
  switch (name) {
    case "Bash":
      return clip(inp.command, 400);
    case "Edit":
    case "Write":
    case "Read":
    case "MultiEdit":
      return rel(inp.file_path);
    case "NotebookEdit":
      return rel(inp.notebook_path);
    case "WebFetch":
      return clip(inp.url, 240);
    case "WebSearch":
      return clip(inp.query, 240);
    case "Glob":
    case "Grep":
      return clip(inp.pattern, 240);
    case "Agent":
    case "Task":
      return clip(inp.description || inp.subagent_type, 240);
    default:
      try {
        return clip(JSON.stringify(inp), 240);
      } catch {
        return "";
      }
  }
}

// Claude Code, keyed by its tool names. Verbs follow how Claude Code itself groups them
// (Grep and Glob are both "Search", Edit and MultiEdit are both "Update", and so on).
const CLAUDE = {
  Read: ["read", "读", (i) => base(i.file_path)],
  Grep: ["read", "搜索", (i) => clip(i.pattern, 24)],
  Glob: ["read", "搜索", (i) => clip(i.pattern, 24)],
  LS: ["read", "看目录", (i) => base(i.path)],
  Edit: ["write", "改", (i) => base(i.file_path)],
  MultiEdit: ["write", "改", (i) => base(i.file_path)],
  Write: ["write", "写", (i) => base(i.file_path)],
  NotebookEdit: ["write", "改", (i) => base(i.notebook_path)],
  Bash: ["run", "跑", (i) => command(i.command)],
  BashOutput: ["run", "看命令输出"],
  TaskOutput: ["run", "看命令输出"],
  Monitor: ["run", "盯着命令输出"],
  KillShell: ["run", "停后台命令"],
  KillBash: ["run", "停后台命令"],
  TaskStop: ["run", "停后台命令"],
  WebFetch: ["read", "抓网页", (i) => host(i.url)],
  WebSearch: ["read", "搜网页", (i) => clip(i.query, 24)],
  Agent: ["", "派 subagent", (i) => clip(i.description || i.subagent_type, 24)],
  Task: ["", "派 subagent", (i) => clip(i.description || i.subagent_type, 24)],
  TodoWrite: ["", "更新待办"],
  TaskCreate: ["", "更新待办"],
  TaskUpdate: ["", "更新待办"],
  TaskList: ["", "看待办"],
  TaskGet: ["", "看待办"],
  Skill: ["", "用技能", (i) => clip(i.skill, 24)],
  ToolSearch: ["", "找工具"],
  AskUserQuestion: ["ask", "问你问题"],
  EnterPlanMode: ["", "做计划"],
  ExitPlanMode: ["ask", "交计划"],
  SendUserFile: ["", "发文件", (i) => base(Array.isArray(i.files) ? i.files[0] : "")],
  SendMessage: ["", "发消息"],
  Artifact: ["write", "发布页面"],
};
// MCP tools as the Claude desktop app names its own servers; other servers show as "server tool".
const CLAUDE_MCP = {
  ccd_turn: { update_plan: ["", "更新计划"], wrap_up: ["", "收尾"] },
  Claude_Browser: ["read", "用浏览器", (i) => host(i.url)],
  "claude-in-chrome": ["read", "用 Chrome", (i) => host(i.url)],
  visualize: ["write", "画图"],
};

// Codex reports its shell tool as "Bash" (tool_input.command is the command line) and file edits as
// "apply_patch" (tool_input.command is the patch). Its own UI sorts shell commands into Read, Search,
// List and Ran, and patches into Added, Edited and Deleted; the same split is used here.
const READ_CMDS = new Set(["cat", "bat", "head", "tail", "nl", "less", "more", "sed", "wc"]);
const SEARCH_CMDS = new Set(["rg", "grep", "egrep", "ag", "ack"]);
const LIST_CMDS = new Set(["ls", "find", "tree", "fd"]);
export function codexCommand(input) {
  let c = obj(input).command ?? obj(input).cmd;
  c = Array.isArray(c) ? c.join(" ") : String(c || "");
  const wrapped = /^\s*(?:\/bin\/)?(?:ba|z)?sh\s+-l?c\s+(['"])([\s\S]*)\1\s*$/.exec(c);
  return (wrapped ? wrapped[2] : c).trim();
}
function codexShell(input) {
  const full = codexCommand(input);
  const c = full.replace(/^\s*cd\s+\S+\s*&&\s*/, "");
  const first = c.split(/\s*(?:\||&&|;)\s*/)[0];
  const words = (first.match(/'[^']*'|"[^"]*"|\S+/g) || []).map((w) => w.replace(/^['"]|['"]$/g, ""));
  const prog = base(words[0] || "");
  const args = words.slice(1).filter((w) => !w.startsWith("-"));
  const flags = words.slice(1).filter((w) => w.startsWith("-"));
  if ((prog === "rg" && flags.includes("--files")) || LIST_CMDS.has(prog) || (prog === "git" && args[0] === "ls-files")) {
    return ["read", "看目录", base(args.find((a) => !a.includes("*")) || "") || "."];
  }
  if (SEARCH_CMDS.has(prog) || (prog === "git" && args[0] === "grep")) {
    return ["read", "搜索", clip(args[prog === "git" ? 1 : 0] || "", 24)];
  }
  if (READ_CMDS.has(prog) && args.length) return ["read", "读", base(args[args.length - 1])];
  return ["run", "跑", clip(c, 28)];
}
export function patchFiles(input) {
  const files = [];
  for (const m of codexCommand(input).matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)) files.push({ op: m[1], path: m[2].trim() });
  return files;
}
function codexPatch(input) {
  const files = patchFiles(input);
  const ops = new Set(files.map((x) => x.op));
  const verb = ops.size === 1 && ops.has("Add") ? "新建" : ops.size === 1 && ops.has("Delete") ? "删" : "改";
  return ["write", verb, files.length === 1 ? base(files[0].path) : files.length ? `${files.length} 个文件` : ""];
}
const CODEX = {
  Bash: codexShell,
  apply_patch: codexPatch,
  update_plan: ["", "更新计划"],
  request_user_input: ["ask", "问你问题"],
  view_image: ["read", "看图片", (i) => base(i.path)],
  write_stdin: ["run", "看命令输出"],
  spawn_agent: ["", "派 subagent", (i) => clip(i.agent_type || i.message, 24)],
  send_input: ["", "给 subagent 发消息"],
  wait: ["", "等 subagent"],
  wait_agent: ["", "等 subagent"],
  resume_agent: ["", "叫回 subagent"],
  close_agent: ["", "关掉 subagent"],
};

const TABLES = { claude: { tools: CLAUDE, mcp: CLAUDE_MCP }, codex: { tools: CODEX, mcp: {}, mcpLabel: (server, tool) => `调用 ${server}.${tool}` } };

export function activityOf(source, name, input, cwd) {
  name = String(name || "");
  const inp = obj(input);
  const table = TABLES[source];
  let entry = table && table.tools[name];
  let verb = name;
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  if (!entry && table && mcp) {
    const own = table.mcp[mcp[1]];
    entry = own && !Array.isArray(own) ? own[mcp[2]] : own;
    if (!entry) verb = table.mcpLabel ? table.mcpLabel(mcp[1], mcp[2]) : `${mcp[1].replace(/_/g, " ")} ${mcp[2].replace(/_/g, " ")}`;
  }
  // An entry is [kind, verb, target(input)] or a function of the input returning [kind, verb, target].
  if (typeof entry === "function") {
    const [k, v, w] = entry(inp);
    entry = [k, v, () => w];
  }
  const kind = entry ? entry[0] : "";
  if (entry) verb = entry[1];
  const what = entry && entry[2] ? entry[2](inp) : "";
  return { name, kind, verb, label: what ? `${verb} ${what}` : verb, text: summarizeTool(name, inp, cwd, source) };
}

// The agent's own task list: Claude Code's TodoWrite (the in-progress item's activeForm is what its
// spinner shows), the Claude desktop app's update_plan, and Codex's update_plan. Returns the new plan, or undefined if `name` is
// not a plan tool. A plan is { items: [text], cur: index of the step in progress, or -1 }.
export function nextPlan(plan, name, input) {
  const inp = obj(input);
  if (name === "TodoWrite" && Array.isArray(inp.todos)) {
    const todos = inp.todos.map(obj);
    return { items: todos.map((t) => clip(t.activeForm || t.content, 120)), cur: todos.findIndex((t) => t.status === "in_progress") };
  }
  if (name === "update_plan" && Array.isArray(inp.plan)) {
    const steps = inp.plan.map(obj);
    return { items: steps.map((t) => clip(t.step, 120)), cur: steps.findIndex((t) => t.status === "in_progress") };
  }
  if (name === "mcp__ccd_turn__wrap_up") return null;
  if (name !== "mcp__ccd_turn__update_plan") return undefined;
  if (Array.isArray(inp.items)) {
    const items = inp.items.map(obj);
    return { items: items.map((t) => clip(t.content, 120)), cur: items.findIndex((t) => t.status === "in_progress") };
  }
  if (!plan) return null;
  let cur = plan.cur;
  const done = new Set(Array.isArray(inp.done) ? inp.done.map((n) => n - 1) : []);
  if (inp.advance) cur = cur >= 0 && cur + 1 < plan.items.length ? cur + 1 : -1;
  if (done.has(cur)) cur = -1;
  if (Number.isInteger(inp.start) && inp.start >= 1 && inp.start <= plan.items.length) cur = inp.start - 1;
  return { items: plan.items, cur };
}

// Tools whose "permission" is really a choice only the user can make in the agent's own UI: options to
// pick, free text, a plan to approve or send back. Allow / deny on the pet would skip that choice.
const CHOICE_TOOLS = { claude: { AskUserQuestion: "question", ExitPlanMode: "plan" }, codex: { request_user_input: "question" } };
export function choiceOf(source, name, input) {
  const kind = (CHOICE_TOOLS[source] || {})[name];
  if (!kind) return null;
  const inp = obj(input);
  const questions = (Array.isArray(inp.questions) ? inp.questions : []).slice(0, 4).map((q) => {
    q = obj(q);
    const options = (Array.isArray(q.options) ? q.options : []).slice(0, 6).map((o) => clip(typeof o === "string" ? o : obj(o).label, 40)).filter(Boolean);
    return { q: clip(q.question || q.header, 160), options };
  });
  const plan = typeof inp.plan === "string"
    ? inp.plan.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 8).map((l) => clip(l, 80)).join("\n")
    : "";
  return { kind, questions, plan };
}

export function planStep(plan) {
  if (!plan || plan.cur < 0 || !plan.items[plan.cur]) return "";
  return `${plan.cur + 1}/${plan.items.length} ${plan.items[plan.cur]}`;
}
