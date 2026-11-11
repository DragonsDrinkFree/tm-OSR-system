/// <reference path="./sdk/tavern-rules.d.ts" />
// The Whiterook rules on Tavern Moot. `prepare` is WhiterookCharacter#prepareDerivedData; the actions
// are the character sheet's roll handlers (saves, weapons, abilities, spells, learning, level up,
// XP), run on the server so their rolls and cards are trusted. Shared logic lives in ./shared/.
import {
  ABILITIES, ABILITY_ABBR, SAVES, WEAPON_QUALITIES, WEAPON_MODES, getModifier, getSystemShock, signed, normalizeSlug, REFRESH_PERIODS,
} from './shared/config.js';
import {
  homebrewOf, currencyValue, castingsOf, computeCasting, spellAvailability, heldSpellSlugs, heldBookIds, isPreparing,
  poolCost, learnChance, spellSlug, castingEntry, spellUseState, usesLabel,
} from './shared/magic.js';
import { carriedWeight } from './shared/containers.js';
import { speedsOf } from './shared/movement.js';
import { encumbranceOf } from './shared/encumbrance.js';
import { checkSpec, checkPassed } from './shared/checks.js';
import {
  ATTACK_MODES, formulaVars, resolveVars, bakeLevels, saveKey, creatureSaves, attackBonus, armorClassOf, saveNumberOf,
  reactionBand, moraleResult,
} from './shared/embeds.js';

const homebrew = () => homebrewOf(tavern.store.get('homebrew'));

/** Per-effect attributions for a bonus path (`bonuses.ac`), from the effects that apply. */
function effectSources(effects, path) {
  const rows = [];
  for (const e of effects ?? []) {
    for (const c of e.changes ?? []) {
      const key = String(c.key ?? '').replace(/^data\./, '');
      if (key === path && (c.mode === 'add' || !c.mode)) rows.push({ label: e.name, value: Number(c.value) || 0 });
    }
  }
  return rows;
}

// ---- derived values ----
tavern.documents.prepare('osr.character', (doc) => {
  const d = doc.data;
  const hb = homebrew();
  const held = doc.held ?? [];
  const out = {};

  // Abilities: effective = score + bonus (effects add to the bonus); modifier and System Shock from tables.
  out.abilities = {};
  for (const key of Object.keys(ABILITIES)) {
    const a = d.abilities?.[key] ?? {};
    const base = Number(a.value) || 0;
    const bonus = Number(a.bonus) || 0;
    const effective = base + bonus;
    out.abilities[key] = { base, bonus, effective, mod: getModifier(effective), sources: effectSources(doc.effects, `abilities.${key}.bonus`) };
  }
  out.abilities.con.systemShock = getSystemShock(out.abilities.con.effective);

  // Resource pool bonuses: effects on `bonuses.resource.<slug>`.
  out.resourceBonuses = {};
  for (const r of held.filter((i) => i.type === 'osr.resource')) {
    const slug = normalizeSlug(r.data.identifier || r.name);
    const sources = effectSources(doc.effects, `bonuses.resource.${slug}`);
    out.resourceBonuses[slug] = { value: sources.reduce((n, s) => n + s.value, 0), sources };
  }

  // Active classes drive level, saves, attack and spellcasting.
  const classes = held.filter((i) => i.type === 'osr.class' && i.data.active !== false);
  out.level = classes.reduce((m, c) => Math.max(m, Number(c.data.level) || 0), 0);
  out.classNames = classes.map((c) => `${c.name} ${Number(c.data.level) || 0}`).join(' / ');
  const rowOf = (c) => (c.data.levels ?? [])[(Number(c.data.level) || 0) - 1] ?? null;

  out.casting = {};
  for (const cls of classes) {
    for (const id of Object.keys(castingsOf(cls))) {
      const summary = computeCasting(out.abilities, cls, id, hb);
      if (summary) out.casting[id] = summary;
    }
  }

  out.saves = {};
  out.saveBonuses = {};
  for (const key of Object.keys(SAVES)) {
    const targets = classes.map((c) => rowOf(c)?.[key]).filter((v) => Number.isFinite(v));
    out.saves[key] = targets.length ? Math.min(...targets) : null;
    out.saveBonuses[key] = { always: Number(d.bonuses?.saves?.[key]?.always) || 0, optional: effectSources(doc.effects, `bonuses.saves.${key}.optional`) };
  }

  const mod = (k) => out.abilities[k].mod;
  out.magicResist = {
    value: mod('wis') + (Number(d.bonuses?.magicResist) || 0),
    sources: [{ label: 'WIS', value: mod('wis') }, ...effectSources(doc.effects, 'bonuses.magicResist')],
  };

  // Armor Class: the best readied armor overrides base 10, the best readied shield adds, then DEX and effects.
  const readied = held.filter((i) => i.type === 'osr.armor' && i.data.state === 'readied');
  const best = (t) => readied.filter((i) => i.data.armorType === t).reduce((b, i) => (!b || (i.data.ac ?? 0) > (b.data.ac ?? 0) ? i : b), null);
  const armor = best('armor');
  const shield = best('shield');
  const baseAC = armor ? Number(armor.data.ac) || 0 : 10;
  const acSources = [{ label: armor ? armor.name : 'Base', value: baseAC, base: true }];
  if (mod('dex')) acSources.push({ label: 'DEX', value: mod('dex') });
  if (shield) acSources.push({ label: shield.name, value: Number(shield.data.ac) || 0 });
  acSources.push(...effectSources(doc.effects, 'bonuses.ac'));
  out.ac = { value: baseAC + mod('dex') + (shield ? Number(shield.data.ac) || 0 : 0) + (Number(d.bonuses?.ac) || 0), sources: acSources };

  // Attack: the best class attack + general bonus (headline); STR/DEX and melee/missile pools shown, not summed.
  const bestClass = classes.map((c) => ({ name: c.name, attack: rowOf(c)?.attack })).filter((c) => Number.isFinite(c.attack))
    .reduce((b, c) => (b && b.attack >= c.attack ? b : c), null);
  const attackSources = [];
  let attackValue = Number(d.bonuses?.attack) || 0;
  if (bestClass) { attackSources.push({ label: bestClass.name, value: bestClass.attack }); attackValue += bestClass.attack; }
  attackSources.push(...effectSources(doc.effects, 'bonuses.attack'));
  attackSources.push({ label: 'STR (Melee)', value: mod('str'), conditional: true });
  attackSources.push({ label: 'DEX (Missile)', value: mod('dex'), conditional: true });
  for (const r of effectSources(doc.effects, 'bonuses.attackMelee')) attackSources.push({ label: `${r.label} (Melee)`, value: r.value, conditional: true });
  for (const r of effectSources(doc.effects, 'bonuses.attackMissile')) attackSources.push({ label: `${r.label} (Missile)`, value: r.value, conditional: true });
  out.attack = { value: attackValue, sources: attackSources };

  out.carriedWeight = Math.round(carriedWeight(doc.id, held) * 100) / 100;
  // Encumbrance slows base movement; then speeds on each movement scale, by the campaign's movement
  // rules (the tokens' modes read these).
  out.encumbrance = encumbranceOf(doc.id, held, d.movement?.base, hb);
  out.speeds = speedsOf({ ...d.movement, base: out.encumbrance.base }, hb.movementRules);

  // Treasure: its total worth (gp) and what is still owed as XP.
  let worth = 0;
  let unawardedXp = 0;
  const coins = {};
  for (const t of held.filter((i) => i.type === 'osr.treasure')) {
    const each = (Number(t.data.value) || 0) * currencyValue(hb, t.data.denomination);
    const total = each * (Number(t.data.quantity) || 0);
    worth += total;
    if (t.data.givesXp !== false && !t.data.xpAwarded) unawardedXp += total;
    if (t.data.coin) coins[t.data.denomination || 'gp'] = (coins[t.data.denomination || 'gp'] ?? 0) + (Number(t.data.quantity) || 0);
  }
  out.treasure = { worth: Math.round(worth * 100) / 100, unawardedXp: Math.floor(unawardedXp), coins };

  // What the sheet can't see as children: documents nested in containers.
  const direct = new Set(held.filter((i) => i.parentId === doc.id).map((i) => i.id));
  out.nested = held.filter((i) => !direct.has(i.id)).map((i) => ({ id: i.id, type: i.type, name: i.name, parentId: i.parentId, data: i.data }));
  return out;
});

