// Vault -> Foundry v14 compendium source JSON for the dcc-carl-content module.
// Usage: node convert.mjs <vaultDir> <outDir>
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as yaml from "js-yaml";
import { marked } from "marked";

const VAULT = path.resolve(process.argv[2] ?? ".");
const OUT = path.resolve(process.argv[3] ?? path.join(import.meta.dirname, "../dcc-carl-content/packs-src"));
const MODULE_ID = "dcc-carl-content";
const SYSTEM_ID = "dcc-carl";
const STATS = { coreVersion: "14", systemId: SYSTEM_ID, systemVersion: "0.1.0" };
const DAMAGE_TYPES = ["acid", "bludgeoning", "electric", "fire", "force", "holy", "ice", "necrotic", "piercing", "poison", "psychic", "slashing", "sonic"];
const STAT_WORDS = { strength: "str", str: "str", intelligence: "int", int: "int", constitution: "con", con: "con", dexterity: "dex", dex: "dex", charisma: "cha", cha: "cha" };
const SOURCE_FIX = { "Core-Rulebook.pdf": "carl_rpg_core_rulebook_digital_hi-res_watermarked.pdf", "Core-Rules.pdf": "carl_rpg_core_rulebook_digital_hi-res_watermarked.pdf" };

const SLOT_MAP = [["head", "head"], ["torso", "torso"], ["chest", "torso"], ["arm", "arms"], ["hand", "hands"], ["holding", "hands"], ["leg", "legs"], ["feet", "feet"], ["foot", "feet"], ["neck", "neck"], ["ring", "ring"], ["accessory", "other"]];
const CORE_INLINE = /Surprise:?\s*(\d+\s*(?:\+\s*F)?)\s*,?\s+Evade:?\s*(\d+\s*(?:\+\s*F)?)\s*,?\s+Move:?\s*([^,\s]+)\s*,?\s+DR:?\s*(\d+)/i;
const ATTACK_RE = /^\s*(?:[-*]\s+)?(?:\*\*)?([^:*|]{2,60}?)(?:\*\*)?\s*:\s*(?:\*\*)?\s*(\d+)\s*(\+\s*F)?\s+to hit,?\s*(.*)$/i;
const BOSS_HB = [["floor", 40], ["country", 30], ["province", 25], ["city", 20], ["borough", 15], ["neighborhood", 10]];
const FLOOR_WORDS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12 };
const num = (s) => Number(String(s).match(/-?\d+/)?.[0] ?? 0);
marked.setOptions({ gfm: true, breaks: false });

// ---------- helpers ----------
const ID_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
function makeId(seed) {
  const h = crypto.createHash("sha256").update(seed).digest();
  let s = "";
  for (let i = 0; i < 16; i++) s += ID_CHARS[h[i] % ID_CHARS.length];
  return s;
}
const fixSource = (s) => String(s ?? "").replace(/Core-Rulebook\.pdf|Core-Rules\.pdf/g, m => SOURCE_FIX[m]);
const norm = (s) => String(s).toLowerCase().replace(/\.md$/, "").replace(/[-_]+/g, " ").replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name.startsWith("_Source") || e.name === "_to_delete") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["04-Campaign", "Templates"].includes(e.name)) continue;
      walk(p, out);
    } else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
}

