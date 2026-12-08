import { DCC, SYSTEM_ID, currentFloor } from "./config.mjs";
import { rollCheck, rollDamage, isSuccess } from "./dice.mjs";

/** Find the single targeted token's actor (if any) and its Evade score. */
function targetInfo() {
  const targets = [...(game.user.targets ?? [])];
  if (targets.length !== 1) return null;
  const actor = targets[0].actor;
  if (!actor) return null;
  return { actor, name: targets[0].name, evade: actor.system.evade?.value ?? null };
}

export class DCCActor extends Actor {
  getRollData() {
    const data = { ...super.getRollData() };
    for (const [k, s] of Object.entries(this.system.stats ?? {})) {
      data[k] = s.mod;
      data[`${k}Score`] = s.total;
    }
    data.floor = currentFloor();
    data.F = data.floor;
    data.level = this.system.level;
    return data;
  }

  /** Plain Stat Check: d20 + Stat Mod. */
  async rollStat(stat, { prompt = true } = {}) {
    const s = this.system.stats[stat];
    return rollCheck({
      actor: this, prompt,
      label: `${game.i18n.localize(DCC.stats[stat])} ${game.i18n.localize("DCC.Check")}`,
      parts: [[s.label, s.mod]]
    });
  }

  /** Evade Check against a Mob attack: d20 + Dex Mod (+ Evade check bonus). */
  async rollEvade({ difficulty = null, prompt = true, attackLabel = "" } = {}) {
    const dex = this.system.stats.dex;
    const parts = [[dex.label, dex.mod]];
    if (this.system.evade?.checkBonus) parts.push(["bonus", this.system.evade.checkBonus]);
    const dodge = this.items.find(i => i.type === "skill" && i.name.toLowerCase() === "dodge");
    if (dodge?.system.rank) parts.push([`Dodge`, dodge.system.rank]);
    return rollCheck({
      actor: this, prompt, difficulty,
      label: `${game.i18n.localize("DCC.EvadeCheck")}${attackLabel ? `: ${attackLabel}` : ""}`,
      parts
    });
  }

  /**
   * Apply damage: DR -> elemental resistance (halve) -> vulnerability (double) -> immunity (zero),
   * then mark Health Bar slots (each worth Con Mod); leftover smaller than one slot is lost.
   */
  async applyDamage(amount, { type = "", multiplier = 1, ignoreDR = false } = {}) {
    const sys = this.system;
    let dmg = Math.floor(Number(amount) * multiplier);
    const steps = [`${dmg}`];
    if (!ignoreDR && sys.dr) { dmg = Math.max(0, dmg - sys.dr); steps.push(`DR ${sys.dr} -> ${dmg}`); }
    const t = type?.toLowerCase();
    const res = sys.resistances ?? {};
    if (t && res.resist?.includes(t)) { dmg = Math.floor(dmg / 2); steps.push(`resist -> ${dmg}`); }
    if (t && res.vulnerable?.includes(t)) { dmg *= 2; steps.push(`vulnerable -> ${dmg}`); }
    if (t && res.immune?.includes(t)) { dmg = 0; steps.push(`immune -> 0`); }
    const slotValue = sys.health.slotValue || 1;
    const slots = Math.floor(dmg / slotValue);
    const before = sys.health.value;
    const after = Math.max(0, before - slots);
    const update = { "system.health.value": after };
    if (this.type === "crawler" && after === 0 && before > 0) {
      update["system.dying.active"] = true;
      update["system.dying.rounds"] = Math.max(1, sys.stats.con.mod);
    }
    await this.update(update);
    const zero = after === 0 ? (this.type === "crawler" ? ` <b>${game.i18n.localize("DCC.Dying")}</b> (${Math.max(1, sys.stats.con.mod)} rounds)` : ` <b>${game.i18n.localize("DCC.Dead")}</b>`) : "";
    ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this }),
      whisper: game.users.filter(u => u.isGM).map(u => u.id),
      content: `<div class="dcc-card"><b>${this.name}</b> ${game.i18n.localize("DCC.Takes")} ${dmg} (${steps.join(", ")}) = <b>${slots}</b> HB slot(s) at ${slotValue}/slot. HB ${before} → ${after}/${sys.health.max}.${zero}</div>`
    });
    return slots;
  }

  /** Heal a number of Health Bar slots. */
  async healSlots(slots) {
    const sys = this.system;
    const after = Math.min(sys.health.max, sys.health.value + Math.max(0, Math.floor(slots)));
    const update = { "system.health.value": after };
    if (this.type === "crawler" && after > 0) update["system.dying.active"] = false;
    return this.update(update);
  }

  /** Short Rest: heal 5 slots, regain half total Mana. Long Rest: full HB and Mana. */
  async rest(kind = "short") {
    if (this.type !== "crawler") return;
    const sys = this.system;
    const update = kind === "long"
      ? { "system.health.value": sys.health.max, "system.mana.value": sys.mana.max, "system.dying.active": false }
      : { "system.health.value": Math.min(sys.health.max, sys.health.value + 5), "system.mana.value": Math.min(sys.mana.max, sys.mana.value + Math.floor(sys.mana.max / 2)) };
    await this.update(update);
    ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: this }), content: `<div class="dcc-card">${this.name} takes a ${kind === "long" ? "Long" : "Short"} Rest.</div>` });
  }
}

