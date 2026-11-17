// Path handling must give the same answers for macOS and Windows paths, wherever the tests run.
import test from "node:test";
import assert from "node:assert/strict";
import { baseName, insidePath, isAbsolutePath, summarizeTool } from "../src/main/activity.js";
import { isDangerous } from "../src/main/sessions.js";

const MAC = "/Users/a/proj";
const WIN = "C:\\Users\\a\\proj";

test("baseName handles both separators", () => {
  assert.equal(baseName("/Users/a/proj/pets.js"), "pets.js");
  assert.equal(baseName("C:\\Users\\a\\proj\\pets.js"), "pets.js");
  assert.equal(baseName("C:/Users/a/proj/dir/"), "dir");
  assert.equal(baseName(""), "");
});

test("isAbsolutePath", () => {
  assert.ok(isAbsolutePath("/etc/hosts"));
  assert.ok(isAbsolutePath("C:\\Windows"));
  assert.ok(isAbsolutePath("d:/data"));
  assert.ok(isAbsolutePath("\\\\server\\share"));
  assert.ok(!isAbsolutePath("src\\a.js"));
  assert.ok(!isAbsolutePath("../x"));
});

test("insidePath", () => {
  assert.equal(insidePath(MAC, MAC + "/src/a.js"), "src/a.js");
  assert.equal(insidePath(MAC, "/Users/a/project/a.js"), null); // sibling with a shared prefix
  assert.equal(insidePath(WIN, WIN + "\\src\\a.js"), "src/a.js");
  assert.equal(insidePath(WIN, "c:\\users\\A\\PROJ\\a.js"), "a.js"); // Windows paths ignore case
  assert.equal(insidePath(WIN + "\\", WIN + "\\a.js"), "a.js");
  assert.equal(insidePath(WIN, "C:\\Users\\a\\projects\\a.js"), null);
});

test("busy labels show paths relative to the project", () => {
  assert.equal(summarizeTool("Edit", { file_path: MAC + "/src/a.js" }, MAC), "src/a.js");
  assert.equal(summarizeTool("Edit", { file_path: WIN + "\\src\\a.js" }, WIN), "src/a.js");
  assert.equal(summarizeTool("Read", { file_path: "D:\\other\\b.js" }, WIN), "D:\\other\\b.js");
});

test("danger check: secrets and files outside the project", () => {
  const edit = (file, cwd) => isDangerous("Edit", { file_path: file }, cwd);
  assert.equal(edit(MAC + "/src/a.js", MAC), false);
  assert.equal(edit("/etc/hosts", MAC), true);
  assert.equal(edit("../x", MAC), true);
  assert.equal(edit(MAC + "/.env", MAC), true);
  assert.equal(edit(WIN + "\\src\\a.js", WIN), false);
  assert.equal(edit("c:\\users\\A\\Proj\\a.js", WIN), false);
  assert.equal(edit("C:\\Windows\\system.ini", WIN), true);
  assert.equal(edit("..\\x.txt", WIN), true);
  assert.equal(edit(WIN + "\\.env", WIN), true);
  assert.equal(edit("C:\\Users\\a\\.ssh\\config", WIN), true);
});
