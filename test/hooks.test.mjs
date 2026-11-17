// Installing and removing hooks, always in throwaway project folders (never the real ~/.claude or ~/.codex).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hooksFile, hooksInstalled, installHooks, ourHooks, uninstallHooks } from "../src/shared/hooks.js";

const cfg = { port: 47321, token: "0123456789abcdef0123456789abcdef", approvalWaitSec: 45 };
const json = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const backups = (f) => fs.readdirSync(path.dirname(f)).filter((n) => n.includes(".agent-board-backup-")).length;

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ab-hooks-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

for (const agent of ["claude", "codex"]) {
  test(`${agent}: install, reinstall and uninstall keep other settings`, (t) => {
    const dir = tempDir(t);
    const file = hooksFile(agent, dir);
    assert.ok(file.startsWith(dir));
    assert.equal(hooksInstalled(agent, dir), false);

    const theirs = { type: "command", command: "echo mine" };
    const before = { model: "keep-me", hooks: { Stop: [{ hooks: [theirs] }] } };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(before));

    const r1 = installHooks(agent, cfg, dir);
    assert.ok(r1.backup);
    assert.equal(backups(file), 1);
    let s = json(file);
    assert.equal(s.model, "keep-me");
    assert.ok(s.hooks.Stop.some((b) => b.hooks.some((h) => h.command === "echo mine")));
    for (const ev of Object.keys(ourHooks(agent, cfg))) assert.ok(Array.isArray(s.hooks[ev]), ev);
    assert.equal(hooksInstalled(agent, dir), true);

    installHooks(agent, cfg, dir);
    s = json(file);
    const ours = Object.values(s.hooks).flat().flatMap((b) => b.hooks).filter((h) => JSON.stringify(h).includes(`/hook/${agent}/`));
    assert.equal(ours.length, Object.keys(ourHooks(agent, cfg)).length);

    assert.ok(uninstallHooks(agent, dir).backup);
    assert.deepEqual(json(file), before);
    assert.equal(hooksInstalled(agent, dir), false);
  });
}

test("a broken settings file is reported and left alone", (t) => {
  const dir = tempDir(t);
  const file = hooksFile("claude", dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "{ not json");
  assert.throws(() => installHooks("claude", cfg, dir), /Could not parse/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ not json");
  assert.equal(backups(file), 0);
  assert.equal(hooksInstalled("claude", dir), false);
});

test("uninstall where nothing is installed creates nothing", (t) => {
  const dir = tempDir(t);
  uninstallHooks("codex", dir);
  assert.equal(fs.existsSync(hooksFile("codex", dir)), false);
});

test("Codex hooks carry a cmd.exe command for Windows", () => {
  const url = `http://127.0.0.1:${cfg.port}/hook/codex/${cfg.token}`;
  for (const [ev, blocks] of Object.entries(ourHooks("codex", cfg))) {
    const h = blocks[0].hooks[0];
    assert.match(h.command, /^curl .* \|\| true$/, ev);
    assert.ok(h.command.includes(`'${url}'`), ev);
    assert.match(h.commandWindows, /^curl\.exe .* \|\| exit \/b 0$/, ev);
    assert.ok(h.commandWindows.includes(`"${url}"`), ev);
    assert.ok(!h.commandWindows.includes("'"), `${ev}: cmd.exe does not treat ' as a quote`);
  }
});

test("Claude Code hooks are plain http hooks", () => {
  const all = Object.values(ourHooks("claude", cfg)).map((b) => b[0].hooks[0]);
  assert.ok(all.every((h) => h.type === "http" && h.url === `http://127.0.0.1:${cfg.port}/hook/claude/${cfg.token}`));
  assert.equal(ourHooks("claude", cfg).PermissionRequest[0].hooks[0].timeout, cfg.approvalWaitSec + 15);
});