function readNote(file) {
  const raw = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  let fm = {}; let body = raw;
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (m) {
    try { fm = yaml.load(m[1]) ?? {}; } catch { fm = {}; }
    body = raw.slice(m[0].length);
  }
  const t = body.match(/^#\s+(.+)$/m);
  const title = t ? t[1].trim() : path.basename(file, ".md");
  const rel = path.relative(VAULT, file);
  return { file, rel, base: path.basename(file, ".md"), dir: path.dirname(rel), fm, body, title };
}

/** Strip the H1 title from the body (Foundry shows the name). */
const stripTitle = (body) => body.replace(/^\s*#\s+.+\n?/m, "");

function field(body, label) {
  const re = new RegExp(`^(?:- )?\\*\\*${label}:?\\*\\*:?\\s*(.+)$`, "mi");
  return body.match(re)?.[1]?.trim() ?? "";
}

function bulletsAfter(body, label) {
  const i = body.search(new RegExp(`\\*\\*${label}:?\\*\\*`, "i"));
  if (i < 0) return [];
  const lines = body.slice(i).split("\n").slice(1);
  const out = [];
  for (const l of lines) {
    if (/^\s*[-*]\s+/.test(l)) out.push(l.replace(/^\s*[-*]\s+/, "").trim());
    else if (out.length && l.trim() === "") break;
    else if (out.length) break;
  }
  return out;
}

const stripMd = (s) => String(s).replace(/\[\[([^\]|]+)(?:\\?\|([^\]]+))?\]\]/g, (m, a, b) => b ?? a.split("/").pop().split("#")[0]).replace(/\*\*|__|\*|`/g, "").trim();

function parseUpgrades(body) {
  return bulletsAfter(body, "Upgrades").map(line => {
    const m = line.match(/^Rank\s+(\d+)\s*:\s*(.*)$/i);
    if (!m) return null;
    const text = stripMd(m[2]);
    const d = text.match(/^\+(\d*d\d+)\s+(?:base\s+)?damage/i);
    return { rank: Number(m[1]), dice: d ? d[1] : "", text };
  }).filter(Boolean);
}

// ---------- pass 1: collect notes and plan documents ----------
const notes = walk(VAULT).map(readNote);
const linkMap = new Map(); // normalized name -> { uuid, label }
const docs = { items: {}, actors: {}, journal: {} }; // pack -> array
const packDocs = (pack) => (docs[pack] ??= []);

function register(names, uuid) {
  for (const n of names.filter(Boolean)) {
    const k = norm(n);
    if (!linkMap.has(k)) linkMap.set(k, uuid);
  }
}
const itemUuid = (pack, id) => `Compendium.${MODULE_ID}.${pack}.Item.${id}`;
const actorUuid = (pack, id) => `Compendium.${MODULE_ID}.${pack}.Actor.${id}`;
const pageUuid = (pack, jid, pid) => `Compendium.${MODULE_ID}.${pack}.JournalEntry.${jid}.JournalEntryPage.${pid}`;

const has = (n, frag) => n.rel.split(path.sep).join("/").includes(frag);
const isIndex = (n) => n.base === "_index";

const plan = []; // { note, kind, pack, id, ... }

// Journal groupings for rules content.
const RULE_JOURNALS = [
  { key: "core", name: "Core Mechanics", match: n => has(n, "01-Rules-Reference/Core-Mechanics/") },
  { key: "combat", name: "Combat & Equipment", match: n => has(n, "01-Rules-Reference/Combat/") && !has(n, "Attack-Skills/") && !has(n, "Utility-Skills/") },
  { key: "skills", name: "Skill Lists", match: n => (has(n, "Attack-Skills/") || has(n, "Utility-Skills/")) && isIndex(n) },
  { key: "chargen", name: "Character Creation", match: n => has(n, "Character-Creation/") && (isIndex(n) || !["class", "species"].includes(n.fm.type)) },
  { key: "magic", name: "Magic & Abilities", match: n => has(n, "Magic-Abilities/") && (isIndex(n) || n.fm.type !== "spell") },
  { key: "crawlers", name: "Iconic Crawlers (Index)", match: n => has(n, "Iconic-Crawlers/") && isIndex(n) },
  { key: "bestiary", name: "Bestiary (Index)", match: n => has(n, "02-Bestiary/") && (isIndex(n) || n.fm.type !== "monster") },
  { key: "advindex", name: "Adventures (Index)", match: n => n.dir === "03-Adventures" },
  { key: "gmref", name: "GM Quick Reference", match: n => has(n, "05-GM-Quick-Reference/") },
  { key: "rulesref", name: "Rules Reference", match: n => n.dir === "01-Rules-Reference" },
  { key: "glossary", name: "Glossary & House Rules", match: n => has(n, "00-Meta/") && ["glossary", "house-rules"].includes(n.fm.type) }
];
const ADVENTURE_ORDER = ["Overview", "Locations", "NPCs", "Quests", "Encounters"];

for (const n of notes) {
  const t = n.fm.type;
  if (has(n, "00-Meta/") && !["glossary", "house-rules"].includes(t)) continue;
  if (has(n, "Attack-Skills/") && !isIndex(n)) { plan.push({ note: n, kind: "skill", category: "attack", pack: "attack-skills" }); continue; }
  if (has(n, "Utility-Skills/") && !isIndex(n)) { plan.push({ note: n, kind: "skill", category: "utility", pack: "utility-skills" }); continue; }
  if (t === "spell") { plan.push({ note: n, kind: "spell", pack: "spells" }); continue; }
  if (t === "class") { plan.push({ note: n, kind: "class", pack: "classes" }); continue; }
  if (t === "species") { plan.push({ note: n, kind: "race", pack: "races" }); continue; }
  if (t === "monster" && !isIndex(n)) { plan.push({ note: n, kind: "monster", pack: "bestiary" }); continue; }
  if (t === "iconic-crawler" || (has(n, "Iconic-Crawlers/") && !isIndex(n))) { plan.push({ note: n, kind: "monster", pack: "iconic-crawlers", crawler: true }); continue; }
  if (has(n, "03-Adventures/") && n.dir.split(path.sep).length > 1) { plan.push({ note: n, kind: "adventure", pack: "adventures", adventure: n.dir.split(path.sep)[1] }); continue; }
  const rj = RULE_JOURNALS.find(j => j.match(n));
  if (rj) { plan.push({ note: n, kind: "rule", pack: "rules", journal: rj }); if (n.base === "Iconic-Gear") plan.push({ note: n, kind: "iconic-gear", pack: "iconic-gear" }); continue; }
  console.warn("Unplaced note:", n.rel);
}

// Journal entries (ids) for rules & adventures.
const journals = new Map(); // key -> { _id, name, pack, pages: [] }
function journalFor(pack, key, name, sort) {
  if (!journals.has(`${pack}:${key}`)) journals.set(`${pack}:${key}`, { _id: makeId(`journal:${pack}:${key}`), name, pack, sort, pages: [] });
  return journals.get(`${pack}:${key}`);
}

// Pre-compute monster stat blocks (needed for link registration of split actors).
for (const p of plan) {
  const n = p.note;
  if (p.kind === "rule") {
    const j = journalFor("rules", p.journal.key, p.journal.name, RULE_JOURNALS.indexOf(p.journal));
    p.jid = j._id; p.pid = makeId(`page:${n.rel}`);
    p.pageName = isIndex(n) ? `${n.title.replace(/^_index$/, path.basename(n.dir).replace(/-/g, " "))} (Index)` : n.title;
    j.pages.push(p);
    register([n.base, n.title, ...(n.fm.aliases ?? [])], pageUuid("rules", p.jid, p.pid));
  } else if (p.kind === "adventure") {
    const advName = n.fm.adventure ?? p.adventure.replace(/-/g, " ");
    const j = journalFor("adventures", p.adventure, advName, 0);
    p.jid = j._id; p.pid = makeId(`page:${n.rel}`); p.pageName = n.base.replace(/-/g, " ");
    j.pages.push(p);
    register([`${p.adventure}/${n.base}`, n.title], pageUuid("adventures", p.jid, p.pid));
    if (n.base === "Overview") register([p.adventure, advName], pageUuid("adventures", p.jid, p.pid));
    p.headings = [...n.body.matchAll(/^#{2,4}\s+(.+)$/gm)].map(m => m[1].trim());
  } else if (p.kind === "monster") {
    p.blocks = parseStatBlocks(n);
    p.actors = (p.blocks.length ? p.blocks : [null]).map((b, i) => ({
      block: b, id: makeId(`actor:${n.rel}:${i}`),
      name: p.blocks.length > 1 ? (b.heading || `${n.title} (${b.label || i + 1})`) : n.title
    }));
    register([n.base, n.title, ...(n.fm.aliases ?? [])], actorUuid(p.pack, p.actors[0].id));
  } else if (p.kind === "iconic-gear") {
    p.gear = parseIconicGear(n);
    for (const g of p.gear) register([g.name], itemUuid("iconic-gear", g._id));
  } else {
    p.id = makeId(`item:${n.rel}`);
    const names = [n.base, n.title, n.title.replace(/\s*\(.*\)\s*$/, ""), ...(n.fm.aliases ?? [])];
    register(names, itemUuid(p.pack, p.id));
  }
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-");
for (const p of plan.filter(p => p.kind === "adventure" || p.kind === "rule")) {
  for (const h of p.headings ?? [...p.note.body.matchAll(/^#{2,4}\s+(.+)$/gm)].map(m => m[1].trim())) {
    const clean = h.replace(/\*|`/g, "").replace(/\s*\(.*?\)\s*$/, "").trim();
    register([clean, h], `${pageUuid(p.pack, p.jid, p.pid)}#${slug(h)}`);
  }
}