export class DCCItem extends Item {
  getRollData() {
    const data = this.actor ? this.actor.getRollData() : { floor: currentFloor() };
    data.rank = this.system.rank ?? 0;
    return data;
  }

  /** Main "use" entry point from sheets and hotbar macros. */
  async use({ prompt = true } = {}) {
    switch (this.type) {
      case "skill": return this.#useSkill(prompt);
      case "spell": return this.#useSpell(prompt);
      case "attack": return this.#useMobAttack();
      default: return this.toChat();
    }
  }

  async toChat() {
    const TextEditor = foundry.applications.ux.TextEditor.implementation;
    const desc = await TextEditor.enrichHTML(this.system.description ?? "", { relativeTo: this });
    return ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content: `<div class="dcc-card"><header class="dcc-card-title">${this.name}</header>${desc}</div>`
    });
  }

  #damageButton(formula, type) {
    if (!formula) return "";
    return `<div class="dcc-card-buttons"><button type="button" data-dcc-action="roll-damage">${game.i18n.localize("DCC.RollDamage")} (${formula}${type ? ` ${type}` : ""})</button></div>`;
  }

  async #useSkill(prompt) {
    const actor = this.actor; if (!actor) return this.toChat();
    const sys = this.system;
    const stat = actor.system.stats[sys.stat] ?? actor.system.stats.dex;
    const untrained = !sys.rank;
    const parts = [[stat.label, stat.mod], ["Rank", sys.rank]];
    let difficulty = null; let targetLabel = "";
    const tgt = sys.isAttack ? targetInfo() : null;
    if (tgt?.evade !== null && tgt) { difficulty = tgt.evade; targetLabel = `vs ${tgt.name} (Evade ${tgt.evade})`; }
    const dmgStat = sys.damageStat || (sys.isAttack ? sys.stat : "");
    const formula = sys.isAttack && sys.currentDamage ? `${sys.currentDamage}${dmgStat && dmgStat !== "none" ? ` + @${dmgStat}` : ""}` : "";
    const result = await rollCheck({
      actor, prompt, difficulty, targetLabel,
      label: `${this.name}${untrained ? " (untrained)" : ""}`,
      parts, advantage: untrained ? -1 : 0,
      flags: { itemUuid: this.uuid, formula, damageType: sys.damageType },
      extraHTML: this.#damageButton(formula, sys.damageType)
    });
    return result;
  }

  async #useSpell(prompt) {
    const actor = this.actor; if (!actor) return this.toChat();
    const sys = this.system;
    if (!sys.rank) { ui.notifications.warn(game.i18n.localize("DCC.Warn.SpellUntrained")); }
    if (actor.type === "crawler" && sys.manaCost) {
      if (actor.system.mana.value < sys.manaCost) {
        ui.notifications.warn(game.i18n.format("DCC.Warn.NoMana", { name: actor.name, cost: sys.manaCost }));
        return null;
      }
      await actor.update({ "system.mana.value": actor.system.mana.value - sys.manaCost });
    }
    const stat = actor.system.stats[sys.stat] ?? actor.system.stats.int;
    const formula = sys.currentDamage ? `${sys.currentDamage} + @${sys.stat}` : "";
    if (!sys.isAttack) {
      await this.toChat();
      if (formula) await rollDamage({ actor, label: this.name, formula, damageType: sys.damageType });
      return null;
    }
    let difficulty = null; let targetLabel = "";
    const tgt = targetInfo();
    if (tgt?.evade !== null && tgt) { difficulty = tgt.evade; targetLabel = `vs ${tgt.name} (Evade ${tgt.evade})`; }
    return rollCheck({
      actor, prompt, difficulty, targetLabel,
      label: `${this.name}${sys.manaCost ? ` (${sys.manaCost} Mana)` : ""}`,
      parts: [[stat.label, stat.mod], ["Rank", sys.rank]],
      flags: { itemUuid: this.uuid, formula, damageType: sys.damageType },
      extraHTML: this.#damageButton(formula, sys.damageType)
    });
  }

  /** Mobs don't roll to hit; post the Evade Difficulty for the targeted crawlers plus damage. */
  async #useMobAttack() {
    const sys = this.system;
    const targets = [...(game.user.targets ?? [])].map(t => t.name).join(", ");
    const content = `
      <div class="dcc-card">
        <header class="dcc-card-title">${this.actor?.name ?? ""}: ${this.name}</header>
        <div class="dcc-card-dc">${game.i18n.localize("DCC.EvadeDifficulty")} <b>${sys.toHit.value}</b> (${sys.toHit.label})</div>
        <div class="dcc-card-meta">${[sys.damage, sys.damageType, sys.range, sys.area].filter(Boolean).join(" &middot; ")}</div>
        ${targets ? `<div class="dcc-card-target">Targets: ${targets}</div>` : ""}
        ${sys.effect ? `<div class="dcc-card-effect">${sys.effect}</div>` : ""}
        <div class="dcc-card-buttons">
          <button type="button" data-dcc-action="roll-evade">${game.i18n.localize("DCC.RollEvade")}</button>
          ${sys.damage ? `<button type="button" data-dcc-action="roll-damage">${game.i18n.localize("DCC.RollDamage")}</button>
          <button type="button" data-dcc-action="roll-damage" data-major="1">${game.i18n.localize("DCC.DamageMajorFail")}</button>
          <button type="button" data-dcc-action="roll-damage" data-crit="1">${game.i18n.localize("DCC.DamageCritFail")}</button>` : ""}
        </div>
      </div>`;
    return ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      content,
      flags: { [SYSTEM_ID]: { itemUuid: this.uuid, formula: sys.damage, damageType: sys.damageType, difficulty: sys.toHit.value, attackLabel: this.name } }
    });
  }
}

