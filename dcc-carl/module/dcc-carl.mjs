import { DCC, SYSTEM_ID, statMod, currentFloor } from "./config.mjs";
import { CrawlerData, MobData } from "./data/actors.mjs";
import { SkillData, SpellData, AttackData, ClassData, RaceData, GearData, AchievementData, FeatureData } from "./data/items.mjs";
import { DCCActor, DCCItem, registerChatListeners } from "./documents.mjs";
import { CrawlerSheet, MobSheet, DCCItemSheet } from "./sheets/sheets.mjs";
import { rollCheck, rollDamage, degreeOf } from "./dice.mjs";

Hooks.once("init", () => {
  console.log(`${SYSTEM_ID} | Initialising Dungeon Crawler Carl RPG (Homebrew)`);
  CONFIG.DCC = DCC;
  game.dcc = { DCC, statMod, currentFloor, rollCheck, rollDamage, degreeOf, useItemMacro };

  CONFIG.Actor.documentClass = DCCActor;
  CONFIG.Item.documentClass = DCCItem;
  Object.assign(CONFIG.Actor.dataModels, { crawler: CrawlerData, mob: MobData });
  Object.assign(CONFIG.Item.dataModels, {
    skill: SkillData, spell: SpellData, attack: AttackData, class: ClassData, race: RaceData,
    gear: GearData, achievement: AchievementData, feature: FeatureData
  });
  CONFIG.Actor.trackableAttributes = {
    crawler: { bar: ["health", "mana"], value: ["evade.value", "dr", "level"] },
    mob: { bar: ["health", "mana"], value: ["evade.value", "dr", "level"] }
  };
  CONFIG.Combat.initiative = { formula: "1d20 + @dex", decimals: 0 };

  game.settings.register(SYSTEM_ID, "floor", {
    name: "DCC.Settings.Floor.Name", hint: "DCC.Settings.Floor.Hint",
    scope: "world", config: true, type: Number, default: 1,
    range: { min: 1, max: 18, step: 1 },
    onChange: () => {
      for (const a of game.actors) { a.reset(); a.sheet?.rendered && a.sheet.render(); }
      ui.chat?.render?.();
    }
  });

  const DSC = foundry.applications.apps.DocumentSheetConfig;
  DSC.registerSheet(Actor, SYSTEM_ID, CrawlerSheet, { types: ["crawler"], makeDefault: true, label: "DCC.Sheet.Crawler" });
  DSC.registerSheet(Actor, SYSTEM_ID, MobSheet, { types: ["mob"], makeDefault: true, label: "DCC.Sheet.Mob" });
  DSC.registerSheet(Item, SYSTEM_ID, DCCItemSheet, { makeDefault: true, label: "DCC.Sheet.Item" });

  foundry.applications.handlebars.loadTemplates([
    `systems/${SYSTEM_ID}/templates/actor/parts/item-row.hbs`,
    `systems/${SYSTEM_ID}/templates/actor/parts/item-list.hbs`,
    `systems/${SYSTEM_ID}/templates/actor/parts/stats.hbs`,
    `systems/${SYSTEM_ID}/templates/actor/parts/healthbar.hbs`
  ]);

  registerChatListeners();
});

/** Default icons per type for newly created documents. */
Hooks.on("preCreateItem", (item, data) => {
  if (data.img) return;
  const icons = {
    skill: "icons/svg/upgrade.svg", spell: "icons/svg/fire.svg", attack: "icons/svg/sword.svg",
    class: "icons/svg/book.svg", race: "icons/svg/mystery-man.svg", gear: "icons/svg/item-bag.svg",
    achievement: "icons/svg/trophy.svg", feature: "icons/svg/aura.svg"
  };
  if (icons[item.type]) item.updateSource({ img: icons[item.type] });
});

Hooks.on("preCreateActor", (actor, data) => {
  if (actor.type === "crawler") actor.updateSource({ "prototypeToken.actorLink": true, "prototypeToken.disposition": 1 });
});

/** Dragging an owned item onto the hotbar creates a "use" macro. */
Hooks.on("hotbarDrop", (bar, data, slot) => {
  if (data.type !== "Item" || !data.uuid) return;
  createItemMacro(data, slot);
  return false;
});

async function createItemMacro(data, slot) {
  const item = await fromUuid(data.uuid);
  if (!item?.actor) return ui.notifications.warn("Only items owned by an actor can be added to the hotbar.");
  const command = `game.dcc.useItemMacro("${item.name.replace(/"/g, '\\"')}");`;
  let macro = game.macros.find(m => m.name === item.name && m.command === command);
  macro ??= await Macro.create({ name: item.name, type: "script", img: item.img, command, flags: { [SYSTEM_ID]: { itemMacro: true } } });
  game.user.assignHotbarMacro(macro, slot);
}

function useItemMacro(name) {
  const speaker = ChatMessage.getSpeaker();
  const actor = game.actors.tokens[speaker.token] ?? game.actors.get(speaker.actor) ?? game.user.character;
  const item = actor?.items.find(i => i.name === name);
  if (!item) return ui.notifications.warn(`No item named ${name} on the selected actor.`);
  return item.use({ prompt: true });
}