// ---------- markdown -> HTML with @UUID links ----------
const LINKSTAT = { ok: 0, miss: 0, missed: new Map() };
function convertLinks(md, note) {
  const adv = note && note.rel.startsWith("03-Adventures") ? note.dir.split(path.sep)[1] : null;
  // Obsidian escapes pipes inside table cells: [[a\|b]].
  return md.replace(/!?\[\[([^\]]+?)\]\]/g, (m, inner) => {
    const [targetRaw, labelRaw] = inner.split(/\\?\|/);
    const [target, heading] = targetRaw.split("#");
    const baseName = target.split("/").pop();
    const label = (labelRaw ?? (heading && !target ? heading : baseName)).trim();
    if (baseName === "_index" || !target) return label;
    const segs = target.split("/").filter(x => x && x !== ".." && x !== ".");
    const uuid = (segs.length > 1 ? linkMap.get(norm(segs.slice(-2).join("/"))) : null)
      ?? (adv ? linkMap.get(norm(`${adv}/${baseName}`)) : null)
      ?? linkMap.get(norm(target)) ?? linkMap.get(norm(baseName));
    let finalUuid = uuid;
    if (uuid && heading && !uuid.includes("#")) finalUuid = `${uuid}#${slug(heading)}`;
    if (uuid) LINKSTAT.ok++; else { LINKSTAT.miss++; LINKSTAT.missed.set(baseName, (LINKSTAT.missed.get(baseName) ?? 0) + 1); }
    return uuid ? `@UUID[${finalUuid}]{${label}}` : label;
  });
}
function mdToHtml(md, note) {
  // Protect @UUID[...]{...} from markdown link/emphasis processing.
  const tokens = [];
  const protectedMd = convertLinks(md, note).replace(/@UUID\[[^\]]+\]\{[^}]*\}/g, (m) => { tokens.push(m); return `\u0000${tokens.length - 1}\u0000`; });
  let html = marked.parse(protectedMd);
  html = html.replace(/\u0000(\d+)\u0000/g, (m, i) => tokens[Number(i)]);
  return html;
}
function sourceHtml(n) {
  const s = fixSource(n.fm.source);
  return s ? `<p class="dcc-source"><em>Source: ${s}</em></p>` : "";
}
const noteHtml = (n) => mdToHtml(stripTitle(n.body), n) + sourceHtml(n);