// ---- helpers for actions ----
const die = () => homebrew().baseAttackDie;
const charOf = (ctx) => {
  if (!ctx.doc || ctx.doc.type !== 'osr.character') throw new Error('Run this from a character sheet.');
  const actor = ctx.doc.derived ? ctx.doc : tavern.documents.get(ctx.doc.id);
  if (!actor?.derived?.abilities) throw new Error('This character has no worked-out values yet (its derived data is missing).');
  return actor;
};
const heldDoc = (id) => {
  const it = id ? tavern.documents.get(id) : null;
  if (!it) throw new Error('That item is gone.');
  return it;
};
/** Post a card, roll on it, then mark it with a success/failure badge. */
function rolledCard(card, rolls, judge) {
  const { messageId } = tavern.chat.card(card);
  const results = rolls.map((r) => tavern.rolls.onCard(messageId, r));
  if (judge) {
    const verdict = judge(results);
    if (verdict) tavern.chat.updateCard(messageId, verdict);
  }
  return { messageId, totals: results.map((r) => r.total) };
}
const footerRows = (parts) => (parts.length ? [{ label: '', value: parts.join(' · ') }] : []);
/** Every document an actor holds (any depth), by walking parents. */
function heldIds(actorId) {
  const parents = new Map(tavern.documents.list({}).map((d) => [d.id, d.parentId]));
  return (id) => { for (let p = parents.get(id); p; p = parents.get(p)) if (p === actorId) return true; return false; };
}

// ---- saving throws ----
tavern.actions.register('save', (ctx) => {
  const actor = charOf(ctx);
  const key = String(ctx.args.key);
  const target = actor.derived?.saves?.[key];
  if (target == null) return { error: 'No class provides this save.' };
  const bonus = actor.derived.saveBonuses?.[key] ?? { always: 0, optional: [] };
  const chosen = (ctx.args.optional ?? []).map((i) => bonus.optional[Number(i)]).filter(Boolean);
  const modifier = Number(ctx.args.modifier) || 0;
  const vsMagic = ctx.args.mode === 'magic';
  const mr = actor.derived.magicResist?.value ?? 0;
  const total = modifier + bonus.always + chosen.reduce((n, o) => n + o.value, 0) + (vsMagic ? mr : 0);
  const footer = [];
  if (bonus.always) footer.push(`Always ${signed(bonus.always)}`);
  for (const o of chosen) footer.push(`${o.label} ${signed(o.value)}`);
  if (vsMagic) footer.push(`vs Magic ${signed(mr)}`);
  if (modifier) footer.push(`Modifier ${signed(modifier)}`);
  const label = SAVES[key] ?? key;
  return rolledCard(
    { title: `${label} Save`, subtitle: `${actor.name} · Target ${target}`, rows: footerRows(footer) },
    [{ formula: total ? `${die()} + ${total}` : die(), label: `${label} save` }],
    ([r]) => {
      const ok = r.total >= target;
      return { tone: ok ? 'success' : 'danger', rows: [{ label: 'Result', value: ok ? 'Success' : 'Failure', tone: ok ? 'success' : 'danger' }, ...footerRows(footer)] };
    },
  );
});

// ---- ability checks (Home Brew ▸ General ▸ Ability checks: B/X d20 roll-under, or Dolmenwood d6) ----
const ABILITY_KEYS = Object.keys(ABILITIES);
const abilityKey = (v) => {
  const t = String(v ?? '').trim().toLowerCase();
  return ABILITY_KEYS.find((k) => k === t || k === t.slice(0, 3) || String(ABILITIES[k]).toLowerCase() === t) ?? null;
};
const checkName = (key) => `${ABILITIES[key] ?? key} check`;
/** The verdict rows for a check. */
function checkVerdict(spec, total) {
  const ok = checkPassed(spec, total);
  return { ok, tone: ok ? 'success' : 'danger', rows: [{ label: `Needs ${spec.need}`, value: ok ? 'Success' : 'Failure', tone: ok ? 'success' : 'danger' }] };
}
function rollCheck(actor, key, modifier, title) {
  const a = actor.derived?.abilities?.[key];
  if (!a) return { error: `${actor.name} has no ${ABILITIES[key] ?? key} score.` };
  const spec = checkSpec(homebrew().checkRules, { score: a.effective, mod: a.mod }, modifier);
  const parts = [spec.rules === 'dolmenwood' ? `${ABILITY_ABBR[key]} ${signed(a.mod)}` : `${ABILITY_ABBR[key]} ${a.effective}`, modifier ? `Modifier ${signed(modifier)}` : ''].filter(Boolean);
  return rolledCard({ title, subtitle: `${actor.name} · ${parts.join(' · ')}` }, [{ formula: spec.formula, label: checkName(key) }],
    ([r]) => { const v = checkVerdict(spec, r.total); return { tone: v.tone, rows: v.rows }; });
}

tavern.actions.register('ability-check', (ctx) => {
  const actor = charOf(ctx);
  const key = abilityKey(ctx.args.ability);
  if (!key) return { error: `Not an ability: "${ctx.args.ability}".` };
  return rollCheck(actor, key, Math.trunc(Number(ctx.args.modifier) || 0), checkName(key));
});

// ---- tokens: a placed creature or vehicle that isn't unique rolls its own hit points from its Hit Dice ----
tavern.hooks.before('token.create', (p) => {
  if (p.unique || !['osr.creature', 'osr.vehicle'].includes(p.doc?.type)) return undefined;
  const formula = String(p.data?.hpDice ?? '').trim();
  if (!formula) return undefined;
  let hp;
  try { hp = Math.max(1, Math.trunc(tavern.rolls.evaluate(formula).total)); } catch { return undefined; }
  return { ...p, data: { ...p.data, hp: { ...(p.data.hp ?? {}), value: hp, max: hp } } };
});

