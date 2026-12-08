export const SYSTEM_ID = "dcc-carl";

export const DCC = {};

DCC.stats = {
  str: "DCC.Stat.str",
  int: "DCC.Stat.int",
  con: "DCC.Stat.con",
  dex: "DCC.Stat.dex",
  cha: "DCC.Stat.cha"
};

DCC.statAbbr = { str: "Str", int: "Int", con: "Con", dex: "Dex", cha: "Cha" };

/** Table 2: Stat Mods (score band -> modifier). */
DCC.statModBands = [
  [300, 10], [200, 9], [150, 8], [100, 7], [50, 6], [20, 5], [10, 4], [6, 3], [3, 2], [1, 1]
];

DCC.damageTypes = {
  acid: "Acid", bludgeoning: "Bludgeoning", electric: "Electric", fire: "Fire", force: "Force",
  holy: "Holy", ice: "Ice", necrotic: "Necrotic", piercing: "Piercing", poison: "Poison",
  psychic: "Psychic", slashing: "Slashing", sonic: "Sonic"
};

DCC.sizes = {
  1: "Tiny", 2: "Small", 3: "Petite", 4: "Medium", 5: "Large", 6: "Huge", 7: "Colossal", 8: "Gargantuan"
};

DCC.skillCategories = { attack: "Attack", utility: "Utility", passive: "Passive" };

DCC.attackTypes = { melee: "Melee", ranged: "Ranged", spell: "Spell", none: "None" };

DCC.mobCategories = { mob: "Mob", boss: "Boss", npc: "NPC", pet: "Pet", crawler: "Crawler (GMC)" };

DCC.gearSlots = {
  none: "Inventory", head: "Head", torso: "Torso", arms: "Arms", hands: "Hands/Holding",
  legs: "Legs", feet: "Feet", neck: "Neck", ring: "Ring", other: "Other"
};

DCC.lootTiers = { none: "-", bronze: "Bronze", silver: "Silver", gold: "Gold", platinum: "Platinum", legendary: "Legendary", celestial: "Celestial" };

/** Degrees of Success & Failure. */
DCC.degrees = {
  critSuccess: { label: "Critical Hit", css: "crit-success" },
  amazing: { label: "Amazing Success", css: "amazing" },
  success: { label: "Success", css: "success" },
  nearMiss: { label: "Near Miss", css: "near-miss" },
  fail: { label: "Fail", css: "fail" },
  majorFail: { label: "Major Fail", css: "major-fail" },
  critFail: { label: "Critical Fail", css: "crit-fail" }
};

/** Convert a Stat score into its Stat Mod. */
export function statMod(score) {
  const s = Number(score) || 0;
  if (s <= 0) return 0;
  for (const [min, mod] of DCC.statModBands) if (s >= min) return mod;
  return 0;
}

/** The current Floor Number (the "F" in +F values). */
export function currentFloor() {
  try { return Number(game.settings.get(SYSTEM_ID, "floor")) || 1; } catch { return 1; }
}