// ---------- items ----------
function statFrom(text, fallback = "int") {
  for (const w of String(text).toLowerCase().split(/[^a-z]+/)) if (STAT_WORDS[w]) return STAT_WORDS[w];
  return fallback;
}
function parseDamage(text) {
  // "1d8 + Str, Piercing" | "1d12 + Int Fire, 10ft Blast radius" | "1d8, Piercing"
  const t = stripMd(text);
  const dice = t.match(/^(\d*d\d+(?:\s*[+-]\s*\d+(?!\s*d))?)/i)?.[1]?.replace(/\s+/g, "") ?? "";
  const statM = t.match(/\+\s*(Str|Int|Con|Dex|Cha)\b/i);
  const lower = t.toLowerCase();
  const type = DAMAGE_TYPES.find(d => new RegExp(`\\b${d}\\b`).test(lower)) ?? "";
  const area = t.match(/(\d+\s*ft\.?\s*(?:Blast|Burst|Splash|Line|Cone|Aura|Sphere|Radius)[^,.;]*)/i)?.[1]?.trim() ?? "";
  return { dice, stat: statM ? statM[1].toLowerCase() : "", type, area };
}

function buildItem(p) {
  const n = p.note; const b = n.body;
  const base = { _id: p.id, _key: `!items!${p.id}`, name: n.title, img: null, folder: null, sort: 0, flags: { [MODULE_ID]: { sourceNote: n.rel } }, effects: [], _stats: STATS, ownership: { default: 0 } };
  const description = noteHtml(n);
  const source = fixSource(n.fm.source);
  if (p.kind === "skill") {
    const atk = field(b, "Attack Type");
    const gov = field(b, "Governing Stat");
    const dmg = parseDamage(field(b, "Base Damage"));
    const isAttack = p.category === "attack" || !!dmg.dice;
    const passive = /passive/i.test(gov) || (n.fm.tags ?? []).includes("passive");
    const attackType = /ranged|thrown/i.test(atk) ? "ranged" : /melee/i.test(atk) ? "melee" : isAttack ? "melee" : "none";
    const group = (n.fm.tags ?? []).find(t => !["attack-skill", "utility-skill"].includes(t) && !STAT_WORDS[t]) ?? "";
    return { ...base, type: "skill", img: isAttack ? "icons/svg/sword.svg" : "icons/svg/upgrade.svg", system: {
      description, source,
      category: isAttack ? "attack" : passive ? "passive" : "utility",
      stat: statFrom(atk || gov, isAttack ? "str" : "int"),
      rank: 1, attackType,
      damage: dmg.dice,
      damageStat: dmg.dice ? (dmg.stat || "none") : "",
      damageType: dmg.type,
      range: stripMd(field(b, "Range")),
      limitations: stripMd(field(b, "Limitations")),
      group, upgrades: parseUpgrades(b)
    } };
  }
  if (p.kind === "spell") {
    const typeLine = stripMd(field(b, "Type"));
    const dmgLine = field(b, "Base Damage");
    const dmg = parseDamage(dmgLine);
    const mana = Number(stripMd(field(b, "Mana Cost")).match(/\d+/)?.[0] ?? 0);
    const isAttack = /attack/i.test(typeLine) || (!!dmg.dice && !/heal/i.test(typeLine));
    return { ...base, type: "spell", img: isAttack ? "icons/svg/fire.svg" : "icons/svg/daze.svg", system: {
      description, source,
      spellType: typeLine, stat: dmg.stat || "int", rank: 1, manaCost: mana,
      range: stripMd(field(b, "Range")), duration: stripMd(field(b, "Duration")),
      cooldown: stripMd(field(b, "Cooldown")), limitations: stripMd(field(b, "Limitations")),
      isAttack, damage: dmg.dice, damageType: dmg.type, area: dmg.area,
      upgrades: parseUpgrades(b)
    } };
  }
  if (p.kind === "class") {
    return { ...base, type: "class", img: "icons/svg/book.svg", system: {
      description, source, classType: stripMd(field(b, "Class Type")),
      bonuses: bulletsAfter(b, "Class Bonuses").map(stripMd)
    } };
  }
  if (p.kind === "race") {
    const bonuses = bulletsAfter(b, "Racial Bonuses").map(stripMd);
    const size = bonuses.find(x => /^size:/i.test(x))?.replace(/^size:\s*/i, "") ?? "";
    return { ...base, type: "race", img: "icons/svg/mystery-man.svg", system: { description, source, size, bonuses } };
  }
  throw new Error(`Unknown item kind ${p.kind}`);
}