// ---- weapons ----
tavern.actions.register('weapon', (ctx) => {
  const actor = charOf(ctx);
  const weapon = heldDoc(ctx.args.itemId);
  const w = weapon.data;
  if (weapon.type !== 'osr.weapon') return { error: 'Not a weapon.' };
  const modes = WEAPON_MODES.filter((m) => w.qualities?.[m]);
  if (!modes.length) return { error: `${weapon.name} has no attack mode (Melee, Thrown or Missile).` };
  if ((Number(w.quantity) || 0) <= 0) return { error: `No ${weapon.name} left.` };
  const quick = !!ctx.args.quick;
  const mode = modes.includes(ctx.args.mode) ? ctx.args.mode : modes.includes(w.selectedMode) ? w.selectedMode : modes[0];
  const modifier = quick ? 0 : Number(ctx.args.modifier) || 0;
  const weaponSlug = normalizeSlug(w.missile?.weaponId || weapon.name);

  let ammo = null;
  let ammoRow = null;
  if (mode === 'missile') {
    const ammoId = quick ? w.selectedAmmo : ctx.args.ammoId || w.selectedAmmo;
    if (!ammoId) return { error: `Choose ammunition for ${weapon.name}.` };
    ammo = heldDoc(ammoId);
    ammoRow = (ammo.data.weaponDamages ?? []).find((r) => normalizeSlug(r.weaponId) === weaponSlug);
    if (ammo.type !== 'osr.ammunition' || !ammoRow) return { error: `${ammo.name} doesn't fit ${weapon.name}.` };
    if ((Number(ammo.data.quantity) || 0) <= 0) return { error: `No ${ammo.name} left.` };
  }

  const ab = actor.derived.abilities;
  const isMelee = mode === 'melee';
  const abilityKey = isMelee ? 'str' : 'dex';
  const abilityMod = ab[abilityKey].mod;
  const ammoAttack = Number(ammo?.data.attackBonus) || 0;
  const footer = [];
  let attack = abilityMod + (Number(w.attackBonus) || 0) + ammoAttack + modifier;
  if (!quick) {
    const pool = isMelee ? Number(actor.data.bonuses?.attackMelee) || 0 : Number(actor.data.bonuses?.attackMissile) || 0;
    const classAttack = actor.derived.attack?.value ?? 0;
    attack += classAttack + pool;
    if (classAttack) footer.push(`Attack ${signed(classAttack)}`);
    if (pool) footer.push(`${WEAPON_QUALITIES[mode]} ${signed(pool)}`);
    if (modifier) footer.push(`Modifier ${signed(modifier)}`);
  }
  if (abilityMod) footer.push(`${ABILITY_ABBR[abilityKey]} ${signed(abilityMod)}`);
  if (w.attackBonus) footer.push(`${weapon.name} ${signed(w.attackBonus)}`);
  if (ammoAttack) footer.push(`${ammo.name} ${signed(ammoAttack)}`);

  // One damage value (Whiterook's S/M vs L split is simplified away). DEX never adds damage.
  const damage = mode === 'melee' ? w.melee?.damage : mode === 'thrown' ? w.thrown?.damage : ammoRow?.damage;
  const flat = (Number(w.damageBonus) || 0) + (Number(ammo?.data.damageBonus) || 0) + (mode === 'missile' ? 0 : ab.str.mod);
  const rolls = [{ formula: attack ? `${die()} + ${attack}` : die(), label: 'Attack' }];
  if (damage) rolls.push({ formula: flat ? `${damage} + ${flat}` : damage, label: 'Damage' });

  // Firing uses one ammo; throwing uses one of the weapon (it stays at 0, recoverable).
  if (ammo) {
    tavern.documents.update(ammo.id, [{ op: 'inc', path: 'quantity', by: -1, min: 0 }]);
    footer.push(`${ammo.name}: ${Math.max(0, (Number(ammo.data.quantity) || 0) - 1)} left`);
  }
  if (mode === 'thrown') {
    tavern.documents.update(weapon.id, [{ op: 'inc', path: 'quantity', by: -1, min: 0 }]);
    footer.push(`${weapon.name}: ${Math.max(0, (Number(w.quantity) || 0) - 1)} left`);
  }
  // Against what the attacker has targeted: each marked Hit or Miss by its own AC; the damage gets
  // Apply buttons (as @damage's), which hit the presser's targets when pressed.
  const { targets, refs } = currentTargets(ctx);
  const result = rolledCard({
    title: weapon.name, subtitle: `${actor.name} · ${WEAPON_QUALITIES[mode]}${quick ? '' : ' (full)'}`, rows: footerRows(footer),
    ...(refs.length ? { targets: refs } : {}),
  }, rolls);
  if (targets.length) markHits(result.messageId, targets, result.totals[0]);
  if (damage && result.totals[1] > 0) tavern.chat.updateCard(result.messageId, { buttons: applyButtons('damage', result.totals[1]) });
  return result;
});

// ---- abilities ----
tavern.actions.register('ability', (ctx) => {
  const actor = charOf(ctx);
  const item = heldDoc(ctx.args.itemId);
  const a = item.data;
  if (item.type !== 'osr.ability') return { error: 'Not an ability.' };
  if ((a.uses?.max ?? 0) > 0 && (a.uses?.value ?? 0) <= 0) return { error: `${item.name} has no uses left.` };

  // Resource costs: every one ("all"), or the one chosen in the sheet ("choice"). The sheet passes the
  // character's resources as { id, slug }; their values are read here.
  const resources = new Map((ctx.args.resources ?? []).map((r) => [normalizeSlug(r.slug), r]));
  const costs = (a.costs ?? []).filter((c) => c.slug);
  let spends = [];
  if (a.costMode === 'choice' && costs.length >= 2) {
    const pick = costs.find((c) => resources.get(normalizeSlug(c.slug))?.id === ctx.args.resourceId);
    if (!pick) return { error: 'Choose which resource to spend.' };
    spends = [{ cost: pick, res: heldDoc(ctx.args.resourceId) }];
  } else {
    for (const c of costs) {
      const ref = resources.get(normalizeSlug(c.slug));
      if (!ref) return { error: `No resource "${c.slug}".` };
      spends.push({ cost: c, res: heldDoc(ref.id) });
    }
  }
  for (const s of spends) if ((Number(s.res.data.value) || 0) < s.cost.amount) return { error: `Not enough ${s.res.name}.` };

  if ((a.uses?.max ?? 0) > 0) tavern.documents.update(item.id, [{ op: 'inc', path: 'uses.value', by: -1, min: 0 }]);
  for (const s of spends) tavern.documents.update(s.res.id, [{ op: 'inc', path: 'value', by: -s.cost.amount, min: 0 }]);

  const abilMod = a.modifier ? actor.derived.abilities[a.modifier]?.mod ?? 0 : 0;
  const withMod = (f) => (abilMod ? `${f} + ${abilMod}` : f);
  const footer = [];
  if ((a.uses?.max ?? 0) > 0) footer.push(`Uses ${Math.max(0, a.uses.value - 1)}/${a.uses.max}`);
  for (const s of spends) footer.push(`${s.res.name} −${s.cost.amount}`);
  if (a.modifier) footer.push(`${ABILITY_ABBR[a.modifier]} ${signed(abilMod)}`);
  // Who the user had targeted goes on the card, for its embeds (@save, @attack) whoever presses them.
  const card = { title: item.name, subtitle: a.category || 'Ability', text: bakeLevels(a.description, formulaVars(actor, item)) || undefined, rows: footerRows(footer), ...posterTargets() };

  if ((a.resolution === 'formula' || a.resolution === 'target') && a.formula) {
    const t = Number(a.target) || 0;
    return rolledCard(card, [{ formula: withMod(a.formula), label: item.name }], a.resolution === 'target'
      ? ([r]) => {
        const ok = a.comparison === 'lte' ? r.total <= t : r.total >= t;
        return { tone: ok ? 'success' : 'danger', rows: [{ label: `${a.comparison === 'lte' ? '≤' : '≥'} ${t}`, value: ok ? 'Success' : 'Failure', tone: ok ? 'success' : 'danger' }, ...footerRows(footer)] };
      } : null);
  }
  if (a.resolution === 'save' && a.save) {
    const target = actor.derived.saves?.[a.save];
    return rolledCard(card, [{ formula: withMod(die()), label: `${SAVES[a.save]} save` }], target == null ? null
      : ([r]) => ({ tone: r.total >= target ? 'success' : 'danger', rows: [{ label: `Target ${target}`, value: r.total >= target ? 'Success' : 'Failure', tone: r.total >= target ? 'success' : 'danger' }, ...footerRows(footer)] }));
  }
  return tavern.chat.card(card);
});