/** Wire up chat card buttons. */
export function registerChatListeners() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    html.querySelectorAll("[data-dcc-action]").forEach(btn => {
      btn.addEventListener("click", ev => onChatButton(ev, message));
    });
  });
}

function selectedActors() {
  const tokens = canvas?.tokens?.controlled ?? [];
  if (tokens.length) return tokens.map(t => t.actor).filter(Boolean);
  return game.user.character ? [game.user.character] : [];
}

async function onChatButton(event, message) {
  event.preventDefault();
  const btn = event.currentTarget;
  const action = btn.dataset.dccAction;
  const flags = message.flags?.[SYSTEM_ID] ?? {};
  const speakerActor = ChatMessage.getSpeakerActor(message.speaker);
  switch (action) {
    case "roll-damage": {
      const formula = flags.formula; if (!formula) return;
      const critical = btn.dataset.crit === "1" || flags.degree === "critSuccess";
      const label = flags.attackLabel ?? (await fromUuid(flags.itemUuid))?.name ?? "Attack";
      return rollDamage({ actor: speakerActor, label, formula, damageType: flags.damageType, critical, majorFailBonus: btn.dataset.major === "1" });
    }
    case "roll-evade": {
      const actors = selectedActors().filter(a => a.type === "crawler");
      if (!actors.length) return ui.notifications.warn(game.i18n.localize("DCC.Warn.SelectCrawler"));
      for (const a of actors) await a.rollEvade({ difficulty: flags.difficulty, attackLabel: flags.attackLabel, prompt: !event.shiftKey });
      return;
    }
    case "apply-damage": {
      const mult = Number(btn.dataset.mult) || 1;
      const actors = selectedActors();
      if (!actors.length) return ui.notifications.warn(game.i18n.localize("DCC.Warn.SelectToken"));
      for (const a of actors) await a.applyDamage(flags.damage, { type: flags.damageType, multiplier: mult });
      return;
    }
    case "apply-heal": {
      const actors = selectedActors();
      for (const a of actors) await a.healSlots(message.rolls?.[0]?.total ?? 0);
      return;
    }
  }
}

export { isSuccess };
