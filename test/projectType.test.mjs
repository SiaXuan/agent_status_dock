// Project type detection, mainly the fallback for repos whose top level is only folders.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectProject } from "../src/main/projectType.js";

// Builds a tree under a fresh temp folder: { "a/go.mod": "", ".git/": null } (a trailing slash makes a folder).
function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ab-type-"));
  for (const [rel, body] of Object.entries(files)) {
    const p = path.join(root, rel);
    if (rel.endsWith("/")) fs.mkdirSync(p, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, body || "");
    }
  }
  return root;
}
const typeOf = (root) => detectProject(root).type;

test("a repo with one folder per assignment takes the type most folders have", () => {
  const root = tree({
    ".git/": null,
    "hw1/go.mod": "module hw1",
    "hw2/go.mod": "module hw2",
    "hw3/part2/go.mod": "module part2", // two levels down still counts
    "hw4/terraform/main.tf": "",
    "notes/README.md": "",
  });
  assert.equal(typeOf(root), "be");
});

test("a signal at the top level still wins over the folders", () => {
  const root = tree({ ".git/": null, "Dockerfile": "FROM scratch", "a/go.mod": "", "b/go.mod": "", "c/go.mod": "" });
  assert.equal(typeOf(root), "ops");
});

test("a tie goes to the type listed first", () => {
  const root = tree({ ".git/": null, "x/go.mod": "", "y/Dockerfile": "" });
  assert.equal(typeOf(root), "be");
});

test("dependency, build and hidden folders don't vote", () => {
  const root = tree({
    ".git/": null,
    "node_modules/react/package.json": JSON.stringify({ dependencies: { react: "1" } }),
    ".cache/go.mod": "",
    "build/go.mod": "",
  });
  assert.equal(typeOf(root), "misc");
});

test("folders more than two levels down are not looked at", () => {
  const root = tree({ ".git/": null, "a/b/c/go.mod": "" });
  assert.equal(typeOf(root), "misc");
});

test("a plain folder that is not a project root is not searched", () => {
  const root = tree({ "a/go.mod": "", "b/go.mod": "" });
  const info = detectProject(root);
  assert.equal(info.root, root);
  assert.equal(info.type, "misc");
});

test("an .agent-board.json in a folder counts as that folder's vote", () => {
  const root = tree({
    ".git/": null,
    "a/.agent-board.json": JSON.stringify({ type: "da" }),
    "b/.agent-board.json": JSON.stringify({ type: "da" }),
    "c/go.mod": "",
  });
  assert.equal(typeOf(root), "da");
});