// ---- spells ----
function castingContext(ctx) {
  const actor = charOf(ctx);
  const spell = heldDoc(ctx.args.itemId);
  const summary = actor.derived.casting?.[ctx.args.castingId];
  if (spell.type !== 'osr.spell' || !summary) throw new Error('That spell or casting system is gone.');
  const cls = heldDoc(summary.classId);
  const castings = castingsOf(cls);
  const entry = castings[summary.id];
  return { actor, spell, summary, cls, castings, entry };
}
const saveCastings = (cls, castings) => tavern.documents.update(cls.id, { data: { castings } });

/** The character's spellbooks and spells, as plain docs, for availability checks. */
function booksAndSpells(actorId) {
  const mine = heldIds(actorId);
  return [...tavern.documents.list({ type: 'osr.container' }), ...tavern.documents.list({ type: 'osr.spell' })]
    .filter((i) => mine(i.id)).map((i) => tavern.documents.get(i.id)).filter(Boolean);
}

tavern.actions.register('cast', (ctx) => {
  const { actor, spell, summary, cls, castings, entry } = castingContext(ctx);
  const s = spell.data;
  const level = Number(s.level) || 1;
  if (!s.identified && ctx.user.role !== 'gm') return { error: 'Unidentified spells cannot be cast.' };
  const held = heldSpellSlugs(booksAndSpells(actor.id));
  if (!spellAvailability(summary, entry, spell, held).available) return { error: `${spell.name} isn't available.` };
  const method = summary.method;
  const slug = spellSlug(spell);
  let footer;
  if (isPreparing(method)) {
    const index = entry.prepared.findIndex((p) => p.slug === slug && p.slotLevel === level && !p.used);
    if (index < 0) return { error: `${spell.name} isn't prepared.` };
    entry.prepared[index] = { ...entry.prepared[index], used: true };
    footer = `Level ${level}: ${entry.prepared.filter((p) => p.slotLevel === level && !p.used).length}/${summary.slotsMax[level - 1]} left`;
  } else if (method.resource === 'unlimited') {
    footer = 'Unlimited';
  } else if (method.resource === 'perSpell') {
    // Its own uses: the allowance at the caster's level times its copies; once-per-level records the level.
    const u = spellUseState(summary, entry, spell);
    if (!u.allowance) return { error: `${spell.name} can't be used at this level.` };
    if (u.left < 1) return { error: `${spell.name} is spent (${usesLabel(u.max, u.period).toLowerCase()}).` };
    entry.spellUses = { ...entry.spellUses, [slug]: { used: u.used + 1, level, at: summary.castingLevel } };
    footer = `${usesLabel(u.max, u.period)}: ${u.left - 1}/${u.max} left`;
  } else if (method.resource === 'pool') {
    const cost = poolCost(method, level);
    const left = summary.poolMax - entry.pool.used;
    if (cost > left) return { error: `Not enough points for ${spell.name} (${cost}).` };
    entry.pool.used += cost;
    footer = `Pool −${cost}: ${left - cost}/${summary.poolMax} left`;
  } else {
    const max = summary.slotsMax[level - 1] ?? 0;
    const used = Number(entry.slotsUsed[level - 1]) || 0;
    if (used >= max) return { error: `No level ${level} slots left for ${spell.name}.` };
    const slotsUsed = Array.from({ length: 9 }, (_, i) => Number(entry.slotsUsed[i]) || 0);
    slotsUsed[level - 1] += 1;
    entry.slotsUsed = slotsUsed;
    footer = `Level ${level}: ${max - used - 1}/${max} left`;
  }
  castings[summary.id] = entry;
  if (method.resource !== 'unlimited') saveCastings(cls, castings);
  const time = s.castingTimeValue > 0 ? `Casting time: ${s.castingTimeValue} ${s.castingTimeUnit}` : '';
  return tavern.chat.card({
    // Its description's embeds become buttons on the card; @level / @casterlevel are this spell's and this casting's.
    title: spell.name, subtitle: `Level ${level} · ${cls.name}`,
    text: bakeLevels(s.description, { ...formulaVars(actor, spell), level, casterlevel: summary.castingLevel || formulaVars(actor, spell).casterlevel }) || undefined,
    rows: footerRows([time, footer].filter(Boolean)),
    // Who the caster targeted, for its embeds (@save, @attack) whoever presses them (a GM rolling the saves).
    ...posterTargets(),
  });
});

tavern.actions.register('learn', (ctx) => {
  const { actor, spell, summary, cls, castings, entry } = castingContext(ctx);
  if (summary.method.acquisition !== 'book') return { error: 'This casting system does not learn from books.' };
  if (!spell.data.identified && ctx.user.role !== 'gm') return { error: 'Identify the spell first.' };
  const slug = spellSlug(spell);
  if (entry.learned.includes(slug)) return { error: 'Already learned.' };
  const books = heldBookIds(booksAndSpells(actor.id));
  if (!books.has(spell.parentId)) return { error: `${spell.name} must be in a spellbook you carry.` };
  const level = Number(cls.data.level) || 0;
  if (entry.failedLearn.some((f) => f.slug === slug && f.level === level)) return { error: `You can try ${spell.name} again at your next level.` };
  const chance = learnChance(actor.derived.abilities, entry, homebrew());
  const name = spell.data.identified ? spell.name : spell.data.unidentifiedName || 'Unknown Spell';
  const { messageId } = tavern.chat.card({ title: `Learn ${name}`, subtitle: `${cls.name} · ${chance}% chance` });
  const roll = tavern.rolls.onCard(messageId, { formula: '1d100', label: 'Learn' });
  const ok = roll.total <= chance;
  entry.failedLearn = entry.failedLearn.filter((f) => f.slug !== slug);
  if (ok) entry.learned = [...entry.learned, slug]; else entry.failedLearn.push({ slug, level });
  castings[summary.id] = entry;
  saveCastings(cls, castings);
  tavern.chat.updateCard(messageId, { tone: ok ? 'success' : 'danger', rows: [{ label: `≤ ${chance}`, value: ok ? 'Learned' : 'Failed', tone: ok ? 'success' : 'danger' }] });
  return { ok };
});

// ---- class advancement ----
function activeClasses(actorId) {
  return tavern.documents.list({ type: 'osr.class' }).filter((x) => x.parentId === actorId)
    .map((x) => tavern.documents.get(x.id)).filter((x) => x && x.data.active !== false);
}

tavern.actions.register('levelup', (ctx) => {
  const actor = charOf(ctx);
  const cls = heldDoc(ctx.args.itemId);
  if (cls.type !== 'osr.class') return { error: 'Not a class.' };
  const c = cls.data;
  const next = (c.levels ?? [])[Number(c.level) || 0];
  if (!next || (Number(c.xp) || 0) < next.xp) return { error: 'Not enough XP to level up.' };
  const conMod = actor.derived.abilities.con.mod;
  const divisor = Math.max(1, activeClasses(actor.id).length);
  const newLevel = (Number(c.level) || 0) + 1;
  const hd = String(c.hitDice || 'd8').replace(/^d/i, '1d');
  const { messageId } = tavern.chat.card({ title: `${cls.name}: Level ${newLevel}`, subtitle: `${actor.name} · Hit Dice ${c.hitDice}` });
  const roll = tavern.rolls.onCard(messageId, { formula: hd, label: 'Hit points' });
  const gained = Math.max(1, Math.floor((roll.total + conMod) / divisor));
  tavern.documents.update(cls.id, [{ op: 'set', path: 'level', value: newLevel }]);
  tavern.documents.update(actor.id, [{ op: 'inc', path: 'hp.max', by: gained }, { op: 'inc', path: 'hp.value', by: gained }]);
  tavern.chat.updateCard(messageId, { tone: 'success', rows: [{ label: 'HP gained', value: `+${gained}` }, { label: '', value: `CON ${signed(conMod)}${divisor > 1 ? ` · ÷${divisor} classes` : ''}` }] });
  return { gained };
});