function parseIconicGear(n) {
  const sections = stripTitle(n.body).split(/^##\s+/m).slice(1);
  return sections.map(sec => {
    const [head, ...rest] = sec.split("\n");
    const name = head.trim();
    const text = rest.join("\n").trim();
    const slotText = (text.match(/Gear Slot:\s*([^.\n]+)/i)?.[1] ?? "").toLowerCase();
    const slot = SLOT_MAP.find(([k]) => slotText.includes(k))?.[1] ?? "none";
    const dr = Number(text.match(/\+(\d+)\s*DR\b/)?.[1] ?? 0);
    const _id = makeId(`gear:${n.rel}:${name}`);
    return { _id, name, text, slot, dr };
  }).filter(g => g.name && !/^see also/i.test(g.name));
}

// ---------- monsters ----------
function parsePlusF(s) {
  const m = String(s ?? "").match(/(-?\d+)\s*(\+\s*F)?/i);
  return m ? { base: Number(m[1]), plusF: !!m[2] } : null;
}
function parseStatsLine(line) {
  const out = {};
  const re = /\b(Str|Int|Con|Dex|Cha)\b\s*:?\s*\|?\s*(\d+)\s*\(([+-]?\d+)\)/gi;
  let m; while ((m = re.exec(line))) out[m[1].toLowerCase()] = { value: Number(m[2]), mod: Number(m[3]) };
  return Object.keys(out).length >= 3 ? out : null;
}
function parseStatsTable(lines, i) {
  // | Str | Int | Con | Dex | Cha | / |---| / | 20 (+5) | ...
  const hdr = lines[i].split("|").map(s => s.trim()).filter(Boolean);
  const vals = (lines[i + 2] ?? "").split("|").map(s => s.trim()).filter(Boolean);
  const out = {};
  hdr.forEach((h, k) => {
    const key = h.toLowerCase().slice(0, 3);
    const m = (vals[k] ?? "").match(/(\d+)\s*\(([+-]?\d+)\)/);
    if (["str", "int", "con", "dex", "cha"].includes(key) && m) out[key] = { value: Number(m[1]), mod: Number(m[2]) };
  });
  return Object.keys(out).length >= 3 ? out : null;
}

function categoryFrom(text, n) {
  const s = `${text} ${(n.fm.tags ?? []).join(" ")} ${n.fm["creature-type"] ?? ""}`.toLowerCase();
  if (/\bpet\b|\bmount\b/.test(s)) return "pet";
  if (/\bboss\b/.test(s)) return "boss";
  if (/crawler/.test(s) && !/\bmob\b/.test(text.toLowerCase())) return "crawler";
  if (/\bnpc\b/.test(s) && !/\bmob\b/.test(text.toLowerCase())) return "npc";
  return "mob";
}

function parseStatBlocks(n) {
  const lines = n.body.split("\n");
  const blocks = [];
  let lastHeading = ""; let lastLabel = ""; let lastHB = null; let codeFirst = null; let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) { inCode = !inCode; codeFirst = inCode ? (lines[i + 1] ?? "").trim() : null; if (inCode) lastLabel = lines.slice(i + 1, i + 6).filter(x => x.trim()).slice(0, 3).join("\n"); continue; }
    const hbm = l.match(/Health Bar:?\s*(\d+)\s*(?:HB\s*)?slots/i); if (hbm) lastHB = Number(hbm[1]);
    const h = l.match(/^#{2,4}\s+(.+)$/);
    if (h) { lastHeading = h[1].trim(); continue; }
    if (/^\*\*[^*]+\*\*\s*(?:--|—|–)\s*.+;/.test(l)) { lastLabel = stripMd(l); continue; }
    let core = null; let statsAt = -1;
    // Header-row formats: "| Level | Surprise | ..." (table), "Level / Surprise / ..." or "Level Surprise Evade Move DR".
    const toks = l.replace(/[|/]/g, " ").trim().toLowerCase().split(/\s+/);
    if (toks.join(" ") === "level surprise evade move dr") {
      let v = i + 1;
      while (v < lines.length && (!lines[v].trim() || /^\|?\s*-{3}/.test(lines[v]))) v++;
      const vals = lines[v].includes("/") || lines[v].includes("|") ? lines[v].split(/[|/]/).map(x => x.trim()).filter(Boolean) : lines[v].trim().split(/\s+/);
      core = { level: num(vals[0]), surprise: vals[1], evade: vals[2], move: vals[3], dr: num(vals[4] ?? 0) };
      statsAt = v + 1;
    } else {
      const m = l.match(CORE_INLINE);
      if (m && !/^\|/.test(l)) {
        const lv = l.match(/Level:?\s*(\d+)/i)?.[1] ?? lastHeading.match(/Level\s*(\d+)/i)?.[1] ?? lastHeading.match(/\bL(\d+)\b/)?.[1];
        core = { level: lv ? Number(lv) : null, surprise: m[1], evade: m[2], move: m[3], dr: Number(m[4]) };
        statsAt = i + 1;
      }
    }
    if (!core) continue;
    // Find the stats line/table within the next few lines.
    let stats = null; let end = statsAt;
    for (let k = statsAt; k < Math.min(lines.length, statsAt + 5); k++) {
      if (lines[k].replace(/[|/]/g, " ").trim().toLowerCase().split(/\s+/).join(" ") === "str int con dex cha") {
        let v = k + 1; while (v < lines.length && (!lines[v].trim() || /^\|?\s*-{3}/.test(lines[v]))) v++;
        const vals = [...lines[v].matchAll(/(\d+)\s*\(([+-]?\d+)\)/g)];
        if (vals.length === 5) { stats = {}; ["str", "int", "con", "dex", "cha"].forEach((key, q) => stats[key] = { value: Number(vals[q][1]), mod: Number(vals[q][2]) }); }
        end = v + 1; break;
      }
      const s = parseStatsLine(lines[k]); if (s) { stats = s; end = k + 1; break; }
    }
    // Scan forward for attacks, key skills/items and notes until the next block.
    const attacks = []; let keySkills = ""; let keyItems = ""; const extra = [];
    for (let k = end; k < lines.length; k++) {
      const x = lines[k];
      if (/^#{2,4}\s/.test(x) || x.replace(/[|/]/g, " ").trim().toLowerCase().split(/\s+/).join(" ") === "level surprise evade move dr" || (CORE_INLINE.test(x) && !/^\|/.test(x)) || /^```/.test(x) && k > end + 1 && attacks.length === 0 && false) break;
      if (/^```\s*$/.test(x)) break;
      if (/^\*\*[^*]+\*\*\s*(?:--|—|–)\s*.+;/.test(x)) break;
      const ks = x.match(/^\s*(?:\*\*)?Key Skills:?(?:\*\*)?:?\s*(.+)$/i); if (ks) { keySkills = stripMd(ks[1]); continue; }
      const ki = x.match(/^\s*(?:\*\*)?Key Items:?(?:\*\*)?:?\s*(.+)$/i); if (ki) { keyItems = stripMd(ki[1]); continue; }
      const kb = x.match(/^\s*(?:\*\*)?Key (?:Benefits|Spells):?(?:\*\*)?:?\s*(.+)$/i); if (kb) { extra.push(stripMd(x)); continue; }
      const a = x.match(ATTACK_RE);
      if (a) {
        const rest = stripMd(a[4]);
        const dice = rest.match(/(\d*d\d+(?:\s*[x×]\s*\d+)?(?:\s*[+-]\s*\d+(?!\s*d))?)/i)?.[1]?.replace(/\s+/g, "").replace(/[x×]/i, "*") ?? "";
        const lower = rest.toLowerCase();
        const dtype = DAMAGE_TYPES.find(d => new RegExp(`\\b${d}\\b`).test(lower)) ?? "";
        const range = rest.match(/(\d+\s*ft\.?\s*(?:range|reach))/i)?.[1] ?? (/\bmelee\b/i.test(rest) ? "Melee" : "");
        const area = rest.match(/(\d+\s*ft\.?\s*(?:Blast|Burst|Splash|Line|Cone|Aura|Sphere|radius)[^,.;]*)/i)?.[1]?.trim() ?? "";
        const sentenceSplit = rest.split(/(?<=\.)\s+/);
        const effect = sentenceSplit.length > 1 ? sentenceSplit.slice(1).join(" ") : "";
        // Effect continuation line (non-attack, non-empty, not a new section).
        let eff = effect;
        const next = lines[k + 1] ?? "";
        if (next.trim() && !ATTACK_RE.test(next) && !/^\s*(?:\*\*)?(Notes|Key )/i.test(next) && !/^#|^\||^```/.test(next) && /^\s{2,}\S/.test(next) && attacks.length < 40) eff = [eff, stripMd(next)].filter(Boolean).join(" ");
        attacks.push({ name: stripMd(a[1]).replace(/^[-*]\s*/, ""), toHit: { base: Number(a[2]), plusF: !!a[3] }, damage: dice, damageType: dtype, range, area, effect: eff, full: rest });
      }
    }
    const heading = /level|\bL\d+\b|mongo|carl|donut/i.test(lastHeading) && !/stat block/i.test(lastHeading) ? lastHeading.replace(/\s*\(Level\s*(\d+)\)/i, " (L$1)") : "";
    blocks.push({ core, stats, attacks, keySkills, keyItems, extra, heading, label: lastLabel, codeFirst, hb: lastHB }); lastHB = null;
  }
  return blocks;
}

