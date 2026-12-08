import { DCC, SYSTEM_ID } from "../config.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2, ItemSheetV2 } = foundry.applications.sheets;
const TextEditor = () => foundry.applications.ux.TextEditor.implementation;
const T = `systems/${SYSTEM_ID}/templates`;

/** Shared item-list actions for both actor sheets. */
const itemActions = {
  useItem(event, target) { this._item(target)?.use({ prompt: !event.shiftKey }); },
  editItem(event, target) { this._item(target)?.sheet.render(true); },
  async deleteItem(event, target) {
    const item = this._item(target); if (!item) return;
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: `Delete ${item.name}?` }, content: `<p>Delete <b>${item.name}</b>?</p>` });
    if (ok) item.delete();
  },
  async createItem(event, target) {
    const type = target.dataset.type;
    const extra = target.dataset.category ? { "system.category": target.dataset.category } : {};
    const [item] = await this.document.createEmbeddedDocuments("Item", [{ name: `New ${type}`, type, ...foundry.utils.expandObject(extra) }]);
    item?.sheet.render(true);
  },
  toChat(event, target) { this._item(target)?.toChat(); },
  rollStat(event, target) { this.document.rollStat(target.dataset.stat, { prompt: !event.shiftKey }); },
  rollEvade(event) { this.document.rollEvade({ prompt: !event.shiftKey }); },
  shortRest() { this.document.rest("short"); },
  longRest() { this.document.rest("long"); },
  toggleEquip(event, target) { const i = this._item(target); i?.update({ "system.equipped": !i.system.equipped }); }
};

class DCCActorSheetBase extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["dcc-carl", "sheet", "actor"],
    position: { width: 720, height: 780 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: itemActions
  };

  tabGroups = { primary: "main" };

  _item(target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    return this.document.items.get(id);
  }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const actor = this.document;
    const enrich = (html) => TextEditor().enrichHTML(html ?? "", { relativeTo: actor, secrets: actor.isOwner });
    const byType = (t) => actor.items.filter(i => i.type === t).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name));
    const skills = byType("skill");
    Object.assign(ctx, {
      actor, system: actor.system, config: DCC,
      systemFields: actor.system.schema.fields,
      editable: this.isEditable,
      tab: this.tabGroups.primary,
      attackSkills: skills.filter(s => s.system.isAttack),
      utilitySkills: skills.filter(s => !s.system.isAttack),
      spells: byType("spell"),
      attacks: byType("attack"),
      gear: byType("gear"),
      classes: byType("class"),
      races: byType("race"),
      achievements: byType("achievement"),
      features: byType("feature"),
      enrichedBiography: await enrich(actor.system.details.biography),
      enrichedNotes: await enrich(actor.system.details.notes),
      sizeLabel: DCC.sizes[actor.system.size] ?? actor.system.size,
      healthSlots: Array.from({ length: actor.system.health.max }, (_, i) => ({ filled: i < actor.system.health.value }))
    });
    return ctx;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const html = this.element;
    // Tabs
    html.querySelectorAll("nav.dcc-tabs [data-tab]").forEach(a => a.addEventListener("click", ev => {
      ev.preventDefault();
      this.tabGroups.primary = a.dataset.tab;
      this.render();
    }));
    // Inline item field edits (rank, quantity).
    html.querySelectorAll("input[data-item-field]").forEach(inp => inp.addEventListener("change", ev => {
      ev.stopPropagation();
      const item = this._item(inp);
      const v = inp.type === "number" ? Number(inp.value) : inp.value;
      item?.update({ [inp.dataset.itemField]: v });
    }));
    // Health bar slot clicks.
    html.querySelectorAll(".hb-slot").forEach((s, idx) => s.addEventListener("click", () => {
      if (!this.isEditable) return;
      const cur = this.document.system.health.value;
      this.document.update({ "system.health.value": cur === idx + 1 ? idx : idx + 1 });
    }));
    // Item drag to hotbar.
    html.querySelectorAll("[data-item-id][draggable]").forEach(li => li.addEventListener("dragstart", ev => {
      const item = this._item(li);
      if (item) ev.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData()));
    }));
  }
}

export class CrawlerSheet extends DCCActorSheetBase {
  static DEFAULT_OPTIONS = { classes: ["crawler"] };
  static PARTS = { sheet: { template: `${T}/actor/crawler-sheet.hbs`, scrollable: [".dcc-body"] } };
}

export class MobSheet extends DCCActorSheetBase {
  static DEFAULT_OPTIONS = { classes: ["mob"], position: { width: 620, height: 700 } };
  static PARTS = { sheet: { template: `${T}/actor/mob-sheet.hbs`, scrollable: [".dcc-body"] } };
}

export class DCCItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["dcc-carl", "sheet", "item"],
    position: { width: 560, height: 620 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      addUpgrade() {
        const ups = foundry.utils.deepClone(this.document.system.upgrades ?? []);
        const last = ups.at(-1)?.rank ?? 0;
        ups.push({ rank: last + 5, dice: "", text: "" });
        this.document.update({ "system.upgrades": ups });
      },
      deleteUpgrade(event, target) {
        const ups = foundry.utils.deepClone(this.document.system.upgrades ?? []);
        ups.splice(Number(target.dataset.index), 1);
        this.document.update({ "system.upgrades": ups });
      },
      addBonus() {
        const b = [...(this.document.system.bonuses ?? []), ""];
        this.document.update({ "system.bonuses": b });
      },
      deleteBonus(event, target) {
        const b = [...(this.document.system.bonuses ?? [])];
        b.splice(Number(target.dataset.index), 1);
        this.document.update({ "system.bonuses": b });
      },
      use(event) { this.document.use({ prompt: !event.shiftKey }); }
    }
  };
  static PARTS = { sheet: { template: `${T}/item/item-sheet.hbs`, scrollable: [".dcc-body"] } };

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const item = this.document;
    Object.assign(ctx, {
      item, system: item.system, config: DCC,
      systemFields: item.system.schema.fields,
      editable: this.isEditable,
      isType: Object.fromEntries(Object.keys(CONFIG.Item.dataModels).map(t => [t, item.type === t])),
      enrichedDescription: await TextEditor().enrichHTML(item.system.description ?? "", { relativeTo: item, secrets: item.isOwner }),
      statChoices: Object.fromEntries(Object.entries(DCC.stats).map(([k, v]) => [k, game.i18n.localize(v)])),
      damageStatChoices: { "": "-", none: "None", ...Object.fromEntries(Object.entries(DCC.statAbbr)) },
      hasUpgrades: ["skill", "spell"].includes(item.type),
      hasBonuses: ["class", "race"].includes(item.type),
      canUse: ["skill", "spell", "attack"].includes(item.type) && !!item.actor
    });
    return ctx;
  }

  /** Array fields edited by index need to be rebuilt as arrays on submit. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    for (const key of ["upgrades", "bonuses"]) {
      const v = data.system?.[key];
      if (v && !Array.isArray(v) && typeof v === "object") data.system[key] = Object.keys(v).sort((a, b) => a - b).map(k => v[k]);
    }
    return data;
  }
}