tavern.actions.register('distribute', (ctx) => {
  const actor = charOf(ctx);
  const pending = Number(actor.data.xp?.pending) || 0;
  const classes = activeClasses(actor.id);
  if (!classes.length) return { error: 'No active classes.' };
  const share = Math.floor(pending / classes.length);
  if (share < 1) return { error: 'Not enough Awarded XP to distribute.' };
  // The Prime Requisite XP % (B/X: -20 to +10 by the prime requisite) adjusts what each class gains.
  // One % per character for now; per-class prime requisites can come later.
  const pr = Math.trunc(Number(actor.data.xp?.primeRequisite) || 0);
  const gained = Math.max(0, Math.floor((share * (100 + pr)) / 100));
  for (const c of classes) tavern.documents.update(c.id, [{ op: 'inc', path: 'xp', by: gained }]);
  tavern.documents.update(actor.id, [{ op: 'set', path: 'xp.pending', value: pending - share * classes.length }]);
  tavern.chat.card({
    title: 'Experience distributed', subtitle: actor.name,
    rows: [
      ...classes.map((c) => ({ label: c.name, value: `+${gained} XP` })),
      ...(pr ? [{ label: '', value: `${share} XP${classes.length > 1 ? ' each' : ''} · Prime Requisite ${signed(pr)}%` }] : []),
    ],
  });
  return { share, gained };
});

// ---- effects (pages can't add or remove effects themselves) ----
tavern.actions.register('effect-save', (ctx) => {
  const target = String(ctx.args.targetId || ctx.doc?.id || '');
  if (!target) return { error: 'No document.' };
  return { id: tavern.effects.add(target, ctx.args.effect) };
});
tavern.actions.register('effect-remove', (ctx) => ({ removed: tavern.effects.remove(String(ctx.args.targetId), String(ctx.args.effectId)) }));

// ---- refresh: casting, resources and ability uses on a period (the game clock, a sheet's Refresh) ----
// Counts only what changed (something used, or prepared spells to clear), so time passing with
// everything full says nothing.
function refreshActor(actorId, period) {
  const actor = tavern.documents.get(actorId);
  if (!actor || actor.type !== 'osr.character') return 0;
  const derived = actor.derived ?? {};
  let changed = 0;
  const mine = heldIds(actorId);
  // Casting systems on this period regain slots and pool; preparing methods also clear their prepared list.
  const byClass = new Map();
  for (const s of Object.values(derived.casting ?? {})) {
    if (s.method.resource === 'perSpell') {
      // Each spell's uses come back on its own period (its level's allowance at the caster's level now).
      const castings = byClass.get(s.classId) ?? castingsOf(tavern.documents.get(s.classId));
      const e = castingEntry(castings[s.id]);
      let reset = false;
      for (const [slug, st] of Object.entries(e.spellUses)) {
        if ((Number(st?.used) || 0) > 0 && s.usesMax?.[(Number(st.level) || 1) - 1]?.period === period) { e.spellUses[slug] = { ...st, used: 0 }; reset = true; }
      }
      if (reset) { castings[s.id] = e; byClass.set(s.classId, castings); }
      continue;
    }
    if (s.method.resource === 'unlimited') continue;
    if (s.method.period === 'perSpell') {
      // The class's Refresh table: only the spell levels whose period is passing regain their slots (and clear what was prepared in them).
      if (s.method.resource !== 'slots') continue;
      const levels = new Set((s.levelPeriods ?? []).map((p, i) => (p === period ? i + 1 : 0)).filter(Boolean));
      if (!levels.size) continue;
      const castings = byClass.get(s.classId) ?? castingsOf(tavern.documents.get(s.classId));
      const e = castingEntry(castings[s.id]);
      const spent = [...levels].some((l) => (Number(e.slotsUsed[l - 1]) || 0) > 0);
      const prepared = isPreparing(s.method) && e.prepared.some((x) => levels.has(x.slotLevel));
      if (!spent && !prepared) continue;
      e.slotsUsed = e.slotsUsed.map((n, i) => (levels.has(i + 1) ? 0 : n));
      if (isPreparing(s.method)) e.prepared = e.prepared.filter((x) => !levels.has(x.slotLevel));
      castings[s.id] = e;
      byClass.set(s.classId, castings);
      continue;
    }
    if (s.method.period !== period) continue;
    const castings = byClass.get(s.classId) ?? castingsOf(tavern.documents.get(s.classId));
    const e = castingEntry(castings[s.id]);
    if (!(e.slotsUsed?.some((n) => n > 0) || e.pool?.used > 0 || (isPreparing(s.method) && e.prepared?.length))) continue;
    e.slotsUsed = [];
    e.pool.used = 0;
    if (isPreparing(s.method)) e.prepared = [];
    castings[s.id] = e;
    byClass.set(s.classId, castings);
  }
  for (const [id, castings] of byClass) { tavern.documents.update(id, { data: { castings } }); changed++; }
  for (const r of tavern.documents.list({ type: 'osr.resource' }).filter((x) => mine(x.id))) {
    const doc = tavern.documents.get(r.id);
    if (doc?.data.period !== period) continue;
    const slug = normalizeSlug(doc.data.identifier || doc.name);
    const max = (Number(doc.data.max) || 0) + (derived.resourceBonuses?.[slug]?.value ?? 0);
    if (Number(doc.data.value) === max) continue;
    tavern.documents.update(r.id, [{ op: 'set', path: 'value', value: max }]);
    changed++;
  }
  for (const a of tavern.documents.list({ type: 'osr.ability' }).filter((x) => mine(x.id))) {
    const doc = tavern.documents.get(a.id);
    if (!doc || !(doc.data.uses?.max > 0) || doc.data.uses.period !== period || doc.data.uses.value === doc.data.uses.max) continue;
    tavern.documents.update(a.id, [{ op: 'set', path: 'uses.value', value: doc.data.uses.max }]);
    changed++;
  }
  return changed;
}

// When the game clock moves on (the clock menu's "A turn passes", a date chosen on the calendar,
// @refresh), each refresh period it crossed restores what it restores. A party's own time being
// loaded isn't time passing, and going back crosses nothing. With parties keeping their own time,
// it's that party's members; otherwise the world's clock, so every character.
const CLOCK_PERIODS = Object.keys(REFRESH_PERIODS).filter((p) => p !== 'custom');
tavern.hooks.on('clock.changed', ({ crossed, partyId, reason }) => {
  if (reason === 'party') return;
  const periods = CLOCK_PERIODS.filter((p) => (crossed ?? []).some((c) => c.unit === p && c.count > 0));
  if (!periods.length) return;
  const party = partyId ? tavern.parties.get(partyId) : null;
  const ids = party ? party.data.members ?? [] : tavern.documents.list({ type: 'osr.character' }).map((c) => c.id);
  let changed = 0;
  for (const id of ids) for (const p of periods) changed += refreshActor(id, p);
  if (!changed) return;
  const when = tavern.clock.get()?.date?.text ?? '';
  tavern.chat.card({
    title: 'Time passes',
    subtitle: `${party ? `${party.name}: ` : ''}${changed} thing${changed === 1 ? '' : 's'} refreshed (${periods.map((p) => REFRESH_PERIODS[p].toLowerCase()).join(', ')})${when ? `. ${when}` : ''}`,
  });
});

