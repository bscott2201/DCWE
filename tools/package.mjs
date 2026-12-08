// Builds dist/ release assets: one zip per package (folder at zip root) plus its manifest.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { compilePack } from "@foundryvtt/foundryvtt-cli";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "dist");
fs.mkdirSync(DIST, { recursive: true });
// World settings DB.
await compilePack(path.join(ROOT, "dcc-carl-world/data-src/settings"), path.join(ROOT, "dcc-carl-world/data/settings"), { log: false });
if (!fs.existsSync(path.join(ROOT, "dcc-carl-content/packs"))) {
  for (const p of fs.readdirSync(path.join(ROOT, "dcc-carl-content/packs-src")))
    await compilePack(path.join(ROOT, "dcc-carl-content/packs-src", p), path.join(ROOT, "dcc-carl-content/packs", p), { log: false });
}
const sets = [
  ["dcc-carl", "system.json", ["dcc-carl"]],
  ["dcc-carl-content", "module.json", ["dcc-carl-content/module.json", "dcc-carl-content/scripts", "dcc-carl-content/packs"]],
  ["dcc-carl-world", "world.json", ["dcc-carl-world/world.json", "dcc-carl-world/data"]]
];
for (const [name, manifest, parts] of sets) {
  const zip = path.join(DIST, `${name}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync("zip", ["-qr", zip, ...parts, "-x", "*/LOCK", "*/LOG*"], { cwd: ROOT });
  fs.copyFileSync(path.join(ROOT, name, manifest), path.join(DIST, manifest));
  console.log("packaged", name);
}
