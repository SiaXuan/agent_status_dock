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

function classify(root) {
  const override = readJson(path.join(root, ".agent-board.json"));
  if (override && PROJECT_TYPES.includes(override.type)) return override.type;

  let entries = [];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return "misc";
  }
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
  return "misc";
}

export function detectProject(cwd, overrides = {}) {
  if (typeof cwd !== "string" || !path.isAbsolute(cwd)) return { root: "", name: "unknown", type: "misc" };
  if (cache.has(cwd)) return cache.get(cwd);
  const root = findRoot(cwd);
  let type = overrides[root];
  if (!PROJECT_TYPES.includes(type)) {
    try {
      type = classify(root);
    } catch {
      type = "misc";
    }
  }
  const info = { root, name: path.basename(root) || root, type };
  cache.set(cwd, info);
  return info;
}