// A sheet's own Refresh buttons: restore one period now, without the clock moving.
tavern.actions.register('refresh', (ctx) => {
  const period = String(ctx.args.period ?? 'day');
  const target = ctx.doc ?? tavern.parties.active();
  const ids = target?.type === 'core.party' ? target.data.members ?? [] : target ? [target.id] : [];
  let changed = 0;
  for (const id of ids) changed += refreshActor(id, period);
  if (target?.type === 'core.party' || !ctx.doc) tavern.chat.card({ title: `Refresh: ${period}`, subtitle: `${changed} things refreshed.` });
  return { changed };
});

// ---- the party's XP award (shares per retainer; deposits into each character's Awarded XP) ----
export const SHARES = { none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5, '3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1 };
const shareOf = (v, d = 1) => (typeof v === 'string' && v in SHARES ? SHARES[v] : d);

/** perHead = floor(total / headcount); each gets floor(perHead x share), then x (100 + modifier) / 100. */
export function splitXp(total, members) {
  const perHead = Math.floor(total / Math.max(1, members.length));
  return members.map((m) => ({ id: m.id, name: m.name, xp: Math.floor((Math.floor(perHead * m.xpShare) * (100 + m.modifier)) / 100) }));
}

function partyMembers(party) {
  const splits = party.flags?.osr?.retainers ?? {};
  return (party.data.members ?? []).map((id) => tavern.documents.get(id)).filter((a) => a && a.type === 'osr.character').map((a) => {
    const retainer = splits[a.id]?.retainer ?? false;
    return {
      id: a.id, name: a.name, retainer,
      xpShare: retainer ? shareOf(splits[a.id]?.xpShare) : 1, lootShare: retainer ? shareOf(splits[a.id]?.lootShare) : 1,
      modifier: Number(splits[a.id]?.xpModifier) || 0,
      treasureXp: a.derived?.treasure?.unawardedXp ?? 0,
    };
  });
}

tavern.actions.register('preview-xp', (ctx) => {
  if (!ctx.doc || ctx.doc.type !== 'core.party') return { error: 'Open this from a party.' };
  const members = partyMembers(ctx.doc);
  const treasure = members.reduce((n, m) => n + m.treasureXp, 0);
  const monster = Number(ctx.args.monsterXp) || 0;
  return { treasure, monster, total: treasure + monster, split: splitXp(treasure + monster, members), members };
});

/**
 * Split XP over a party into each character's Awarded XP: creature XP (`monster`), plus (with
 * `treasure`) the members' unawarded treasure, which is then marked XP Awarded. Logged in the ledger.
 */
function awardXp(party, monster, { treasure: withTreasure = true, label = '' } = {}) {
  const members = partyMembers(party);
  if (!members.length) return { error: 'The party has no characters.' };
  const treasure = withTreasure ? members.reduce((n, m) => n + m.treasureXp, 0) : 0;
  const total = treasure + monster;
  const split = splitXp(total, members);
  for (const s of split) tavern.documents.update(s.id, [{ op: 'inc', path: 'xp.pending', by: s.xp }]);
  // The treasure has been paid out as XP: mark it XP Awarded, so it isn't counted again.
  let marked = 0;
  if (withTreasure) {
    const parents = new Map(tavern.documents.list({}).map((d) => [d.id, d.parentId]));
    const ownedByMember = (id) => { for (let p = parents.get(id); p; p = parents.get(p)) if (members.some((m) => m.id === p)) return true; return false; };
    for (const t of tavern.documents.list({ type: 'osr.treasure' })) {
      if (!ownedByMember(t.id)) continue;
      const doc = tavern.documents.get(t.id);
      if (doc && doc.data.givesXp !== false && !doc.data.xpAwarded) { tavern.documents.update(t.id, [{ op: 'set', path: 'xpAwarded', value: true }]); marked++; }
    }
  }
  const entry = { at: Date.now(), session: tavern.sessions?.active?.()?.id ?? null, treasure, monster, total, split, marked, ...(label ? { label } : {}) };
  const key = `ledger.${party.id}`;
  tavern.store.set(key, [...(tavern.store.get(key) ?? []), entry].slice(-100));
  const subtitle = withTreasure ? `${total} XP: ${treasure} from treasure, ${monster} from creatures.` : `${total} XP${label ? ` for ${label}` : ''}.`;
  tavern.chat.card({ title: 'Experience awarded', subtitle, rows: split.map((s) => ({ label: s.name, value: `${s.xp} XP` })) });
  return entry;
}

tavern.actions.register('award-xp', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM awards XP.' };
  if (!ctx.doc || ctx.doc.type !== 'core.party') return { error: 'Open this from a party.' };
  return awardXp(ctx.doc, Number(ctx.args.monsterXp) || 0);
});

// ---- creature and vehicle (kept from the first pass until they get Whiterook-style sheets) ----
tavern.rolls.register('damage', (doc, ctx) => {
  const row = doc.data.attacks?.[ctx.row ?? 0];
  return { formula: row?.attackDamage || '1d6', label: `${row?.attackName || 'Attack'} damage` };
});
tavern.rolls.register('hitdice', (doc) => ({ formula: doc.data.hpDice || '1d8', label: `${doc.name} hit points` }));
tavern.documents.prepare('osr.vehicle', (doc) => {
  let cargo = 0;
  for (const h of doc.held ?? []) cargo += (Number(h.data.weight) || 0) * (Number(h.data.quantity) || 1);
  return { cargoLoad: cargo, speeds: speedsOf(doc.data.movement, homebrew().movementRules) };
});

// A creature's worked-out values in the character's shape (level, AC, saves by key), so embeds,
// attacks and saves read every actor the same way.
tavern.documents.prepare('osr.creature', (doc) => ({
  level: Number(doc.data.level) || 0,
  ac: { value: Number(doc.data.ac) || 0 },
  saves: creatureSaves(doc.data.saves),
  speeds: speedsOf(doc.data.movement, homebrew().movementRules),
}));

// ---- embeds (ADR 0111): Whiterook's enrichers, @attack / @damage / @heal / @save, and B/X extras ----
const ACTOR_TYPES = new Set(['osr.character', 'osr.creature']);

/** The actor an embed acts for: the text's document if it's an actor, else the actor holding it (a spell in a book). */
function embedContext(ctx) {
  let doc = ctx.doc ? tavern.documents.get(ctx.doc.id) ?? ctx.doc : null;
  const item = doc && !ACTOR_TYPES.has(doc.type) ? doc : null;
  for (let hops = 0; doc && !ACTOR_TYPES.has(doc.type) && hops < 6; hops++) doc = doc.parentId ? tavern.documents.get(doc.parentId) : null;
  return { actor: doc && ACTOR_TYPES.has(doc.type) ? doc : null, item };
}
const needActor = (actor) => { if (!actor) throw new Error('Speak as a character (or open its sheet) to use this.'); return actor; };
const embedLabel = (ctx, fallback) => (typeof ctx.args.label === 'string' && ctx.args.label.trim() ? ctx.args.label.trim() : fallback);
const asNumber = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Who an embed or roll aims at, as a card's explicit targets (so their order is known). Clicked on one
 * of our cards that recorded targets (a spell cast at the goblins), the card's: so a GM pressing a
 * player's @save gets the creatures the player chose, whatever the GM has targeted. Otherwise the
 * member's targets now.
 */