function sizeNum(s) {
  const m = String(s ?? "").match(/\((\d)\)/) ?? String(s ?? "").match(/\b([1-8])\b/);
  if (m) return Number(m[1]);
  const words = { tiny: 1, small: 2, petite: 3, medium: 4, large: 5, huge: 6, colossal: 7, gargantuan: 8 };
  for (const [w, v] of Object.entries(words)) if (String(s ?? "").toLowerCase().includes(w)) return v;
  return 4;
}

function floorFromNote(n) {
  const tags = (n.fm.tags ?? []).join(" ");
  const m = tags.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)-floor\b/);
  return m ? FLOOR_WORDS[m[1]] : 0;
}

const itemLookup = new Map(); // normalized name -> built item (skills/spells) for embedding
function buildActors(p) {
  const n = p.note;
  const bio = noteHtml(n);
  const source = fixSource(n.fm.source);
  const out = [];
  for (const a of p.actors) {
    const b = a.block;
    const labelText = b ? `${b.label ?? ""} ${b.codeFirst ?? ""}` : "";
    let category = p.crawler ? "crawler" : categoryFrom(labelText || n.fm["creature-type"] || "", n);
    if (!b && !p.crawler) category = "npc";
    const level = (b?.core?.level ?? num(String(n.fm.tier ?? "").match(/\d+/)?.[0] ?? 1)) || 1;
    const stats = {};
    for (const k of ["str", "int", "con", "dex", "cha"]) {
      const s = b?.stats?.[k];
      stats[k] = { value: s?.value ?? 2, bonus: 0, modOverride: s ? s.mod : null };
    }
    // Health Bar slots: Mob = Level (max 10); Boss = tier base + F.
    let hb = Math.max(1, Math.min(10, level));
    if (category === "boss") {
      const s = `${labelText} ${(n.fm.tags ?? []).join(" ")}`.toLowerCase();
      const tier = BOSS_HB.find(([w]) => new RegExp(`\\b${w}[- ]?boss`).test(s));
      hb = (tier ? tier[1] : 10) + floorFromNote(n);
    }
    if (category === "crawler") hb = 10;
    if (b?.hb) hb = b.hb;
    const sur = parsePlusF(b?.core?.surprise) ?? { base: 10 + (stats.int.modOverride ?? 1), plusF: true };
    const eva = parsePlusF(b?.core?.evade) ?? { base: 10 + (stats.dex.modOverride ?? 1), plusF: true };
    const items = [];
    for (const atk of b?.attacks ?? []) {
      const iid = makeId(`atk:${a.id}:${atk.name}:${items.length}`);
      items.push({ _id: iid, _key: `!actors.items!${a.id}.${iid}`, name: atk.name, type: "attack", img: "icons/svg/sword.svg", sort: items.length * 100, flags: {}, effects: [], _stats: STATS, ownership: { default: 0 },
        system: { description: `<p>${atk.full}</p>`, source, toHit: atk.toHit, damage: atk.damage, damageType: atk.damageType, range: atk.range, area: atk.area, effect: atk.effect } });
    }
    // Embed known skills/spells listed under Key Skills with their Rank.
    for (const part of (b?.keySkills ?? "").split(/,\s*/)) {
      const m = part.trim().match(/^(.+?)\s+(\d+)$/);
      if (!m) continue;
      const src = itemLookup.get(norm(m[1]));
      if (!src) continue;
      const iid = makeId(`ks:${a.id}:${m[1]}`);
      const copy = structuredClone(src);
      copy._id = iid; copy._key = `!actors.items!${a.id}.${iid}`; copy.folder = null; copy.sort = 10000 + items.length;
      copy.system.rank = Math.min(20, Number(m[2]));
      copy.flags = { core: { sourceId: itemUuid(src._pack, src._id) } };
      delete copy._pack;
      items.push(copy);
    }
    const notesHtml = [b?.keyItems && `<p><strong>Key Items:</strong> ${b.keyItems}</p>`, ...(b?.extra ?? []).map(e => `<p>${e}</p>`)].filter(Boolean).join("");
    const disposition = category === "crawler" || category === "pet" ? 0 : -1;
    out.push({
      _id: a.id, _key: `!actors!${a.id}`, name: a.name, type: "mob", img: null, folder: null, sort: 0,
      flags: { [MODULE_ID]: { sourceNote: n.rel } }, effects: [], _stats: STATS, ownership: { default: 0 },
      prototypeToken: { name: a.name, actorLink: false, disposition, displayName: 20, displayBars: 20, bar1: { attribute: "health" }, bar2: { attribute: "mana" },
        width: Math.max(1, sizeNum(n.fm.size) - 3), height: Math.max(1, sizeNum(n.fm.size) - 3) },
      items,
      system: {
        category, stats, level, tier: String(n.fm.tier ?? ""), size: sizeNum(n.fm.size ?? b?.label), creatureType: String(n.fm["creature-type"] ?? ""),
        surprise: sur, evade: eva, move: b?.core?.move ?? "20+S", dr: b?.core?.dr ?? 0,
        health: { value: hb, max: hb }, mana: { value: stats.int.value, max: stats.int.value },
        resistances: { resist: [], vulnerable: [], immune: [] },
        keySkills: b?.keySkills ?? "", keyItems: b?.keyItems ?? "", source,
        details: { biography: bio, notes: notesHtml }
      }
    });
  }
  return out;
}

