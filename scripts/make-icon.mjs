// Renders build/icon.png, build/icon.icns and build/icon.ico from scripts/icon.html with the app's own pet renderer.
//   pnpm icon [kind] [color] [mood] [at]     e.g. pnpm icon fe 0 happy 2.4
import { app, BrowserWindow } from "electron";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "..", "build");
const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith("make-icon.mjs")) + 1);
const [kind = "fe", color = "0", mood = "happy", at = "2.4"] = args;

app.dock?.hide();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1024, height: 1024, webPreferences: { offscreen: true } });
  await win.loadFile(path.join(here, "icon.html"), { query: { kind, color, mood, at } });
  const dataUrl = await win.webContents.executeJavaScript(
    `new Promise((r) => { const go = () => document.title === "done" ? r(document.getElementById("c").toDataURL("image/png")) : setTimeout(go, 50); go(); })`,
  );
  fs.mkdirSync(out, { recursive: true });
  const png = path.join(out, "icon.png");
  fs.writeFileSync(png, Buffer.from(dataUrl.split(",")[1], "base64"));

  // .icns wants every size from 16 to 1024 in an .iconset folder.
  const set = path.join(out, "icon.iconset");
  fs.rmSync(set, { recursive: true, force: true });
  fs.mkdirSync(set);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const [scale, suffix] of [[1, ""], [2, "@2x"]]) {
      const px = String(size * scale);
      execFileSync("sips", ["-z", px, px, png, "--out", path.join(set, `icon_${size}x${size}${suffix}.png`)], { stdio: "ignore" });
    }
  }
  execFileSync("iconutil", ["-c", "icns", set, "-o", path.join(out, "icon.icns")]);

  // Windows .ico: PNG-compressed entries (supported since Vista), 16 to 256 px.
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = sizes.map((px) => {
    const file = path.join(set, `ico_${px}.png`);
    execFileSync("sips", ["-z", String(px), String(px), png, "--out", file], { stdio: "ignore" });
    return fs.readFileSync(file);
  });
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((px, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(px >= 256 ? 0 : px, e); // 0 means 256
    header.writeUInt8(px >= 256 ? 0 : px, e + 1);
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(pngs[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  fs.writeFileSync(path.join(out, "icon.ico"), Buffer.concat([header, ...pngs]));
  fs.rmSync(set, { recursive: true, force: true });
  console.log(`Wrote ${path.relative(process.cwd(), png)}, build/icon.icns and build/icon.ico (${kind}, color ${color}, ${mood}, t=${at}s)`);
  app.quit();
});