function currentTargets(ctx = null) {
  const onCard = ctx?.card?.targets ?? [];
  const targets = onCard.length ? onCard : tavern.targets.get();
  return { targets, refs: targets.map((t) => ({ mapId: t.mapId, tokenId: t.tokenId })), fromCard: onCard.length > 0 };
}
/** The poster's targets now, for a card whose embeds will aim at them (a spell's, an ability's). */
function posterTargets() {
  const refs = tavern.targets.get().map((t) => ({ mapId: t.mapId, tokenId: t.tokenId }));
  return refs.length ? { targets: refs } : {};
}
const targetDoc = (t) => (t.actorId ? tavern.documents.get(t.actorId) : null);

/** A roll for one of a card's targets: on its row when the member may roll for it, else worked out on the server and shown as text. */
function rollForTarget(messageId, index, formula, label) {
  try {
    const r = tavern.rolls.onCard(messageId, { formula, label, target: index });
    return { total: r.total, shown: true };
  } catch {
    return { total: tavern.rolls.evaluate(formula).total, shown: false };
  }
}

/** Buttons that apply a rolled amount to the presser's targets at the moment they press (Whiterook's Apply). */
function applyButtons(kind, amount) {
  if (kind === 'heal') return [{ label: `Apply heal (${amount})`, action: 'apply-hp', args: { kind, amount, mult: 1 }, who: 'all' }];
  return [
    { label: `Apply damage (${amount})`, action: 'apply-hp', args: { kind, amount, mult: 1 }, who: 'all' },
    { label: 'Double', action: 'apply-hp', args: { kind, amount, mult: 2 }, who: 'all' },
    { label: 'Half', action: 'apply-hp', args: { kind, amount, mult: 0.5 }, who: 'all' },
  ];
}

tavern.actions.register('apply-hp', (ctx) => {
  const kind = ctx.args.kind === 'heal' ? 'heal' : 'damage';
  const n = Math.floor(asNumber(ctx.args.amount) * (Number(ctx.args.mult) || 1));
  if (n <= 0) return { error: 'Nothing to apply.' };
  const change = kind === 'heal'
    ? { op: 'adjust', path: 'data.hp.value', amount: n, max: 'data.hp.max' }
    : { op: 'adjust', path: 'data.hp.value', amount: -n, min: 0 };
  const results = tavern.targets.apply([change], { label: kind === 'heal' ? `Healed ${n}` : `${n} damage` });
  if (!results.length) return { error: 'Target someone first: Apply uses your targets as you press it.' };
  // Tavern Moot's own rule decides who may change what: a GM anything, a player only what they can
  // edit (the system holds no write grant on actors). The rest are refused, and said so.
  const refused = results.filter((r) => r.refused);
  const why = refused.map((r) => r.refused).join('; ');
  if (refused.length === results.length) return { error: why };
  return { applied: results.length - refused.length, ...(refused.length ? { error: `Not applied: ${why}` } : {}) };
});

/** A rolled amount (damage or healing) on a card, with its Apply buttons. */
function amountCard(ctx, kind) {
  const { actor, item } = embedContext(ctx);
  const raw = String(ctx.args.formula ?? '').trim();
  if (!raw) return { error: `@${kind} needs a formula: @${kind}[1d6].` };
  const formula = resolveVars(raw, formulaVars(actor, item));
  const type = typeof ctx.args.type === 'string' ? ctx.args.type.trim() : '';
  const title = embedLabel(ctx, kind === 'heal' ? 'Heal' : 'Damage');
  const sub = [actor?.name ?? item?.name, type].filter(Boolean).join(' · ');
  const { messageId } = tavern.chat.card({ title, ...(sub ? { subtitle: sub } : {}) });
  const r = tavern.rolls.onCard(messageId, { formula, label: kind === 'heal' ? 'Healing' : 'Damage' });
  tavern.chat.updateCard(messageId, { buttons: applyButtons(kind, r.total) });
  return { messageId, total: r.total };
}
tavern.actions.register('embed-damage', (ctx) => amountCard(ctx, 'damage'));
tavern.actions.register('embed-heal', (ctx) => amountCard(ctx, 'heal'));

/** Mark each of a card's targets hit or missed by an attack total (against its own AC). */
function markHits(messageId, targets, total) {
  targets.forEach((t, i) => {
    const ac = armorClassOf(targetDoc(t));
    if (ac === null) return tavern.chat.updateTarget(messageId, i, { result: 'No AC', tone: 'info' });
    const hit = total >= ac;
    tavern.chat.updateTarget(messageId, i, { result: `${hit ? 'Hit' : 'Miss'} (AC ${ac})`, tone: hit ? 'success' : 'danger' });
  });
}

tavern.actions.register('embed-attack', (ctx) => {
  const { actor } = embedContext(ctx);
  needActor(actor);
  const written = String(ctx.args.mode ?? '').trim().toLowerCase();
  const mode = written in ATTACK_MODES ? written : written === 'missile' ? 'ranged' : 'bonus';
  const { total: bonus, parts } = attackBonus(actor, mode);
  const modifier = asNumber(ctx.args.modifier);
  const all = bonus + modifier;
  const footer = parts.map(([l, v]) => `${l} ${signed(v)}`);
  if (modifier) footer.push(`Modifier ${signed(modifier)}`);
  const { targets, refs } = currentTargets(ctx);
  const { messageId } = tavern.chat.card({
    title: embedLabel(ctx, 'Attack'), subtitle: `${actor.name} · ${ATTACK_MODES[mode]}`, rows: footerRows(footer),
    ...(refs.length ? { targets: refs } : {}),
  });
  const r = tavern.rolls.onCard(messageId, { formula: all ? `${die()} + ${all}` : die(), label: 'Attack' });
  markHits(messageId, targets, r.total);
  return { messageId, total: r.total };
});

tavern.actions.register('embed-save', (ctx) => {
  const key = saveKey(ctx.args.save);
  if (!key) return { error: `Not a save: "${ctx.args.save}". Use death, ray, hold, breath or spell.` };
  const label = `${SAVES[key]} save`;
  const bonusFormula = typeof ctx.args.bonus === 'string' ? ctx.args.bonus.trim() : '';
  const { actor: self, item } = embedContext(ctx);
  const { targets, refs } = currentTargets(ctx);
  // Each target saves with its own numbers (the bonus formula reads the target's level and scores, as
  // in Whiterook). With no one targeted, the character the text is about saves.
  const savers = targets.length ? targets.map((t) => targetDoc(t)) : self ? [self] : [];
  if (!savers.length) return { error: 'Target who must save (or speak as a character).' };
  const { messageId } = tavern.chat.card({
    title: embedLabel(ctx, label),
    subtitle: [self?.name ?? item?.name, bonusFormula ? `Bonus ${bonusFormula}` : ''].filter(Boolean).join(' · ') || label,
    ...(refs.length ? { targets: refs } : {}),
  });
  let saved = 0;
  const counts = { passed: 0, failed: 0 };
  savers.forEach((doc, i) => {
    const always = Number(doc?.derived?.saveBonuses?.[key]?.always) || 0;
    const extra = bonusFormula ? resolveVars(bonusFormula, formulaVars(doc, null)) : '';
    const formula = [die(), always ? String(always) : '', extra].filter(Boolean).join(' + ');
    const need = saveNumberOf(doc, key);
    if (refs.length) {
      const r = rollForTarget(messageId, i, formula, label);
      const ok = need !== null && r.total >= need;
      if (ok) saved++;
      if (need !== null) counts[ok ? 'passed' : 'failed']++;
      const verdict = need === null ? `No ${SAVES[key]} save` : `${ok ? 'Saved' : 'Failed'} (${need}+)`;
      // The outcome is kept on the target's row (`data`), for the Target passed / failed buttons.
      tavern.chat.updateTarget(messageId, i, {
        result: r.shown ? verdict : `${r.total}: ${verdict}`, tone: need === null ? 'info' : ok ? 'success' : 'danger',
        ...(need !== null ? { data: { saved: ok } } : {}),
      });
      return;
    }
    const r = tavern.rolls.onCard(messageId, { formula, label });
    const ok = need !== null && r.total >= need;
    if (ok) saved++;
    tavern.chat.updateCard(messageId, need === null ? { rows: [{ label: 'Target', value: `No ${SAVES[key]} save` }] }
      : { tone: ok ? 'success' : 'danger', rows: [{ label: `Target ${need}`, value: ok ? 'Saved' : 'Failed', tone: ok ? 'success' : 'danger' }] });
  });
  // Whiterook's Target Passed / Target Failed: re-target just that group (when there's one of each),
  // e.g. before a follow-up @damage's Apply or a status from the token menu.
  if (counts.passed && counts.failed) {
    tavern.chat.updateCard(messageId, { buttons: [
      { label: `Target failed (${counts.failed})`, action: 'save-target', args: { saved: false }, who: 'all' },
      { label: `Target passed (${counts.passed})`, action: 'save-target', args: { saved: true }, who: 'all' },
    ] });
  }
  return { messageId, saved, failed: savers.length - saved };
});

