import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { compilePack } from "@foundryvtt/foundryvtt-cli";

const ROOT = path.resolve(import.meta.dirname, "../dcc-carl-content");
const SRC = path.join(ROOT, "packs-src");
const OUT = path.join(ROOT, "packs");
execFileSync("node", [path.join(import.meta.dirname, "convert.mjs"), process.argv[2] ?? "/home/user/vault", SRC], { stdio: "inherit" });

// "Start Here" journal.
const jid = "dccStartHere0001", pid = "dccStartHerePg01";
const html = fs.readFileSync(path.join(import.meta.dirname, "start-here.html"), "utf8");
fs.writeFileSync(path.join(SRC, "rules", `Start_Here_${jid}.json`), JSON.stringify({
  _id: jid, _key: `!journal!${jid}`, name: "Start Here: Using the DCC System", folder: null, sort: -1000, flags: {}, ownership: { default: 0 }, categories: [],
  _stats: { coreVersion: "14", systemId: "dcc-carl", systemVersion: "0.1.0" },
  pages: [{ _id: pid, _key: `!journal.pages!${jid}.${pid}`, name: "Start Here", type: "text", sort: 0, title: { show: true, level: 1 },
    text: { content: html, format: 1, markdown: "" }, image: {}, video: { controls: true, volume: 0.5 }, src: null, system: {}, ownership: { default: -1 }, flags: {},
    _stats: { coreVersion: "14", systemId: "dcc-carl", systemVersion: "0.1.0" } }]
}, null, 2));

fs.rmSync(OUT, { recursive: true, force: true });
for (const pack of fs.readdirSync(SRC)) {
  await compilePack(path.join(SRC, pack), path.join(OUT, pack), { log: false });
  console.log("compiled", pack, fs.readdirSync(path.join(SRC, pack)).length);
}
