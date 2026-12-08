import { DCC, currentFloor } from "../config.mjs";

const { fields } = foundry.data;
const { NumberField, StringField, SchemaField, HTMLField, BooleanField, ArrayField } = fields;

const int = (initial = 0, opts = {}) => new NumberField({ required: true, nullable: false, integer: true, initial, ...opts });
const str = (initial = "") => new StringField({ initial, blank: true });

/** Fields every item carries. */
const base = () => ({
  description: new HTMLField({ initial: "" }),
  source: str()
});

/** A rank-gated upgrade: at `rank`, add `dice` to the base damage (e.g. "1d8") and note the text. */
const upgrades = () => new ArrayField(new SchemaField({
  rank: int(5, { min: 0 }),
  dice: str(),
  text: str()
}));

/** Sum the damage dice unlocked at the given rank, e.g. "1d8" + ["1d8","1d8"] -> "3d8". */
export function damageAtRank(baseDice, ups, rank) {
  const parts = [];
  if (baseDice) parts.push(baseDice);
  for (const u of ups ?? []) if (u.dice && rank >= u.rank) parts.push(u.dice);
  // Combine like dice (NdX + MdX -> (N+M)dX), keep anything else verbatim.
  const counts = new Map(); const other = [];
  for (const p of parts) {
    for (const term of p.split("+").map(t => t.trim()).filter(Boolean)) {
      const m = term.match(/^(\d*)d(\d+)$/i);
      if (m) counts.set(m[2], (counts.get(m[2]) ?? 0) + (Number(m[1]) || 1));
      else other.push(term);
    }
  }
  const dice = [...counts.entries()].sort((a, b) => Number(b[0]) - Number(a[0])).map(([d, n]) => `${n}d${d}`);
  return [...dice, ...other].join(" + ");
}

export class SkillData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      category: new StringField({ initial: "utility", choices: Object.keys(DCC.skillCategories) }),
      stat: new StringField({ initial: "dex", choices: Object.keys(DCC.stats) }),
      rank: int(1, { min: 0, max: 20 }),
      attackType: new StringField({ initial: "none", choices: Object.keys(DCC.attackTypes) }),
      damage: str(),
      damageStat: new StringField({ initial: "", blank: true }),
      damageType: str(),
      range: str(),
      limitations: str(),
      group: str(),
      upgrades: upgrades()
    };
  }
  prepareDerivedData() {
    this.isAttack = this.category === "attack" || (this.attackType && this.attackType !== "none");
    this.currentDamage = damageAtRank(this.damage, this.upgrades, this.rank);
  }
}

export class SpellData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      spellType: str("Attack"),
      stat: new StringField({ initial: "int", choices: Object.keys(DCC.stats) }),
      rank: int(1, { min: 0, max: 20 }),
      manaCost: int(0, { min: 0 }),
      range: str(),
      duration: str(),
      cooldown: str(),
      limitations: str(),
      isAttack: new BooleanField({ initial: true }),
      damage: str(),
      damageType: str(),
      area: str(),
      upgrades: upgrades()
    };
  }
  prepareDerivedData() {
    this.currentDamage = damageAtRank(this.damage, this.upgrades, this.rank);
  }
}

/** A Mob/Boss attack line from a stat block: "Bite: 15+F to hit, 2d6+2 Piercing, 5ft range". */
export class AttackData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      toHit: new SchemaField({ base: int(12), plusF: new BooleanField({ initial: true }) }),
      damage: str(),
      damageType: str(),
      range: str(),
      area: str(),
      effect: str()
    };
  }
  prepareDerivedData() {
    const floor = currentFloor();
    this.toHit.value = this.toHit.base + (this.toHit.plusF ? floor : 0);
    this.toHit.label = `${this.toHit.base}${this.toHit.plusF ? "+F" : ""}`;
  }
}

export class ClassData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), classType: str(), bonuses: new ArrayField(new StringField()) };
  }
}

export class RaceData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), size: str(), bonuses: new ArrayField(new StringField()) };
  }
}

export class GearData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      slot: new StringField({ initial: "none", choices: Object.keys(DCC.gearSlots) }),
      equipped: new BooleanField({ initial: false }),
      quantity: int(1, { min: 0 }),
      dr: int(0),
      tier: new StringField({ initial: "none", choices: Object.keys(DCC.lootTiers) }),
      value: int(0, { min: 0 })
    };
  }
}

export class AchievementData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), reward: str(), lootBox: new StringField({ initial: "none", choices: Object.keys(DCC.lootTiers) }) };
  }
}

export class FeatureData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), featureType: str("benefit") };
  }
}