// A save card's Target passed / Target failed: the presser now targets the card's targets with that
// outcome (tavern.targets.set; tokens they can't see are left out).
tavern.actions.register('save-target', (ctx) => {
  const want = ctx.args.saved === true;
  const rows = (ctx.card?.targets ?? []).filter((t) => t.data && t.data.saved === want);
  if (!rows.length) return { error: `No one ${want ? 'passed' : 'failed'}.` };
  tavern.targets.set(rows.map((t) => ({ mapId: t.mapId, tokenId: t.tokenId })));
  return { targeted: rows.length };
});

// @check[str](modifier): an ability check by the campaign's check rules. The character the text is
// about checks; else each targeted character (creatures have no ability scores).
tavern.actions.register('embed-check', (ctx) => {
  const key = abilityKey(ctx.args.ability);
  if (!key) return { error: `Not an ability: "${ctx.args.ability}". Use str, int, wis, dex, con or cha.` };
  const modifier = Math.trunc(asNumber(ctx.args.modifier));
  const title = embedLabel(ctx, checkName(key));
  const { actor: self } = embedContext(ctx);
  const { targets, refs } = currentTargets(ctx);
  if (!refs.length) {
    if (self?.type !== 'osr.character') return { error: 'Target who must check (or use this on a character).' };
    return rollCheck(self, key, modifier, title);
  }
  const rules = homebrew().checkRules;
  const { messageId } = tavern.chat.card({ title, subtitle: modifier ? `Modifier ${signed(modifier)}` : checkName(key), targets: refs });
  targets.forEach((t, i) => {
    const doc = targetDoc(t);
    const a = doc?.type === 'osr.character' ? doc.derived?.abilities?.[key] : null;
    if (!a) return tavern.chat.updateTarget(messageId, i, { result: `No ${ABILITY_ABBR[key]} score`, tone: 'info' });
    const spec = checkSpec(rules, { score: a.effective, mod: a.mod }, modifier);
    const r = rollForTarget(messageId, i, spec.formula, checkName(key));
    const ok = checkPassed(spec, r.total);
    const verdict = `${ok ? 'Success' : 'Failure'} (${spec.need})`;
    tavern.chat.updateTarget(messageId, i, { result: r.shown ? verdict : `${r.total}: ${verdict}`, tone: ok ? 'success' : 'danger' });
  });
  return { messageId };
});

// B/X extras: a reaction roll (2d6 + the speaker's CHA) and a creature's morale check.
tavern.actions.register('embed-reaction', (ctx) => {
  const { actor } = embedContext(ctx);
  const cha = actor?.type === 'osr.character' ? Number(actor.derived?.abilities?.cha?.mod) || 0 : 0;
  const modifier = asNumber(ctx.args.modifier);
  const all = cha + modifier;
  const footer = [cha ? `CHA ${signed(cha)}` : '', modifier ? `Modifier ${signed(modifier)}` : ''].filter(Boolean);
  return rolledCard({ title: embedLabel(ctx, 'Reaction'), subtitle: actor?.name ?? 'Reaction roll', rows: footerRows(footer) },
    [{ formula: all ? `2d6 + ${all}` : '2d6', label: 'Reaction' }],
    ([r]) => { const b = reactionBand(r.total); return { tone: b.tone, rows: [{ label: 'Reaction', value: b.label, tone: b.tone }, ...footerRows(footer)] }; });
});

tavern.actions.register('embed-morale', (ctx) => {
  const { actor } = embedContext(ctx);
  const modifier = asNumber(ctx.args.modifier);
  const formula = modifier ? `2d6 + ${modifier}` : '2d6';
  // The creature the text is on; else each targeted creature.
  if (actor?.type === 'osr.creature') {
    const score = Number(actor.data.morale) || 0;
    return rolledCard({ title: embedLabel(ctx, 'Morale'), subtitle: `${actor.name} · Morale ${score}` }, [{ formula, label: 'Morale' }],
      ([r]) => { const m = moraleResult(r.total, score); return { tone: m.tone, rows: [{ label: `Morale ${score}`, value: m.label, tone: m.tone }] }; });
  }
  const { targets, refs } = currentTargets(ctx);
  if (!refs.length) return { error: 'Use this on a creature, or target the creatures that check morale.' };
  const { messageId } = tavern.chat.card({ title: embedLabel(ctx, 'Morale'), subtitle: 'Morale check', targets: refs });
  targets.forEach((t, i) => {
    const doc = targetDoc(t);
    if (doc?.type !== 'osr.creature') return tavern.chat.updateTarget(messageId, i, { result: 'No morale', tone: 'info' });
    const score = Number(doc.data.morale) || 0;
    const r = rollForTarget(messageId, i, formula, 'Morale');
    const m = moraleResult(r.total, score);
    tavern.chat.updateTarget(messageId, i, { result: `${r.shown ? '' : `${r.total}: `}${m.label} (${score})`, tone: m.tone });
  });
  return { messageId };
});

// GM tools for adventure text: let time pass (the game clock moves on, and the clock.changed hook
// above refreshes what that period restores), and award XP to the active party.
tavern.actions.register('embed-refresh', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM lets time pass.' };
  const unit = String(ctx.args.period ?? '').trim().toLowerCase().replace(/s$/, '');
  const count = Math.trunc(asNumber(ctx.args.count ?? 1)) || 1;
  if (count < 1 || count > 1000) return { error: `Not a count: ${ctx.args.count}.` };
  try {
    return tavern.clock.advance({ unit, count });
  } catch (e) {
    return { error: `Time can't pass by "${unit}": ${e?.message ?? e}. Use round, turn, hour, day, week, month or year.` };
  }
});

tavern.actions.register('embed-xp', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM awards XP.' };
  const amount = Math.floor(asNumber(ctx.args.amount));
  if (amount <= 0) return { error: '@xp needs an amount: @xp[150].' };
  const party = tavern.parties.active();
  if (!party) return { error: 'There is no active party.' };
  return awardXp(party, amount, { treasure: false, label: embedLabel(ctx, '') });
});