// ---------- build ----------
const packs = {};
const push = (pack, doc) => (packs[pack] ??= []).push(doc);

for (const p of plan.filter(p => ["skill", "spell", "class", "race"].includes(p.kind))) {
  const item = buildItem(p);
  push(p.pack, item);
  if (["skill", "spell"].includes(p.kind)) {
    const ref = { ...item, _pack: p.pack };
    for (const k of [p.note.base, p.note.title, p.note.title.replace(/\s*\(.*\)\s*$/, "")]) if (!itemLookup.has(norm(k))) itemLookup.set(norm(k), ref);
  }
}
for (const p of plan.filter(p => p.kind === "iconic-gear")) {
  for (const g of p.gear) push("iconic-gear", { _id: g._id, _key: `!items!${g._id}`, name: g.name, type: "gear", img: "icons/svg/item-bag.svg", folder: null, sort: 0, flags: {}, effects: [], _stats: STATS, ownership: { default: 0 },
    system: { description: mdToHtml(g.text) + sourceHtml(p.note), source: fixSource(p.note.fm.source), slot: g.slot, equipped: false, quantity: 1, dr: g.dr, tier: "legendary", value: 0 } });
}
for (const p of plan.filter(p => p.kind === "monster")) for (const a of buildActors(p)) push(p.pack, a);

