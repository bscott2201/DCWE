const MODULE_ID = "dcc-carl-content";
const PACK_ORDER = ["rules", "adventures", "classes", "races", "attack-skills", "utility-skills", "spells", "iconic-gear", "bestiary", "iconic-crawlers"];

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "imported", {
    name: "Content imported into this world",
    hint: "Untick and reload to be offered the import again. Re-importing replaces documents with the same IDs.",
    scope: "world", config: true, type: Boolean, default: false
  });
  game.modules.get(MODULE_ID).api = { importAll, relinkWorld };
});

Hooks.once("ready", async () => {
  if (!game.user.isGM || game.settings.get(MODULE_ID, "imported")) return;
  if (game.system.id !== "dcc-carl") return;
  const { DialogV2 } = foundry.applications.api;
  const choice = await DialogV2.wait({
    window: { title: "Dungeon Crawler Carl: import content" },
    content: `<p>Import all of the DCC content into this world?</p>
      <p>This creates world folders for the rules and adventure journals, classes, races, skills, spells, gear, the bestiary and the iconic crawlers (several hundred documents). It takes a minute.</p>
      <p>Everything also stays available in the compendiums if you'd rather drag things in as needed.</p>`,
    buttons: [
      { action: "all", label: "Import everything", default: true },
      { action: "journals", label: "Journals only" },
      { action: "skip", label: "Not now" },
      { action: "never", label: "Don't ask again" }
    ],
    rejectClose: false
  });
  if (choice === "all") await importAll();
  else if (choice === "journals") await importAll({ packs: ["rules", "adventures"] });
  else if (choice === "never") await game.settings.set(MODULE_ID, "imported", true);
});

async function folderFor(type, name) {
  return game.folders.find(f => f.type === type && f.name === name && !f.folder)
    ?? Folder.create({ name, type, color: "#7a0f1f", sorting: "a" });
}

/** Import every pack into world folders (keeping IDs), then rewrite compendium links to world links. */
export async function importAll({ packs = PACK_ORDER } = {}) {
  const note = ui.notifications.info("Importing Dungeon Crawler Carl content...", { permanent: true });
  let total = 0;
  for (const name of packs) {
    const pack = game.packs.get(`${MODULE_ID}.${name}`);
    if (!pack) continue;
    const folder = await folderFor(pack.documentName, pack.title);
    // Remove an earlier import of the same pack so IDs don't collide.
    const ids = (await pack.getIndex()).map(i => i._id);
    const coll = game.collections.get(pack.documentName);
    const existing = ids.filter(id => coll.has(id));
    if (existing.length) await pack.documentClass.deleteDocuments(existing);
    const docs = await pack.importAll({ folderId: folder.id, keepId: true });
    total += docs?.length ?? 0;
  }
  await relinkWorld();
  await game.settings.set(MODULE_ID, "imported", true);
  note?.remove?.();
  ui.notifications.info(`Imported ${total} Dungeon Crawler Carl documents. Links now point at the world copies.`);
}

const LINK_RE = new RegExp(`Compendium\\.${MODULE_ID}\\.[a-z-]+\\.((?:Actor|Item|JournalEntry)\\.[A-Za-z0-9]{16}(?:\\.JournalEntryPage\\.[A-Za-z0-9]{16})?)`, "g");
const relink = (html) => {
  if (typeof html !== "string" || !html.includes(`Compendium.${MODULE_ID}.`)) return null;
  const out = html.replace(LINK_RE, (m, worldUuid) => (fromUuidSync(worldUuid) ? worldUuid : m));
  return out === html ? null : out;
};

/** Point @UUID links at the imported world documents (only where the world copy exists). */
export async function relinkWorld() {
  for (const j of game.journal) {
    const pages = [];
    for (const p of j.pages) { const t = relink(p.text?.content); if (t) pages.push({ _id: p.id, "text.content": t }); }
    if (pages.length) await j.updateEmbeddedDocuments("JournalEntryPage", pages);
  }
  const actorUpdates = [];
  for (const a of game.actors) {
    const u = { _id: a.id };
    const bio = relink(a.system.details?.biography); if (bio) u["system.details.biography"] = bio;
    const notes = relink(a.system.details?.notes); if (notes) u["system.details.notes"] = notes;
    if (Object.keys(u).length > 1) actorUpdates.push(u);
    const items = a.items.map(i => ({ _id: i.id, d: relink(i.system.description) })).filter(x => x.d).map(x => ({ _id: x._id, "system.description": x.d }));
    if (items.length) await a.updateEmbeddedDocuments("Item", items);
  }
  if (actorUpdates.length) await Actor.updateDocuments(actorUpdates);
  const itemUpdates = game.items.map(i => ({ _id: i.id, d: relink(i.system.description) })).filter(x => x.d).map(x => ({ _id: x._id, "system.description": x.d }));
  if (itemUpdates.length) await Item.updateDocuments(itemUpdates);
}
