// Guess what kind of project a session works in, which decides the pet's species.
// Keys: fe (frontend), be (backend), da (data / ML), ops (infra), mo (client app: mobile or desktop), doc (writing), misc.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const PROJECT_TYPES = ["fe", "be", "da", "ops", "mo", "doc", "misc"];

const ROOT_MARKERS = [".git", "package.json", "pyproject.toml", "go.mod", "Cargo.toml", ".agent-board.json"];
const FE_DEPS = ["react", "vue", "svelte", "next", "nuxt", "@angular/core", "vite", "astro", "solid-js", "preact"];
const BE_DEPS = ["express", "fastify", "koa", "@nestjs/core", "hono", "@hapi/hapi", "prisma"];
// Client apps, mobile or desktop. Electron and Tauri apps are web stacks too, so they're checked before FE_DEPS.
const APP_DEPS = [
  "react-native", "expo", "@capacitor/core", "@ionic/react",
  "electron", "@tauri-apps/api", "@tauri-apps/cli", "nw", "@neutralinojs/lib", "@wailsio/runtime",
];
const DATA_RE = /\b(torch|tensorflow|pandas|numpy|scikit-learn|sklearn|jax|transformers|polars|xgboost|lightgbm)\b/i;
const PY_BE_RE = /\b(fastapi|django|flask|starlette|sqlalchemy)\b/i;
// When a repo's top level shows nothing, its folders are looked at instead (see byFolders).
const FOLDER_DEPTH = 2;
const MAX_FOLDERS = 40;
const SKIP_FOLDERS = new Set(["node_modules", "vendor", "dist", "build", "out", "target", "bin", "obj", "venv", "env", "__pycache__", "Pods", "DerivedData"]);

const cache = new Map();

function readText(file, limit = 256 * 1024) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > limit) return "";
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function readJson(file) {
  try {
    return JSON.parse(readText(file));
  } catch {
    return null;
  }
}

function findRoot(cwd) {
  const home = os.homedir();
  let dir = cwd;
  for (let i = 0; i < 8; i++) {
    if (dir === home || dir === path.dirname(dir)) break;
    if (ROOT_MARKERS.some((m) => fs.existsSync(path.join(dir, m)))) return dir;
    dir = path.dirname(dir);
  }
  return cwd;
}

// A repo whose top level is only folders (a course repo with one folder per assignment, a monorepo
// without a root manifest) says nothing about itself; its folders do. Take the type most of them have,
// looking up to `depth` levels down. Ties go to the type listed first in PROJECT_TYPES.
function byFolders(root, dirents, depth) {
  const folders = dirents
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !SKIP_FOLDERS.has(d.name))
    .map((d) => d.name)
    .sort()
    .slice(0, MAX_FOLDERS);
  const votes = {};
  for (const name of folders) {
    const type = classify(path.join(root, name), depth - 1);
    if (type !== "misc") votes[type] = (votes[type] || 0) + 1;
  }
  let best = "misc";
  for (const type of PROJECT_TYPES) if ((votes[type] || 0) > (votes[best] || 0)) best = type;
  return best;
}

function classify(root, depth = 0) {
  const override = readJson(path.join(root, ".agent-board.json"));
  if (override && PROJECT_TYPES.includes(override.type)) return override.type;

  let dirents = [];
  try {
    dirents = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return "misc";
  }
  const entries = dirents.map((d) => d.name);
  const has = (name) => entries.includes(name);
  const countExt = (...exts) => entries.filter((n) => exts.some((e) => n.toLowerCase().endsWith(e))).length;

  const pkg = readJson(path.join(root, "package.json"));
  const deps = pkg ? { ...pkg.dependencies, ...pkg.devDependencies } : {};
  const hasDep = (list) => list.some((d) => d in deps);

  // Client apps first: React Native, Expo, Electron and Tauri projects also look like frontend projects.
  if (
    hasDep(APP_DEPS) ||
    has("src-tauri") ||
    entries.some((n) => n.endsWith(".xcodeproj") || n.endsWith(".xcworkspace")) ||
    has("Package.swift") ||
    has("pubspec.yaml") ||
    (has("android") && has("ios"))
  ) {
    return "mo";
  }
  if (hasDep(FE_DEPS)) return "fe";
  if (hasDep(BE_DEPS)) return "be";

  const pyText = ["pyproject.toml", "requirements.txt", "environment.yml", "setup.py"]
    .map((f) => readText(path.join(root, f)))
    .join("\n");
  if (countExt(".ipynb") > 0 || has("notebooks") || DATA_RE.test(pyText)) return "da";
  if (PY_BE_RE.test(pyText) || has("go.mod") || has("Cargo.toml") || has("pom.xml") || has("Gemfile")) return "be";

  if (
    has("Dockerfile") ||
    has("docker-compose.yml") ||
    has("compose.yaml") ||
    countExt(".tf") > 0 ||
    has("k8s") ||
    has("helm") ||
    has("ansible.cfg") ||
    has("Pulumi.yaml")
  ) {
    return "ops";
  }

  const docs = countExt(".md", ".mdx", ".tex", ".txt", ".rst");
  if (docs >= 3 && docs / Math.max(1, entries.length) > 0.3) return "doc";
  if (pkg) return "fe";
  return depth > 0 ? byFolders(root, dirents, depth) : "misc";
}

// Only a real project root (one with a marker, found by findRoot) is worth searching below. A session
// started in a plain folder, or in the home folder, is left alone: walking those could be slow and could
// set off macOS's prompts for other apps' data.
function folderDepth(root) {
  if (root === os.homedir()) return 0;
  return ROOT_MARKERS.some((m) => fs.existsSync(path.join(root, m))) ? FOLDER_DEPTH : 0;
}

export function detectProject(cwd, overrides = {}) {
  if (typeof cwd !== "string" || !path.isAbsolute(cwd)) return { root: "", name: "unknown", type: "misc" };
  if (cache.has(cwd)) return cache.get(cwd);
  const root = findRoot(cwd);
  let type = overrides[root];
  if (!PROJECT_TYPES.includes(type)) {
    try {
      type = classify(root, folderDepth(root));
    } catch {
      type = "misc";
    }
  }
  const info = { root, name: path.basename(root) || root, type };
  cache.set(cwd, info);
  return info;
}
