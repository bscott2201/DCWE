import { DCC, statMod, currentFloor } from "../config.mjs";

const { fields } = foundry.data;
const { NumberField, StringField, SchemaField, HTMLField, BooleanField, ArrayField } = fields;

const int = (initial = 0, opts = {}) => new NumberField({ required: true, nullable: false, integer: true, initial, ...opts });

function statsSchema(defaultScore) {
  const stat = () => new SchemaField({
    value: int(defaultScore, { min: 0 }),
    bonus: int(0),
    /** Optional printed Stat Mod (stat blocks list it); null = compute from the score. */
    modOverride: new NumberField({ required: false, nullable: true, integer: true, initial: null })
  });
  return new SchemaField({ str: stat(), int: stat(), con: stat(), dex: stat(), cha: stat() });
}

function resistanceSchema() {
  return new SchemaField({
    resist: new ArrayField(new StringField()),
    vulnerable: new ArrayField(new StringField()),
    immune: new ArrayField(new StringField())
  });
}

/** Shared derived-data for both actor types. */
function prepareStats(system) {
  for (const [key, stat] of Object.entries(system.stats)) {
    stat.total = (stat.value ?? 0) + (stat.bonus ?? 0);
    stat.mod = (stat.modOverride ?? null) !== null ? stat.modOverride : statMod(stat.total);
    stat.label = DCC.statAbbr[key];
  }
  // Each Health Bar slot is worth the creature's Con Mod (minimum 1).
  system.health.slotValue = Math.max(1, system.stats.con.mod);
  system.health.pct = system.health.max ? Math.round((system.health.value / system.health.max) * 100) : 0;
}

export class CrawlerData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      stats: statsSchema(3),
      level: int(1, { min: 0 }),
      health: new SchemaField({ value: int(10, { min: 0 }), max: int(10, { min: 1 }) }),
      mana: new SchemaField({ value: int(3, { min: 0 }), bonus: int(0) }),
      evade: new SchemaField({ bonus: int(0), checkBonus: int(0) }),
      dr: int(0),
      move: int(20),
      size: int(4, { min: 1, max: 8 }),
      resistances: resistanceSchema(),
      aiFavor: int(0, { min: 0 }),
      popularity: new SchemaField({ views: int(0, { min: 0 }), followers: int(0, { min: 0 }), favorites: int(0, { min: 0 }) }),
      gold: int(0, { min: 0 }),
      dying: new SchemaField({ active: new BooleanField({ initial: false }), rounds: int(0, { min: 0 }) }),
      details: new SchemaField({
        race: new StringField({ initial: "" }),
        class: new StringField({ initial: "" }),
        background: new StringField({ initial: "" }),
        patron: new StringField({ initial: "" }),
        biography: new HTMLField({ initial: "" }),
        notes: new HTMLField({ initial: "" })
      })
    };
  }

  prepareDerivedData() {
    prepareStats(this);
    const floor = currentFloor();
    // Mana is 1:1 with the (enhanced) Intelligence score.
    this.mana.max = Math.max(0, this.stats.int.total + this.mana.bonus);
    // Evade score (as a target): 10 + Dex Mod + Floor + bonuses.
    this.evade.value = 10 + this.stats.dex.mod + floor + this.evade.bonus;
    this.floor = floor;
  }
}

export class MobData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const plusF = (base) => new SchemaField({ base: int(base), plusF: new BooleanField({ initial: true }) });
    return {
      category: new StringField({ initial: "mob", choices: Object.keys(DCC.mobCategories) }),
      stats: statsSchema(2),
      level: int(1, { min: 0 }),
      tier: new StringField({ initial: "" }),
      size: int(4, { min: 0, max: 8 }),
      creatureType: new StringField({ initial: "" }),
      surprise: plusF(11),
      evade: plusF(12),
      move: new StringField({ initial: "20+S" }),
      dr: int(0),
      health: new SchemaField({ value: int(3, { min: 0 }), max: int(3, { min: 1 }) }),
      mana: new SchemaField({ value: int(0, { min: 0 }), max: int(0, { min: 0 }) }),
      resistances: resistanceSchema(),
      keySkills: new StringField({ initial: "" }),
      keyItems: new StringField({ initial: "" }),
      source: new StringField({ initial: "" }),
      details: new SchemaField({
        biography: new HTMLField({ initial: "" }),
        notes: new HTMLField({ initial: "" })
      })
    };
  }

  prepareDerivedData() {
    prepareStats(this);
    const floor = currentFloor();
    this.floor = floor;
    this.surprise.value = this.surprise.base + (this.surprise.plusF ? floor : 0);
    this.evade.value = this.evade.base + (this.evade.plusF ? floor : 0);
    this.surprise.label = `${this.surprise.base}${this.surprise.plusF ? "+F" : ""}`;
    this.evade.label = `${this.evade.base}${this.evade.plusF ? "+F" : ""}`;
  }
}
