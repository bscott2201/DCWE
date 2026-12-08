import { DCC, SYSTEM_ID, currentFloor } from "./config.mjs";

const { DialogV2 } = foundry.applications.api;

/** Work out the Degree of Success or Failure for a d20 result against a Difficulty. */
export function degreeOf(natural, total, difficulty) {
  if (natural === 20) return "critSuccess";
  if (natural === 1) return "critFail";
  if (difficulty === null || difficulty === undefined || Number.isNaN(difficulty)) return null;
  const margin = total - difficulty;
  if (margin >= 10) return "amazing";
  if (margin >= 0) return "success";
  if (margin >= -2) return "nearMiss";
  if (margin >= -9) return "fail";
  return "majorFail";
}

export function isSuccess(degree) {
  return ["critSuccess", "amazing", "success"].includes(degree);
}

/**
 * Ask for Advantage/Disadvantage, situational bonus and an optional Difficulty.
 * Returns null if cancelled.
 */
export async function checkDialog({ title, difficulty = null, advantage = 0, showDifficulty = true }) {
  const content = `
    <div class="dcc-roll-dialog">
      <div class="form-group"><label>${game.i18n.localize("DCC.Roll.Mode")}</label>
        <select name="advantage">
          <option value="1" ${advantage > 0 ? "selected" : ""}>${game.i18n.localize("DCC.Roll.Advantage")}</option>
          <option value="0" ${advantage === 0 ? "selected" : ""}>${game.i18n.localize("DCC.Roll.Normal")}</option>
          <option value="-1" ${advantage < 0 ? "selected" : ""}>${game.i18n.localize("DCC.Roll.Disadvantage")}</option>
        </select></div>
      <div class="form-group"><label>${game.i18n.localize("DCC.Roll.Situational")}</label>
        <input type="text" name="bonus" value="" placeholder="+2, -1d4 ..."/></div>
      ${showDifficulty ? `<div class="form-group"><label>${game.i18n.localize("DCC.Roll.Difficulty")}</label>
        <input type="number" name="difficulty" value="${difficulty ?? ""}"/></div>` : ""}
    </div>`;
  return DialogV2.wait({
    window: { title },
    content,
    buttons: [{
      action: "roll", label: game.i18n.localize("DCC.Roll.Roll"), default: true,
      callback: (event, button) => {
        const f = button.form.elements;
        const d = f.difficulty?.value;
        return {
          advantage: Number(f.advantage.value),
          bonus: f.bonus.value.trim(),
          difficulty: d === "" || d === undefined ? null : Number(d)
        };
      }
    }],
    rejectClose: false
  });
}

/**
 * Roll a d20 Check: 1d20 (+adv/dis) + parts. Posts a chat card with the degree.
 * @param {object} opts
 * @param {Actor} opts.actor
 * @param {string} opts.label            Flavor title.
 * @param {Array<[string, number|string]>} opts.parts  [label, value] pairs added to the d20.
 * @param {number} [opts.advantage]      >0 Advantage, <0 Disadvantage.
 * @param {number|null} [opts.difficulty]
 * @param {boolean} [opts.prompt]        Show the roll dialog (shift-click skips it).
 * @param {object} [opts.flags]          Extra data stored on the message for chat buttons.
 * @param {string} [opts.extraHTML]      Appended to the card (damage buttons, notes).
 */
export async function rollCheck({ actor, label, parts = [], advantage = 0, difficulty = null, prompt = true, flags = {}, extraHTML = "", targetLabel = "" }) {
  let bonus = "";
  if (prompt) {
    const res = await checkDialog({ title: label, difficulty, advantage });
    if (!res) return null;
    advantage = res.advantage; bonus = res.bonus; difficulty = res.difficulty;
  }
  const d20 = advantage > 0 ? "2d20kh" : advantage < 0 ? "2d20kl" : "1d20";
  const terms = [d20, ...parts.filter(([, v]) => v !== 0 && v !== "" && v !== null).map(([, v]) => `${v}`)];
  if (bonus) terms.push(bonus.replace(/^\+/, ""));
  const formula = terms.join(" + ").replace(/\+ -/g, "- ");
  const roll = await new Roll(formula, actor?.getRollData?.() ?? {}).evaluate();
  const natural = roll.dice[0]?.total ?? roll.terms[0]?.total;
  const degree = degreeOf(natural, roll.total, difficulty);
  const deg = degree ? DCC.degrees[degree] : null;

  const breakdown = parts.filter(([, v]) => v !== 0 && v !== "").map(([l, v]) => `${l} ${Number(v) >= 0 ? "+" : ""}${v}`).join(", ");
  const advText = advantage > 0 ? game.i18n.localize("DCC.Roll.Advantage") : advantage < 0 ? game.i18n.localize("DCC.Roll.Disadvantage") : "";
  const flavor = `
    <div class="dcc-card">
      <header class="dcc-card-title">${label}</header>
      ${targetLabel ? `<div class="dcc-card-target">${targetLabel}</div>` : ""}
      <div class="dcc-card-meta">${[advText, breakdown, bonus ? `situational ${bonus}` : ""].filter(Boolean).join(" &middot; ")}</div>
      ${difficulty !== null && difficulty !== undefined ? `<div class="dcc-card-dc">${game.i18n.localize("DCC.Roll.Difficulty")} ${difficulty}</div>` : ""}
      ${deg ? `<div class="dcc-degree ${deg.css}">${deg.label}</div>` : ""}
      ${extraHTML}
    </div>`;
  await roll.toMessage({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor,
    flags: { [SYSTEM_ID]: { ...flags, degree, difficulty } }
  });
  return { roll, degree };
}

/** Roll damage (no d20) and post a card with Apply buttons. */
export async function rollDamage({ actor, label, formula, damageType = "", critical = false, majorFailBonus = false, flags = {} }) {
  if (!formula) return null;
  let f = formula;
  if (critical) f = `(${f}) * 2`;
  if (majorFailBonus) f = `${f} + @floor`;
  const roll = await new Roll(f, { floor: currentFloor(), ...(actor?.getRollData?.() ?? {}) }).evaluate();
  const typeLabel = DCC.damageTypes[damageType?.toLowerCase?.()] ?? damageType ?? "";
  const flavor = `
    <div class="dcc-card">
      <header class="dcc-card-title">${label} &mdash; ${game.i18n.localize("DCC.Damage")}</header>
      <div class="dcc-card-meta">${typeLabel}${critical ? " &middot; x2 (Critical)" : ""}${majorFailBonus ? " &middot; +Floor (Major Fail)" : ""}</div>
      <div class="dcc-card-buttons">
        <button type="button" data-dcc-action="apply-damage" data-mult="1">${game.i18n.localize("DCC.ApplyFull")}</button>
        <button type="button" data-dcc-action="apply-damage" data-mult="0.5">${game.i18n.localize("DCC.ApplyHalf")}</button>
        <button type="button" data-dcc-action="apply-damage" data-mult="0.25">${game.i18n.localize("DCC.ApplyQuarter")}</button>
        <button type="button" data-dcc-action="apply-heal">${game.i18n.localize("DCC.ApplyHealSlots")}</button>
      </div>
    </div>`;
  await roll.toMessage({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor,
    flags: { [SYSTEM_ID]: { ...flags, damage: roll.total, damageType: damageType?.toLowerCase?.() ?? "" } }
  });
  return roll;
}
