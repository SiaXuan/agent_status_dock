#!/usr/bin/env node
// Plays fake Claude Code hook events against a running Agent Board, so you can see every pet state
// without touching your real settings.
//
//   pnpm sim          full scenario (about a minute): seven projects, subagents, compaction, background work, an error, an approval
//   pnpm sim perm     one approval request; prints what you decided on the pet
//   pnpm sim end      ends all simulated sessions
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, hookUrl } from "../src/shared/config.js";

const cfg = loadConfig();
const url = hookUrl(cfg, "claude");
const SIM_ROOT = path.join(os.tmpdir(), "agent-board-sim");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Tiny fake projects so project-type detection picks a different species for each.
const PROJECTS = {
  "web-shop": { "package.json": JSON.stringify({ dependencies: { react: "^19.0.0", vite: "^7.0.0" } }) },
  "payments-api": { "go.mod": "module example.com/payments\n\ngo 1.24\n" },
  "churn-model": { "analysis.ipynb": "{}", "requirements.txt": "pandas\nscikit-learn\n" },
  "infra": { "Dockerfile": "FROM alpine\n", "main.tf": "# terraform\n" },
  "ios-app": { "Package.swift": "// swift-tools-version:6.0\n" },
  "thesis": { "intro.md": "# Intro", "method.md": "# Method", "results.md": "# Results", "notes.md": "notes" },
  "scripts": { "run.sh": "echo hi\n" },
};

function makeProjects() {
  for (const [name, files] of Object.entries(PROJECTS)) {
    const dir = path.join(SIM_ROOT, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, ".agent-board-sim"), "");
    for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), content);
  }
}

async function send(session, event, extra = {}) {
  const body = {
    session_id: `sim-${session}`,
    transcript_path: "",
    cwd: path.join(SIM_ROOT, session),
    permission_mode: "default",
    hook_event_name: event,
    ...extra,
  };
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } catch (err) {
    console.error(`Agent Board is not reachable at ${url.replace(cfg.token, "<token>")} (${err.cause?.code || err.message}). Start it with: pnpm start`);
    process.exit(1);
  }
}

const tool = (session, name, input, ms) =>
  (async () => {
    await send(session, "PreToolUse", { tool_name: name, tool_input: input, tool_use_id: `t-${Math.random()}` });
    await sleep(ms);
    await send(session, "PostToolUse", { tool_name: name, tool_input: input, tool_response: {}, tool_use_id: "t" });
  })();

async function askPermission(session, name, input) {
  console.log(`[${session}] waiting for your decision on the pet: ${name} ${JSON.stringify(input)}`);
  const out = await send(session, "PermissionRequest", { tool_name: name, tool_input: input });
  const decision = out?.hookSpecificOutput?.decision?.behavior || "no decision (handed back to the native dialog)";
  console.log(`[${session}] decision: ${decision}`);
  return decision;
}