// Folders: bestiary by category, skills by group.
function addFolders(pack, docType, keyFn, nameFn) {
  const docsIn = packs[pack] ?? [];
  const folders = new Map();
  for (const d of docsIn) {
    const k = keyFn(d); if (!k) continue;
    if (!folders.has(k)) {
      const fid = makeId(`folder:${pack}:${k}`);
      folders.set(k, { _id: fid, _key: `!folders!${fid}`, name: nameFn(k), type: docType, folder: null, sorting: "a", sort: 0, color: null, flags: {}, description: "", _stats: STATS });
    }
    d.folder = folders.get(k)._id;
  }
  packs[pack].push(...folders.values());
}
const CAT_NAMES = { mob: "Mobs", boss: "Bosses", npc: "NPCs", pet: "Pets & Mounts", crawler: "Crawlers" };
addFolders("bestiary", "Actor", d => d.system?.category, k => CAT_NAMES[k] ?? k);
const titleCase = (s) => s.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
addFolders("attack-skills", "Item", d => d.system?.group, titleCase);
addFolders("utility-skills", "Item", d => d.system?.stat, k => ({ str: "Strength", int: "Intelligence", con: "Constitution", dex: "Dexterity", cha: "Charisma" })[k]);

// Journals
for (const j of journals.values()) {
  const pages = j.pages.sort((a, b) => {
    if (j.pack === "adventures") return ADVENTURE_ORDER.indexOf(a.note.base) - ADVENTURE_ORDER.indexOf(b.note.base);
    const ai = isIndex(a.note) ? 0 : 1; const bi = isIndex(b.note) ? 0 : 1;
    return ai - bi || a.pageName.localeCompare(b.pageName);
  }).map((p, i) => ({
    _id: p.pid, _key: `!journal.pages!${j._id}.${p.pid}`, name: p.pageName, type: "text", sort: (i + 1) * 1000,
    title: { show: true, level: 1 }, text: { content: noteHtml(p.note), format: 1, markdown: "" },
    image: {}, video: { controls: true, volume: 0.5 }, src: null, system: {}, ownership: { default: -1 },
    flags: { [MODULE_ID]: { sourceNote: p.note.rel } }, _stats: STATS
  }));
  push(j.pack, { _id: j._id, _key: `!journal!${j._id}`, name: j.name, pages, folder: null, sort: (j.sort ?? 0) * 1000, flags: {}, ownership: { default: 0 }, categories: [], _stats: STATS });
}

// Write
fs.rmSync(OUT, { recursive: true, force: true });
const counts = {};
for (const [pack, list] of Object.entries(packs)) {
  const dir = path.join(OUT, pack);
  fs.mkdirSync(dir, { recursive: true });
  for (const d of list) {
    const safe = d.name.replace(/[^A-Za-z0-9]+/g, "_").slice(0, 60);
    fs.writeFileSync(path.join(dir, `${safe}_${d._id}.json`), JSON.stringify(d, null, 2));
  }
  counts[pack] = list.length;
}
// Report
const monsterPlans = plan.filter(p => p.kind === "monster");
const report = {
  counts,
  monsterNotes: monsterPlans.length,
  withStatBlocks: monsterPlans.filter(p => p.blocks.length).length,
  multiBlockNotes: monsterPlans.filter(p => p.blocks.length > 1).length,
  actorsWithAttacks: monsterPlans.flatMap(p => p.actors).filter(a => a.block?.attacks?.length).length,
  linksResolved: 0, linksUnresolved: 0
};
report.linksResolved = LINKSTAT.ok; report.linksUnresolved = LINKSTAT.miss;
report.topUnresolved = [...LINKSTAT.missed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
report.noStatBlock = monsterPlans.filter(p => !p.blocks.length).map(p => p.note.base);
fs.writeFileSync(path.join(OUT, "..", "convert-report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