async function scenario() {
  makeProjects();
  const start = (name, delay) => sleep(delay).then(() => send(name, "SessionStart", { source: "startup" }));
  await Promise.all(Object.keys(PROJECTS).map((name, i) => start(name, i * 700)));
  await sleep(2500);

  await Promise.all([
    (async () => {
      await send("web-shop", "UserPromptSubmit", { prompt: "把购物车改成侧边抽屉" });
      await sleep(3000);
      for (let i = 0; i < 4; i++) await tool("web-shop", i % 2 ? "Bash" : "Edit", i % 2 ? { command: "pnpm test" } : { file_path: path.join(SIM_ROOT, "web-shop/src/Cart.tsx") }, 2500);
      await send("web-shop", "Stop", { last_assistant_message: "购物车已经改成侧边抽屉，测试都过了。" });
    })(),
    (async () => {
      await send("payments-api", "UserPromptSubmit", { prompt: "排查退款接口偶发 500" });
      await sleep(1500);
      await send("payments-api", "SubagentStart", { agent_id: "sim-a1", agent_type: "Explore" });
      await sleep(800);
      await send("payments-api", "SubagentStart", { agent_id: "sim-a2", agent_type: "Explore" });
      await tool("payments-api", "Grep", { pattern: "Refund" }, 6000);
      await send("payments-api", "SubagentStop", { agent_id: "sim-a1", agent_type: "Explore" });
      await sleep(1500);
      await send("payments-api", "SubagentStop", { agent_id: "sim-a2", agent_type: "Explore" });
      await send("payments-api", "PreToolUse", { tool_name: "Bash", tool_input: { command: "git push --force origin fix/refund" } });
      const decision = await askPermission("payments-api", "Bash", { command: "git push --force origin fix/refund" });
      if (decision === "allow") await send("payments-api", "PostToolUse", { tool_name: "Bash", tool_input: {}, tool_response: {} });
      await sleep(2000);
      await send("payments-api", "Stop", { last_assistant_message: "找到了：重试时没带幂等键。" });
    })(),
    (async () => {
      await send("churn-model", "UserPromptSubmit", { prompt: "重新训练一版模型" });
      await sleep(4000);
      await send("churn-model", "PreCompact", { trigger: "auto", custom_instructions: null });
      await sleep(9000);
      await send("churn-model", "PostCompact", { trigger: "auto", compact_summary: "..." });
      // Training goes to the background: the turn ends, but the pet waits with an hourglass until it reports.
      const train = { command: "python train.py --epochs 20", run_in_background: true };
      await send("churn-model", "PreToolUse", { tool_name: "Bash", tool_use_id: "sim-train", tool_input: train });
      await send("churn-model", "PostToolUse", { tool_name: "Bash", tool_use_id: "sim-train", tool_input: train, tool_response: {} });
      await send("churn-model", "Stop", {
        last_assistant_message: "训练在后台跑着，跑完我看结果。",
        background_tasks: [{ id: "sim-bg1", type: "shell", status: "running", command: train.command }],
        session_crons: [],
      });
      await sleep(14000);
      const note = `<task-notification>\n<task-id>sim-bg1</task-id>\n<tool-use-id>sim-train</tool-use-id>\n<status>completed</status>\n<summary>Background command "${train.command}" completed (exit code 0)</summary>\n</task-notification>`;
      await send("churn-model", "UserPromptSubmit", { prompt: note });
      await tool("churn-model", "Read", { file_path: path.join(SIM_ROOT, "churn-model/metrics.json") }, 3000);
      await send("churn-model", "Stop", { last_assistant_message: "AUC 0.87。", background_tasks: [], session_crons: [] });
    })(),
    (async () => {
      await send("infra", "UserPromptSubmit", { prompt: "升级集群节点" });
      await tool("infra", "Bash", { command: "terraform plan" }, 7000);
      await send("infra", "StopFailure", { error: "rate_limit", last_assistant_message: "API Error: Rate limit reached" });
    })(),
    (async () => {
      await send("ios-app", "UserPromptSubmit", { prompt: "登录页加 Face ID" });
      await tool("ios-app", "Edit", { file_path: path.join(SIM_ROOT, "ios-app/Login.swift") }, 4000);
      await send("ios-app", "Notification", { notification_type: "idle_prompt", message: "要不要顺便把注册页也改了？" });
    })(),
    (async () => {
      await send("thesis", "UserPromptSubmit", { prompt: "润色第三章" });
      await sleep(2500);
      await tool("thesis", "Edit", { file_path: path.join(SIM_ROOT, "thesis/results.md") }, 9000);
      await send("thesis", "Stop", { last_assistant_message: "第三章改好了。" });
    })(),
    (async () => {
      await send("scripts", "UserPromptSubmit", { prompt: "写个批量重命名脚本" });
      await tool("scripts", "Write", { file_path: path.join(SIM_ROOT, "scripts/rename.sh") }, 3000);
      await send("scripts", "Stop", { last_assistant_message: "脚本写好了。" });
    })(),
  ]);
  console.log("Scenario finished. Pets stay on screen; run `pnpm sim end` to send them home.");
}

async function main() {
  const mode = process.argv[2] || "all";
  if (mode === "perm") {
    makeProjects();
    await send("infra", "SessionStart", { source: "startup" });
    await sleep(2500);
    await send("infra", "PreToolUse", { tool_name: "Bash", tool_input: { command: "terraform apply -auto-approve" } });
    await askPermission("infra", "Bash", { command: "terraform apply -auto-approve" });
  } else if (mode === "end") {
    await Promise.all(Object.keys(PROJECTS).map((name) => send(name, "SessionEnd", { reason: "other" })));
    console.log("Sent SessionEnd to all simulated sessions.");
  } else {
    await scenario();
  }
}

main();
