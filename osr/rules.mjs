/// <reference path="./sdk/tavern-rules.d.ts" />
// The OSR rules on Tavern Moot. `prepare` is the Foundry original's prepareDerivedData; the actions
// are the character sheet's roll handlers (saves, weapons, abilities, spells, learning, level up,
// XP), run on the server so their rolls and cards are trusted. Shared logic lives in ./shared/.
import {
  ABILITIES, ABILITY_ABBR, SAVES, WEAPON_QUALITIES, WEAPON_MODES, getModifier, getSystemShock, signed, normalizeSlug, REFRESH_PERIODS,
  dexInitiative, slugify,
} from './shared/config.js';
import {
  skillSystemOf, skillStateOf, systemSlug, skillCheck, checkPasses, rankCap, pointsAt, skillPointLines, systemView, withTable, skillBoostsOf, dedupeSkills, skillsOf, UNTRAINED,
  SKILL_DEFINITION_KEYS,
} from './shared/skills.js';
import {
  homebrewOf, saveLabel, currencyValue, castingsOf, computeCasting, spellAvailability, heldSpellSlugs, heldBookIds, isPreparing,
  poolCost, learnChance, spellSlug, castingEntry, evaluateArithmetic, spellUseState, usesLabel, canAccess, STATE_LABELS, creatureSaveRow,
} from './shared/magic.js';
import { carriedWeight, coinWeightOf, unitWeight } from './shared/containers.js';
import { travelPlan, mountedSpeed, MOUNTED_MODES } from './shared/travel.js';
import { speedsOf, withSpeedBonuses, SPEED_BONUS_KEYS, meleePairs, engagedIds, meleeEffect, meleeMarkOf, meleeSpeeds, MELEE_EFFECT_ID } from './shared/movement.js';
import { encumbranceOf } from './shared/encumbrance.js';
import {
  routinesOf, usesOf as attackUsesOf, usesLabel as attackUsesLabel, useRows, refreshCreatureData, spellCasts, spellPeriodOf, SPELL_PERIODS,
  attackKey, attacksLeft, startedRoutine, routineLeft, weaponSettings,
} from './shared/creature-attacks.js';
import { COIN_TYPE, COIN_KIND, currencyKindOf, sameKind, mintedData, mergeableCoins, treasureLogLine, coinLabel, coinOwesXp, stackValue, shareCoins, coinTransfers, valueText } from './shared/currency.js';
import { checkSpec, checkPassed } from './shared/checks.js';
import { RULESETS } from './shared/rulesets.js';
import { surpriseOf, rollKey, isSurprised, everySideSurprised, distanceRoll, liveRecord, skipChanges, SURPRISED } from './shared/surprise.js';
import { RETAINER_ADDON, retainerDataOf, startingLoyalty, loyaltyOf, loyaltyPassed, retainerChanges } from './shared/retainers.js';
import { hasWeatherLayer, weatherEffect, weatherDiff } from './shared/weather.js';
import { settleTimers, timerSeconds, timerKey, TIMER_PRESETS } from './shared/console.js';
import {
  ATTACK_MODES, formulaVars, resolveVars, cardSource, saveKey, creatureSaves, attackBonus, armorClassOf, saveNumberOf,
  reactionBand, moraleResult, usesMaxOf,
} from './shared/embeds.js';
import {
  REROLL_KINDS, builderConfigOf, methodsOnOffer, allowanceLeft, optionsOnOffer, scoresOf, isAssignment,
  hitDieFormula, hitDieMax, draftStep, creationSteps, stepsToDo, stepKindTitle, isGiveStep, partialOf, isNoneLine, archiveLink, equipmentOf, EQUIPMENT_MODES,
  levelSteps, stepHasModifier, playerBonus,
  primeRequisitesOf, primePercentOf, hasPrimeStep, draftSpent,
} from './shared/builder.js';
import {
  newCamp, SEASONS, STAGE_ORDER, SETUP_TASKS, CAMP_TASKS, DIFFICULTIES, splitWood, choiceFits, burnPlan, firewoodOf, beddingOf, matchesRef,
  sleepDifficulty, sleepCheck, bedRoom, restHealing, healedBy, wakeOf, REST_DAYS_MAX,
  PURSUITS, PURSUIT_VERBS, QUARRY_SIZES, newWild, newSuggestion, passChance, bestChance, tagYield, quarryText, findOf, quarryRations, shareEvenly, diceText,
} from './shared/activities.js';

const homebrew = () => homebrewOf(tavern.store.get('homebrew'));

/** Effects' bonuses to speeds (`bonuses.speeds.<key>`), by key. */
const speedBonusesOf = (effects) => Object.fromEntries(SPEED_BONUS_KEYS.map((k) => [k, effectSources(effects, `bonuses.speeds.${k}`).reduce((n, r) => n + r.value, 0)]));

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

  // Initiative (Home Brew ▸ Combat): the DEX adjustment individual initiative adds (`mod`, with effects on
  // `bonuses.initiative`), and a tie-break (effects on `bonuses.initiativeTiebreak`: Dolmenwood humans'
  // Decisiveness), which the combat rules read as `@derived.initiative.mod` and `.tiebreak`.
  {
    const dex = out.abilities.dex;
    const base = hb.initiativeMod === 'dex' ? dex.mod : dexInitiative(dex.effective);
    const bonus = effectSources(doc.effects, 'bonuses.initiative');
    const tiebreak = effectSources(doc.effects, 'bonuses.initiativeTiebreak');
    out.initiative = {
      mod: base + bonus.reduce((n, s) => n + s.value, 0),
      tiebreak: tiebreak.reduce((n, s) => n + s.value, 0),
      sources: [{ label: 'DEX', value: base }, ...bonus],
      tiebreakSources: tiebreak,
    };
  }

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

  // Casting systems: each active class's, then each of the character's own abilities' (an
  // ancestry's gift, a GM's grant; not the templates a class or ancestry holds). Keyed by holder and
  // system, so two holders' systems never clash.
  out.casting = {};
  const abilityHolders = held.filter((i) => i.type === 'osr.ability' && i.parentId === doc.id && i.data?.castings && Object.keys(i.data.castings).length);
  const levelCtx = { classes, charLevel: out.level || Number(d.level) || 1 };
  for (const holder of [...classes, ...abilityHolders]) {
    for (const id of Object.keys(castingsOf(holder))) {
      const summary = computeCasting(out.abilities, holder, id, hb, levelCtx);
      if (summary) out.casting[summary.key] = summary;
    }
  }

  // Skill systems: the character's own (not the templates a class or ancestry holds), each skill's
  // check worked out at the system's level, with its class's values by level.
  {
    const allClasses = held.filter((i) => i.type === 'osr.class');
    // Effects on skills (an ancestry's +1 to Listen) reach that skill in every system; a skill in
    // more than one system shows once, where it's better.
    const boosts = skillBoostsOf(doc.effects);
    out.skills = dedupeSkills(held.filter((i) => i.type === 'osr.skills' && i.parentId === doc.id)
      .map((s) => { const src = skillSourceOf(s, allClasses, out.level || Number(d.level) || 1); return systemView(s, { level: src.level, table: src.table, advancement: src.advancement, abilities: out.abilities, boosts }); }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // Abilities' uses limits (`uses.maxFormula`: a number, or a formula with @charlevel, @classlevel,
  // @str…), worked out now, by ability id; an ability without a limit isn't here. @classlevel: the
  // level of the class that granted it, else the character's.
  out.abilityUses = {};
  {
    const base = formulaVars({ derived: out, data: d });
    for (const a of held) {
      if (a.type !== 'osr.ability') continue;
      const cls = held.find((c) => c.type === 'osr.class' && c.id === a.data?.grantedBy);
      const max = usesMaxOf(a.data?.uses, { ...base, classlevel: cls ? Number(cls.data.level) || 0 : base.charlevel });
      if (max !== null) out.abilityUses[a.id] = max;
    }
  }

  out.saves = {};
  out.saveBonuses = {};
  // `bonuses.saves.all.*` applies to every save type, on top of that save's own bonuses.
  const allAlways = Number(d.bonuses?.saves?.all?.always) || 0;
  const allOptional = effectSources(doc.effects, 'bonuses.saves.all.optional');
  for (const key of Object.keys(SAVES)) {
    const targets = classes.map((c) => rowOf(c)?.[key]).filter((v) => Number.isFinite(v));
    out.saves[key] = targets.length ? Math.min(...targets) : null;
    out.saveBonuses[key] = {
      always: (Number(d.bonuses?.saves?.[key]?.always) || 0) + allAlways,
      optional: [...effectSources(doc.effects, `bonuses.saves.${key}.optional`), ...allOptional],
    };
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
  out.ac = { value: baseAC + mod('dex') + (shield ? Number(shield.data.ac) || 0 : 0) + (Number(d.bonuses?.ac) || 0), shield: shield ? Number(shield.data.ac) || 0 : 0, sources: acSources };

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
  // Damage bonuses ride along in the list (they add to weapon damage, not the attack roll).
  for (const [path, tag] of [['bonuses.damage', 'Damage'], ['bonuses.damageMelee', 'Melee damage'], ['bonuses.damageMissile', 'Missile damage']]) {
    for (const r of effectSources(doc.effects, path)) attackSources.push({ label: `${r.label} (${tag})`, value: r.value, conditional: true });
  }
  out.attack = { value: attackValue, sources: attackSources };

  out.carriedWeight = Math.round(carriedWeight(doc.id, held, coinWeightOf(hb)) * 100) / 100;
  // Encumbrance slows base movement; then speeds on each movement scale, by the campaign's movement
  // rules (the tokens' modes read these).
  out.encumbrance = encumbranceOf(doc.id, held, d.movement?.base, hb);
  // In melee (Dolmenwood combat movement), its marker effect caps Encounter and Running.
  out.speeds = meleeSpeeds(withSpeedBonuses(speedsOf({ ...d.movement, base: out.encumbrance.base }, hb.movementRules, hb.exploredMultiplier), speedBonusesOf(doc.effects)), meleeMarkOf(doc.effects));
  out.melee = out.speeds.melee ?? '';

  // Treasure: its total worth (gp) and what is still owed as XP.
  let worth = 0;
  let unawardedXp = 0;
  const coins = {};
  const owedCoins = {}; // coins still earning XP, by denomination: what Distribute coins shares out
  // Coins are worth their denomination (one Home Brew no longer has: nothing, as core counts them);
  // gems and art their value each.
  const known = new Set(hb.currencies.map((c) => c.key));
  for (const t of held.filter((i) => i.type === 'osr.treasure' || i.type === COIN_TYPE)) {
    const coin = t.type === COIN_TYPE;
    const den = t.data.denomination || 'gp';
    const each = coin ? (known.has(den) ? currencyValue(hb, den) : 0) : (Number(t.data.value) || 0) * currencyValue(hb, den);
    const total = each * (Number(t.data.quantity) || 0);
    worth += total;
    if (t.data.givesXp !== false && !t.data.xpAwarded) unawardedXp += total;
    if (coin) coins[den] = (coins[den] ?? 0) + (Number(t.data.quantity) || 0);
    if (coin && coinOwesXp(t.data)) owedCoins[den] = (owedCoins[den] ?? 0) + (Number(t.data.quantity) || 0);
  }
  out.treasure = { worth: Math.round(worth * 100) / 100, unawardedXp: Math.floor(unawardedXp), coins, owedCoins };
  return out;
});

// ---- helpers for actions ----
const die = () => homebrew().baseAttackDie;
/**
 * A sheet's action now comes with its document for anyone who can see the sheet (TM F109), with
 * how far the presser's access goes (`ctx.access`). Rolling for, spending from and changing a
 * character or creature is for those who can change it: one who can only look is refused.
 */
const mustEdit = (ctx) => {
  if (ctx.doc && ctx.access === 'view') tavern.actions.refuse(`You can only look at ${ctx.doc.name ?? 'this'}.`);
};
const charOf = (ctx) => {
  if (!ctx.doc || ctx.doc.type !== 'osr.character') tavern.actions.refuse('Run this from a character sheet.');
  mustEdit(ctx);
  const actor = ctx.doc.derived ? ctx.doc : tavern.documents.get(ctx.doc.id);
  if (!actor?.derived?.abilities) tavern.actions.refuse('This character has no worked-out values yet (its derived data is missing).');
  return actor;
};
const heldDoc = (id) => {
  const it = id ? tavern.documents.get(id) : null;
  if (!it) tavern.actions.refuse('That item is gone.');
  return it;
};
/** Post a card, roll on it, then mark it with a success/failure badge. */
function rolledCard(card, rolls, judge, opts) {
  const { messageId } = opts ? tavern.chat.card(card, opts) : tavern.chat.card(card);
  const results = rolls.map((r) => tavern.rolls.onCard(messageId, r));
  if (judge) {
    const verdict = judge(results);
    if (verdict) tavern.chat.updateCard(messageId, verdict);
  }
  return { messageId, totals: results.map((r) => r.total) };
}
const footerRows = (parts) => (parts.length ? [{ label: '', value: parts.join(' · ') }] : []);
/**
 * Everything a character (or creature) holds, at every depth, with data: its classes, their
 * templates, the copies, its gear. No flags (fetch those for the few that need them). An action may
 * make 50 calls, so the grant and skill syncs read this once rather than type by type. A list with
 * data comes 100 rows a page; a full page may have more after it (TM F105), so none goes unseen (a
 * granted copy not seen would be granted again; treasure not seen, paid as XP twice).
 */
const LIST_DATA_MAX = 100;
function heldAll(holderId) {
  if (!holderId) return [];
  const rows = [];
  for (;;) {
    const page = tavern.documents.list({ parentId: holderId, depth: 'all', data: true, offset: rows.length }) ?? [];
    rows.push(...page);
    if (page.length < LIST_DATA_MAX) break;
  }
  return rows.map((d) => ({ ...d, data: d.data ?? {} }));
}

/**
 * The documents of a type a document holds, in full: directly (`held`) or anywhere inside it
 * (`all`: the dagger in the backpack). Listed by holder, so a big campaign's other documents
 * don't crowd them out of the list's limit; fetched 100 at a time.
 */
function heldDocs(holderId, type, depth = 'all') {
  if (!holderId) return [];
  const ids = tavern.documents.list({ type, parentId: holderId, depth }).map((x) => x.id);
  const out = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...tavern.documents.getMany(ids.slice(i, i + 100)));
  return out.filter(Boolean);
}

// ---- saving throws ----
const saveVerdict = (target, footer) => ([r]) => {
  const ok = r.total >= target;
  return { tone: ok ? 'success' : 'danger', rows: [{ label: 'Result', value: ok ? 'Success' : 'Failure', tone: ok ? 'success' : 'danger' }, ...footerRows(footer)] };
};
/** A character's saving throw, on a card: 3 host calls. `hb`: the Home Brew, read once by the caller. */
function characterSave(actor, key, args, hb) {
  const target = actor.derived?.saves?.[key];
  if (target == null) return { error: `${actor.name}: no class provides this save.` };
  const bonus = actor.derived.saveBonuses?.[key] ?? { always: 0, optional: [] };
  const chosen = (args.optional ?? []).map((i) => bonus.optional[Number(i)]).filter(Boolean);
  const modifier = Number(args.modifier) || 0;
  const vsMagic = args.mode === 'magic';
  const mr = actor.derived.magicResist?.value ?? 0;
  const total = modifier + bonus.always + chosen.reduce((n, o) => n + o.value, 0) + (vsMagic ? mr : 0);
  const footer = [];
  if (bonus.always) footer.push(`Always ${signed(bonus.always)}`);
  for (const o of chosen) footer.push(`${o.label} ${signed(o.value)}`);
  if (vsMagic) footer.push(`vs Magic ${signed(mr)}`);
  if (modifier) footer.push(`Modifier ${signed(modifier)}`);
  const label = saveLabel(hb, key);
  const base = hb.baseAttackDie;
  return rolledCard(
    { title: `${label} Save`, subtitle: `${actor.name} · Target ${target}`, rows: footerRows(footer) },
    [{ formula: total ? `${base} + ${total}` : base, label: `${label} save` }],
    saveVerdict(target, footer),
  );
}
/** A creature's saving throw (the Creatures table's target for its HD, or its own), on a card: 3 host calls. */
function creatureSave(actor, key, args, hb) {
  const target = Number(actor.derived?.saves?.[key]) || 0;
  if (!(key in SAVES) || !target) return { error: `${actor.name}: no such save.` };
  const modifier = Math.trunc(Number(args.modifier) || 0);
  const footer = modifier ? [`Modifier ${signed(modifier)}`] : [];
  const label = saveLabel(hb, key);
  const base = hb.baseAttackDie;
  return rolledCard(
    { title: `${label} Save`, subtitle: `${actor.name} · Target ${target}`, rows: footerRows(footer) },
    [{ formula: modifier ? `${base} + ${modifier}` : base, label: `${label} save` }],
    saveVerdict(target, []),
  );
}

tavern.actions.register('save', (ctx) => characterSave(charOf(ctx), String(ctx.args.key), ctx.args, homebrew()));

/**
 * The token and tracker menus' Saving throw ▸ (one entry for characters and creatures alike): a
 * card for each chosen actor that has saves. Each card is 3 host calls, so a big selection rolls
 * the first MENU_SAVE_MAX and says how many it left.
 */
const MENU_SAVE_MAX = 15;
tavern.actions.register('menu-save', (ctx) => {
  const key = String(ctx.args.key ?? '');
  if (!(key in SAVES)) return { error: 'No such save.' };
  const ids = ctx.args.menu?.actorIds ?? ctx.args.menu?.actorId ?? ctx.doc?.id;
  const actorIds = [...new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean))];
  const actors = (actorIds.length ? tavern.documents.getMany(actorIds.slice(0, 100)) : [])
    .filter((a) => a?.type === 'osr.character' || a?.type === 'osr.creature');
  if (!actors.length) return { error: 'Choose a character or creature.' };
  const hb = homebrew();
  const rolled = [];
  const errors = [];
  for (const actor of actors.slice(0, MENU_SAVE_MAX)) {
    const out = actor.type === 'osr.character' ? characterSave(actor, key, ctx.args, hb) : creatureSave(actor, key, ctx.args, hb);
    if (out.error) errors.push(out.error); else rolled.push({ actorId: actor.id, ...out });
  }
  const left = actors.length - MENU_SAVE_MAX;
  if (left > 0) errors.push(`Rolled for the first ${MENU_SAVE_MAX}; ${left} more not rolled. Choose fewer at a time.`);
  return errors.length ? { rolled, error: errors.join(' ') } : { rolled };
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
// ---- money (TM ADR 0157): coins are `osr.coins`, in the GM's denominations ----
/**
 * Core's register follows Home Brew ▸ Currency: when the GM saves it, the denominations become the
 * `coin` kind (shared/currency.js). Core keeps it with the campaign. Rows core couldn't take aren't
 * sent (Home Brew shows what's wrong); the last good register stays.
 */
function syncCurrency() {
  const kind = currencyKindOf(homebrew().currencies);
  if (!kind) return;
  let now = null;
  try { now = tavern.currency.kinds().find((k) => k.id === COIN_KIND) ?? null; } catch { now = null; }
  if (sameKind(now, kind)) return;
  try { tavern.currency.define([kind]); } catch (e) { console.warn(`Currency not defined: ${e?.message ?? e}`); }
}
tavern.hooks.on('store.changed', ({ paths }) => {
  if ((paths ?? []).some((p) => p === 'homebrew' || String(p).startsWith('homebrew.'))) syncCurrency();
});
/**
 * Coin stacks in one place that are now the same (gold whose XP was given beside gold that gives
 * none) become one: the oldest keeps the lot.
 */
function mergeCoins(parentId) { mergeCoinsIn([parentId]); }
/** The same in several places (a party's purses): a read each, then every change in two calls. */
function mergeCoinsIn(parentIds) {
  const keeps = [];
  const gone = [];
  for (const parentId of parentIds) {
    let stacks = tavern.documents.list({ type: COIN_TYPE, parentId, data: true }) ?? [];
    if (stacks.some((x) => !x.data)) stacks = stacks.length ? tavern.documents.getMany(stacks.map((x) => x.id).slice(0, 100)) : [];
    stacks = stacks.filter(Boolean);
    for (const [keep, ...rest] of mergeableCoins(stacks)) {
      const total = [keep, ...rest].reduce((n, s) => n + (Number(s.data.quantity) || 0), 0);
      // Not news for the treasure log: the same gold, in one stack.
      quietTreasure.set(keep.id, total);
      for (const s of rest) quietTreasure.set(s.id, 'deleted');
      keeps.push({ id: keep.id, change: [{ op: 'set', path: 'quantity', value: total }] });
      gone.push(...rest.map((s) => [s.id]));
    }
  }
  for (let i = 0; i < keeps.length; i += 100) tavern.documents.updateMany(keeps.slice(i, i + 100));
  for (let i = 0; i < gone.length; i += 100) tavern.calls.many('documents.delete', gone.slice(i, i + 100));
}

// ---- the treasure log (Home Brew ▸ Currency): coins and treasure changing on characters ----
/**
 * Coins the rules move between a party (Distribute coins, Share coins) aren't logged stack by stack,
 * nor merged as each is marked: the action logs what it did as one line, and merges after.
 */
let coinQuiet = 0;
const coinsQuietly = (fn) => { coinQuiet++; try { return fn(); } finally { coinQuiet--; } };
/** Changes the rules make themselves (merging), not logged: a stack's id → the quantity it's set to, or 'deleted'. */
const quietTreasure = new Map();
/** The character a document is on, however deep (in a pouch in a pack), or null. */
function characterHolding(parentId) {
  for (let id = parentId, n = 0; id && n < 12; n++) {
    const d = tavern.documents.get(id);
    if (!d) return null;
    if (d.type === 'osr.character') return d;
    id = d.parentId;
  }
  return null;
}
/**
 * Who did it, as the log names them, and whether they're a player. Core's own currency work carries
 * the member it was for, raised to GM, so the member's role is looked up by id. No one: the rules.
 */
function changedBy(actor) {
  if (!actor?.id) return { name: '', player: false };
  let m = null;
  try { m = tavern.members.get(actor.id); } catch { m = null; }
  return { name: m?.name ?? '', player: (m?.role ?? actor.role) === 'player' };
}
function logTreasure(kind, { actor, doc, previous }) {
  if (coinQuiet || !doc || (doc.type !== COIN_TYPE && doc.type !== 'osr.treasure')) return;
  // A list: changes expected in turn (a split's new stack is made whole, then cut down).
  const queued = quietTreasure.get(doc.id);
  const quiet = Array.isArray(queued) ? queued[0] : queued;
  if (quiet !== undefined && (quiet === 'deleted' ? kind === 'deleted' : Number(doc.data?.quantity) === quiet)) {
    if (Array.isArray(queued) && queued.length > 1) queued.shift(); else quietTreasure.delete(doc.id);
    return;
  }
  const hb = homebrew();
  if (!hb.treasureLog.enabled) return;
  const who = changedBy(actor);
  if (hb.treasureLog.who === 'players' && !who.player) return;
  const holder = characterHolding(doc.parentId);
  const from = kind === 'updated' && previous?.parentId !== doc.parentId ? characterHolding(previous?.parentId) : null;
  if (!holder) return;
  const names = new Map(hb.currencies.map((c) => [c.key, coinLabel(c)]));
  const line = treasureLogLine({ kind, doc, previous, where: { name: holder.name, fromName: from?.name ?? '' }, byName: who.name, denomination: (k) => names.get(k) ?? k }, hb.treasureLog);
  if (line) logToSession(line, ['treasure', characterTag(holder.name)], partyOf(holder.id)?.id ?? null);
}
tavern.hooks.on('document.created', (p) => { try { logTreasure('created', p); } catch { /* the log is a record, never a blocker */ } });
tavern.hooks.on('document.updated', (p) => { try { logTreasure('updated', p); } catch { /* as above */ } });
tavern.hooks.on('document.deleted', (p) => { try { logTreasure('deleted', p); } catch { /* as above */ } });
/** New coins: Earns XP for loot and awards, No XP from a sale; change keeps what it came from. */
tavern.hooks.before('currency.mint', (p) => (p.kind === COIN_KIND ? { ...p, data: mintedData(p) } : p));
/** Coins arriving never join a dropped stack. */
tavern.hooks.before('currency.stacks', (p) => (p.stack?.data?.state === 'dropped' ? { ...p, merge: false } : p));
// Gear is equipped while Readied (the manifest's `equipped: { field: "state", values: ["readied"] }`)
// and carried while held. A Dropped item is still on the sheet but in nobody's hands, so it gives
// nothing, not even what applies while carried; nor does anything inside it (a ring in a dropped
// sack). (The ability templates a class or ancestry holds don't reach the character either: the
// manifest's `passesEffects: false`, TM F103.) No host calls: core runs this whenever effects are read.
tavern.hooks.before('effects.apply', (p) => {
  const blocked = new Set((p.held ?? []).filter((i) => i?.data?.state === 'dropped').map((i) => i.id));
  if (!blocked.size) return undefined;
  const out = (e) => e?.source?.kind === 'item'
    && (blocked.has(e.source.id) || (e.source.via ?? []).some((h) => blocked.has(h.id)));
  const effects = (p.effects ?? []).filter((e) => !out(e));
  // Nothing dropped gives anything: nothing to send back. Else what core needs back and no more
  // (`held` goes back empty, not as it came).
  return effects.length === (p.effects ?? []).length ? undefined : { doc: p.doc, held: [], effects };
});

tavern.hooks.before('token.create', (p) => {
  if (p.unique || !['osr.creature', 'osr.vehicle'].includes(p.doc?.type)) return undefined;
  const formula = String(p.data?.hpDice ?? '').trim();
  if (!formula) return undefined;
  let hp;
  try { hp = Math.max(1, Math.trunc(tavern.rolls.evaluate(formula).total)); } catch { return undefined; }
  return { ...p, data: { ...p.data, hp: { ...(p.data.hp ?? {}), value: hp, max: hp } } };
});

// ---- a party's Mounted state (the party sheet's Travel tab, `flags.osr.mounted`) ----
// Each rider has a Default mount: the companion in the `mount` role with them. The party travels
// On foot (the first way offered, so a token placed starts so) or Mounted, on everyone's Default.
// Switching it switches the party's token on every map it stands on; a token placed later starts
// the way the party travels. The token menu can still pick any way.

const partyMounted = (party) => !!party?.flags?.osr?.mounted;
/** The mounted way for the way a token goes on foot (B/X miles, Dolmenwood Travel Points, forced). */
const MOUNTED_WAY = { miles: 'mounted', 'travel-points': 'mounted-tp', forced: 'mounted-forced' };

// The mounted ways, as shared/travel.js works them out: each rider aboard their vehicle (if it's
// ready), else on their Default mount, else on foot. tavern.json declares them `from: role:mount`
// so they're offered; this gives them their real speeds. Core sends the result with the party
// (`partyModes`, TM F61), so the ruler, the token menu and `parties.movement` all show it.
tavern.hooks.before('party.modes', (p) => {
  if (p.scale !== 'overland' || !p.modes?.some((m) => m.id in MOUNTED_MODES)) return undefined;
  const getDoc = (id) => { try { return tavern.documents.get(id); } catch { return null; } };
  const plan = travelPlan(p.party, getDoc);
  const modes = p.modes.flatMap((m) => {
    if (!(m.id in MOUNTED_MODES)) return [m];
    const worked = mountedSpeed(plan, MOUNTED_MODES[m.id], getDoc);
    return worked ? [{ ...m, ...worked }] : [];
  });
  // On foot with no on-foot way left (a member slowed to 0, so core doesn't offer it, TM F102): the
  // party can't go. Offer nothing, or the token's default would be a mounted way at the mounts' pace.
  // Going Mounted brings the mounted ways back.
  const walks = p.modes.some((m) => !(m.id in MOUNTED_MODES));
  if (!partyMounted(p.party) && !walks && modes.length) return { ...p, modes: [] };
  return { ...p, modes };
});
const isMountedWay = (id) => String(id ?? '').startsWith('mounted');

/** Put one party token the way the party travels: mounted to the like way, else back to its first. */
function applyMounted(party, mapId, token) {
  if (!token) return;
  const now = token.modes?.overland ?? null;
  if (!partyMounted(party)) {
    // A mounted forced march becomes one on foot; otherwise back to the first way (a vehicle, or on foot).
    if (isMountedWay(now)) {
      const offered = now === 'mounted-forced' ? (tavern.parties.movement(party.id, { scale: 'overland' })?.modes ?? []).map((m) => m.id) : [];
      tavern.maps.setMode(mapId, token.id, offered.includes('forced') ? 'forced' : null, { scale: 'overland' });
    }
    return;
  }
  if (isMountedWay(now)) return;
  const offered = (tavern.parties.movement(party.id, { scale: 'overland' })?.modes ?? []).map((m) => m.id);
  const want = [MOUNTED_WAY[now ?? offered[0]], ...offered.filter(isMountedWay)].find((id) => id && offered.includes(id));
  if (want) tavern.maps.setMode(mapId, token.id, want, { scale: 'overland' });
}

/** Every map the party's token stands on. */
function partyTokens(party) {
  const out = [];
  const maps = tavern.documents.list({ type: 'core.map' }) ?? [];
  // Asked in batches (a call each would run out of calls in a campaign of fifty maps).
  for (let i = 0; i < maps.length; i += 100) {
    const chunk = maps.slice(i, i + 100);
    let tokens = null;
    try { tokens = tavern.calls.many('parties.tokenOn', chunk.map((m) => [m.id, party.id])); } catch { tokens = null; }
    // A map that can't be read fails its batch: those are asked one by one, while calls last.
    if (!Array.isArray(tokens)) tokens = chunk.map((m) => { try { return tavern.parties.tokenOn(m.id, party.id); } catch { return null; } });
    chunk.forEach((m, k) => { if (tokens[k]) out.push([m.id, tokens[k]]); });
  }
  return out;
}

tavern.hooks.on('document.updated', ({ doc, previous }) => {
  if (doc?.type !== 'core.party' || partyMounted(doc) === partyMounted(previous)) return;
  for (const [mapId, token] of partyTokens(doc)) {
    try { applyMounted(doc, mapId, token); } catch (e) { console.warn(`osr: couldn't switch ${doc.name}'s token on ${mapId}: ${e?.message ?? e}`); }
  }
});
// A party token switched from its menu (TM F60): the party's Mounted state follows, so the sheet's
// switch says what the map does. Setting the flag then calls setMode with the mode the token already
// has, which fires nothing, so the two don't loop.
tavern.hooks.on('token.modeChanged', ({ token, scale, mode }) => {
  if (scale !== 'overland' || !token?.actorId || token.baseActorId) return;
  const party = tavern.documents.get(token.actorId);
  if (party?.type !== 'core.party') return;
  const mounted = isMountedWay(mode);
  if (partyMounted(party) !== mounted) tavern.documents.update(party.id, { flags: { osr: { ...(party.flags?.osr ?? {}), mounted } } });
});
tavern.hooks.on('token.created', ({ mapId, token }) => {
  if (!token?.actorId || token.baseActorId) return;
  const party = tavern.documents.get(token.actorId);
  if (party?.type !== 'core.party' || !partyMounted(party)) return;
  try { applyMounted(party, mapId, token); } catch { /* it starts on foot: the token menu can switch it */ }
});

// ---- a party splitting: each rider placed on their Default mount, if the party is Mounted (TM ADR 0130) ----
// Not in a dungeon (exploration scale): the horses wait outside. Core picks the way (Ride a
// creature, Drive a vehicle); one that doesn't allow it leaves the rider standing beside it. On
// foot, everyone is placed on foot with their mounts beside them.
// Who may split and gather is core's campaign permission (Members ▸ Split and gather their party
// on the map, TM F110): a GM who wants it for themselves alone takes it from the players there.
tavern.hooks.before('party.split', (p) => {
  if (p.scale === 'exploration' || !partyMounted(p.party)) return undefined;
  const placed = new Set(p.placing.map((x) => x.actorId));
  // Aboard a ready vehicle, else on their Default mount (shared/travel.js); their draft animals stand by.
  const plan = travelPlan(p.party, (id) => { try { return tavern.documents.get(id); } catch { return null; } });
  const rideOf = new Map(plan.riders.filter((r) => r.ride !== 'foot' && placed.has(r.actorId)).map((r) => [r.id, r.actorId]));
  if (!rideOf.size) return undefined;
  const placing = p.placing.map((x) => (!x.riding && rideOf.has(x.actorId) ? { ...x, riding: rideOf.get(x.actorId) } : x));
  return { ...p, placing };
});

// ---- weapons ----
// A character's weapon, or a creature's readied one (its sheet's Weapons, the combat toolbar's).
// A creature has no ability scores, class attack or bonus pools: its Weapon attack bonus stands in
// for them, and missile weapons fire the first ammunition it holds that fits, unless one is chosen.
const weaponActorOf = (ctx) => {
  mustEdit(ctx);
  const doc = ctx.doc ? tavern.documents.get(ctx.doc.id) : null;
  return doc?.type === 'osr.creature' ? doc : charOf(ctx);
};
/** Ammunition an actor holds (anywhere) that fits a weapon and isn't spent. */
function fittingAmmo(actorId, weapon) {
  const slug = normalizeSlug(weapon.data.missile?.weaponId || weapon.name);
  return heldDocs(actorId, 'osr.ammunition').filter((a) => (Number(a.data.quantity) || 0) > 0 && (a.data.weaponDamages ?? []).some((r) => normalizeSlug(r.weaponId) === slug));
}

function weaponAction(ctx) {
  const actor = weaponActorOf(ctx);
  const creature = actor.type === 'osr.creature';
  const weapon = heldDoc(ctx.args.itemId);
  const w = weapon.data;
  if (weapon.type !== 'osr.weapon') return { error: 'Not a weapon.' };
  if (creature && weapon.parentId !== actor.id) return { error: `${actor.name} doesn't carry ${weapon.name}.` };
  if (creature && (w.state ?? 'carried') !== 'readied') return { error: `${weapon.name} isn't readied.` };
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
    let ammoId = quick ? w.selectedAmmo : ctx.args.ammoId || w.selectedAmmo;
    if (creature && !fittingAmmo(actor.id, weapon).some((a) => a.id === ammoId)) ammoId = fittingAmmo(actor.id, weapon)[0]?.id;
    if (!ammoId) return { error: creature ? `${actor.name} has no ammunition for ${weapon.name}.` : `Choose ammunition for ${weapon.name}.` };
    ammo = heldDoc(ammoId);
    ammoRow = (ammo.data.weaponDamages ?? []).find((r) => normalizeSlug(r.weaponId) === weaponSlug);
    if (ammo.type !== 'osr.ammunition' || !ammoRow) return { error: `${ammo.name} doesn't fit ${weapon.name}.` };
    if ((Number(ammo.data.quantity) || 0) <= 0) return { error: `No ${ammo.name} left.` };
  }

  const ab = creature ? null : actor.derived.abilities;
  const isMelee = mode === 'melee';
  const abilityKey = isMelee ? 'str' : 'dex';
  const abilityMod = creature ? 0 : ab[abilityKey].mod;
  const ammoAttack = Number(ammo?.data.attackBonus) || 0;
  const footer = [];
  let attack = abilityMod + (Number(w.attackBonus) || 0) + ammoAttack + modifier;
  // The class's attack bonus and the character's Melee / Missile bonuses apply to every attack;
  // a quick attack (the sheet's Attack) only leaves out the modifier and picks the selected ammunition.
  // A creature's attack bonus with this weapon (its row's), else its Weapon attack bonus.
  const own = creature ? weaponSettings(actor.data.weaponAttacks, weapon.id) : null;
  if (creature) {
    const base = own.bonus ?? (Number(actor.data.weaponAttack) || 0);
    attack += base;
    if (base) footer.push(`Attack ${signed(base)}`);
    if (modifier) footer.push(`Modifier ${signed(modifier)}`);
  } else {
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

  // One damage value (the original's S/M vs L split is simplified away). DEX never adds damage.
  const damage = mode === 'melee' ? w.melee?.damage : mode === 'thrown' ? w.thrown?.damage : ammoRow?.damage;
  // The character's Damage bonus applies to every weapon; Melee / Missile damage by the same split
  // as the attack pools (a thrown weapon is a missile).
  const dmgAll = creature ? 0 : Number(actor.data.bonuses?.damage) || 0;
  const dmgPool = creature ? 0 : isMelee ? Number(actor.data.bonuses?.damageMelee) || 0 : Number(actor.data.bonuses?.damageMissile) || 0;
  const flat = (Number(w.damageBonus) || 0) + (Number(ammo?.data.damageBonus) || 0) + (mode === 'missile' || creature ? 0 : ab.str.mod) + dmgAll + dmgPool;
  if (damage && dmgAll) footer.push(`Damage ${signed(dmgAll)}`);
  if (damage && dmgPool) footer.push(`${WEAPON_QUALITIES[mode]} damage ${signed(dmgPool)}`);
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
    title: `${weapon.name}${creature && typeof ctx.args.nth === 'string' ? ctx.args.nth.slice(0, 12) : ''}`, subtitle: `${actor.name} · ${WEAPON_QUALITIES[mode]}`,
    rows: [...(own?.effect ? [{ label: 'Effect', value: own.effect }] : []), ...footerRows(footer)],
    ...(refs.length ? { targets: refs } : {}),
  }, rolls);
  if (targets.length) markHits(result.messageId, targets, result.totals[0], { melee: mode === 'melee' });
  if (damage && result.totals[1] > 0) tavern.chat.updateCard(result.messageId, { buttons: applyButtons('damage', result.totals[1]) });
  return result;
}
tavern.actions.register('weapon', weaponAction);

// ---- abilities ----
tavern.actions.register('ability', (ctx) => {
  const actor = charOf(ctx);
  const item = heldDoc(ctx.args.itemId);
  const a = item.data;
  if (item.type !== 'osr.ability') return { error: 'Not an ability.' };
  const usesMax = actor.derived?.abilityUses?.[item.id] ?? null;
  if (usesMax !== null && (a.uses?.value ?? 0) <= 0) return { error: `${item.name} has no uses left.` };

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

  if (usesMax !== null) tavern.documents.update(item.id, [{ op: 'inc', path: 'uses.value', by: -1, min: 0 }]);
  for (const s of spends) tavern.documents.update(s.res.id, [{ op: 'inc', path: 'value', by: -s.cost.amount, min: 0 }]);

  const abilMod = a.modifier ? actor.derived.abilities[a.modifier]?.mod ?? 0 : 0;
  const withMod = (f) => (abilMod ? `${f} + ${abilMod}` : f);
  const footer = [];
  if (usesMax !== null) footer.push(`Uses ${Math.max(0, a.uses.value - 1)}/${usesMax}`);
  for (const s of spends) footer.push(`${s.res.name} −${s.cost.amount}`);
  if (a.modifier) footer.push(`${ABILITY_ABBR[a.modifier]} ${signed(abilMod)}`);
  // Who the user had targeted goes on the card, for its embeds (@save, @attack) whoever presses them.
  const card = { title: item.name, subtitle: a.category || 'Ability', text: a.description || undefined, source: cardSource(item.id, formulaVars(actor, item)), rows: footerRows(footer), ...posterTargets() };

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
    return rolledCard(card, [{ formula: withMod(die()), label: `${saveLabel(homebrew(), a.save)} save` }], target == null ? null
      : ([r]) => ({ tone: r.total >= target ? 'success' : 'danger', rows: [{ label: `Target ${target}`, value: r.total >= target ? 'Success' : 'Failure', tone: r.total >= target ? 'success' : 'danger' }, ...footerRows(footer)] }));
  }
  return tavern.chat.card(card);
});

// ---- skills (shared/skills.js) ----
/**
 * Where a skill system's level and values by level come from: the class whose Skill systems line
 * names it (the one that gave it, if that one does; else the highest), else the class that gave
 * it. With no class at all, the character's level and no table.
 */
function skillSourceOf(sysDoc, classes, charLevel) {
  const slug = systemSlug(sysDoc);
  const naming = classes.map((c) => ({ c, line: skillPointLines(c.data?.skillPoints).find((l) => slugify(l.system) === slug) })).filter((x) => x.line);
  const pick = naming.find((x) => x.c.id === sysDoc.data?.grantedBy) ?? [...naming].sort((a, b) => (Number(b.c.data.level) || 0) - (Number(a.c.data.level) || 0))[0];
  const cls = pick?.c ?? classes.find((x) => x.id === sysDoc.data?.grantedBy);
  return { level: Math.max(1, Number(cls ? cls.data.level : charLevel) || 1), table: pick?.line.table ?? [], advancement: pick?.line.advancement ?? 'points', classId: cls?.id ?? null };
}

function skillContext(ctx) {
  const actor = charOf(ctx);
  const doc = heldDoc(ctx.args.itemId);
  if (doc.type !== 'osr.skills' || doc.parentId !== actor.id) tavern.actions.refuse("That skill system isn't this character's.");
  const src = skillSourceOf(doc, heldBy('osr.class', actor.id), Number(actor.derived.level) || 1);
  return { actor, doc, sys: withTable(skillSystemOf(doc.data), src.table, src.advancement), st: skillStateOf(doc.data), level: src.level, boosts: skillBoostsOf(actor.effects) };
}

/**
 * A skill rolled: its system's dice, with the skill's value, the attribute (the one chosen, where
 * the skill lets it be chosen), any untrained penalty and the roller's modifier, against the
 * difficulty given or the system's target. `key` blank: the system's one Untrained row.
 */
tavern.actions.register('skill-roll', (ctx) => {
  const { actor, doc, sys, st, level, boosts } = skillContext(ctx);
  const key = String(ctx.args.key ?? '');
  const skill = key ? sys.skills.find((s) => s.key === key) : UNTRAINED;
  if (!skill) return { error: 'That skill is gone.' };
  const c = skillCheck(sys, skill, { rank: key ? st.ranks[key] ?? 0 : 0, level, abilities: actor.derived.abilities, attribute: ctx.args.attribute, dc: ctx.args.dc, modifier: ctx.args.modifier, boost: key ? boosts[skill.ref ?? key] : null });
  if (sys.attributes === 'score' && !c.attribute) return { error: 'Choose the attribute to roll under.' };
  const footer = c.parts.map((p) => `${p.label} ${p.base ? p.value : signed(p.value)}`);
  const card = {
    title: c.trained ? c.name : `${c.name} (untrained)`, subtitle: [doc.name, c.attribute ? ABILITY_ABBR[c.attribute] : ''].filter(Boolean).join(' · '),
    text: skill.description || undefined, source: cardSource(doc.id, formulaVars(actor)), rows: footerRows(footer),
  };
  const target = c.target;
  const judge = target === null || target === undefined ? null : ([r]) => {
    const ok = checkPasses(c.compare, r.total, target);
    const tone = ok ? 'success' : 'danger';
    return { tone, rows: [{ label: `${c.compare === 'lte' ? '≤' : '≥'} ${target}`, value: ok ? 'Success' : 'Failure', tone }, ...footerRows(footer)] };
  };
  return rolledCard(card, [{ formula: c.formula, label: c.name }], judge);
});

/** A rank bought with a point (`delta` 1), or taken back for one (-1), within the system's cap. */
tavern.actions.register('skill-rank', (ctx) => {
  const { doc, sys, st, level } = skillContext(ctx);
  const key = String(ctx.args.key ?? '');
  if (!sys.skills.some((s) => s.key === key)) return { error: 'That skill is gone.' };
  if (sys.advancement !== 'points') return { error: `${doc.name} improves by level, not by points.` };
  const rank = st.ranks[key] ?? 0;
  const up = Number(ctx.args.delta) > 0;
  if (up) {
    if (st.points < 1) return { error: `No ${doc.name} points to spend.` };
    const cap = rankCap(sys, level);
    if (rank >= cap) return { error: `${doc.name}: no skill goes above ${cap} rank${cap === 1 ? '' : 's'} at level ${level}.` };
  } else if (rank < 1) return { error: 'No ranks to take back.' };
  const ranks = { ...st.ranks, [key]: rank + (up ? 1 : -1) };
  if (!ranks[key]) delete ranks[key];
  tavern.documents.update(doc.id, [{ op: 'set', path: 'ranks', value: ranks }, { op: 'set', path: 'points', value: st.points + (up ? -1 : 1) }]);
  return { ok: true, rank: ranks[key] ?? 0 };
});

/** A class's skill point lines that name one of these systems, by system (only lines that advance it by points). */
function classPointLines(cls, systems) {
  const lines = skillPointLines(cls.data?.skillPoints).filter((l) => l.advancement === 'points');
  return systems.map((sys) => ({ sys, lines: lines.filter((l) => slugify(l.system) === systemSlug(sys)) })).filter((x) => x.lines.length);
}
const FORMULA = { resolve: resolveVars, evaluate: evaluateArithmetic };

/**
 * Skill points the character's classes owe their skill systems: for each class level not yet paid
 * (the system's `awarded`, by class), the class's line (`first` at level 1, `perLevel` after).
 * Idempotent, so it runs wherever grants are synced. What it gave, by system.
 */
function syncSkillPoints(actorId, actorDoc = null) {
  const all = heldAll(actorId);
  const systems = all.filter((d) => d.type === 'osr.skills' && d.parentId === actorId);
  if (!systems.length) return [];
  const actor = actorDoc ?? tavern.documents.get(actorId);
  const gains = new Map();
  for (const cls of all.filter((d) => d.type === 'osr.class' && d.parentId === actorId)) {
    const level = Number(cls.data.level) || 0;
    const vars = formulaVars(actor, cls);
    for (const { sys, lines } of classPointLines(cls, systems)) {
      const g = gains.get(sys.id) ?? { sys, points: 0, awarded: { ...skillStateOf(sys.data).awarded } };
      const from = g.awarded[cls.id] ?? 0;
      if (level <= from) continue;
      for (let l = from + 1; l <= level; l++) for (const line of lines) g.points += pointsAt(line, l, vars, FORMULA);
      g.awarded[cls.id] = level;
      gains.set(sys.id, g);
    }
  }
  const out = [];
  const changes = [];
  for (const g of gains.values()) {
    const st = skillStateOf(g.sys.data);
    changes.push({ id: g.sys.id, change: [{ op: 'set', path: 'points', value: st.points + g.points }, { op: 'set', path: 'awarded', value: g.awarded }] });
    out.push({ systemId: g.sys.id, name: g.sys.name, gained: g.points });
  }
  if (changes.length) tavern.documents.updateMany(changes);
  return out;
}

/** What a class's new level gives its skill systems, for the level-up panel. */
function skillGainsAt(actor, cls, level) {
  const vars = formulaVars(actor, cls);
  return classPointLines(cls, heldBy('osr.skills', actor.id))
    .map(({ sys, lines }) => ({ systemId: sys.id, name: sys.name, gained: lines.reduce((n, l) => n + pointsAt(l, level, vars, FORMULA), 0) }))
    .filter((g) => g.gained > 0);
}

/**
 * What a class's new level changed in the Automatic skill systems it sets the values of: each
 * skill whose value moved, for the level-up panel.
 */
function skillChangesAt(actor, cls, level) {
  const now = tavern.documents.get(actor.id) ?? actor;
  const abilities = now.derived?.abilities ?? {};
  const boosts = skillBoostsOf(now.effects);
  const classes = heldBy('osr.class', actor.id);
  const out = [];
  for (const doc of heldBy('osr.skills', actor.id)) {
    if (doc.parentId !== actor.id) continue;
    const src = skillSourceOf(doc, classes, level);
    if (src.classId !== cls.id || !src.table.length) continue;
    const sys = withTable(skillSystemOf(doc.data), src.table, src.advancement);
    if (sys.advancement !== 'auto') continue;
    const changes = sys.skills.map((s) => ({ name: s.name, from: skillCheck(sys, s, { level: level - 1, abilities, boost: boosts[s.ref] }).display, to: skillCheck(sys, s, { level, abilities, boost: boosts[s.ref] }).display }))
      .filter((c) => c.from !== c.to);
    if (changes.length) out.push({ systemId: doc.id, name: doc.name, changes });
  }
  return out;
}

/**
 * The systems of a level-up whose points must be spent before it closes (banking "spend"): those
 * with points left and a skill that can still take a rank.
 */
function pointsToSpend(actorId, rec) {
  const out = [];
  for (const g of rec?.skills ?? []) {
    const doc = tavern.documents.get(g.systemId);
    if (!doc || doc.parentId !== actorId) continue;
    const sys = skillSystemOf(doc.data);
    const st = skillStateOf(doc.data);
    if (sys.banking !== 'spend' || st.points < 1) continue;
    const cap = rankCap(sys, skillSourceOf(doc, heldBy('osr.class', actorId), 1).level);
    if (sys.skills.some((s) => (st.ranks[s.key] ?? 0) < cap)) out.push(`${doc.name} (${st.points})`);
  }
  return out;
}

// ---- spells ----
function castingContext(ctx) {
  const actor = charOf(ctx);
  const spell = heldDoc(ctx.args.itemId);
  const summary = actor.derived.casting?.[ctx.args.castingId];
  if (spell.type !== 'osr.spell' || !summary) tavern.actions.refuse('That spell or casting system is gone.');
  const holder = heldDoc(summary.holderId);
  const castings = castingsOf(holder);
  const entry = castings[summary.id];
  return { actor, spell, summary, holder, castings, entry };
}
const saveCastings = (holder, castings) => tavern.documents.update(holder.id, { data: { castings } });

/** The character's spellbooks and spells, as plain docs, for availability checks. */
function booksAndSpells(actorId) {
  return [...heldDocs(actorId, 'osr.container'), ...heldDocs(actorId, 'osr.spell')];
}

function castAction(ctx) {
  const { actor, spell, summary, holder, castings, entry } = castingContext(ctx);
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
  if (method.resource !== 'unlimited') saveCastings(holder, castings);
  const time = s.castingTimeValue > 0 ? `Casting time: ${s.castingTimeValue} ${s.castingTimeUnit}` : '';
  const undeclared = undeclaredNote(actor.id);
  return tavern.chat.card({
    // Its description's embeds become buttons on the card. Its source is the spell (so @effect finds the
    // spell's effects), and @level / @casterlevel are this spell's and this casting's.
    title: spell.name, subtitle: `Level ${level} · ${holder.name}`,
    text: s.description || undefined,
    source: cardSource(spell.id, { ...formulaVars(actor, spell), level, casterlevel: summary.castingLevel || formulaVars(actor, spell).casterlevel }),
    rows: [...footerRows([time, footer].filter(Boolean)), ...(undeclared ? [{ label: 'Combat', value: undeclared, tone: 'warning' }] : [])],
    // Who the caster targeted, for its embeds (@save, @attack) whoever presses them (a GM rolling the saves).
    ...posterTargets(),
  });
}
tavern.actions.register('cast', castAction);

tavern.actions.register('learn', (ctx) => {
  const { actor, spell, summary, holder, castings, entry } = castingContext(ctx);
  if (summary.method.acquisition !== 'book') return { error: 'This casting system does not learn from books.' };
  if (!spell.data.identified && ctx.user.role !== 'gm') return { error: 'Identify the spell first.' };
  const slug = spellSlug(spell);
  if (entry.learned.includes(slug)) return { error: 'Already learned.' };
  const books = heldBookIds(booksAndSpells(actor.id));
  if (!books.has(spell.parentId)) return { error: `${spell.name} must be in a spellbook you carry.` };
  const level = summary.baseLevel;
  if (entry.failedLearn.some((f) => f.slug === slug && f.level === level)) return { error: `You can try ${spell.name} again at your next level.` };
  const chance = learnChance(actor.derived.abilities, entry, homebrew());
  const name = spell.data.identified ? spell.name : spell.data.unidentifiedName || 'Unknown Spell';
  const { messageId } = tavern.chat.card({ title: `Learn ${name}`, subtitle: `${holder.name} · ${chance}% chance` });
  const roll = tavern.rolls.onCard(messageId, { formula: '1d100', label: 'Learn' });
  const ok = roll.total <= chance;
  entry.failedLearn = entry.failedLearn.filter((f) => f.slug !== slug);
  if (ok) entry.learned = [...entry.learned, slug]; else entry.failedLearn.push({ slug, level });
  castings[summary.id] = entry;
  saveCastings(holder, castings);
  tavern.chat.updateCard(messageId, { tone: ok ? 'success' : 'danger', rows: [{ label: `≤ ${chance}`, value: ok ? 'Learned' : 'Failed', tone: ok ? 'success' : 'danger' }] });
  return { ok };
});

// ---- class advancement ----
function activeClasses(actorId) {
  return heldDocs(actorId, 'osr.class', 'held').filter((x) => x.data.active !== false);
}

// A level-up's record, for the character sheet's level-up panel: what the level brought (HP, attack
// bonus, saves, before and after) and the class's Progression Choices for that level, with what each
// came up with. Kept in the package store's `levelUps` (by character, then class) until the player
// closes the panel with every choice made; only these actions write it.
const allLevelUps = () => { const v = tavern.store.get('levelUps'); return v && typeof v === 'object' ? v : {}; };
const levelUpOf = (actorId, classId) => allLevelUps()[actorId]?.[classId] ?? null;
function saveLevelUp(actorId, classId, rec) {
  const all = { ...allLevelUps() };
  const mine = { ...(all[actorId] ?? {}) };
  if (rec) mine[classId] = rec; else delete mine[classId];
  if (Object.keys(mine).length) all[actorId] = mine; else delete all[actorId];
  tavern.store.set('levelUps', all);
}
/** A level-up's choices still to make. */
const choicesLeft = (rec) => (rec?.steps ?? []).filter((s) => !rec.results?.[s.key]);
/** What a character's numbers are, to show before and after. */
const levelSnapshot = (a) => ({ hp: Number(a.data.hp?.max) || 0, attack: Number(a.derived?.attack?.value) || 0, saves: { ...(a.derived?.saves ?? {}) } });

// ---- a level-up's work after the roll, a step a run (core's jobs)
const LEVELUP_JOB = 'levelup-steps';
/** `<actor>|<class>` whose level-up job is under way: no second level until its record is in. */
const levellingUp = new Set();
tavern.actions.register('levelup', (ctx) => {
  const actor = charOf(ctx);
  const cls = heldDoc(ctx.args.itemId);
  if (cls.type !== 'osr.class') return { error: 'Not a class.' };
  const c = cls.data;
  const next = (c.levels ?? [])[Number(c.level) || 0];
  if (!next || (Number(c.xp) || 0) < next.xp) return { error: 'Not enough XP to level up.' };
  if (levellingUp.has(`${actor.id}|${cls.id}`)) return { error: 'The last level is still being worked out.' };
  const waiting = levelUpOf(actor.id, cls.id);
  if (choicesLeft(waiting).length) return { error: `Make level ${waiting.level}'s choices first.` };
  const unspent = pointsToSpend(actor.id, waiting);
  if (unspent.length) return { error: `Spend level ${waiting.level}'s skill points first: ${unspent.join(', ')}.` };
  const before = levelSnapshot(actor);
  const conMod = actor.derived.abilities.con.mod;
  const divisor = Math.max(1, activeClasses(actor.id).length);
  const newLevel = (Number(c.level) || 0) + 1;
  const hd = String(c.hitDice || 'd8').replace(/^d/i, '1d');
  const { messageId } = tavern.chat.card({ title: `${cls.name}: Level ${newLevel}`, subtitle: `${actor.name} · Hit Dice ${c.hitDice}` });
  const roll = tavern.rolls.onCard(messageId, { formula: hd, label: 'Hit points' });
  const gained = Math.max(1, Math.floor((roll.total + conMod) / divisor));
  quietly(() => tavern.documents.update(cls.id, [{ op: 'set', path: 'level', value: newLevel }])); // synced by the job's first step
  tavern.documents.update(actor.id, [{ op: 'inc', path: 'hp.max', by: gained }, { op: 'inc', path: 'hp.value', by: gained }]);
  tavern.chat.updateCard(messageId, { tone: 'success', rows: [{ label: 'HP gained', value: `+${gained}` }, { label: '', value: `CON ${signed(conMod)}${divisor > 1 ? ` · ÷${divisor} classes` : ''}` }] });
  // The rest is a job, a step a run (TM F108: each write to the character has core work its
  // values out again on this run's clock, and with the grants and the record one run went over
  // its 50 ms): the abilities the level reaches, what the level gives outright, then the record
  // the sheet's panel draws (before and after, and this level's Progression Choices).
  levellingUp.add(`${actor.id}|${cls.id}`);
  tavern.jobs.start(LEVELUP_JOB, ['grants', 'given', 'record'], { batch: 1, data: {
    actorId: actor.id, actorName: actor.name, classId: cls.id, className: cls.name, level: newLevel, before,
    hp: { roll: roll.total, conMod, divisor, gained },
  } });
  return { gained, level: newLevel };
});

tavern.hooks.on('job.batch', (e) => {
  if (e.name !== LEVELUP_JOB) return;
  const d = e.data ?? {};
  for (const step of e.items ?? []) {
    if (step === 'grants') {
      syncGrants(d.actorId); // the level was set quietly: this is its one sync
      const party = partyOf(d.actorId); // not in one: no session of theirs to log to
      if (party) logToSession(`**${d.actorName}** reached level ${d.level} as a ${d.className} (+${d.hp.gained} HP).`, ['level-up', characterTag(d.actorName)], party.id);
    } else if (step === 'given') {
      // Items the level gives outright go onto the character now, with a card saying so.
      const cls = tavern.documents.get(d.classId);
      const givenLines = Object.values(givenResults(levelSteps(cls?.data?.creation, d.level))).flatMap((r) => r.lines);
      if (!givenLines.length) continue;
      const { got, byHand } = applyLines(d.actorId, givenLines);
      tavern.chat.card({ title: `${d.actorName}: ${d.className} level ${d.level}`, subtitle: 'Given',
        rows: [{ label: 'Gained', value: got.join(', ') || 'Nothing' }, ...(byHand.length ? [{ label: 'For the GM to add', value: byHand.join('; '), tone: 'warning' }] : [])] });
    } else if (step === 'record') {
      const now = tavern.documents.get(d.actorId);
      const cls = tavern.documents.get(d.classId);
      if (!now || !cls) continue;
      const steps = levelSteps(cls.data.creation, d.level);
      const given = givenResults(steps);
      for (const r of Object.values(given)) r.applied = true;
      const after = levelSnapshot(now);
      saveLevelUp(d.actorId, d.classId, {
        classId: d.classId, className: d.className, level: d.level, at: Date.now(),
        hp: { ...d.hp, before: d.before.hp, after: after.hp },
        attack: { before: d.before.attack, after: after.attack },
        saves: { before: d.before.saves, after: after.saves },
        steps, results: given, partials: {},
        // Skill points the level gave (syncGrants paid them in): spent in the panel.
        skills: skillGainsAt(now, cls, d.level),
        // What the class's values by level changed in its Automatic skill systems.
        skillChanges: skillChangesAt(now, cls, d.level),
      });
    }
  }
});
tavern.hooks.on('job.done', (e) => {
  if (e.name === LEVELUP_JOB) levellingUp.delete(`${e.data?.actorId}|${e.data?.classId}`);
});

/**
 * One of a level-up's choices (`key`): a roll, a choice (`picks`) or a roll-or-choose go (`how`),
 * as the builder's steps work. A roll adds the step's modifier at the new level, with the player's
 * `bonus` if it asks for one. What it comes up with goes onto the character at once; text lines
 * are posted for the GM. `skip`: give it up (nothing).
 */
tavern.actions.register('levelup-step', (ctx) => {
  const actor = charOf(ctx);
  const rec = levelUpOf(actor.id, ctx.args.itemId);
  if (!rec) return { error: 'No level-up waiting for that class.' };
  const step = choicesLeft(rec).find((s) => s.key === ctx.args.key);
  if (!step) return { error: 'That choice is made.' };
  let left;
  if (ctx.args.skip) {
    rec.results = { ...rec.results, [step.key]: { lines: [], skipped: true } };
  } else {
    if (!step.table) return { error: `${stepTitle(step)} has no table. Ask the GM.` };
    const cls = tavern.documents.get(rec.classId);
    const { modifier, error: bad } = stepModifier(step, { ...formulaVars(actor, cls), classlevel: rec.level, level: rec.level }, ctx.args.bonus);
    if (bad) return { error: bad };
    const r = step.kind === 'either' ? eitherStep(ctx, rec, step, modifier) : takeStep(ctx, step, modifier);
    if (r.error) return r;
    if (step.kind !== 'either') rec.results = { ...rec.results, [step.key]: { lines: r.lines } };
    left = r.left;
  }
  // Done: onto the character, and a card saying what it gave.
  const done = rec.results?.[step.key];
  if (done && !done.applied) {
    const { got, byHand } = applyLines(actor.id, done.lines);
    done.applied = true;
    tavern.chat.card({ title: `${actor.name}: ${stepTitle(step)}`, subtitle: `${rec.className} level ${rec.level}`,
      rows: [
        { label: 'Gained', value: done.skipped ? 'Nothing (skipped)' : got.join(', ') || 'Nothing' },
        ...(byHand.length ? [{ label: 'For the GM to add', value: byHand.join('; '), tone: 'warning' }] : []),
      ] });
    syncGrants(actor.id);
  }
  saveLevelUp(actor.id, rec.classId, rec);
  return { ok: true, ...(left !== undefined ? { left } : {}) };
});

/** Close a level-up's panel for good: once every choice is made. */
tavern.actions.register('levelup-close', (ctx) => {
  const actor = charOf(ctx);
  const rec = levelUpOf(actor.id, ctx.args.itemId);
  if (!rec) return { ok: true };
  if (choicesLeft(rec).length) return { error: 'Make (or skip) every choice first.' };
  const unspent = pointsToSpend(actor.id, rec);
  if (unspent.length) return { error: `Spend your skill points first: ${unspent.join(', ')}.` };
  saveLevelUp(actor.id, rec.classId, null);
  return { ok: true };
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

// ---- abilities a class or ancestry grants, by level ----
// A Class or Ancestry holds its abilities as templates, each with the level that grants it
// (`grantLevel`). On a character the class keeps its templates (their effects don't reach the
// character: `passesEffects: false`, TM F103), and each one reached is copied onto the character beside it: marked `grantedBy` the
// class and `grantedFrom` the template. A class's level counts for its abilities; for an
// ancestry's, the character's level (their highest active class; a creature's own level).
// Copies come and go as the level does, and go with their template or their class.
const GRANTER_TYPES = ['osr.class', 'osr.ancestry'];
/** What a class or ancestry holds as templates, a copy of each given to the character as their level reaches it. */
const GRANTED_TYPES = ['osr.ability', 'osr.skills'];
const heldBy = (type, parentId) => heldDocs(parentId, type, 'held');

function syncGrants(actorId, most = Infinity) {
  const actor = actorId ? tavern.documents.get(actorId) : null;
  if (!actor || !['osr.character', 'osr.creature'].includes(actor.type)) return 0;
  const all = heldAll(actorId);
  const of = (type, parentId) => all.filter((d) => d.type === type && d.parentId === parentId);
  const classes = of('osr.class', actorId);
  const active = classes.filter((c) => c.data.active !== false);
  const ownLevel = active.length ? Math.max(...active.map((c) => Number(c.data.level) || 0)) : Number(actor.data.level) || 1;
  // A race-as-class class (B/X Elf), while active, is the ancestry: an ancestry the character
  // has grants nothing and its effects are off (switched back on when it's no longer set aside,
  // unless the switch was someone else's).
  const ancestries = of('osr.ancestry', actorId);
  const raceClass = active.some((c) => c.data.raceAsClass);
  // Setting aside reads their flags: fetched for those there are.
  if (ancestries.length) setAncestriesAside(tavern.documents.getMany(ancestries.map((a) => a.id)).filter(Boolean), raceClass);
  const granters = [...classes, ...(raceClass ? [] : ancestries)];
  // Abilities and skill systems alike: a copy of each template reached, beside the class.
  const owned = GRANTED_TYPES.flatMap((t) => of(t, actorId));
  const templates = new Set();
  const add = []; // [template, granter]
  const gone = new Set();
  for (const g of granters) {
    const level = g.type === 'osr.class' ? Number(g.data.level) || 0 : ownLevel;
    for (const t of GRANTED_TYPES.flatMap((type) => of(type, g.id))) {
      templates.add(t.id);
      const copies = owned.filter((a) => a.data.grantedFrom === t.id);
      if ((Number(t.data.grantLevel) || 1) <= level) { if (!copies.length) add.push([t, g]); }
      else for (const c of copies) gone.add(c.id);
    }
  }
  // Copies an ancestry set aside gave.
  if (raceClass) {
    const aside = new Set(ancestries.map((a) => a.id));
    for (const a of owned) if (a.data.grantedFrom && aside.has(a.data.grantedBy)) gone.add(a.id);
  }
  // A copy whose template has gone (deleted while this ran, or before).
  const granterIds = new Set(granters.map((g) => g.id));
  for (const a of owned) {
    if (a.data.grantedFrom && granterIds.has(a.data.grantedBy) && !templates.has(a.data.grantedFrom)) gone.add(a.id);
  }
  // `most`: no more copies than this in one run (a new character's come a few a run, each copy
  // being a write to the character that core works its values out for on the run's clock; TM
  // F108). The next sync makes the rest.
  if (add.length > most) add.length = Math.max(0, most);
  if (add.length) {
    // The templates' flags (their effects) come with them: read for these alone. All in one go.
    const full = new Map(tavern.documents.getMany(add.map(([t]) => t.id)).filter(Boolean).map((d) => [d.id, d]));
    // A skill system's copy starts with no ranks or points of its own (the class's points come after).
    const fresh = (t) => (t.type === 'osr.skills' ? { points: 0, ranks: {}, awarded: {} } : {});
    const entries = (withFlags) => add.map(([t, g]) => ({ id: t.id, type: t.type, name: t.name, data: { ...t.data, ...fresh(t), grantedBy: g.id, grantedFrom: t.id }, ...(withFlags ? { flags: full.get(t.id)?.flags ?? {} } : {}) }));
    try { tavern.documents.createMany(entries(true), { into: actorId }); } catch { tavern.documents.createMany(entries(false), { into: actorId }); }
  }
  if (gone.size) tavern.calls.many('documents.delete', [...gone].map((id) => [id]));
  try { syncSkillPoints(actorId, actor); } catch { /* points it can't write: the next sync pays them */ }
  return add.length + gone.size;
}

/**
 * An ancestry's effects off while a race-as-class class stands in for it, and back on after. Only
 * an ancestry these rules switched off (`flags.osr.setAside`) is switched on again: one the GM
 * switched off stays off.
 */
function setAncestriesAside(ancestries, aside) {
  for (const a of ancestries) {
    const mine = !!a.flags?.osr?.setAside;
    if (aside && a.data.effectsOn !== false && !mine) tavern.documents.update(a.id, { data: { effectsOn: false }, flags: { osr: { ...(a.flags?.osr ?? {}), setAside: true } } });
    else if (!aside && mine) tavern.documents.update(a.id, { data: { effectsOn: true }, flags: { osr: { ...(a.flags?.osr ?? {}), setAside: false } } });
  }
}

// ---- effect targets the campaign defines (TM F63): "Skill: Listen", "Resource: Ki" ----
// Skills and resource pools are named by the GM, so their effect targets can't be in the manifest.
// Core keeps the list with the campaign (`effects.defineTargets`); our copy is in the store, so it's
// only sent when it changes. A hook (a skill system made or changed, an archive imported: each
// document fires one) only adds that document's own keys: no scan, as hooks run inside others' work
// (making a character imports a class and its skill systems) and a scan of the campaign and every
// archive is slow. The whole list, campaign and archives (archive edits fire no hooks), is set
// again by a GM: deleting one, or opening or editing a Skill System or Resource sheet (its action).
const TARGETS_AREA = 'effectTargets';
/**
 * Documents of a type with their data: the campaign's, and every archive's the member may browse
 * (a class kept in an archive holds its skill systems there, not in the campaign). A few pages of
 * each at most, to keep within an action's calls.
 */
function everywhere(type) {
  const out = [...(tavern.documents.list({ type, data: true }) ?? [])];
  for (let offset = 0, page = 0; page < 3; page++, offset += 100) {
    let r = null;
    try { r = tavern.archives.search({ type, data: true, limit: 100, offset }); } catch { break; }
    const got = r?.entries ?? [];
    out.push(...got);
    if (got.length < 100 || offset + got.length >= (r?.total ?? 0)) break;
  }
  return out;
}
function effectTargetsNow() {
  const skills = new Map();
  for (const sys of everywhere('osr.skills')) for (const s of skillsOf(sys.data?.skills)) if (!skills.has(s.ref)) skills.set(s.ref, s.name);
  const pools = new Map();
  for (const r of everywhere('osr.resource')) {
    const slug = normalizeSlug(r.data?.identifier || r.name);
    if (slug && !pools.has(slug)) pools.set(slug, r.name);
  }
  return [
    ...[...skills].map(([key, name]) => ({ key: `data.bonuses.skill.${key}`, label: `Skill: ${name}`, group: 'Skills', types: ['osr.character'] })),
    ...[...pools].map(([slug, name]) => ({ key: `data.bonuses.resource.${slug}`, label: `Resource: ${name}`, group: 'Resources', types: ['osr.character'] })),
  ];
}
function refreshEffectTargets(full = false) {
  const had = tavern.store.get(TARGETS_AREA) ?? [];
  const byKey = new Map((full ? [] : had).map((t) => [t.key, t]));
  for (const t of effectTargetsNow()) byKey.set(t.key, t);
  const next = [...byKey.values()].sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label)).slice(0, 500);
  if (JSON.stringify(next) === JSON.stringify(had)) return next;
  try { tavern.effects.defineTargets(next); } catch { return had; /* a core without it: typed keys still work */ }
  tavern.store.set(TARGETS_AREA, next);
  return next;
}
/** A skill system's or resource's naming changed (not a class's copy on a character, not ranks): new targets added. */
const namesTargets = (doc, previous) => {
  if (doc?.type === 'osr.skills' && !doc.data?.grantedFrom) return !previous || doc.name !== previous.name || JSON.stringify(doc.data?.skills ?? null) !== JSON.stringify(previous.data?.skills ?? null);
  if (doc?.type === 'osr.resource') return !previous || doc.name !== previous.name || doc.data?.identifier !== previous.data?.identifier;
  return false;
};
const byGM = (actor) => actor?.role === 'gm';
/** One document's own targets: a skill system's skills, a resource's pool. */
const targetsOf = (doc) => (doc.type === 'osr.skills'
  ? skillsOf(doc.data?.skills).map((s) => ({ key: `data.bonuses.skill.${s.ref}`, label: `Skill: ${s.name}`, group: 'Skills', types: ['osr.character'] }))
  : [{ key: `data.bonuses.resource.${normalizeSlug(doc.data?.identifier || doc.name)}`, label: `Resource: ${doc.name}`, group: 'Resources', types: ['osr.character'] }]);
/** Add these to the campaign's list (those it has already: nothing sent). One store read, at most a send and a write. */
function addEffectTargets(targets) {
  const had = tavern.store.get(TARGETS_AREA) ?? [];
  const keys = new Set(had.map((t) => t.key));
  const fresh = targets.filter((t) => t.key && !keys.has(t.key));
  if (!fresh.length) return;
  const next = [...had, ...fresh].sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label)).slice(0, 500);
  try { tavern.effects.defineTargets(next); } catch { return; }
  tavern.store.set(TARGETS_AREA, next);
}
tavern.hooks.on('document.created', ({ doc }) => { if (namesTargets(doc)) { try { addEffectTargets(targetsOf(doc)); } catch { /* the GM's next visit sets them */ } } });
tavern.hooks.on('document.updated', ({ doc, previous }) => { if (namesTargets(doc, previous ?? {})) { try { addEffectTargets(targetsOf(doc)); } catch { /* as above */ } } });
// Gone: its skills go from the list when a GM deleted it (no copy's deletion counts).
tavern.hooks.on('document.deleted', ({ actor, doc }) => {
  if (!byGM(actor) || !((doc?.type === 'osr.skills' && !doc.data?.grantedFrom) || doc?.type === 'osr.resource')) return;
  try { refreshEffectTargets(true); } catch { /* as above */ }
});
/** The whole list again, as a GM sees everything (a Skill System or Resource sheet opened by one). */
tavern.actions.register('effect-targets', (ctx) => (ctx.user.role === 'gm' ? { count: refreshEffectTargets(true).length } : { count: 0 }));

// A rules set picked on the Home Brew page offers its calendar (Dolmenwood's: F89, ADR 0183). Core
// decides: a campaign that hasn't started keeping time takes it ('adopted'); otherwise the GM is
// asked, once per version of it ('offered', then 'answered'); 'current' when it's in use already.
tavern.actions.register('offer-calendar', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM can change the calendar.' };
  const id = RULESETS[String(ctx.args.ruleset ?? '')]?.calendar;
  return id ? { result: tavern.calendar.offer(id) } : { result: null };
});

tavern.actions.register('grants-sync', (ctx) => {
  mustEdit(ctx);
  return { changed: syncGrants(String(ctx.args.actorId || ctx.doc?.id || '')) };
});

/** The character (or creature) holding this class or ancestry, if one does. */
function granterActor(granterId) {
  const g = granterId ? tavern.documents.get(granterId) : null;
  return g && GRANTER_TYPES.includes(g.type) && g.parentId ? g.parentId : null;
}

/**
 * Core passes document events to our hooks at once, inside the call that caused them, and a run
 * inside another shares its 50 ms. An action that syncs grants itself (making a character imports a
 * class and each ability and skill system in it, a level-up sets the level) does its work `quietly`:
 * the hooks it sets off skip their own syncs meanwhile (nested runs are this same script, so they see
 * the flag), and it syncs once at the end.
 */
let quiet = 0;
const quietly = (fn) => { quiet++; try { return fn(); } finally { quiet--; } };
const hookGrants = (actorId) => { if (!quiet) syncGrants(actorId); };
const hookPoints = (actorId) => { if (!quiet) syncSkillPoints(actorId); };

// A toggle ability's effects apply only while it's on: `effectsOn` (what core goes by) follows `active`,
// for one made off (a class's copy, a new one), switched, or made a toggle. Made passive or active
// again, its effects apply. One write, and only when they differ.
function toggleEffects(doc, previous) {
  if (doc?.type !== 'osr.ability') return;
  const d = doc.data ?? {};
  let want = null;
  if (d.activation === 'toggle') want = !!d.active;
  else if (previous?.data?.activation === 'toggle') want = true;
  if (want === null || d.effectsOn === want) return;
  try { tavern.documents.update(doc.id, [{ op: 'set', path: 'effectsOn', value: want }]); } catch { /* not ours to change: the sheet's switch sets both */ }
}
tavern.hooks.on('document.created', ({ doc }) => toggleEffects(doc, null));
tavern.hooks.on('document.updated', ({ doc, previous }) => toggleEffects(doc, previous));

// However a class or ancestry and its abilities arrive on a character (the sheet's drop, an
// archive dropped straight on it, a move), grant what's reached as each template arrives.
tavern.hooks.on('document.created', ({ doc }) => {
  if (!doc?.parentId || quiet) return;
  try {
    if (GRANTER_TYPES.includes(doc.type)) { hookGrants(doc.parentId); return; }
    if (!GRANTED_TYPES.includes(doc.type) || doc.data?.grantedFrom) return; // a copy we made: nothing to do
    const actorId = granterActor(doc.parentId);
    if (actorId) hookGrants(actorId);
    // A skill system of the character's own: what their classes give it.
    else if (doc.type === 'osr.skills') hookPoints(doc.parentId);
  } catch { /* one that can't be written (no rights over it): the class's tab can sync it */ }
});

tavern.hooks.on('document.updated', ({ doc, previous }) => {
  if (!doc?.parentId) return;
  // A class or ancestry moved onto a character.
  if (GRANTER_TYPES.includes(doc.type) && doc.parentId !== previous?.parentId) { hookGrants(doc.parentId); return; }
  // A class's level (or its being active) changed: its abilities, and the ancestry's.
  if (doc.type === 'osr.class') {
    if (doc.data?.level !== previous?.data?.level || doc.data?.active !== previous?.data?.active || doc.data?.raceAsClass !== previous?.data?.raceAsClass) hookGrants(doc.parentId);
    else if (JSON.stringify(doc.data?.skillPoints ?? null) !== JSON.stringify(previous?.data?.skillPoints ?? null)) hookPoints(doc.parentId);
    return;
  }
  // A skill system: a class's template changed (its copies follow, keeping their ranks), or one's
  // identifier did (which classes pay it).
  if (doc.type === 'osr.skills') {
    const holder = tavern.documents.get(doc.parentId);
    if (holder && GRANTER_TYPES.includes(holder.type) && holder.parentId) {
      const keys = SKILL_DEFINITION_KEYS.filter((k) => k in (doc.data ?? {}) && JSON.stringify(doc.data[k]) !== JSON.stringify(previous?.data?.[k]));
      const ops = keys.map((k) => ({ op: 'set', path: k, value: doc.data[k] }));
      const renamed = doc.name !== previous?.name;
      if (ops.length || renamed) {
        for (const c of heldBy('osr.skills', holder.parentId)) {
          if (c.data.grantedFrom !== doc.id) continue;
          if (ops.length) tavern.documents.update(c.id, ops);
          if (renamed) tavern.documents.update(c.id, { name: doc.name });
        }
      }
      if (doc.data?.grantLevel !== previous?.data?.grantLevel) hookGrants(holder.parentId);
    } else if (holder && doc.data?.identifier !== previous?.data?.identifier) hookPoints(holder.id);
    return;
  }
  // Coins whose XP was given (the party's award, or the GM's tick): they join the No XP gold.
  if (doc.type === COIN_TYPE && (doc.data?.xpAwarded !== previous?.data?.xpAwarded || doc.data?.givesXp !== previous?.data?.givesXp)) { if (!coinQuiet) mergeCoins(doc.parentId); return; }
  // A template's level changed, in a class or ancestry a character has.
  if (doc.type === 'osr.ability' && doc.data?.grantLevel !== previous?.data?.grantLevel) {
    const holder = tavern.documents.get(doc.parentId);
    if (holder && GRANTER_TYPES.includes(holder.type) && holder.parentId) hookGrants(holder.parentId);
  }
});

// However a class or ancestry goes, its copies go too; and a template's copies go with it.
tavern.hooks.on('document.deleted', ({ doc }) => {
  if (GRANTED_TYPES.includes(doc?.type) && doc.parentId) {
    const holder = tavern.documents.get(doc.parentId);
    if (!holder || !GRANTER_TYPES.includes(holder.type) || !holder.parentId) return;
    for (const a of heldBy(doc.type, holder.parentId)) if (a.data.grantedFrom === doc.id) tavern.documents.delete(a.id);
    return;
  }
  if (!GRANTER_TYPES.includes(doc?.type) || !doc.parentId) return; // in a directory: it gave nothing
  // Its copies sit beside it, on the character.
  for (const a of GRANTED_TYPES.flatMap((t) => heldBy(t, doc.parentId))) if (a.data?.grantedBy === doc.id) tavern.documents.delete(a.id);
});


// ---- refresh: casting, resources and ability uses on a period (the game clock, a sheet's Refresh) ----
// Counts only what changed (something used, or prepared spells to clear), so time passing with
// everything full says nothing.
/**
 * What these periods restore on one character, as changes to make (`[{ id, change }]`): one call,
 * for everything it holds (its classes' castings, its resources, its abilities' uses).
 */
function characterRefresh(actor, periods) {
  const on = new Set(periods);
  const derived = actor.derived ?? {};
  const held = heldAll(actor.id);
  const byId = new Map(held.map((d) => [d.id, d]));
  const out = [];
  // Casting systems on a passing period regain slots and pool; preparing methods also clear their prepared list.
  const byHolder = new Map();
  for (const s of Object.values(derived.casting ?? {})) {
    if (s.method.resource === 'unlimited') continue;
    const holder = byId.get(s.holderId);
    if (!holder) continue;
    const castings = byHolder.get(s.holderId) ?? castingsOf(holder);
    const e = castingEntry(castings[s.id]);
    if (s.method.resource === 'perSpell') {
      // Each spell's uses come back on its own period (its level's allowance at the caster's level now).
      let reset = false;
      for (const [slug, st] of Object.entries(e.spellUses)) {
        if ((Number(st?.used) || 0) > 0 && on.has(s.usesMax?.[(Number(st.level) || 1) - 1]?.period)) { e.spellUses[slug] = { ...st, used: 0 }; reset = true; }
      }
      if (!reset) continue;
    } else if (s.method.period === 'perSpell') {
      // The class's Refresh table: only the spell levels whose period is passing regain their slots (and clear what was prepared in them).
      if (s.method.resource !== 'slots') continue;
      const levels = new Set((s.levelPeriods ?? []).map((p, i) => (on.has(p) ? i + 1 : 0)).filter(Boolean));
      if (!levels.size) continue;
      const spent = [...levels].some((l) => (Number(e.slotsUsed[l - 1]) || 0) > 0);
      const prepared = isPreparing(s.method) && e.prepared.some((x) => levels.has(x.slotLevel));
      if (!spent && !prepared) continue;
      e.slotsUsed = e.slotsUsed.map((n, i) => (levels.has(i + 1) ? 0 : n));
      if (isPreparing(s.method)) e.prepared = e.prepared.filter((x) => !levels.has(x.slotLevel));
    } else {
      if (!on.has(s.method.period)) continue;
      if (!(e.slotsUsed?.some((n) => n > 0) || e.pool?.used > 0 || (isPreparing(s.method) && e.prepared?.length))) continue;
      e.slotsUsed = [];
      e.pool.used = 0;
      if (isPreparing(s.method)) e.prepared = [];
    }
    castings[s.id] = e;
    byHolder.set(s.holderId, castings);
  }
  for (const [id, castings] of byHolder) out.push({ id, change: [{ op: 'set', path: 'castings', value: castings }] });
  for (const doc of held) {
    if (doc.type === 'osr.resource') {
      if (!on.has(doc.data.period)) continue;
      const slug = normalizeSlug(doc.data.identifier || doc.name);
      const max = (Number(doc.data.max) || 0) + (derived.resourceBonuses?.[slug]?.value ?? 0);
      if (Number(doc.data.value) !== max) out.push({ id: doc.id, change: [{ op: 'set', path: 'value', value: max }] });
    } else if (doc.type === 'osr.ability') {
      const max = derived.abilityUses?.[doc.id] ?? null;
      if (max === null || !on.has(doc.data.uses?.period) || doc.data.uses.value === max) continue;
      out.push({ id: doc.id, change: [{ op: 'set', path: 'uses.value', value: max }] });
    }
  }
  return out;
}

/** Make changes (`[{ id, change }]`) in one call; if core refuses the lot for one of them, one by one. How many were made. */
function writeChanges(changes) {
  if (!changes.length) return 0;
  try { tavern.documents.updateMany(changes); return changes.length; } catch { /* one can't be changed: the rest still can */ }
  let made = 0;
  for (const c of changes) { try { tavern.documents.update(c.id, c.change); made++; } catch { /* left as it was */ } }
  return made;
}

/**
 * What these periods restore on some actors (characters, and creatures among a party's members).
 * A run has 50 calls, and a day passing restores many things on each of a party: the actors are read
 * together, each one's holdings in one call, and the changes written together, a few actors at a
 * time (core works each changed actor out again inside the call). How many things changed.
 */
const REFRESH_CHUNK = 15;
function refreshActors(actorIds, periods) {
  const ids = [...new Set(actorIds)].filter(Boolean);
  if (!ids.length || !periods.length) return 0;
  let changed = 0;
  for (let i = 0; i < ids.length; i += REFRESH_CHUNK) {
    const changes = [];
    for (const actor of tavern.documents.getMany(ids.slice(i, i + REFRESH_CHUNK))) {
      if (actor?.type === 'osr.creature') changes.push(...creatureRefresh(actor, { periods }));
      else if (actor?.type === 'osr.character') changes.push(...characterRefresh(actor, periods));
    }
    for (let k = 0; k < changes.length; k += 100) changed += writeChanges(changes.slice(k, k + 100));
  }
  return changed;
}

/** A creature's uses and casts back for what passed, as a change to make (none: nothing to bring back). */
function creatureRefresh(actor, passed) {
  const changes = refreshCreatureData(actor?.data, passed);
  return changes ? [{ id: actor.id, change: Object.entries(changes).map(([path, value]) => ({ op: 'set', path, value })) }] : [];
}

// A creature's Round and Recharge uses come back as rounds start; Encounter ones (and any left
// spent from the last fight, and spells cast by the encounter) as a combat starts or ends. Only
// its combatants are read.
function refreshCombatants(data, passed) {
  const ids = [...new Set((data?.combatants ?? []).map((c) => c.actorId).filter(Boolean))].slice(0, 100);
  if (!ids.length) return;
  // Written together: a call each would run a big fight's round out of calls.
  writeChanges(tavern.documents.getMany(ids).flatMap((a) => (a?.type === 'osr.creature' ? creatureRefresh(a, passed) : [])));
}
tavern.hooks.on('combat.roundStarted', ({ doc, data }) => {
  refreshCombatants(data, { round: Number(data?.round) || 0, combatId: doc?.id });
  recordMelee(doc?.id, data);
});
tavern.hooks.on('combat.started', ({ data }) => refreshCombatants(data, { encounter: true }));
tavern.hooks.on('combat.ended', ({ doc, data }) => {
  refreshCombatants(data, { encounter: true });
  forgetMelee(doc?.id);
  forgetSurprise(doc?.id);
});

// When the game clock moves on (the clock menu's "A turn passes", a date chosen on the calendar,
// @refresh), each refresh period it crossed restores what it restores. A party's own time being
// loaded isn't time passing, and going back crosses nothing. With parties keeping their own time,
// it's that party's members; otherwise the world's clock, so every character. Actors core holds
// for the move (`held`: a time slip, stasis) live none of it and are skipped.
const CLOCK_PERIODS = Object.keys(REFRESH_PERIODS).filter((p) => p !== 'custom');
tavern.hooks.on('clock.changed', ({ crossed, partyId, reason, held }) => {
  if (reason === 'party') return;
  const heldIds = new Set(Array.isArray(held) ? held : []);
  const crossedUnit = (p) => (crossed ?? []).some((c) => c.unit === p && c.count > 0);
  const periods = CLOCK_PERIODS.filter(crossedUnit);
  // Creatures' Day, Week and Month uses and spell casts (a month by the calendar).
  const creaturePeriods = ['day', 'week', 'month'].filter(crossedUnit);
  if (!periods.length && !creaturePeriods.length) return;
  const party = partyId ? tavern.parties.get(partyId) : null;
  const ids = (party ? party.data.members ?? [] : tavern.documents.list({ type: 'osr.character' }).map((c) => c.id)).filter((id) => !heldIds.has(id));
  let changed = 0;
  if (periods.length && ids.length <= REFRESH_INLINE) changed += refreshActors(ids, periods);
  else if (periods.length) {
    // More actors than one run can read (the world's clock, in a campaign of many characters): a
    // job, a batch a run; its card comes when it's done.
    try { tavern.jobs.start(REFRESH_JOB, ids, { batch: REFRESH_CHUNK, data: { periods, party: party?.name ?? '' } }); }
    catch (e) { console.warn(`osr: couldn't start the refresh for ${ids.length} characters: ${e?.message ?? e}`); }
  }
  // Every creature's (they belong to no party), read in batches and written together.
  if (creaturePeriods.length) {
    const cids = tavern.documents.list({ type: 'osr.creature' }).map((c) => c.id).filter((id) => !heldIds.has(id));
    const changes = [];
    for (let i = 0; i < cids.length && i < 1000; i += 100) {
      for (const a of tavern.documents.getMany(cids.slice(i, i + 100))) if (a) changes.push(...creatureRefresh(a, { periods: creaturePeriods }));
    }
    for (let k = 0; k < changes.length; k += 100) changed += writeChanges(changes.slice(k, k + 100));
  }
  if (changed) timePassesCard(changed, [...periods, ...creaturePeriods], party?.name ?? '');
});

const REFRESH_INLINE = 30;
const REFRESH_JOB = 'clock-refresh';
function timePassesCard(changed, periods, partyName) {
  const when = tavern.clock.get()?.date?.text ?? '';
  tavern.chat.card({
    title: 'Time passes',
    subtitle: `${partyName ? `${partyName}: ` : ''}${changed} thing${changed === 1 ? '' : 's'} refreshed (${[...new Set(periods)].map((p) => (REFRESH_PERIODS[p] ?? SPELL_PERIODS[p]).toLowerCase()).join(', ')})${when ? `. ${when}` : ''}`,
  });
}
/** What a refresh job's batches have restored so far, by job (kept here: each batch is a run of this same script). */
const refreshTally = new Map();
tavern.hooks.on('job.batch', (e) => {
  if (e.name !== REFRESH_JOB) return;
  refreshTally.set(e.id, (refreshTally.get(e.id) ?? 0) + refreshActors(e.items ?? [], e.data?.periods ?? []));
});
tavern.hooks.on('job.done', (e) => {
  if (e.name !== REFRESH_JOB) return;
  const changed = refreshTally.get(e.id) ?? 0;
  refreshTally.delete(e.id);
  if (changed) timePassesCard(changed, e.data?.periods ?? [], e.data?.party ?? '');
});

// ---- the Tracker's plain timers (the GM's console, ui/tracker.js; shared/console.js) ----
// "The patrol is back in 3 turns": not effects (core times those), so kept here, by party, in the
// store's `timers` area as `{ id, label, endsAt, started, done? }`. The clock reaching one marks it
// done and logs it to the session (GMs read logs; a card would tell the players). Moving the clock
// back past one starts it again. Presets (`timerPresets`) are the Tracker's saved timers, chosen from its Presets dialog.
const TIMERS_MAX = 50;
const PRESETS_MAX = 200;
const allTimers = () => { const v = tavern.store.get('timers'); return v && typeof v === 'object' ? v : {}; };
const timersOf = (key) => (Array.isArray(allTimers()[key]) ? allTimers()[key] : []);
const saveTimers = (key, list) => tavern.store.set('timers', { ...allTimers(), [key]: list });
const timerPresets = () => { const v = tavern.store.get('timerPresets'); return Array.isArray(v) ? v : TIMER_PRESETS; };
const activePartyKey = (partyId) => timerKey(partyId ?? tavern.parties.active()?.id ?? null);

tavern.hooks.on('clock.changed', ({ partyId, reason }) => {
  const key = activePartyKey(partyId);
  const list = timersOf(key);
  if (!list.length) return;
  const { timers, ended, changed } = settleTimers(list, tavern.clock.get()?.clock ?? 0);
  if (!changed) return;
  saveTimers(key, timers);
  // A party's own time loaded isn't time passing: settle quietly.
  if (reason === 'party') return;
  if (ended.length) logToSession(`**Time's up:** ${ended.map((t) => t.label).join(', ')}.`, ['timer'], key === '_' ? null : key);
});

tavern.actions.register('timer', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM keeps timers.' };
  const a = ctx.args ?? {};
  const key = timerKey(typeof a.partyId === 'string' ? a.partyId : null);
  const now = tavern.clock.get()?.clock ?? 0;
  const list = timersOf(key);
  if (a.op === 'add') {
    const seconds = timerSeconds(a.amount, a.unit);
    const label = String(a.label ?? '').trim().slice(0, 80);
    if (!label) return { error: 'Name the timer.' };
    if (!seconds) return { error: 'How long?' };
    if (list.length >= TIMERS_MAX) return { error: `At most ${TIMERS_MAX} timers a party. Clear some that are done.` };
    const t = { id: `t${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, label, started: now, endsAt: now + seconds };
    saveTimers(key, [...list, t]);
    return { timer: t };
  }
  if (a.op === 'remove') { saveTimers(key, list.filter((t) => t.id !== a.id)); return { ok: true }; }
  if (a.op === 'clear-done') { saveTimers(key, list.filter((t) => !t.done)); return { ok: true }; }
  if (a.op === 'extend') {
    const seconds = timerSeconds(a.amount, a.unit);
    if (!seconds) return { error: 'How long?' };
    const next = list.map((t) => (t.id === a.id ? { ...t, endsAt: Math.max(now, Number(t.endsAt) || now) + seconds, done: false } : t));
    saveTimers(key, settleTimers(next, now).timers);
    return { ok: true };
  }
  if (a.op === 'preset-save') {
    const label = String(a.label ?? '').trim().slice(0, 80);
    if (!label || !timerSeconds(a.amount, a.unit)) return { error: 'A preset needs a name and a length.' };
    const presets = timerPresets().filter((p) => p.label.toLowerCase() !== label.toLowerCase());
    if (presets.length >= PRESETS_MAX) return { error: `At most ${PRESETS_MAX} presets.` };
    tavern.store.set('timerPresets', [...presets, { id: `p${Date.now().toString(36)}`, label, amount: Number(a.amount), unit: a.unit }]);
    return { ok: true };
  }
  if (a.op === 'preset-remove') { tavern.store.set('timerPresets', timerPresets().filter((p) => p.id !== a.id)); return { ok: true }; }
  return { error: 'No such timer step.' };
});

// A sheet's own Refresh buttons: restore one period now, without the clock moving.
tavern.actions.register('refresh', (ctx) => {
  if (ctx.doc?.type !== 'core.party') mustEdit(ctx);
  const period = String(ctx.args.period ?? 'day');
  const target = ctx.doc ?? tavern.parties.active();
  const ids = target?.type === 'core.party' ? target.data.members ?? [] : target ? [target.id] : [];
  const changed = refreshActors(ids, [period]);
  if (target?.type === 'core.party' || !ctx.doc) tavern.chat.card({ title: `Refresh: ${period}`, subtitle: `${changed} things refreshed.` });
  return { changed };
});

// ---- the party's XP award (shares per retainer; deposits into each character's Awarded XP) ----
export const SHARES = { none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5, '3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1 };
const shareOf = (v, d = 1) => (typeof v === 'string' && v in SHARES ? SHARES[v] : d);

/** perHead = floor(total / headcount); each gets floor(perHead x share). Prime Requisite applies later, as they distribute. */
export function splitXp(total, members) {
  const perHead = Math.floor(total / Math.max(1, members.length));
  return members.map((m) => ({ id: m.id, name: m.name, xp: Math.floor(perHead * m.xpShare) }));
}

/**
 * Who shares a party's XP and loot: its members, and the retainers travelling with them (companions
 * in the `retainer` role, of a member still in it), characters or creatures. Retainers take their
 * shares from the party sheet (`flags.osr.retainers`); so does a member still marked `retainer`
 * there, from before retainers were companions. One read, however many.
 */
function partyPeople(party) {
  const splits = party.flags?.osr?.retainers ?? {};
  const memberIds = party.data.members ?? [];
  const retainerIds = (party.data.companions ?? []).filter((c) => c.role === 'retainer' && memberIds.includes(c.with)).map((c) => c.actorId);
  const hired = new Set(retainerIds);
  const ids = [...new Set([...memberIds, ...retainerIds])].slice(0, 100);
  return (ids.length ? tavern.documents.getMany(ids) : []).filter((a) => a && (a.type === 'osr.character' || a.type === 'osr.creature')).map((a) => {
    const retainer = hired.has(a.id) || (splits[a.id]?.retainer ?? false);
    return {
      id: a.id, name: a.name, character: a.type === 'osr.character', retainer,
      xpShare: retainer ? shareOf(splits[a.id]?.xpShare) : 1, lootShare: retainer ? shareOf(splits[a.id]?.lootShare) : 1,
      treasureXp: a.derived?.treasure?.unawardedXp ?? 0,
    };
  });
}

// ---- loot: coins shared out by loot share ----

/** Core's coins (the GM's denominations): smallest first, each one's rate in the smallest. */
function coinKind() {
  let kind = null;
  try { kind = tavern.currency.kinds().find((k) => k.id === COIN_KIND) ?? null; } catch { kind = null; }
  const denoms = (kind?.denominations ?? []).map((d) => ({ id: d.id, rate: Number(d.rate) || 0 })).filter((d) => d.rate > 0);
  return { denoms, rates: Object.fromEntries(denoms.map((d) => [d.id, d.rate])), base: denoms[0]?.id ?? null };
}
/** The whole coin to split down to: the one asked for, else gold, else the smallest. */
const splitDen = (kind, den) => (kind.rates[den] ? den : kind.rates.gp ? 'gp' : kind.base);

/**
 * The coins still earning XP on a party's characters, pooled and shared out by loot share in whole
 * coins of `splitIn`: who holds what (`held`), who's owed what (`amounts`), and who pays whom. What
 * can't be split evenly stays with whoever holds it.
 */
function planCoins(people, heldOf, kind, splitIn) {
  const held = {};
  for (const p of people) held[p.id] = p.character ? heldOf(p.id).filter((d) => d.type === COIN_TYPE && coinOwesXp(d.data)).reduce((n, d) => n + stackValue(d.data, kind.rates), 0) : 0;
  const found = Object.values(held).reduce((n, v) => n + v, 0);
  const den = splitDen(kind, splitIn);
  const { amounts, left } = shareCoins(found, people.map((p) => ({ id: p.id, share: p.lootShare })), kind.rates[den] ?? 1);
  return { found, held, amounts, left, splitIn: den, transfers: coinTransfers(held, amounts) };
}

/** Pay each move (in the smallest unit; core makes change), quietly. The moves that failed, saying why. */
function payMoves(moves, kind, nameOf) {
  const failed = [];
  coinsQuietly(() => {
    for (const m of moves) {
      try { tavern.currency.pay(m.from, m.amount, kind.base, { to: m.to }); m.paid = true; }
      catch (e) { failed.push(`${valueText(m.amount, kind.denoms)} from ${nameOf(m.from)} to ${nameOf(m.to)}: ${e?.message ?? e}`); }
    }
  });
  return failed;
}

/** Whether a member may spend an actor's coins: a GM, or someone who can edit them. */
function maySpend(ctx, actorId) {
  if (ctx.user.role === 'gm') return true;
  let a = null;
  try { a = tavern.documents.accessOf(actorId, ctx.user.id); } catch { a = null; }
  const level = typeof a === 'string' ? a : a?.[ctx.user.id];
  return level === 'edit' || level === 'owner';
}

// ---- the party's XP pool: the GM awards XP through play (the party sheet, `@xp`); it waits there,
// beside the treasure the members carry, until Distribute XP pays both out at once.

/** A party's pending awards: `[{ id, at, xp, label, session }]`, oldest first. */
function xpPool(partyId) {
  const all = tavern.store.get('xpPool') ?? {};
  return Array.isArray(all[partyId]) ? all[partyId] : [];
}
function setXpPool(partyId, list) {
  const all = { ...(tavern.store.get('xpPool') ?? {}) };
  if (list.length) all[partyId] = list; else delete all[partyId];
  tavern.store.set('xpPool', all);
}

tavern.actions.register('preview-xp', (ctx) => {
  if (!ctx.doc || ctx.doc.type !== 'core.party') return { error: 'Open this from a party.' };
  const people = partyPeople(ctx.doc);
  const members = people.filter((p) => p.character);
  const treasure = members.reduce((n, m) => n + m.treasureXp, 0);
  const awarded = xpPool(ctx.doc.id).reduce((n, e) => n + e.xp, 0);
  const kind = ctx.args?.coins ? coinKind() : null;
  const coins = kind?.base ? planCoins(people, heldAll, kind, ctx.args.splitIn) : null;
  return { treasure, awarded, total: treasure + awarded, split: splitXp(treasure + awarded, members), members, ...(coins ? { coins } : {}) };
});

// ---- sessions (TM ADR 0141): each party plays its own; what happens goes in its session's log ----

/** A party's session being played: its newest Active one, else its newest in Prep (as core logs). */
function partySession(partyId) {
  if (!partyId || !tavern.sessions?.list) return null;
  const first = (status) => (tavern.sessions.list({ partyId, status }) ?? [])[0];
  return first('active') ?? first('prep') ?? null;
}

/** The party a character travels with: as a member, or as a member's companion (a retainer). */
function partyOf(actorId) {
  for (const p of tavern.documents.list({ type: 'core.party' })) {
    const party = tavern.documents.get(p.id);
    if (party?.data?.members?.includes(actorId) || party?.data?.companions?.some((c) => c.actorId === actorId)) return party;
  }
  return null;
}

/** A character as a log tag (`character/Aldo`): a `/` in a name would make a level of its own. */
const characterTag = (name) => `character/${String(name).replace(/\//g, '-').trim() || 'Unnamed'}`;

/** Log to a party's session (else the active party's). The entry, or null with none open. Never throws. */
function logToSession(message, tags, partyId) {
  try { return tavern.sessions?.addLog?.({ message, tags, ...(partyId ? { partyId } : {}) }) ?? null; } catch { return null; }
}

/**
 * Award XP to a party's pool (nothing reaches the characters yet): `amount`, and what for. Logged
 * to the session being played. The pending award, or `{ error }`.
 */
function poolXp(party, amount, label = '') {
  const xp = Math.floor(Number(amount) || 0);
  if (xp <= 0) return { error: 'Award a number of XP above 0.' };
  if (xp > 10_000_000) return { error: 'That is more XP than any party needs.' };
  const pool = xpPool(party.id);
  if (pool.length >= 200) return { error: 'The party has 200 awards waiting: distribute them first.' };
  const text = String(label ?? '').trim().slice(0, 120);
  const logged = logToSession(`**Experience awarded to the party:** ${xp} XP${text ? ` for ${text}` : ''} (waiting to be distributed).`, ['xp'], party.id);
  const entry = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), xp,
    ...(text ? { label: text } : {}), session: logged?.sessionId ?? partySession(party.id)?.id ?? null };
  setXpPool(party.id, [...pool, entry]);
  return { ...entry, pending: pool.reduce((n, e) => n + e.xp, 0) + xp };
}

/**
 * Distribute a party's XP: its pool of awards plus the members' treasure still owed XP, split by
 * share into each character's Awarded XP. The treasure is marked XP Awarded and the pool emptied.
 * Logged in the ledger and the session log.
 */
function distributeXp(party, opts = {}) {
  const people = partyPeople(party);
  const members = people.filter((p) => p.character);
  if (!members.length) return { error: 'The party has no characters.' };
  const awards = xpPool(party.id);
  const awarded = awards.reduce((n, e) => n + e.xp, 0);
  const treasure = members.reduce((n, m) => n + m.treasureXp, 0);
  const total = treasure + awarded;
  if (total <= 0) return { error: 'There is no XP to distribute.' };
  const split = splitXp(total, members);
  // What each carries (a read each), for the marking and the coins.
  const carried = new Map(people.map((p) => [p.id, heldAll(p.id)]));
  const heldOf = (id) => carried.get(id) ?? [];
  const kind = opts.coins ? coinKind() : null;
  const coins = kind?.base ? planCoins(people, heldOf, kind, opts.splitIn) : null;
  const text = (v) => valueText(v, kind?.denoms ?? []);
  const gains = split.filter((s) => s.xp > 0);
  if (gains.length) tavern.documents.updateMany(gains.map((s) => ({ id: s.id, change: [{ op: 'inc', path: 'xp.pending', by: s.xp }] })));
  // The treasure has been paid out as XP: mark it XP Awarded, so it isn't counted again. Coins on a
  // creature retainer too, when the coins are shared out (they've had their share of the pool).
  const marks = people.flatMap((p) => heldOf(p.id).filter((d) => (d.type === 'osr.treasure' ? p.character : d.type === COIN_TYPE && (p.character || !!coins))
    && d.data.givesXp !== false && !d.data.xpAwarded));
  const nameOf = (id) => people.find((p) => p.id === id)?.name ?? 'someone';
  let failed = [];
  coinsQuietly(() => {
    for (let i = 0; i < marks.length; i += 100) tavern.documents.updateMany(marks.slice(i, i + 100).map((d) => ({ id: d.id, change: [{ op: 'set', path: 'xpAwarded', value: true }] })));
    // Marked first, so whatever coins move are No XP already.
    if (coins) failed = payMoves(coins.transfers, kind, nameOf);
  });
  // Marked coins join the No XP gold beside them.
  try { mergeCoinsIn([...new Set(marks.filter((d) => d.type === COIN_TYPE).map((d) => d.parentId))]); } catch { /* they stay two stacks */ }
  setXpPool(party.id, []);
  const coinSplit = coins ? people.filter((p) => coins.amounts[p.id] > 0).map((p) => ({ id: p.id, name: p.name, amount: coins.amounts[p.id] })) : [];
  const coinText = !coins ? '' : coins.found > 0
    ? ` Coins shared (${text(coins.found)}): ${coinSplit.map((c) => `${c.name} ${text(c.amount)}`).join(' · ')}${coins.left ? `; ${text(coins.left)} stayed with whoever held it` : ''}.`
    : ' There were no coins still earning XP to share.';
  // The session log (TM ADR 0141): this party's session being played (Active, else Prep).
  const logged = logToSession(`**Experience distributed:** ${total} XP (${treasure} from treasure, ${awarded} awarded). `
    + split.map((s) => `${s.name} ${s.xp}`).join(' · ') + coinText, ['xp', ...split.map((s) => characterTag(s.name))], party.id);
  // `monster` is the awarded XP (named so before the pool, when it was creatures' XP).
  const entry = { at: Date.now(), session: logged?.sessionId ?? partySession(party.id)?.id ?? null, treasure, monster: awarded, total, split, marked: marks.length, awards,
    ...(coins ? { coins: { found: coins.found, text: text(coins.found), splitIn: coins.splitIn, split: coinSplit.map((c) => ({ ...c, text: text(c.amount) })), left: coins.left } } : {}) };
  // By party, inside the area: a party's id isn't always a store key (core allows letters, digits, _).
  const all = tavern.store.get('ledger') ?? {};
  tavern.store.set('ledger', { ...all, [party.id]: [...(all[party.id] ?? []), entry].slice(-100) });
  const coinOf = (id) => (coins?.amounts[id] > 0 ? ` · ${text(coins.amounts[id])}` : '');
  const rows = [...split.map((s) => ({ label: s.name, value: `${s.xp} XP${coinOf(s.id)}` })),
    ...people.filter((p) => !p.character && coins?.amounts[p.id] > 0).map((p) => ({ label: p.name, value: text(coins.amounts[p.id]) })),
    ...failed.map((f) => ({ label: "Couldn't move", value: f }))];
  tavern.chat.card({ title: 'Experience distributed', subtitle: `${total} XP: ${treasure} from treasure, ${awarded} awarded.${coins?.found ? ` ${text(coins.found)} in coins shared out.` : ''}`, rows });
  return { ...entry, ...(failed.length ? { failed } : {}) };
}

/**
 * One of a party's people shares coins out by loot share (money from selling treasure, say): `amount`
 * of `denomination` from their purse, in whole coins of `splitIn` (else that denomination). Each
 * other member and retainer is paid their share; the one sharing keeps theirs and what's left over.
 */
function shareOut(party, ctx) {
  const people = partyPeople(party);
  const from = people.find((p) => p.id === String(ctx.args?.from ?? ''));
  if (!from) return { error: 'Share coins from a member or retainer of this party.' };
  if (!maySpend(ctx, from.id)) return { error: `You can't spend ${from.name}'s coins.` };
  const kind = coinKind();
  if (!kind.base) return { error: 'There are no coins set up (Home Brew > Currency).' };
  const den = String(ctx.args?.denomination ?? 'gp');
  if (!kind.rates[den]) return { error: `There's no ${den} coin.` };
  const n = Math.floor(Number(ctx.args?.amount) || 0);
  if (n <= 0) return { error: 'Share an amount above 0.' };
  if (n > 1e9) return { error: 'That is more than anyone carries.' };
  const value = n * kind.rates[den];
  let has = 0;
  try { has = tavern.currency.purse(from.id)?.kinds?.[COIN_KIND]?.total ?? 0; } catch { has = 0; }
  const text = (v) => valueText(v, kind.denoms);
  if (has < value) return { error: `${from.name} holds ${text(has)} in coins, less than ${n} ${den}.` };
  if (!people.some((p) => p.id !== from.id && p.lootShare > 0)) return { error: 'There is no one to share with.' };
  const splitIn = kind.rates[ctx.args?.splitIn] ? String(ctx.args.splitIn) : den;
  const { amounts, left } = shareCoins(value, people.map((p) => ({ id: p.id, share: p.lootShare })), kind.rates[splitIn]);
  const moves = people.filter((p) => p.id !== from.id && amounts[p.id] > 0).map((p) => ({ from: from.id, to: p.id, amount: amounts[p.id] }));
  if (!moves.length) return { error: `${n} ${den} doesn't make a whole ${splitIn} each: split it down to smaller coins.` };
  const nameOf = (id) => people.find((p) => p.id === id)?.name ?? 'someone';
  const failed = payMoves(moves, kind, nameOf);
  const paid = moves.filter((m) => m.paid);
  const kept = value - paid.reduce((t, m) => t + m.amount, 0);
  logToSession(`**${from.name} shared ${n} ${den}** by loot share: ${paid.map((m) => `${nameOf(m.to)} ${text(m.amount)}`).join(' · ') || 'nothing moved'}; ${from.name} keeps ${text(kept)}.`,
    ['treasure', characterTag(from.name), ...paid.map((m) => characterTag(nameOf(m.to)))], party.id);
  tavern.chat.card({ title: `${from.name} shares ${n} ${den}`, subtitle: `By loot share, in whole ${splitIn}.`,
    rows: [...paid.map((m) => ({ label: nameOf(m.to), value: text(m.amount) })), { label: `${from.name} keeps`, value: text(kept) }, ...failed.map((f) => ({ label: "Couldn't move", value: f }))] });
  return { value, amounts, left, kept, moved: paid.length, text: { kept: text(kept) }, ...(failed.length ? { failed } : {}) };
}

/**
 * The party an action is for: the party sheet's own (core gives it to anyone who can see the
 * party, with `ctx.access`: TM F109), or (the GM's console in the Sessions window, whose pages have
 * no document) the party its args name, for a GM only.
 */
const partyFrom = (ctx) => {
  if (ctx.doc?.type === 'core.party') return ctx.doc;
  if (ctx.user?.role !== 'gm' || typeof ctx.args?.partyId !== 'string') return null;
  const p = tavern.parties.get(ctx.args.partyId);
  return p?.type === 'core.party' ? p : null;
};

tavern.actions.register('award-xp', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM awards XP.' };
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  return poolXp(party, ctx.args.amount, ctx.args.label);
});

tavern.actions.register('unaward-xp', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM takes back XP.' };
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  const pool = xpPool(party.id);
  const gone = pool.find((e) => e.id === ctx.args.id);
  if (!gone) return { error: 'That award has already gone.' };
  setXpPool(party.id, pool.filter((e) => e !== gone));
  logToSession(`**Experience award withdrawn:** ${gone.xp} XP${gone.label ? ` for ${gone.label}` : ''}.`, ['xp'], party.id);
  return { removed: gone.id };
});

tavern.actions.register('distribute-xp', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM distributes XP.' };
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  return distributeXp(party, { coins: !!ctx.args?.coins, splitIn: ctx.args?.splitIn });
});

// Any of a party's people shares coins out (their own: a GM, anyone's).
// ---- splitting a stack (an inventory item's card ▸ Split): `amount` of it becomes a stack of its own ----
/** The actor at the top of what holds a document (the character whose pack holds the pouch), or null. */
function topHolder(doc) {
  let d = doc;
  for (let n = 0; d?.parentId && n < 12; n++) d = tavern.documents.get(d.parentId);
  return d && d.id !== doc.id ? d : null;
}
tavern.actions.register('split-stack', (ctx) => {
  const item = tavern.documents.get(String(ctx.args.itemId ?? ''));
  if (!item?.parentId) return { error: 'That item is gone.' };
  if (item.type === 'osr.container') return { error: 'A container can’t be split.' };
  const quantity = Math.trunc(Number(item.data?.quantity) || 0);
  const amount = Math.trunc(Number(ctx.args.amount) || 0);
  if (quantity < 2) return { error: `There is only one ${item.name}.` };
  if (amount < 1 || amount >= quantity) return { error: `Split off between 1 and ${quantity - 1}.` };
  const holder = topHolder(item);
  if (!holder || !maySpend(ctx, holder.id)) return { error: 'You can’t change what they carry.' };
  const [copyId] = tavern.documents.copy([item.id], { into: item.parentId });
  if (!copyId) return { error: 'The new stack couldn’t be made.' };
  // The same coins or treasure, in two stacks: not news for the treasure log.
  if (item.type === COIN_TYPE || item.type === 'osr.treasure') {
    quietTreasure.set(copyId, [quantity, amount]);
    quietTreasure.set(item.id, quantity - amount);
  }
  tavern.documents.update(copyId, [{ op: 'set', path: 'quantity', value: amount }]);
  tavern.documents.update(item.id, [{ op: 'set', path: 'quantity', value: quantity - amount }]);
  return { ok: true, id: copyId };
});

tavern.actions.register('share-coins', (ctx) => {
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  return shareOut(party, ctx);
});

// ---- creature and vehicle rolls and derived values (their sheets: ui/creature.js, ui/vehicle.js) ----
tavern.rolls.register('damage', (doc, ctx) => {
  const row = doc.data.attacks?.[ctx.row ?? 0];
  return { formula: row?.attackDamage || '1d6', label: `${row?.attackName || 'Attack'} damage` };
});
tavern.rolls.register('hitdice', (doc) => ({ formula: doc.data.hpDice || '1d8', label: `${doc.name} hit points` }));
tavern.documents.prepare('osr.vehicle', (doc) => {
  let cargo = 0;
  const coin = coinWeightOf(homebrew());
  for (const h of doc.held ?? []) cargo += unitWeight(h, coin) * (Number(h.data.quantity) || 1);
  return { cargoLoad: cargo, speeds: speedsOf(doc.data.movement, homebrew().movementRules, homebrew().exploredMultiplier) };
});

// A creature's worked-out values in the character's shape (level, AC, saves by key), so embeds,
// attacks and saves read every actor the same way. What it carries weighs in the campaign's weight
// unit (containers' Weight Reduction applied, as for characters); its sheet sees container contents
// as `held` (the manifest's `sheetHolds: "all"`, TM F106), as the character sheet does.
tavern.documents.prepare('osr.creature', (doc) => {
  const held = doc.held ?? [];
  return {
    level: Number(doc.data.level) || 0,
    ac: { value: Number(doc.data.ac) || 0 },
    saves: creatureSaves(doc.data.saves, creatureSaveRow(homebrew().creatureSaves, doc.data.level)),
    speeds: meleeSpeeds(withSpeedBonuses(speedsOf(doc.data.movement, homebrew().movementRules, homebrew().exploredMultiplier), speedBonusesOf(doc.effects)), meleeMarkOf(doc.effects)),
    melee: meleeMarkOf(doc.effects) ?? '',
    carriedWeight: Math.round(carriedWeight(doc.id, held, coinWeightOf(homebrew())) * 100) / 100,
  };
});

// A spell's level where the `level` value embed looks (`derived.level`, as on actors): `@level` in a
// spell's text is the spell's level, and in an ability's or skill's (which have none) its holder's.
tavern.documents.prepare('osr.spell', (doc) => ({ level: Number(doc.data.level) || 0 }));

// ---- embeds (ADR 0111): the original's enrichers, @attack / @damage / @heal / @save, and B/X extras ----
const ACTOR_TYPES = new Set(['osr.character', 'osr.creature']);

/** The actor an embed acts for: the text's document if it's an actor, else the actor holding it (a spell in a book). */
function embedContext(ctx) {
  let doc = ctx.doc ? tavern.documents.get(ctx.doc.id) ?? ctx.doc : null;
  const item = doc && !ACTOR_TYPES.has(doc.type) ? doc : null;
  for (let hops = 0; doc && !ACTOR_TYPES.has(doc.type) && hops < 6; hops++) doc = doc.parentId ? tavern.documents.get(doc.parentId) : null;
  return { actor: doc && ACTOR_TYPES.has(doc.type) ? doc : null, item };
}
const needActor = (actor) => { if (!actor) tavern.actions.refuse('Speak as a character (or open its sheet) to use this.'); return actor; };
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
/** The targets' actors, in the targets' order (null for a token with none): one call, not one a target. */
function targetDocs(targets) {
  const byId = docsById(targets.map((t) => t.actorId).filter(Boolean));
  return targets.map((t) => (t.actorId ? byId.get(t.actorId) ?? null : null));
}
/** Mark several of a card's target rows (`[[messageId, index, change]]`) in one call; one by one if the batch is refused. */
function updateTargets(rows) {
  if (!rows.length) return;
  try { tavern.calls.many('chat.updateTarget', rows); return; } catch { /* it stops at the first refused: the rest one by one */ }
  for (const r of rows) { try { tavern.chat.updateTarget(...r); } catch { /* that row stays unmarked */ } }
}

/** A roll for one of a card's targets: on its row when the member may roll for it, else worked out on the server and shown as text. */
function rollForTarget(messageId, index, formula, label) {
  try {
    const r = tavern.rolls.onCard(messageId, { formula, label, target: index });
    return { total: r.total, shown: true };
  } catch {
    return { total: tavern.rolls.evaluate(formula).total, shown: false };
  }
}

/** Buttons that apply a rolled amount to the presser's targets at the moment they press (the original's Apply). */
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
  return appliedResult(tavern.targets.apply([change], { label: kind === 'heal' ? `Healed ${n}` : `${n} damage` }));
});

/**
 * What a card's Apply did, for the presser: how many it changed, and why any were refused. Tavern
 * Moot's own rule decides who may change what: a GM anything, a player what they can edit, plus
 * creatures (the system holds their write grant).
 */
function appliedResult(results) {
  if (!results.length) return { error: 'Target someone first: Apply uses your targets as you press it.' };
  const refused = results.filter((r) => r.refused);
  const why = refused.map((r) => r.refused).join('; ');
  if (refused.length === results.length) return { error: why };
  return { applied: results.length - refused.length, ...(refused.length ? { error: `Not applied: ${why}` } : {}) };
}

// `@status` and `@effect` are core's embeds (ADR 0168): a spell's card names the spell as its
// `source`, with the levels it was cast at, so their effects and `@level` read from it.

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
function markHits(messageId, targets, total, { melee = false } = {}) {
  const docs = targetDocs(targets);
  updateTargets(targets.map((t, i) => {
    const doc = docs[i];
    let ac = armorClassOf(doc);
    if (ac === null) return [messageId, i, { result: 'No AC', tone: 'info' }];
    let roll = total;
    let note = '';
    // Dolmenwood combat movement: a melee attack on one fleeing melee (its marker) gets +2 and ignores its shield.
    if (melee && doc?.derived?.speeds?.melee === 'flee') {
      roll += 2;
      ac -= Number(doc?.derived?.ac?.shield) || 0;
      note = ', fleeing: +2, no shield';
    }
    const hit = roll >= ac;
    return [messageId, i, { result: `${hit ? 'Hit' : 'Miss'} (AC ${ac}${note})`, tone: hit ? 'success' : 'danger' }];
  }));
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
  markHits(messageId, targets, r.total, { melee: mode === 'melee' });
  return { messageId, total: r.total };
});

tavern.actions.register('embed-save', (ctx) => {
  const names = homebrew().saves;
  const key = saveKey(ctx.args.save, names.labels);
  if (!key) return { error: `Not a save: "${ctx.args.save}". Use ${Object.values(names.labels).join(', ')} (or death, ray, hold, breath, spell).` };
  const label = `${names.labels[key]} save`;
  const bonusFormula = typeof ctx.args.bonus === 'string' ? ctx.args.bonus.trim() : '';
  const { actor: self, item } = embedContext(ctx);
  const { targets, refs } = currentTargets(ctx);
  // Each target saves with its own numbers (the bonus formula reads the target's level and scores, as
  // in the original). With no one targeted, the character the text is about saves.
  const savers = targets.length ? targetDocs(targets) : self ? [self] : [];
  if (!savers.length) return { error: 'Target who must save (or speak as a character).' };
  const { messageId } = tavern.chat.card({
    title: embedLabel(ctx, label),
    subtitle: [self?.name ?? item?.name, bonusFormula ? `Bonus ${bonusFormula}` : ''].filter(Boolean).join(' · ') || label,
    ...(refs.length ? { targets: refs } : {}),
  });
  let saved = 0;
  const counts = { passed: 0, failed: 0 };
  const base = die(); // read once: a call a saver would run a fireball's worth of targets out of calls
  const marks = [];
  savers.forEach((doc, i) => {
    const always = Number(doc?.derived?.saveBonuses?.[key]?.always) || 0;
    const extra = bonusFormula ? resolveVars(bonusFormula, formulaVars(doc, null)) : '';
    const formula = [base, always ? String(always) : '', extra].filter(Boolean).join(' + ');
    const need = saveNumberOf(doc, key);
    if (refs.length) {
      const r = rollForTarget(messageId, i, formula, label);
      const ok = need !== null && r.total >= need;
      if (ok) saved++;
      if (need !== null) counts[ok ? 'passed' : 'failed']++;
      const verdict = need === null ? `No ${names.labels[key]} save` : `${ok ? 'Saved' : 'Failed'} (${need}+)`;
      // The outcome is kept on the target's row (`data`), for the Target passed / failed buttons.
      marks.push([messageId, i, {
        result: r.shown ? verdict : `${r.total}: ${verdict}`, tone: need === null ? 'info' : ok ? 'success' : 'danger',
        ...(need !== null ? { data: { saved: ok } } : {}),
      }]);
      return;
    }
    const r = tavern.rolls.onCard(messageId, { formula, label });
    const ok = need !== null && r.total >= need;
    if (ok) saved++;
    tavern.chat.updateCard(messageId, need === null ? { rows: [{ label: 'Target', value: `No ${names.labels[key]} save` }] }
      : { tone: ok ? 'success' : 'danger', rows: [{ label: `Target ${need}`, value: ok ? 'Saved' : 'Failed', tone: ok ? 'success' : 'danger' }] });
  });
  updateTargets(marks);
  // The original's Target Passed / Target Failed: re-target just that group (when there's one of each),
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
  const docs = targetDocs(targets);
  updateTargets(targets.map((t, i) => {
    const doc = docs[i];
    const a = doc?.type === 'osr.character' ? doc.derived?.abilities?.[key] : null;
    if (!a) return [messageId, i, { result: `No ${ABILITY_ABBR[key]} score`, tone: 'info' }];
    const spec = checkSpec(rules, { score: a.effective, mod: a.mod }, modifier);
    const r = rollForTarget(messageId, i, spec.formula, checkName(key));
    const ok = checkPassed(spec, r.total);
    const verdict = `${ok ? 'Success' : 'Failure'} (${spec.need})`;
    return [messageId, i, { result: r.shown ? verdict : `${r.total}: ${verdict}`, tone: ok ? 'success' : 'danger' }];
  }));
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
  const docs = targetDocs(targets);
  updateTargets(targets.map((t, i) => {
    const doc = docs[i];
    if (doc?.type !== 'osr.creature') return [messageId, i, { result: 'No morale', tone: 'info' }];
    const score = Number(doc.data.morale) || 0;
    const r = rollForTarget(messageId, i, formula, 'Morale');
    const m = moraleResult(r.total, score);
    return [messageId, i, { result: `${r.shown ? '' : `${r.total}: `}${m.label} (${score})`, tone: m.tone }];
  }));
  return { messageId };
});

// GM tools for adventure text: let time pass (the game clock moves on, and the clock.changed hook
// above refreshes what that period restores), and award XP to the active party's pool.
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
  return poolXp(party, amount, embedLabel(ctx, ''));
});

// ---- combat (ADR 0117, 0118) ----
// tavern.json `combat` runs each round as Declarations (cast a spell or rune, retreat from melee) →
// Initiative → each side: Movement, Missile, Magic (only if someone on it declared `cast`), Melee →
// Morale, with a Surprise phase before round 1's Declarations (below; Home Brew ▸ Combat ▸
// Surprise None takes it out). Home Brew ▸ Combat sets initiative and ties for new combats here; a GM's own rules in
// Campaign settings ▸ Homebrew ▸ Combat still win. Tie-breaks (`@derived.initiative.tiebreak`) are in
// tavern.json.
tavern.hooks.before('combat.rules', (payload) => {
  const hb = homebrew();
  const rules = payload.rules ?? {};
  const individual = hb.initiative === 'individual';
  return {
    ...payload,
    rules: {
      ...rules,
      initiative: {
        ...rules.initiative,
        mode: individual ? 'individual' : 'group',
        // `??`: creatures, and actors of other systems, have no initiative adjustment.
        formula: individual ? '1d6 + @derived.initiative.mod ?? 0' : '1d6',
        ties: hb.ties,
      },
      ...(Array.isArray(rules.phases) ? { phases: rules.phases
        .filter((p) => hb.surpriseBy !== 'none' || p?.id !== 'surprise')
        .map((p) => (hb.combatMovement === 'dolmenwood' ? fleeDeclaration(p) : p)) } : {}),
    },
  };
});

// ---- surprise (Home Brew ▸ Combat ▸ Surprise; shared/surprise.js, plan 010) ----
// Round 1 opens with the Surprise phase, a step for every side. Roll surprise (or Ambushed, +1 to
// the chance) rolls for the presser's side and finishes it (`finishes: "side"`, F90), or by
// Individual for the presser alone. The GM's Aware finishes a side (or combatant) with no roll; the
// GM's Unaware makes one combatant surprised whatever its side rolls. Who's surprised sits out round 1
// (core's `skip`, F91: kept in the combat, and the strip shows their side's run as one "Surprised"
// pill): a free round for the other side. If every side is surprised, nobody is but the Unaware.
// Each button writes the skips again, so a later roll that makes every side surprised takes the
// earlier ones back. Each roll's card has the GM's encounter distance buttons. What was
// rolled is kept by combat in the store's `combatSurprise` area (at most 20 combats).

const SURPRISE_AREA = 'combatSurprise';
const surpriseAll = () => { const v = tavern.store.get(SURPRISE_AREA); return v && typeof v === 'object' ? v : {}; };
const surpriseByNow = () => (homebrew().surpriseBy === 'individual' ? 'individual' : 'side');
const SIDE_LABELS = { friendly: 'Friendly side', hostile: 'Hostile side', neutral: 'Neutral side', secret: 'Unknown side' };

/** Keep a combat's surprise record (at most 20 combats), or drop it (`entry` null). */
function keepSurprise(combatId, entry) {
  const rest = Object.entries(surpriseAll()).filter(([id]) => id !== combatId).slice(-19);
  tavern.store.set(SURPRISE_AREA, { ...Object.fromEntries(rest), ...(entry ? { [combatId]: entry } : {}) });
}

/** The combat and combatant a surprise button was pressed for, in round 1, and the record as it stands. */
function surpriseTarget(ctx) {
  const combatId = String(ctx.args.combatId ?? '');
  const data = combatId ? tavern.combat.get(combatId)?.data : null;
  const c = (data?.combatants ?? []).find((x) => x.id === ctx.args.combatantId);
  if (!data || !c) tavern.actions.refuse('That combatant is no longer in the combat.');
  if (Number(data.round) !== 1) tavern.actions.refuse('Surprise is only settled in the first round.');
  const by = surpriseByNow();
  return { combatId, data, c, by, rec: liveRecord(data, surpriseAll()[combatId], by) };
}

/**
 * Keep the record, and make core's Surprised skips match it: three host calls at most. The presser
 * counts as done for the step (core marks it after this action).
 */
function settleSurprise(combatId, data, rec, by, presserId) {
  keepSurprise(combatId, rec);
  const { skip, unskip } = skipChanges(data, liveRecord(data, rec, by, [presserId]), by);
  try {
    if (unskip.length) tavern.combat.act(combatId, { op: 'unskip', combatantIds: unskip });
    if (skip.length) tavern.combat.act(combatId, { op: 'skip', combatantIds: skip, round: 1, reason: SURPRISED });
  } catch (e) { console.warn(`osr: couldn't mark who's surprised: ${e?.message ?? e}`); }
}

/** Who a roll is for, as the card names it: the side, or (Individual) the combatant. */
const surpriseWho = (c, by) => (by === 'individual' ? (c.hidden ? 'A combatant' : c.name) : SIDE_LABELS[c.side] ?? (c.hidden ? 'A combatant' : c.name));

tavern.actions.register('combat-surprise', (ctx) => {
  const { combatId, data, c, by, rec } = surpriseTarget(ctx);
  const key = rollKey(c, by);
  if (rec.marks[key]) tavern.actions.refuse(by === 'individual' ? 'Already settled for this combatant.' : 'Already settled for this side.');
  const { chance, die } = surpriseOf(homebrew().surprise);
  const ambush = ctx.args.ambush === true;
  const { totals: [face] } = rolledCard(
    { title: 'Surprise', subtitle: surpriseWho(c, by), rows: footerRows([`Surprised on ${chance + (ambush ? 1 : 0)} or less`, ambush ? 'Ambushed' : ''].filter(Boolean)) },
    [{ formula: `1d${die}`, label: 'Surprise' }],
    ([r]) => {
      const hit = isSurprised(r.total, chance, ambush);
      return {
        tone: hit ? 'warning' : 'success',
        rows: [{ label: 'Result', value: hit ? 'Surprised' : 'Not surprised', tone: hit ? 'warning' : 'success' }],
        buttons: [
          { label: 'Distance indoors', action: 'surprise-distance', args: { combatId, where: 'indoors' }, who: 'gm' },
          { label: 'Distance outdoors', action: 'surprise-distance', args: { combatId, where: 'outdoors' }, who: 'gm' },
        ],
      };
    },
  );
  const marks = { ...rec.marks, [key]: { state: isSurprised(face, chance, ambush) ? 'surprised' : 'ready', roll: face } };
  settleSurprise(combatId, data, { ...rec, marks }, by, c.id);
  return { surprised: marks[key].state === 'surprised', both: everySideSurprised(data.combatants, { ...rec, marks }, by) };
});

tavern.actions.register('combat-surprise-aware', (ctx) => {
  if (ctx.user?.role !== 'gm') tavern.actions.refuse('Only the GM marks a side aware.');
  const { combatId, data, c, by, rec } = surpriseTarget(ctx);
  const key = rollKey(c, by);
  if (rec.marks[key]) tavern.actions.refuse('Already settled.');
  settleSurprise(combatId, data, { ...rec, marks: { ...rec.marks, [key]: { state: 'aware' } } }, by, c.id);
});

tavern.actions.register('combat-surprise-unaware', (ctx) => {
  if (ctx.user?.role !== 'gm') tavern.actions.refuse('Only the GM marks a combatant Unaware.');
  const { combatId, data, c, by, rec } = surpriseTarget(ctx);
  if (!rec.unaware.includes(c.id)) settleSurprise(combatId, data, { ...rec, unaware: [...rec.unaware, c.id].slice(-100) }, by, c.id);
});

// The card's distance buttons: 2d6 (1d4 when every side is surprised) × 10′ indoors, × 30′ outdoors.
tavern.actions.register('surprise-distance', (ctx) => {
  const combatId = String(ctx.args.combatId ?? '');
  const data = combatId ? tavern.combat.get(combatId)?.data : null;
  const by = surpriseByNow();
  const both = !!data && everySideSurprised(data.combatants, liveRecord(data, surpriseAll()[combatId], by), by);
  const outdoors = ctx.args.where === 'outdoors';
  const roll = distanceRoll(outdoors ? 'outdoors' : 'indoors', both);
  // The card's circle (TM ADR 0169): pressed, it follows the pointer onto a map; placed on the party,
  // its edge is where the encounter is met. Its radius is in the map's grid units (feet on OSR maps).
  rolledCard(
    { title: 'Encounter distance', subtitle: outdoors ? 'Outdoors' : 'Indoors', rows: footerRows([`${roll.dice} × ${roll.unit}′`, both ? 'Every side surprised' : ''].filter(Boolean)) },
    [{ formula: roll.formula, label: 'Distance (feet)' }],
    ([r]) => ({
      rows: [{ label: 'Distance', value: feet(r.total) }],
      text: `Place on the party: the encounter is met at its edge. @aoetemplate[circle]{Encounter distance}(radius: ${Math.max(1, Math.round(r.total))})`,
    }),
  );
});

// The surprise buttons: in round 1 only, until the presser's side (or, by Individual, the presser)
// is settled. Roll surprise comes twice: plain, and Ambushed (+1 to the chance). Aware and Unaware
// are the GM's.
function surpriseActions(payload) {
  const { data, combatId } = { data: payload.data, combatId: payload.doc?.id };
  const isSurprise = (a) => a.id === 'surprise-roll' || a.id === 'surprise-aware' || a.id === 'surprise-unaware';
  if (!payload.actions.some(isSurprise)) return payload.actions;
  const c = (data.combatants ?? []).find((x) => x.id === payload.combatantId);
  const by = surpriseByNow();
  const rec = liveRecord(data, surpriseAll()[combatId], by);
  const gm = payload.actor?.role === 'gm';
  const settled = !c || Number(data.round) !== 1 || !!rec.marks[rollKey(c, by)] || rec.unaware.includes(c.id);
  const whose = by === 'individual' ? 'yourself' : 'your side';
  const out = [];
  for (const a of payload.actions) {
    if (!isSurprise(a)) { out.push(a); continue; }
    if (settled || (a.id !== 'surprise-roll' && !gm)) continue;
    if (a.id === 'surprise-roll') {
      out.push({ ...a, key: 'plain', hint: `Roll surprise for ${whose}.` });
      out.push({ ...a, key: 'ambush', label: 'Ambushed', icon: '🗡', args: { ambush: true }, hint: `Roll surprise for ${whose}, ambushed: +1 to the chance.` });
    } else if (a.id === 'surprise-aware') out.push({ ...a, hint: by === 'individual' ? 'Aware: no roll, not surprised.' : 'This side is aware: no roll, not surprised.' });
    else out.push(a);
  }
  return out;
}

/** By Individual, a surprise roll (or Aware) finishes only the presser (the `combat.use` hook, below). */
function surpriseUse(p) {
  return surpriseByNow() === 'individual' ? { ...p, finishes: null } : undefined;
}

/** As a combat ends: its surprise record goes. */
function forgetSurprise(combatId) {
  if (combatId && combatId in surpriseAll()) keepSurprise(combatId, null);
}

/** Dolmenwood combat movement: the Retreat declaration says what fleeing melee does. */
function fleeDeclaration(phase) {
  if (phase?.kind !== 'declare' || !Array.isArray(phase.actions)) return phase;
  return {
    ...phase,
    actions: phase.actions.map((a) => (a.id !== 'retreat' ? a : {
      ...a,
      label: 'Flee melee',
      description: "Move more than half your Speed out of melee (up to your Speed), giving up your attack this round. Opponents in melee get +2 to hit you and ignore your shield.",
    })),
  };
}

// ---- Dolmenwood combat movement (Home Brew ▸ Combat ▸ Combat movement; shared/movement.js) ----
// Who's in melee is worked out as each round starts, from where tokens stand (an opponent within a
// cell). Each combatant's actor gets a marker effect: In melee, or Fleeing melee once it declares
// Retreat (Flee melee) while in melee. `prepare` reads the marker and caps the actor's speeds, so
// the ruler, the toolbar, the drag preview and the server count the same allowance (TM F84). The
// marker comes off when the combat ends (its timing), and as rounds start for those out of melee.
// A non-unique creature's token has its own actor copy, so each goblin has its own marker.
//
// The store's `combatMelee` area keeps, by combat, what was put on: one object,
// `{ [combatId]: { round, engaged: [combatantId], marks: { [actorId]: 'held' | 'flee' } } }`.

const MELEE_AREA = 'combatMelee';
const meleeAll = () => { const v = tavern.store.get(MELEE_AREA); return v && typeof v === 'object' ? v : {}; };

/** The ids of a combat's combatants in melee now: one batched distance call per 100 pairs. */
function engagedNow(data) {
  const pairs = meleePairs(data?.combatants).slice(0, 300);
  const near = [];
  for (let i = 0; i < pairs.length; i += 100) {
    const chunk = pairs.slice(i, i + 100);
    let got = [];
    // A token gone from its map fails the batch: its pairs count as apart.
    try { got = tavern.calls.many('maps.distance', chunk.map(([a, b]) => [a.mapId, a.tokenId, b.tokenId])); } catch { got = []; }
    chunk.forEach((_, k) => near.push(Number(got[k]?.cells) <= 1));
  }
  return engagedIds(pairs, near);
}

const MARKED_TYPES = new Set(['osr.character', 'osr.creature']);
/** The markers a combat's actors should have: `{ [actorId]: 'held' | 'flee' }` (fleeing wins for an actor with two tokens). */
function meleeMarks(data, engaged) {
  const marks = {};
  for (const c of data?.combatants ?? []) {
    // Only OSR actors: their prepare reads the marker (and a failed add would stop the batch).
    if (!c.actorId || !engaged.has(c.id) || (c.actorType && !MARKED_TYPES.has(c.actorType))) continue;
    const mark = (data.declarations?.[c.id] ?? []).includes('retreat') ? 'flee' : 'held';
    if (marks[c.actorId] !== 'flee') marks[c.actorId] = mark;
  }
  return marks;
}

/** Put markers on and take them off, from what was put on before to what's wanted now: two batched calls at most. */
function syncMarks(had, want) {
  const add = Object.entries(want).filter(([id, m]) => had[id] !== m).map(([id, m]) => [id, meleeEffect(m)]);
  const remove = Object.keys(had).filter((id) => !(id in want)).map((id) => [id, MELEE_EFFECT_ID]);
  try { if (add.length) tavern.calls.many('effects.add', add.slice(0, 100)); } catch (e) { console.warn(`osr: couldn't mark who's in melee: ${e?.message ?? e}`); }
  try { if (remove.length) tavern.calls.many('effects.remove', remove.slice(0, 100)); } catch (e) { console.warn(`osr: couldn't clear a melee marker: ${e?.message ?? e}`); }
}

/** Keep the store's record of a combat (at most 20 combats), or drop it (`entry` null). */
function keepMelee(combatId, entry) {
  const rest = Object.entries(meleeAll()).filter(([id]) => id !== combatId).slice(-19);
  tavern.store.set(MELEE_AREA, { ...Object.fromEntries(rest), ...(entry ? { [combatId]: entry } : {}) });
}

/** As a round starts: who's in melee now, and their markers (all off under Free). */
function recordMelee(combatId, data) {
  if (!combatId) return;
  const had = meleeAll()[combatId]?.marks ?? {};
  if (homebrew().combatMovement !== 'dolmenwood') {
    if (Object.keys(had).length) { syncMarks(had, {}); keepMelee(combatId, null); }
    return;
  }
  const engaged = engagedNow(data);
  const marks = meleeMarks(data, new Set(engaged));
  syncMarks(had, marks);
  keepMelee(combatId, { round: Number(data?.round) || 0, engaged, marks });
}

// A declaration changed: one in melee declaring Flee melee (or taking it back) switches its marker.
tavern.hooks.on('combat.declared', ({ doc, data }) => {
  const kept = doc?.id ? meleeAll()[doc.id] : null;
  if (!kept || kept.round !== data?.round || homebrew().combatMovement !== 'dolmenwood') return;
  const marks = meleeMarks(data, new Set(kept.engaged ?? []));
  syncMarks(kept.marks ?? {}, marks);
  keepMelee(doc.id, { ...kept, marks });
});

/** As a combat ends: its record goes (core takes the markers off: their timing ends with the combat). */
function forgetMelee(combatId) {
  if (combatId && combatId in meleeAll()) keepMelee(combatId, null);
}

/**
 * The campaign's running combats, `{ id, data }`. Ended combats stay in the campaign, so they're
 * read 100 a call (a call each ran a long campaign's spells and creature attacks out of calls).
 */
function runningCombats() {
  const ids = (tavern.documents.list({ type: 'core.combat' }) ?? []).map((x) => x.id);
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    for (const doc of tavern.documents.getMany(ids.slice(i, i + 100))) if (doc?.data?.state === 'running') out.push({ id: doc.id, data: doc.data });
  }
  return out;
}

/** A note for a spell's card when its caster is fighting and didn't declare a spell this round. */
function undeclaredNote(actorId) {
  for (const { data } of runningCombats()) {
    if (!(data.round > 0)) continue;
    const c = (data.combatants ?? []).find((x) => x.actorId === actorId);
    if (!c) continue;
    const canDeclare = (data.rules?.phases ?? []).some((p) => (p.actions ?? []).some((a) => a.id === 'cast'));
    return canDeclare && !(data.declarations?.[c.id] ?? []).includes('cast') ? 'Not declared this round' : '';
  }
  return '';
}

// ---- the combat toolbar (ADR 0120) ----
// tavern.json `combat.actions` puts buttons on core's combat toolbar, by phase: Done moving (Movement),
// a weapon's attack (Missile, Melee), a spell (Magic), a creature's attacks. Each but Done moving costs
// the round's one Action (`economy.pools`), so a combatant who shoots is done for Magic and Melee too;
// skipping a phase (core's Done) costs nothing. This hook fits them to the combatant: weapons only in
// the phase their modes suit, spells it could cast now (core finds them in spellbooks: `depth: all`),
// one button per creature attack routine (keyed, `args.group`), and why one can't be used (no
// ammunition, no slots). Movement refreshes as each side's Movement starts, and the toolbar shows
// what's left beside Done moving (`refresh` / `shows: movement`, TM ADR 0121).

/** The beat a combat is at: a section's phase id (`move`, `missile`, `magic`, `melee`), else the phase's. */
function beatIdOf(data) {
  const p = data?.rules?.phases?.[data.phase];
  return p?.children ? p.children[data.part]?.id : p?.id;
}

/** How a weapon attacks in a phase: Melee in melee; Missile or Thrown (its chosen one first) in missile. */
function combatWeaponMode(weapon, beatId) {
  const has = (m) => !!weapon.data.qualities?.[m];
  if (beatId === 'melee') return has('melee') ? 'melee' : null;
  if (beatId !== 'missile') return null;
  const modes = ['missile', 'thrown'].filter(has);
  return modes.includes(weapon.data.selectedMode) ? weapon.data.selectedMode : modes[0] ?? null;
}

/** Why a weapon can't attack in a mode now ('' if it can): weaponAction's own checks, asked ahead. */
function weaponProblem(weapon, mode, actor = null) {
  const w = weapon.data;
  if (actor?.type === 'osr.creature') {
    if ((w.state ?? 'carried') !== 'readied') return 'Carried: ready it first';
    if ((Number(w.quantity) || 0) <= 0) return `No ${weapon.name} left`;
    return mode === 'missile' && !fittingAmmo(actor.id, weapon).length ? 'No ammunition fits it' : '';
  }
  // As the sheet: only a readied weapon attacks (the original's canRoll).
  if ((w.state ?? 'carried') !== 'readied') return 'Stowed: ready it first';
  if ((Number(w.quantity) || 0) <= 0) return `No ${weapon.name} left`;
  if (mode !== 'missile') return '';
  const ammo = w.selectedAmmo ? tavern.documents.get(w.selectedAmmo) : null;
  if (!ammo) return 'Choose its ammunition on the sheet';
  const slug = normalizeSlug(w.missile?.weaponId || weapon.name);
  const fits = ammo.type === 'osr.ammunition' && (ammo.data.weaponDamages ?? []).some((r) => normalizeSlug(r.weaponId) === slug);
  if (!fits) return `${ammo.name} doesn't fit`;
  return (Number(ammo.data.quantity) || 0) > 0 ? '' : `No ${ammo.name} left`;
}

/** Why a casting can't cast a spell now: `hide` when it isn't one of its spells at all. */
function castBlock(summary, entry, spell, held, gm = false) {
  const level = Number(spell.data.level) || 1;
  if (!canAccess(entry, spell) || level > summary.maxSpellLevel) return { hide: true };
  const st = spellAvailability(summary, entry, spell, held);
  if (!st.available) return { hide: true, why: STATE_LABELS[st.state] };
  if (!spell.data.identified && !gm) return { why: 'Unidentified' };
  const method = summary.method;
  if (isPreparing(method)) {
    const mine = entry.prepared.filter((p) => p.slug === spellSlug(spell) && p.slotLevel === level);
    return !mine.length ? { hide: true } : mine.some((p) => !p.used) ? {} : { why: 'Prepared copies spent' };
  }
  if (method.resource === 'unlimited') return {};
  if (method.resource === 'perSpell') {
    const u = spellUseState(summary, entry, spell);
    return !u.allowance ? { hide: true } : u.left < 1 ? { why: `Spent (${usesLabel(u.max, u.period).toLowerCase()})` } : {};
  }
  if (method.resource === 'pool') return poolCost(method, level) > summary.poolMax - entry.pool.used ? { why: 'Not enough points' } : {};
  return (Number(entry.slotsUsed[level - 1]) || 0) >= (summary.slotsMax[level - 1] ?? 0) ? { why: `No level ${level} slots left` } : {};
}

/** Casts of a spell a casting has, `{ left, total }`, when it counts them per spell (prepared copies, per-spell uses); else null. */
function castUses(summary, entry, spell) {
  if (isPreparing(summary.method)) {
    const level = Number(spell.data.level) || 1;
    const mine = entry.prepared.filter((p) => p.slug === spellSlug(spell) && p.slotLevel === level);
    return { left: mine.filter((p) => !p.used).length, total: mine.length };
  }
  if (summary.method.resource === 'perSpell') { const u = spellUseState(summary, entry, spell); return { left: Math.max(0, u.left), total: u.max }; }
  return null;
}

/**
 * The spells a character could cast, each by the casting best able to (one that can, if any). One
 * option per spell (by slug): copies held in several books, or loose and in a book, are one spell,
 * with the casts it has left (`uses`).
 */
function castOptions(actor, gm = false) {
  const docs = booksAndSpells(actor.id);
  const held = heldSpellSlugs(docs);
  const spells = docs.filter((d) => d.type === 'osr.spell');
  const best = new Map();
  for (const [castingId, summary] of Object.entries(actor.derived?.casting ?? {})) {
    const holder = tavern.documents.get(summary.holderId);
    const entry = holder ? castingsOf(holder)[summary.id] : null;
    if (!entry) continue;
    for (const spell of spells) {
      const b = castBlock(summary, entry, spell, held, gm);
      if (b.hide) continue;
      const key = spellSlug(spell);
      const was = best.get(key);
      if (!was || (was.why && !b.why)) best.set(key, { spell, castingId, why: b.why ?? '', uses: castUses(summary, entry, spell) });
    }
  }
  return [...best.values()].sort((a, b) => (Number(a.spell.data.level) || 1) - (Number(b.spell.data.level) || 1) || a.spell.name.localeCompare(b.spell.name));
}

/** A creature's readied weapons (on it, not in a container): two calls. */
function readiedWeapons(actor) {
  return heldDocs(actor.id, 'osr.weapon', 'held').filter((w) => w.data.state === 'readied');
}

/**
 * A creature's attack routines for a phase (shared/creature-attacks.js): its attack rows and readied
 * weapons by Group (the same group is "and": Claw, Claw, Bite; another is "or"; no group is a
 * standalone attack, a routine of its own), ranged rows in Missile and the rest in Melee, weapons by
 * their modes; with no phase, everything. Each is `{ group, name, rows }`: attack rows `{ ...row, i }`,
 * weapons `{ weaponId, weapon, attackName, attackGroup }`.
 */
function creatureRoutines(actor, beatId = null, weapons = []) {
  const ranged = (r) => (Number(r.rangeShort) || 0) > 0;
  const rows = (actor.data.attacks ?? []).map((r, i) => ({ ...r, i }))
    .filter((r) => (!beatId ? true : beatId === 'missile' ? ranged(r) : beatId === 'melee' ? !ranged(r) : false));
  const groups = actor.data.weaponGroups ?? {};
  for (const w of weapons) {
    const g = String(groups[w.id] ?? '').trim();
    if (beatId && !combatWeaponMode(w, beatId)) continue;
    rows.push({ weaponId: w.id, weapon: w, attackName: w.name, attackGroup: g });
  }
  return routinesOf(rows);
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const feet = (n) => `${Math.round(Number(n) || 0)}′`;

tavern.hooks.before('combat.actions', (incoming) => {
  const payload = { ...incoming, actions: surpriseActions(incoming) };
  const { data, combatantId } = payload;
  const gm = payload.actor?.role === 'gm';
  const c = (data.combatants ?? []).find((x) => x.id === combatantId);
  const actor = c?.actorId ? tavern.documents.get(c.actorId) : null;
  if (!actor) return payload;
  const beatId = beatIdOf(data);
  const isCharacter = actor.type === 'osr.character';
  const casting = (data.declarations?.[combatantId] ?? []).includes('cast');
  const melee = actor.derived?.speeds?.melee ?? null; // 'held', 'flee' or null (shared/movement.js)
  const out = [];
  let options = null;
  let weapons = null;
  for (const a of payload.actions) {
    if (a.id === 'moved') {
      // Core shows the movement left beside it (`shows: movement`); the hint gives the speeds.
      const s = actor.derived?.speeds ?? {};
      out.push({
        ...a,
        hint: casting
          ? 'Casting a spell this round: no moving.'
          : melee
            ? melee === 'flee'
              ? `Fleeing melee: up to ${feet(s.encounter)} this round, and no attack. Opponents in melee get +2 against you and ignore your shield. This ends your Movement.`
              : `In melee: up to ${feet(s.encounter)} (half Speed). To go further, declare Flee melee next round. This ends your Movement.`
            : `Encounter ${feet(s.encounter)}${s.running ? `, running ${feet(s.running)}` : ''} a round. Movement is free; this ends your Movement.`,
      });

    } else if (a.id === 'shoot' || a.id === 'attack') {
      // Weapons: characters' only (a creature's readied weapons are among its attacks, below);
      // each in the phase its modes suit.
      const weapon = isCharacter && a.itemId ? tavern.documents.get(a.itemId) : null;
      const mode = weapon && weapon.data.state !== 'dropped' ? combatWeaponMode(weapon, beatId) : null;
      if (!mode) continue;
      const why = weaponProblem(weapon, mode, actor);
      out.push({ ...a, hint: `${weapon.name}: ${WEAPON_QUALITIES[mode]}. Uses your action this round.`, ...(why && !a.disabled ? { disabled: why } : {}) });
    } else if (a.id === 'cast') {
      // Core offers every spell held (books included); keep those a casting could cast now. A
      // creature casts any spell it holds, while it has casts of it left.
      if (actor.type === 'osr.creature' && a.itemId) {
        const spell = tavern.documents.get(a.itemId);
        if (spell?.type !== 'osr.spell') continue;
        const level = Math.min(9, Math.max(1, Math.trunc(Number(spell.data.level)) || 1));
        const { left, max } = spellCasts(spell, actor.data.spellsUsed);
        out.push({ ...a, group: `spells-${level}`, ...(max > 1 ? { label: clip(`${a.label} (${left}/${max})`, 40) } : {}), hint: `Level ${level}. ${left} cast${left === 1 ? '' : 's'} left. Uses its action this round.`, ...(a.disabled || left > 0 ? {} : { disabled: 'No casts left' }) });
        continue;
      }
      if (!isCharacter) continue;
      // One button per spell: other copies of it (same slug, another document) are skipped.
      options ??= new Map(castOptions(actor, gm).map((o) => [o.spell.id, o]));
      const o = options.get(a.itemId);
      if (!o) continue;
      const level = Math.min(9, Math.max(1, Math.trunc(Number(o.spell.data.level)) || 1));
      const u = o.uses;
      out.push({
        ...a,
        group: `spells-${level}`, // the toolbar's row for its level (combat.hud.groups)
        ...(u && u.total > 1 ? { label: clip(`${a.label} (${u.left}/${u.total})`, 40) } : {}),
        hint: `Level ${level}.${u ? ` ${u.left} of ${u.total} cast${u.total === 1 ? '' : 's'} left.` : ''} Uses your action this round.`,
        ...(a.disabled ? {} : o.why ? { disabled: o.why } : {}),
      });
    } else if (a.id === 'creature-missile' || a.id === 'creature-melee') {
      // One keyed button per attack (TM ADR 0121 `key` / `args`), each made one at a time, as many
      // times a round as it attacks; once it starts a routine, it keeps to it this round. Every
      // attack but the routine's last costs nothing (combat.use, below).
      if (actor.type !== 'osr.creature') continue;
      weapons ??= readiedWeapons(actor);
      const routines = creatureRoutines(actor, beatId, weapons);
      const started = startedRoutine(creatureRoutines(actor, null, weapons), actor.data);
      let n = 0;
      for (const r of routines) {
        for (const e of r.rows) {
          if (n++ >= 12) break;
          const { max, left } = attacksLeft(e, actor.data);
          const why = left < 1 ? 'No attacks left this round' : started && started !== r.group ? 'Keeping to the routine it started' : e.weaponId ? weaponProblem(e.weapon, combatWeaponMode(e.weapon, beatId), actor) : '';
          out.push({
            ...a, key: attackKey(e), label: clip(`${e.attackName || 'Attack'} (${left}/${max})`, 40), args: { attack: attackKey(e) },
            hint: clip(`${r.name ? `${r.name}: ` : ''}${left} of ${max} left this round.${{ action: ' The last of its routine: uses its action.', phase: ' Its last missile attack: its melee attacks are still to come.' }[left > 0 ? creatureAttackCost(actor, beatId, attackKey(e), weapons) : ''] ?? ''}`, 200),
            ...(a.disabled || !why ? {} : { disabled: why }),
          });
        }
      }
    } else out.push(a);
  }
  // Fleeing melee gives up the round's attack.
  if (melee === 'flee') {
    const ATTACKS = new Set(['shoot', 'attack', 'creature-missile', 'creature-melee']);
    return { ...payload, actions: out.map((a) => (ATTACKS.has(a.id) && !a.disabled ? { ...a, disabled: 'Fleeing melee: no attack this round' } : a)) };
  }
  return { ...payload, actions: out };
});

/**
 * What one of a creature's attacks (`key`) costs in a phase (`beat`): `free` while its routine has
 * more to make in this phase; `phase` (free, but this phase is over for it) when it's the routine's
 * last in Missile and the routine still has melee attacks to make (a mixed routine: claw and spit);
 * else `action`, the round's action, as the last of the routine.
 */
function creatureAttackCost(actor, beat, key, weapons) {
  const find = (b) => creatureRoutines(actor, b, weapons).find((r) => r.rows.some((e) => attackKey(e) === key)) ?? null;
  const here = find(beat);
  if (!here) return 'action';
  if (routineLeft(here, actor.data) > 1) return 'free';
  if (beat !== 'missile') return 'action';
  // What it can still make in Melee after this one (a weapon thrown now and swung later shares its count).
  const melee = creatureRoutines(actor, 'melee', weapons).find((r) => r.group === here.group);
  if (!melee) return 'action';
  const shared = melee.rows.find((e) => attackKey(e) === key);
  const after = routineLeft(melee, actor.data) - (shared && attacksLeft(shared, actor.data).left > 0 ? 1 : 0);
  return after > 0 ? 'phase' : 'action';
}

// A creature's attack costs nothing and ends nothing while its routine has more to make in the
// phase; the routine's last costs the round's action (and ends the phase) as the button says, unless
// it has melee attacks still to make after its missile ones: then Missile ends for it, free, and
// Melee is still to come. Pressing Done before then stops early.
tavern.hooks.before('combat.use', (p) => {
  if (p.action?.id === 'surprise-roll' || p.action?.id === 'surprise-aware') return surpriseUse(p);
  if (p.action?.id !== 'creature-missile' && p.action?.id !== 'creature-melee') return undefined;
  const c = (p.data.combatants ?? []).find((x) => x.id === p.combatantId);
  const actor = c?.actorId ? tavern.documents.get(c.actorId) : null;
  if (actor?.type !== 'osr.creature') return undefined;
  const cost = creatureAttackCost(actor, beatIdOf(p.data), String(p.action.args?.attack ?? ''), readiedWeapons(actor));
  if (cost === 'free') return { ...p, cost: {}, ends: [] };
  if (cost === 'phase') return { ...p, cost: {}, ends: ['phase'] };
  return undefined;
});

// The toolbar's buttons. Each refuses (TM F104) rather than returning an error, so a refused attack
// or spell isn't counted as the combatant's action.
const orRefuse = (r) => { if (r?.error) tavern.actions.refuse(r.error); return r; };
const combatBeat = (ctx) => beatIdOf(tavern.combat.get(String(ctx.args.combatId ?? ''))?.data);

// What the presser chose (TM ADR 0122 `inputs`): from the toolbar's weapon dialog (ui/combat-weapon.html)
// or the sheet's own (Attack, or M: mode, ammunition, modifier). A mode the phase doesn't allow is
// refused; none chosen is the phase's own.
const PHASE_MODES = { missile: ['missile', 'thrown'], melee: ['melee'] };
tavern.actions.register('combat-weapon', (ctx) => {
  const weapon = heldDoc(ctx.args.itemId);
  if ((weapon.data.state ?? 'carried') !== 'readied') tavern.actions.refuse(`${weapon.name} is stowed: ready it first.`);
  const beat = combatBeat(ctx);
  const inputs = ctx.inputs ?? {};
  const chosen = typeof inputs.mode === 'string' && inputs.mode ? inputs.mode : null;
  if (chosen && !(PHASE_MODES[beat] ?? []).includes(chosen)) tavern.actions.refuse(`${WEAPON_QUALITIES[chosen] ?? chosen} attacks aren't made in this phase.`);
  const mode = chosen && weapon.data.qualities?.[chosen] ? chosen : combatWeaponMode(weapon, beat);
  if (!mode) tavern.actions.refuse(`${weapon.name} can't attack in this phase.`);
  const modifier = Math.max(-50, Math.min(50, Math.trunc(Number(inputs.modifier) || 0)));
  return orRefuse(weaponAction({
    ...ctx,
    args: { itemId: weapon.id, mode, modifier, quick: inputs.quick === true, ...(typeof inputs.ammoId === 'string' && inputs.ammoId ? { ammoId: inputs.ammoId } : {}) },
  }));
});

tavern.actions.register('combat-cast', (ctx) => {
  if (ctx.doc && tavern.documents.get(ctx.doc.id)?.type === 'osr.creature') return orRefuse(creatureCastAction(ctx));
  const actor = charOf(ctx);
  const pick = castOptions(actor, ctx.user?.role === 'gm').find((o) => o.spell.id === ctx.args.itemId);
  if (!pick) tavern.actions.refuse("That spell can't be cast now.");
  if (pick.why) tavern.actions.refuse(`${pick.spell.name}: ${pick.why}.`);
  return orRefuse(castAction({ ...ctx, args: { itemId: pick.spell.id, castingId: pick.castingId } }));
});

tavern.actions.register('combat-creature', (ctx) => {
  mustEdit(ctx);
  const actor = ctx.doc ? tavern.documents.get(ctx.doc.id) : null;
  if (actor?.type !== 'osr.creature') tavern.actions.refuse('Only creatures attack this way.');
  const data = tavern.combat.get(String(ctx.args.combatId ?? ''))?.data;
  return orRefuse(creatureAttack(actor, String(ctx.args.attack ?? ''), ctx, combatBeat(ctx), data ? { id: String(ctx.args.combatId), round: Number(data.round) || 0 } : null));
});

/** The running combat an actor fights in, `{ id, round }`, or null. */
function runningCombatOf(actorId) {
  for (const { id, data } of runningCombats()) {
    if ((data.combatants ?? []).some((c) => c.actorId === actorId)) return { id, round: Number(data.round) || 0 };
  }
  return null;
}

/**
 * One of a creature's attacks (`key`: an attack row `a<i>`, a readied weapon `w:<id>`), made once at
 * the current targets. In a running combat (`combat`) it counts against the attack's Per round
 * (`attacksUsed`, cleared as rounds start) and keeps the creature to the routine it started; out of
 * combat it just rolls. A weapon attacks as its weapon card does (weaponAction), in `mode`, else the
 * mode the phase (`beat`) suits, else its melee or chosen one.
 */
function creatureAttack(actor, key, ctx, beat = null, combat = null, mode = null) {
  const weapons = readiedWeapons(actor);
  const routines = creatureRoutines(actor, null, weapons);
  const routine = routines.find((r) => r.rows.some((e) => attackKey(e) === key));
  const entry = routine?.rows.find((e) => attackKey(e) === key);
  if (!entry) return { error: `${actor.name} has no such attack.` };
  const { max, used, left } = attacksLeft(entry, actor.data);
  if (combat) {
    if (left < 1) return { error: `${entry.attackName || 'That attack'}: no attacks left this round.` };
    const started = startedRoutine(routines, actor.data);
    if (started && started !== routine.group) return { error: `${actor.name} is keeping to the routine it started this round.` };
  }
  const nth = combat && max > 1 ? ` (${used + 1}/${max})` : '';
  let result;
  if (entry.weaponId) {
    const w = entry.weapon;
    const modes = WEAPON_MODES.filter((m) => w.data.qualities?.[m]);
    const how = modes.includes(mode) ? mode : beat ? combatWeaponMode(w, beat) : modes.includes('melee') ? 'melee' : modes.includes(w.data.selectedMode) ? w.data.selectedMode : modes[0];
    if (!how) return { error: `${w.name} has no attack mode${beat ? ' for this phase' : ''}.` };
    result = weaponAction({ ...ctx, args: { itemId: w.id, mode: how, nth } });
  } else result = rollCreatureRow(actor, entry, ctx, nth);
  if (result?.error) return result;
  if (combat) tavern.documents.update(actor.id, [{ op: 'set', path: 'attacksUsed', value: { ...(actor.data.attacksUsed ?? {}), [key]: used + 1 } }]);
  return result;
}

/** One attack of a creature's attack row, its own card (to hit, then damage). Older Breath / Spell / Other rows roll only their damage. */
function rollCreatureRow(actor, row, ctx, nth = '') {
  const { targets, refs } = currentTargets(ctx);
  const bonus = Number(row.attackBonus) || 0;
  const attacks = (row.attackType ?? 'attack') === 'attack';
  const dice = /\d*d\d+/i.test(String(row.attackDamage ?? ''));
  const rolls = attacks ? [{ formula: bonus ? `${die()} + ${bonus}` : die(), label: 'Attack' }] : [];
  if (dice) rolls.push({ formula: row.attackDamage, label: 'Damage' });
  if (!rolls.length) return { error: `${row.attackName || 'That attack'} has nothing to roll.` };
  const result = rolledCard({
    title: `${row.attackName || 'Attack'}${nth}`,
    subtitle: actor.name,
    ...(row.attackEffect ? { rows: [{ label: 'Effect', value: row.attackEffect }] } : {}),
    ...(refs.length ? { targets: refs } : {}),
  }, rolls);
  if (attacks && targets.length) markHits(result.messageId, targets, result.totals[0], { melee: !((Number(row.rangeShort) || 0) > 0) });
  const damage = dice ? result.totals[attacks ? 1 : 0] : 0;
  if (damage > 0) tavern.chat.updateCard(result.messageId, { buttons: applyButtons('damage', damage) });
  return result;
}

// ---- the creature sheet's buttons (outside combat too) ----
const creatureOf = (ctx) => {
  mustEdit(ctx);
  const actor = ctx.doc ? tavern.documents.get(ctx.doc.id) : null;
  if (actor?.type !== 'osr.creature') tavern.actions.refuse('This is for creatures.');
  return actor;
};

/**
 * One of its attacks (`attack`: `a<row>` or `w:<weapon id>`; a weapon's `mode`), made once at your
 * targets: counted against its attacks this round when it's fighting (creatureAttack).
 */
tavern.actions.register('creature-attack', (ctx) => {
  const actor = creatureOf(ctx);
  const combat = runningCombatOf(actor.id);
  const beat = combat ? beatIdOf(tavern.combat.get(combat.id)?.data) : null;
  const mode = typeof ctx.args.mode === 'string' ? ctx.args.mode : null;
  return creatureAttack(actor, String(ctx.args.attack ?? ''), ctx, beat === 'missile' || beat === 'melee' ? beat : null, combat, mode);
});

/**
 * A spell a creature holds (on it or in a spellbook it carries), cast by no casting system: each
 * spell's Casts (the sheet's # column) a period, the creature's Spell refresh period for them all;
 * casting spends one (kept on the creature: `spellsUsed`, by spell id).
 */
function creatureSpellOf(actor, spellId) {
  const spell = heldDocs(actor.id, 'osr.spell').find((x) => x.id === spellId);
  if (!spell) tavern.actions.refuse(`${actor.name} doesn't have that spell.`);
  return spell;
}
function creatureCastAction(ctx) {
  const actor = creatureOf(ctx);
  const spell = creatureSpellOf(actor, String(ctx.args.itemId ?? ''));
  const s = spell.data;
  const level = Number(s.level) || 1;
  const { max, used, left } = spellCasts(spell, actor.data.spellsUsed);
  if (left < 1) return { error: `${actor.name} has no casts of ${spell.name} left this ${SPELL_PERIODS[spellPeriodOf(actor.data)].toLowerCase()}.` };
  tavern.documents.update(actor.id, [{ op: 'set', path: 'spellsUsed', value: { ...(actor.data.spellsUsed ?? {}), [spell.id]: used + 1 } }]);
  const time = s.castingTimeValue > 0 ? `Casting time: ${s.castingTimeValue} ${s.castingTimeUnit}` : '';
  const undeclared = undeclaredNote(actor.id);
  const vars = formulaVars(actor, spell);
  return tavern.chat.card({
    title: spell.name, subtitle: `Level ${level} · ${actor.name}`,
    text: s.description || undefined,
    source: cardSource(spell.id, { ...vars, level, casterlevel: vars.charlevel }),
    rows: [...footerRows([time, `Casts: ${left - 1}/${max} left this ${SPELL_PERIODS[spellPeriodOf(actor.data)].toLowerCase()}`].filter(Boolean)), ...(undeclared ? [{ label: 'Combat', value: undeclared, tone: 'warning' }] : [])],
    ...posterTargets(),
  });
}
tavern.actions.register('creature-cast', creatureCastAction);

/**
 * A creature's special ability used (`row`): its description on a card (its embeds, @save, @damage,
 * @effect…, become buttons, aimed at the user's targets), spending one of its uses if they're
 * limited. A breath weapon is one of these, with its uses and recharge.
 */
tavern.actions.register('creature-special', (ctx) => {
  const actor = creatureOf(ctx);
  const rows = actor.data.specialAbilities ?? [];
  const i = Math.trunc(Number(ctx.args.row));
  const row = rows[i];
  if (!row) return { error: `${actor.name} has no such ability.` };
  let usesRow = null;
  if (attackUsesOf(row)) {
    const { rows: after, spent } = useRows(rows, [i], runningCombatOf(actor.id));
    if (spent.length) return { error: `${row.name || 'That ability'}: no uses left (${attackUsesLabel(row)}).` };
    tavern.documents.update(actor.id, [{ op: 'set', path: 'specialAbilities', value: after }]);
    usesRow = after[i];
  }
  const vars = formulaVars(actor);
  return tavern.chat.card({
    title: row.name || 'Ability', subtitle: actor.name,
    text: row.description || undefined,
    source: cardSource(actor.id, vars),
    ...(usesRow ? { rows: [{ label: 'Uses', value: attackUsesLabel(usesRow) }] } : {}),
    ...posterTargets(),
  });
});

/**
 * A saving throw (`key`: death, ray, hold, breath, spell): roll the base die, meet or beat its
 * target (the Creatures table's for its HD, or its own).
 */
tavern.actions.register('creature-save', (ctx) => creatureSave(creatureOf(ctx), String(ctx.args.key ?? ''), ctx.args, homebrew()));

/** Roll a creature's or vehicle's hit points from its HP dice, and set its current and maximum to them. */
tavern.actions.register('creature-hp', (ctx) => {
  mustEdit(ctx);
  const actor = ctx.doc ? tavern.documents.get(ctx.doc.id) : null;
  if (actor?.type !== 'osr.creature' && actor?.type !== 'osr.vehicle') tavern.actions.refuse('This is for creatures and vehicles.');
  const formula = String(actor.data.hpDice || '1d8').trim();
  const result = rolledCard({ title: 'Hit points', subtitle: `${actor.name} · ${formula}` }, [{ formula, label: 'Hit points' }]);
  const hp = Math.max(1, result.totals[0] || 1);
  tavern.documents.update(actor.id, [{ op: 'set', path: 'hp.value', value: hp }, { op: 'set', path: 'hp.max', value: hp }]);
  return { hp };
});

// ---- The character builder (ui/builder.html; TM feedback round 15) ----
// A player with an allowance from the GM rolls ability scores by one of the methods the GM switched
// on, uses the rerolls their allowance came with, places the scores (when the method assigns), picks
// an ancestry and a class the GM offers from linked archives, and rolls hit points. Every roll is
// the server's, on a card in chat; the draft lives in the store's `drafts` area, which only these
// actions write, so a page can't change a roll. Making the character uses up one allowance.
const builderConfig = () => builderConfigOf(tavern.store.get('builder'));
const allDrafts = () => { const d = tavern.store.get('drafts'); return d && typeof d === 'object' ? d : {}; };
function saveDraft(user, draft) {
  const all = allDrafts();
  if (draft) all[user] = draft; else delete all[user];
  tavern.store.set('drafts', all);
}
/** The asking player's draft, or an error to give back. */
function myDraft(ctx) {
  const draft = allDrafts()[ctx.user.id];
  return draft ? { draft } : { error: 'Start a character first.' };
}
const BUILDER_LABELS = ABILITY_KEYS.map((k) => ABILITY_ABBR[k]);

/** Six scores, rolled on a card in chat: labelled by ability down the line, numbered when assigned. */
function rollScoreSet(ctx, draft, subtitle) {
  const labels = draft.assign ? BUILDER_LABELS.map((_, i) => `Roll ${i + 1}`) : BUILDER_LABELS;
  const { totals } = rolledCard({ title: `${ctx.user.name}: ability scores`, subtitle: `${draft.methodLabel}${subtitle ? ` · ${subtitle}` : ''}` },
    labels.map((label) => ({ formula: draft.formula, label })));
  return totals.map((total) => ({ total }));
}
const lockedByHp = (draft) => (draft.hp ? { error: 'Hit points are rolled, so the scores, ancestry and class are set.' } : null);

tavern.actions.register('builder-start', (ctx) => {
  const config = builderConfig();
  const user = ctx.user;
  if (allDrafts()[user.id]) return { error: 'You already have a character in the making.' };
  if (user.role !== 'gm' && allowanceLeft(config, user.id) < 1) return { error: 'You have no character allowance. Ask the GM for one.' };
  const method = methodsOnOffer(homebrew().abilityMethods, config).find((m) => m.key === ctx.args.method);
  if (!method) return { error: "That way of rolling isn't on offer now." };
  const rerolls = user.role === 'gm' ? config.rerolls : (config.allowances[user.id]?.rerolls ?? config.rerolls);
  const draft = {
    method: method.key, methodLabel: method.label, formula: method.formula, assign: method.assign,
    sets: [], kept: 0, pending: false, assignment: {}, rerolls: { ...rerolls }, ancestry: null, class: null, hp: null,
  };
  draft.sets = [rollScoreSet(ctx, draft)];
  saveDraft(user.id, draft);
  return { ok: true };
});

tavern.actions.register('builder-reroll', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  const locked = lockedByHp(draft);
  if (locked) return locked;
  const kind = String(ctx.args.kind);
  if (!(kind in REROLL_KINDS)) return { error: 'No such reroll.' };
  if (draft.pending) return { error: 'Keep one of the two sets first.' };
  if (!(draft.rerolls[kind] > 0)) return { error: 'No rerolls of that kind left.' };
  const set = draft.sets[draft.kept];
  if (kind === 'single') {
    const i = Math.trunc(Number(ctx.args.index));
    if (!(i >= 0 && i < set.length)) return { error: 'Pick a score to roll again.' };
    const label = `${draft.assign ? `Roll ${i + 1}` : BUILDER_LABELS[i]} (was ${set[i].total})`;
    const { totals } = rolledCard({ title: `${ctx.user.name}: reroll a score`, subtitle: draft.methodLabel }, [{ formula: draft.formula, label }]);
    set[i] = { total: totals[0] };
  } else {
    const fresh = rollScoreSet(ctx, draft, REROLL_KINDS[kind].label);
    if (kind === 'full') { draft.sets = [fresh]; draft.kept = 0; draft.assignment = {}; }
    else { draft.sets = [set, fresh]; draft.kept = 0; draft.pending = true; }
  }
  draft.rerolls[kind] -= 1;
  saveDraft(ctx.user.id, draft);
  return { ok: true };
});

tavern.actions.register('builder-keep', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  if (!draft.pending) return { error: "There's no second set to choose from." };
  const i = Number(ctx.args.set) === 1 ? 1 : 0;
  draft.sets = [draft.sets[i]];
  draft.kept = 0;
  draft.pending = false;
  if (i === 1) draft.assignment = {};
  saveDraft(ctx.user.id, draft);
  return { ok: true };
});

tavern.actions.register('builder-assign', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  const locked = lockedByHp(draft);
  if (locked) return locked;
  if (!draft.assign) return { error: 'These scores go down the line.' };
  // Rolls may still be waiting to be placed; the scores count once all six are.
  const n = draft.sets[draft.kept].length;
  const a = {};
  for (const k of ABILITY_KEYS) {
    const v = ctx.args.assignment?.[k];
    if (v === undefined || v === null || v === '') continue;
    const i = Math.trunc(Number(v));
    if (!(i >= 0 && i < n)) return { error: 'No such roll.' };
    a[k] = i;
  }
  if (new Set(Object.values(a)).size !== Object.keys(a).length) return { error: 'Place each roll on one ability.' };
  draft.assignment = a;
  saveDraft(ctx.user.id, draft);
  return { ok: true };
});

tavern.actions.register('builder-pick', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  const kind = ctx.args.kind === 'class' ? 'class' : 'ancestry';
  const locked = lockedByHp(draft);
  if (locked) return locked;
  const option = optionsOnOffer(builderConfig(), kind === 'class' ? 'osr.class' : 'osr.ancestry').find((o) => o.key === ctx.args.key);
  if (!option) return { error: `That ${kind} isn't on offer.` };
  if (kind === 'ancestry' && draft.raceAsClass) return { error: `${builderConfig().options[draft.class]?.name ?? 'Your class'} is a race as well as a class: it's the ancestry. Pick another class to choose an ancestry.` };
  if (kind === 'class' && draft.class !== option.key) {
    // The class's prime requisites (the player types the % next), and whether it's a race as
    // well (B/X Elf), read from its archive entry now. A race-as-class class is the ancestry.
    let entry = null;
    try { entry = tavern.archives.get({ archive: option.archive, entry: option.entry }); } catch { entry = null; }
    draft.prime = { abilities: primeRequisitesOf(entry?.data?.primeRequisites), notes: String(entry?.data?.primeNotes ?? '').trim().slice(0, 1000), value: null };
    draft.raceAsClass = !!entry?.data?.raceAsClass;
    if (draft.raceAsClass) draft.ancestry = null;
  }
  draft[kind] = option.key;
  saveDraft(ctx.user.id, draft);
  return { ok: true };
});

/** The player's Prime Requisite XP %, as their rules give it for the class's prime requisites. Until the character is made. */
tavern.actions.register('builder-prime', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  if (!hasPrimeStep(draft)) return { error: 'This class has no prime requisite.' };
  const value = primePercentOf(ctx.args.value);
  if (value === null) return { error: 'Type the Prime Requisite XP % as a number (0 for none).' };
  draft.prime = { ...draft.prime, value };
  saveDraft(ctx.user.id, draft);
  return { ok: true, value };
});

tavern.actions.register('builder-hp', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  if (draft.hp) return { error: 'Hit points are already rolled.' };
  const scores = scoresOf(draft);
  const config = builderConfig();
  const cls = draft.class ? config.options[draft.class] : null;
  if (!scores || !cls) return { error: 'Settle the scores and pick a class first.' };
  if (draftStep(draft) === 'prime') return { error: 'Set the Prime Requisite XP % first.' };
  const die = hitDieFormula(cls.hitDice);
  const mod = getModifier(scores.con);
  const rolled = config.hp.rule === 'max' ? hitDieMax(die)
    : rolledCard({ title: `${ctx.user.name}: hit points`, subtitle: `${cls.name} · ${die}, CON ${signed(mod)}` }, [{ formula: die, label: 'Hit Die' }]).totals[0];
  draft.hp = { die, rolled, mod, total: Math.max(config.hp.minimum, rolled + mod), rule: config.hp.rule };
  // The starting choices are taken now, from the campaign, the ancestry and the class, so later
  // edits to them don't shift a draft under way.
  draft.steps = creationSteps(config, {
    ancestry: draft.ancestry, class: draft.class,
    ancestryRecipe: ownRecipe(config.options[draft.ancestry]), classRecipe: ownRecipe(cls),
  });
  // Items given outright are had already (a kit one is dropped if the character buys instead).
  draft.results = givenResults(draft.steps);
  draft.partials = {};
  // What level 1 gives (abilities, skill systems) and the skill points to spend, taken now too.
  Object.assign(draft, levelOneGrants(config, draft, scores));
  saveDraft(ctx.user.id, draft);
  return { ok: true, hp: draft.hp.total };
});

/**
 * What a new character's ancestry and class give at level 1, read from their archive entries: the
 * abilities and skill systems held there with a grant level of 1 (`grants`, to show), and for each
 * skill system the class advances by points, its level-1 points (the line's formula with the
 * rolled scores), cap and skills (`skills`, to spend before the character is made).
 */
function levelOneGrants(config, draft, scores) {
  const vars = { charlevel: 1, level: 1, classlevel: 1, casterlevel: 1, ...Object.fromEntries(ABILITY_KEYS.map((k) => [k, getModifier(scores[k])])) };
  const grants = [];
  const systems = new Map();
  for (const key of [draft.ancestry, draft.class].filter(Boolean)) {
    const o = config.options[key];
    if (!o) continue;
    let held = [];
    try { held = tavern.archives.search({ archive: o.archive, folder: o.entry, data: true, limit: 100 })?.entries ?? []; } catch { held = []; }
    for (const e of held) {
      if (!['osr.ability', 'osr.skills'].includes(e.type) || (Number(e.data?.grantLevel) || 1) > 1) continue;
      grants.push({ name: e.name, type: e.type, from: o.name, category: e.type === 'osr.ability' ? String(e.data?.category ?? '') : '' });
      if (e.type === 'osr.skills') systems.set(slugify(e.data?.identifier || e.name), e);
    }
  }
  const offers = new Map();
  const cls = config.options[draft.class];
  let lines = [];
  try { lines = cls ? skillPointLines(tavern.archives.get({ archive: cls.archive, entry: cls.entry })?.data?.skillPoints) : []; } catch { lines = []; }
  for (const line of lines.filter((l) => l.advancement === 'points')) {
    const slug = slugify(line.system);
    const e = systems.get(slug);
    if (!e) continue;
    const sys = skillSystemOf(e.data);
    if (!sys.skills.length) continue;
    const points = pointsAt(line, 1, vars, FORMULA);
    const had = offers.get(slug);
    if (had) { had.points += points; continue; }
    const cap = rankCap(sys, 1);
    offers.set(slug, { slug, name: e.name, points, cap: Number.isFinite(cap) ? cap : 99, banking: sys.banking, skills: sys.skills.map((k) => ({ key: k.key, name: k.name })), ranks: {} });
  }
  return { grants, skills: [...offers.values()].filter((o) => o.points > 0) };
}

/** A rank of a new character's skill bought (`delta` 1) with their level-1 points, or taken back (-1). */
tavern.actions.register('builder-skill', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  const o = (draft.skills ?? []).find((x) => x.slug === String(ctx.args.slug ?? ''));
  const key = String(ctx.args.key ?? '');
  if (!o || !o.skills.some((k) => k.key === key)) return { error: 'That skill is gone.' };
  const rank = Number(o.ranks?.[key]) || 0;
  if (Number(ctx.args.delta) > 0) {
    if (draftSpent(o) >= o.points) return { error: `No ${o.name} points left.` };
    if (rank >= o.cap) return { error: `${o.name}: no skill goes above ${o.cap} rank${o.cap === 1 ? '' : 's'} at level 1.` };
    o.ranks = { ...o.ranks, [key]: rank + 1 };
  } else {
    if (rank < 1) return { error: 'No ranks to take back.' };
    o.ranks = { ...o.ranks, [key]: rank - 1 };
    if (!o.ranks[key]) delete o.ranks[key];
  }
  saveDraft(ctx.user.id, draft);
  return { ok: true };
});

/** A new character's skill ranks, chosen in the builder, onto their copies of the systems (the points they cost taken off). */
function applyDraftSkills(actorId, draft) {
  if (!(draft.skills ?? []).some((o) => draftSpent(o))) return;
  const mine = (tavern.documents.list({ type: 'osr.skills', parentId: actorId, data: true }) ?? []).map((d) => ({ ...d, data: d.data ?? {} }));
  const changes = [];
  for (const o of draft.skills ?? []) {
    const spent = draftSpent(o);
    const doc = spent ? mine.find((d) => systemSlug(d) === o.slug) : null;
    if (!doc) continue;
    const st = skillStateOf(doc.data);
    const ranks = { ...st.ranks };
    for (const [k, n] of Object.entries(o.ranks ?? {})) ranks[k] = (ranks[k] ?? 0) + (Number(n) || 0);
    changes.push({ id: doc.id, change: [{ op: 'set', path: 'ranks', value: ranks }, { op: 'set', path: 'points', value: Math.max(0, st.points - spent) }] });
  }
  if (changes.length) tavern.documents.updateMany(changes);
}

/** A class's or ancestry's own progression choices (`data.creation`), read from its archive entry. */
function ownRecipe(option) {
  if (!option) return null;
  try { return tavern.archives.get({ archive: option.archive, entry: option.entry })?.data?.creation ?? null; } catch { return null; }
}

/** A table, as the member may read it: a campaign table by id, or an archived one by its link. */
function readTable(ref) {
  const a = archiveLink(ref);
  try { return a ? tavern.archives.get(a) : tavern.documents.get(ref); } catch { return null; }
}
/** A linked document's name (a campaign document, or an archive entry). */
function linkedName(link) {
  const a = archiveLink(link);
  try { return (a ? tavern.archives.get(a) : tavern.documents.get(link))?.name ?? ''; } catch { return ''; }
}
const stepTitle = (step) => step.label || stepKindTitle(step.kind);
/**
 * The results of the give steps among `steps` (their item, its quantity), by step key: had as soon
 * as the steps come up. One with no item set gives nothing.
 */
function givenResults(steps) {
  const out = {};
  for (const st of steps) {
    if (!isGiveStep(st)) continue;
    out[st.key] = { lines: st.item ? [{ link: st.item, name: linkedName(st.item), type: '', text: '', ...(st.quantity > 1 ? { count: st.quantity } : {}) }] : [] };
  }
  return out;
}

/**
 * Roll a step's table its number of times, in chat; on a repeat a unique step rolls again (a few
 * tries). A campaign table or an archived one (TM F49); each line's count comes back (F50).
 */
function rollStep(step, seen = new Set(), modifier = 0) {
  const lines = [];
  for (let i = 0; i < step.times; i++) {
    let got = [];
    for (let tries = 0; tries < (step.unique ? 8 : 1); tries++) {
      // A modifier is core's to add (TM F62): the line is found by the modified total, ends included.
      const r = modifier ? tavern.tables.roll(step.table, { modifier }) : tavern.tables.roll(step.table);
      if (!r.lines) return { error: `${stepTitle(step)}: the table's roll is hidden from you, so it can't be used. Ask the GM to change the table's visibility.` };
      // What came up: documents and text, not the tables rolled on the way (their lines come too).
      got = r.lines.filter((l) => l.link?.type !== 'core.table').map((l) => ({
        link: l.link?.id ?? null, name: l.link?.name ?? '', type: l.link?.type ?? '', text: l.text || (l.link ? '' : lineText(step.table, l)), ...(Number.isFinite(l.count) ? { count: l.count } : {}),
      }));
      const sig = got.map((l) => l.link ?? l.text).join('|');
      if (!step.unique || !seen.has(sig)) { seen.add(sig); break; }
    }
    lines.push(...got);
  }
  return { lines };
}

/**
 * The text of a rolled line that came back with neither a document nor text: a document line left
 * without one ("None" on a weapon table, say). Its own text from the table, read by its range, if
 * the member may read the table and it's the table's own line (not a nested one); else blank,
 * which shows as None.
 */
function lineText(tableRef, line) {
  if (line.depth) return '';
  const rows = readTable(tableRef)?.data?.rows;
  if (!Array.isArray(rows)) return '';
  const row = rows.find((r) => (r.min === r.max ? String(r.min) : `${r.min}–${r.max}`) === line.range);
  return String(row?.text ?? '').trim();
}

/**
 * A table line's link as something to copy: in an archived table, a plain id is an entry of the
 * same archive (as core finds it, TM F49), so it becomes that entry's `archive:` link.
 */
function lineLink(tableRef, link) {
  const a = archiveLink(tableRef);
  return a && !archiveLink(link) ? `archive:${a.archive}/${link}` : link;
}
/** The document lines a choose step offers: each line's link (once), with its count as written. */
function tableChoices(step) {
  const table = readTable(step.table);
  if (!table || table.type !== 'core.table') return null;
  const rows = Array.isArray(table.data?.rows) ? table.data.rows : [];
  const out = new Map();
  for (const r of rows) if (r.type === 'document' && r.link && !out.has(lineLink(step.table, r.link))) out.set(lineLink(step.table, r.link), r.count ?? null);
  return out;
}
/** A line's count as written ("20", "3d6"), as a number: dice are rolled, unseen. Missing: none. */
function countOf(written) {
  if (written === null || written === undefined || String(written).trim() === '') return undefined;
  const n = Number(written);
  if (Number.isFinite(n)) return Math.max(0, Math.trunc(n));
  try { return Math.max(0, Math.trunc(tavern.rolls.evaluate(String(written)).total)); } catch { return undefined; }
}

tavern.actions.register('builder-equipment', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  const config = builderConfig();
  if (config.equipment !== 'choice') return { error: 'The GM has set how equipment is had.' };
  const mode = ctx.args.mode === 'buy' ? 'buy' : 'kit';
  if (draft.equipment && Object.keys({ ...(draft.results ?? {}), ...(draft.partials ?? {}) }).some((k) => draft.steps.find((s) => s.key === k)?.kit)) return { error: 'A kit step is already under way.' };
  draft.equipment = mode;
  saveDraft(ctx.user.id, draft);
  return { ok: true };
});

tavern.actions.register('builder-step', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  const config = builderConfig();
  const step = stepsToDo(config, draft).find((s) => s.key === ctx.args.key);
  if (!step) return { error: 'That step is done, or not yours to do.' };
  if (step.kit && !equipmentOf(config, draft)) return { error: 'Choose a starting kit or buying first.' };
  if (!step.table) return { error: `${stepTitle(step)} has no table. Ask the GM.` };
  // A new character: level 1 in everything, their abilities' modifiers from the kept scores.
  const scores = scoresOf(draft) ?? {};
  const vars = { level: 1, classlevel: 1, charlevel: 1, casterlevel: 1, ...Object.fromEntries(Object.keys(ABILITIES).map((k) => [k, scores[k] ? getModifier(scores[k]) : 0])) };
  const { modifier, error: bad } = stepModifier(step, vars, ctx.args.bonus);
  if (bad) return { error: bad };
  const r = step.kind === 'either' ? eitherStep(ctx, draft, step, modifier) : takeStep(ctx, step, modifier);
  if (r.error) return r;
  if (step.kind !== 'either') draft.results = { ...(draft.results ?? {}), [step.key]: { lines: r.lines } };
  saveDraft(ctx.user.id, draft);
  return { ok: true, ...(r.left !== undefined ? { left: r.left } : {}) };
});

/**
 * What a step adds to its roll: its bonus formula worked out with `vars` (@classlevel, @level,
 * @charlevel, @str…), plus the player's own bonus if it asks for one. `{ modifier }`, or `{ error }`
 * when the formula can't be worked out.
 */
function stepModifier(step, vars, extra) {
  if (!stepHasModifier(step)) return { modifier: 0 };
  const text = String(step.bonus ?? '').trim();
  let n = 0;
  if (text) {
    const bad = { error: `${stepTitle(step)}: its bonus "${text}" can't be worked out. Use numbers and @classlevel, @level, @charlevel or an ability (@str…).` };
    try { n = Math.trunc(evaluateArithmetic(resolveVars(text, vars))); } catch { return bad; }
    if (!Number.isFinite(n)) return bad;
  }
  return { modifier: Math.max(-1000, Math.min(1000, n + playerBonus(step, extra))) };
}

/**
 * A roll or choose step taken: its lines (`picks` for a choice), or `{ error }`. Builder and
 * level-ups alike. `modifier`: added to a roll (stepModifier).
 */
function takeStep(ctx, step, modifier = 0) {
  if (step.kind === 'roll') {
    let r;
    try { r = rollStep(step, new Set(), modifier); } catch (e) { return { error: `${stepTitle(step)}: ${e?.message ?? e}` }; }
    return r;
  }
  const choices = tableChoices(step);
  if (!choices) return { error: `${stepTitle(step)}: you can't read its table. Ask the GM to let players see its lines.` };
  const picks = [...new Set((Array.isArray(ctx.args.picks) ? ctx.args.picks : []).map(String))];
  if (picks.length > step.count) return { error: `Choose up to ${step.count}.` };
  if (picks.some((p) => !choices.has(p))) return { error: "That isn't on the table." };
  return { lines: picks.map((link) => { const count = countOf(choices.get(link)); return { link, name: linkedName(link), type: '', text: '', ...(count !== undefined ? { count } : {}) }; }) };
}

/**
 * One go at a roll-or-choose step: `how` roll (once), pick (`picks`, up to what's left) or finish
 * (keep what's had, the rest given up). It's done once all `times` are had. With No repeats, a
 * roll goes again on something already had, and a pick can't be one. `draft` is anything with
 * `results` and `partials` (a builder draft, a level-up); the caller saves it.
 */
function eitherStep(ctx, draft, step, modifier = 0) {
  const p = partialOf(draft, step.key);
  const left = step.times - p.used;
  const how = ['roll', 'pick', 'finish'].includes(ctx.args.how) ? ctx.args.how : null;
  if (!how) return { error: 'Roll, choose or finish.' };
  if (how === 'roll') {
    if (left < 1) return { error: 'Nothing left to roll.' };
    let r;
    try { r = rollStep({ ...step, times: 1 }, new Set(p.sigs), modifier); } catch (e) { return { error: `${stepTitle(step)}: ${e?.message ?? e}` }; }
    if (r.error) return r;
    p.lines.push(...r.lines);
    p.sigs.push(r.lines.map((l) => l.link ?? l.text).join('|'));
    p.used += 1;
  } else if (how === 'pick') {
    const choices = tableChoices(step);
    if (!choices) return { error: `${stepTitle(step)}: you can't read its table. Ask the GM to let players see its lines.` };
    const picks = [...new Set((Array.isArray(ctx.args.picks) ? ctx.args.picks : []).map(String))];
    if (!picks.length) return { error: 'Choose something first.' };
    if (picks.length > left) return { error: `Only ${left} left.` };
    if (picks.some((l) => !choices.has(l))) return { error: "That isn't on the table." };
    if (step.unique && picks.some((l) => p.sigs.includes(l))) return { error: 'You already have that.' };
    for (const link of picks) {
      const count = countOf(choices.get(link));
      p.lines.push({ link, name: linkedName(link), type: '', text: '', ...(count !== undefined ? { count } : {}) });
      p.sigs.push(link);
    }
    p.used += picks.length;
  }
  if (how === 'finish' || p.used >= step.times) {
    draft.results = { ...(draft.results ?? {}), [step.key]: { lines: p.lines } };
    const { [step.key]: _, ...rest } = draft.partials ?? {};
    draft.partials = rest;
  } else {
    draft.partials = { ...(draft.partials ?? {}), [step.key]: p };
  }
  return { ok: true, left: Math.max(0, step.times - p.used) };
}

/**
 * Copy a linked document (with what it holds) onto the character: an archive entry is imported; a
 * campaign document is copied, parents first.
 */
/**
 * What a step came up with, onto a character: documents copied on (a line's count as quantity),
 * text lines left for the GM. A spell goes to a casting system that grants (Dolmenwood's fairy
 * runes): it's granted, and one the character already has is granted again, not copied twice.
 * `{ got, byHand }`, for the card.
 */
function applyLines(charId, lines) {
  const got = [];
  const byHand = [];
  for (const l of lines) {
    const times = l.count !== undefined ? `${l.count} × ` : '';
    if (!l.link) { if (!isNoneLine(l)) byHand.push(`${times}${l.text}`); continue; }
    try {
      const again = grantAgain(charId, l.link);
      if (again) { got.push(`${l.name || again.name} (granted again: ${again.casting})`); continue; }
      const ids = bringOnto(charId, l.link, l.count);
      const made = ids[0] ? tavern.documents.get(ids[0]) : null;
      const granted = made?.type === 'osr.spell' ? grantSpell(charId, made) : null;
      got.push(`${times}${l.name || 'an item'}${granted ? ` (granted: ${granted})` : ''}`);
    } catch (e) { byHand.push(`${l.name || l.link} (${e?.message ?? e})`); }
  }
  return { got, byHand };
}

/**
 * Grant a spell the character holds in the first casting system that grants and can take it (its
 * source, its access): a grant more each time. The casting's label, or null if none takes it.
 */
function grantSpell(charId, spell) {
  const methods = homebrew().methods ?? [];
  const holders = ['osr.class', 'osr.ability', 'osr.ancestry'].flatMap((t) => heldDocs(charId, t))
    .sort((a, b) => (a.data?.active === false) - (b.data?.active === false)); // active classes first
  for (const holder of holders) {
    const castings = castingsOf(holder);
    for (const [id, entry] of Object.entries(castings)) {
      const method = methods.find((m) => m.key === entry.method);
      if (method?.acquisition !== 'granted' || !canAccess(entry, spell)) continue;
      castings[id] = { ...entry, knownSpells: [...(entry.knownSpells ?? []), spellSlug(spell)] };
      tavern.documents.update(holder.id, { data: { castings } });
      return method.label || 'granted';
    }
  }
  return null;
}

/** A spell line the character already holds, and a granting system takes: granted again, not copied. */
function grantAgain(charId, link) {
  const a = archiveLink(link);
  let doc = null;
  try { doc = a ? tavern.archives.get(a) : tavern.documents.get(link); } catch { doc = null; }
  if (doc?.type !== 'osr.spell') return null;
  const slug = spellSlug(doc);
  const held = heldDocs(charId, 'osr.spell').find((x) => spellSlug(x) === slug);
  if (!held) return null;
  const casting = grantSpell(charId, held);
  return casting ? { name: held.name, casting } : null;
}

function bringOnto(charId, link, count) {
  const ids = copyOnto(charId, link);
  if (count !== undefined && ids[0]) {
    const made = tavern.documents.get(ids[0]);
    if (made && made.data && 'quantity' in made.data) tavern.documents.update(ids[0], [{ op: 'set', path: 'quantity', value: count }]);
  }
  return ids;
}
/** The copy itself: the new top document's id first. Whole: its flags and effects, and what it holds (ADR 0160). */
function copyOnto(charId, link) {
  const a = archiveLink(link);
  if (a) return tavern.archives.import(a, { into: charId });
  return tavern.documents.copy([link], { into: charId });
}

/**
 * Make the character, owned by the player as if they'd made it, though they may not make actors
 * themselves (TM F47: `owners`, with documents.write:osr.character). A GM's needs no owner.
 * Its token is Unique (TM ADR 0031): placing it again moves it, never a copy with its own HP. Core
 * would guess so for a player's, not for one a GM makes for them; core's flags namespace is replaced
 * whole, so what's there is kept.
 */
function makeOwnedCharacter(user, name, data) {
  const id = tavern.documents.create({ type: 'osr.character', name, data, ...(user.role === 'gm' ? {} : { owners: [user.id] }) });
  try {
    const core = tavern.documents.get(id)?.flags?.core ?? {};
    tavern.documents.update(id, { flags: { core: { ...core, token: { ...(core.token ?? {}), unique: true } } } });
  } catch { /* Token ▸ Unique can be ticked by hand */ }
  return { id };
}

/**
 * The chosen ancestry and class come in as the player, so they must be able to browse each one's
 * archive (TM F48 declined: an archive's Permissions say who reads it). Checked before anything is
 * made, so a shut archive leaves the draft as it was. The GM's settings warn about it too.
 */
function unreadableChoices(config, draft) {
  const shut = [];
  for (const key of [draft.ancestry, draft.class].filter(Boolean)) {
    const o = config.options[key];
    let access = null;
    try { access = tavern.archives.accessOf(o.archive); } catch { access = null; }
    if (!access || access === 'none') shut.push(o.name);
  }
  return shut;
}

tavern.actions.register('builder-finish', (ctx) => {
  const { draft, error } = myDraft(ctx);
  if (error) return { error };
  const name = String(ctx.args.name ?? '').trim();
  if (!name) return { error: 'Give the character a name.' };
  const config = builderConfig();
  if (draftStep(draft, config) !== 'name') return { error: 'Finish the steps first.' };
  const user = ctx.user;
  if (user.role !== 'gm' && allowanceLeft(config, user.id) < 1) return { error: 'You have no character allowance left.' };
  const shut = unreadableChoices(config, draft);
  if (shut.length) return { error: `${shut.join(' and ')} ${shut.length > 1 ? 'come' : 'comes'} from an archive you can't browse. Ask the GM to open it to players (Permissions… in the Archives list). Your draft is kept.` };
  const scores = scoresOf(draft);
  const data = {
    abilities: Object.fromEntries(ABILITY_KEYS.map((k) => [k, { value: scores[k], bonus: 0 }])),
    hp: { value: draft.hp.total, max: draft.hp.total },
    ...(hasPrimeStep(draft) ? { xp: { pending: 0, primeRequisite: draft.prime.value } } : {}),
  };
  const made = makeOwnedCharacter(user, name, data);
  if (made.error) return made;
  // The character is made: the allowance is spent and the draft gone before anything else, so
  // nothing that goes wrong later leaves a draft that would make a second character.
  if (user.role !== 'gm') spendAllowance(user.id);
  saveDraft(user.id, null);
  // Everything else is a job, a step a run (core's jobs: each run has its own calls and its own
  // time). The ancestry and the class each bring a dozen documents or more, and every one of them
  // has core work the character's values out again on the clock of the run that brought it; in
  // one run with the grants that was four times a run's 50 ms, and it stopped part-way whenever
  // core's check caught it (the first live session, three players making characters at once).
  // Then the grants and the level-1 skill ranks; then what the starting choices came up with, a
  // line a run (each can take a dozen calls: a copy, a spell granted).
  const mode = equipmentOf(config, draft);
  const lines = (draft.steps ?? []).filter((step) => !(step.kit && mode === 'buy')).flatMap((step) => draft.results?.[step.key]?.lines ?? []);
  const steps = [
    ...[draft.ancestry, draft.class].filter(Boolean).map((key) => { const o = config.options[key]; return { step: 'import', archive: o.archive, entry: o.entry, name: o.name }; }),
    // The level-1 abilities, a few a run; the last makes whatever is left, then the skill ranks.
    { step: 'ready', most: 6 }, { step: 'ready', most: 6 }, { step: 'ready', most: 6 }, { step: 'ready' },
  ];
  const anc = draft.raceAsClass ? '' : config.options[draft.ancestry]?.name ?? '';
  const cls = config.options[draft.class]?.name ?? '';
  const card = { title: `${name} joins the campaign`, subtitle: `${user.name} · ${[anc, cls].filter(Boolean).join(' ')}`,
    rows: [
      { label: '', value: ABILITY_KEYS.map((k) => `${ABILITY_ABBR[k]} ${scores[k]}`).join(' · ') }, { label: 'Hit points', value: String(draft.hp.total) },
      ...(hasPrimeStep(draft) ? [{ label: 'Prime Requisite', value: `${draft.prime.abilities.map((k) => ABILITY_ABBR[k]).join(', ')} · ${signed(draft.prime.value)}% XP` }] : []),
      ...(mode === 'buy' ? [{ label: 'Equipment', value: 'Buys it with starting gold', tone: 'warning' }] : []),
    ] };
  tavern.jobs.start(STARTING_LINES, [...steps, ...lines], { batch: 1, data: { charId: made.id, card, skills: draft.skills ?? [], expect: [...steps.filter((x) => x.step === 'import').map((x) => x.name), STARTING_READY] } });
  return { ok: true, id: made.id };
});

// ---- a new character's starting choices, a line a run (core's jobs: each run has its own calls)
const STARTING_LINES = 'builder-lines';
/** What the lines came up with so far, by job (the store, so each run adds to it). */
const startingJobs = () => ({ ...(tavern.store.get('builderJobs') ?? {}) });
const startingSoFar = (id) => startingJobs()[id] ?? { got: [], byHand: [] };
const STARTING_READY = 'level 1 abilities and skill ranks';
/**
 * One of a new character's steps before its starting choices. `import`: the ancestry or the class
 * (with its abilities), a class at level 1. `ready`: the abilities level 1 reaches, copied on (at
 * most `most` of them; the last `ready` has none and makes the rest), and then the level-1 skill
 * ranks. Quietly: each document brought would set off a sync of its own.
 */
function startingStep(data, item) {
  const charId = data.charId;
  if (item.step === 'import') {
    quietly(() => {
      const imported = tavern.archives.import({ archive: item.archive, entry: item.entry }, { into: charId });
      const classIds = (imported.length ? tavern.documents.getMany(imported) : []).filter((d) => d?.type === 'osr.class').map((d) => d.id);
      if (classIds.length) tavern.documents.updateMany(classIds.map((id) => ({ id, change: [{ op: 'set', path: 'level', value: 1 }, { op: 'set', path: 'active', value: true }, { op: 'set', path: 'xp', value: 0 }] })));
    });
  } else if (item.step === 'ready') {
    quietly(() => {
      syncGrants(charId, item.most ?? Infinity);
      if (item.most) return;
      try { applyDraftSkills(charId, { skills: data.skills ?? [] }); } catch { /* the ranks can be bought on the Skills tab */ }
    });
  }
}
tavern.hooks.on('job.batch', (e) => {
  if (e.name !== STARTING_LINES) return;
  const so = startingSoFar(e.id);
  for (const item of e.items.filter((i) => i?.step)) {
    const what = item.step === 'import' ? item.name : STARTING_READY;
    try { startingStep(e.data, item); so.done = [...(so.done ?? []), what]; }
    catch (err) { so.done = [...(so.done ?? []), what]; so.byHand.push(`${what} (${err?.message ?? err})`); }
  }
  const lines = e.items.filter((i) => !i?.step);
  if (lines.length) {
    try {
      const r = applyLines(e.data.charId, lines);
      so.got.push(...r.got);
      so.byHand.push(...r.byHand);
    } catch (err) { so.byHand.push(`a starting choice (${err?.message ?? err})`); }
  }
  tavern.store.set('builderJobs', { ...startingJobs(), [e.id]: so });
});
tavern.hooks.on('job.done', (e) => {
  if (e.name !== STARTING_LINES) return;
  const so = startingSoFar(e.id);
  const card = e.data?.card ?? { title: 'A new character', rows: [] };
  const rows = [...(card.rows ?? [])];
  if (so.got.length) rows.splice(Math.min(rows.length, 2), 0, { label: 'Starting with', value: so.got.join(', ') });
  // A step whose run was stopped (out of time) says nothing itself: named here, for the GM.
  const lost = (e.data?.expect ?? []).filter((w) => !(so.done ?? []).includes(w));
  if (lost.length) so.byHand.push(...lost.map((w) => `${w} (didn't come in)`));
  if (so.byHand.length) rows.push({ label: 'For the GM to add', value: so.byHand.join('; '), tone: 'warning' });
  if (e.cancelled) rows.push({ label: 'Starting choices', value: 'Not all brought in: the GM adds the rest', tone: 'warning' });
  tavern.chat.card({ ...card, rows });
  const jobs = startingJobs();
  delete jobs[e.id];
  tavern.store.set('builderJobs', jobs);
});

/** One of a player's allowance is spent: a character made, or one thrown away (`discarded`). */
function spendAllowance(userId, discarded = false) {
  const allowances = tavern.store.get('builder.allowances') ?? {};
  const a = allowances[userId];
  if (!a) return;
  const next = { ...a, used: (Number(a.used) || 0) + 1 };
  if (discarded) next.discarded = (Number(a.discarded) || 0) + 1;
  tavern.store.set('builder.allowances', { ...allowances, [userId]: next });
}

/**
 * Throw a character in the making away: its rolls, rerolls and picks. A player may throw away
 * their own, a GM anyone's. Either way it spends the allowance it was rolled on, as making it
 * would have: no fresh rolls without the GM giving another (+1). A GM's own drafts use none.
 */
tavern.actions.register('builder-discard', (ctx) => {
  const target = String(ctx.args.user ?? ctx.user.id);
  if (target !== ctx.user.id && ctx.user.role !== 'gm') return { error: "Only a GM can throw away someone else's character." };
  const draft = allDrafts()[target];
  if (!draft) return { error: 'There is no character in the making to throw away.' };
  const ownGm = target === ctx.user.id && ctx.user.role === 'gm';
  if (!ownGm) spendAllowance(target, true);
  saveDraft(target, null);
  return { ok: true };
});

// ---- Activities (shared/activities.js; the party sheet's Activities tab) ----
// A party's activity under way lives in the store's `activities` area, by the party's id. Only
// these actions write it, so a page can't change a roll or move someone else's character. A
// player acts for the characters they can change (worked out when the activity starts); the GM
// for anyone. Camping is the first: the `camp` action, with `op` saying what to do. Wilderness
// (`wild`) keeps its own in the same place, told apart by `kind`.
// By party, inside the area: a party's id isn't always a store key (core allows letters, digits, _).
const campOf = (partyId) => tavern.store.get('activities')?.[partyId] ?? null;
function saveCamp(partyId, camp) {
  const { [partyId]: _old, ...rest } = tavern.store.get('activities') ?? {};
  tavern.store.set('activities', camp ? { ...rest, [partyId]: camp } : rest);
}
const isGm = (ctx) => ctx.user.role === 'gm';
const personIn = (camp, id) => camp.people.find((p) => p.id === id) ?? null;
const nameOfPerson = (camp, id) => personIn(camp, id)?.name ?? 'someone';
const mayAct = (ctx, person) => isGm(ctx) || !!person?.owners?.includes(ctx.user.id);
const actorOfPerson = (person) => (person && person.kind !== 'helper' ? tavern.documents.get(person.id) : null);
/** Everything a person carries, however deep (none for a helper). */
function carried(person) {
  if (!person || person.kind === 'helper') return [];
  const ids = tavern.documents.list({ parentId: person.id, depth: 'all' }).map((x) => x.id);
  const out = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...tavern.documents.getMany(ids.slice(i, i + 100)));
  return out.filter(Boolean);
}
const quantityOf = (item) => (item?.data && 'quantity' in item.data ? Math.max(0, Number(item.data.quantity) || 0) : 1);
/** Use up `n` of an item: less quantity, or gone at none. */
function useUp(item, n) {
  const left = quantityOf(item) - n;
  if (left > 0 && 'quantity' in (item.data ?? {})) tavern.documents.update(item.id, [{ op: 'set', path: 'quantity', value: left }]);
  else tavern.documents.delete(item.id);
}

/** The party's members and retainers (characters or creatures), and who may act for each. */
function campPeople(party) {
  const ids = [...new Set([...(party.data.members ?? []), ...(party.data.companions ?? []).filter((c) => c.role === 'retainer').map((c) => c.actorId)])];
  const docs = ids.length ? tavern.documents.getMany(ids).filter((d) => d && ['osr.character', 'osr.creature'].includes(d.type)) : [];
  let players = [];
  try { players = (tavern.members.list({ role: 'player', limit: 100 })?.members ?? []).map((m) => m.id); } catch { players = []; }
  return docs.map((d) => {
    let access = {};
    try { access = players.length ? tavern.documents.accessOf(d.id, players) ?? {} : {}; } catch { access = {}; }
    return { id: d.id, name: d.name, kind: d.type === 'osr.creature' ? 'creature' : 'character', owners: players.filter((m) => ['edit', 'owner'].includes(access[m])) };
  });
}

/** A character's card speaks as them (TM F55), so their name is on it; a helper's as the party. */
const speakAs = (person) => (person && person.kind !== 'helper' ? { as: person.id } : undefined);

/**
 * How a person rolls one of an activity's checks (an ability score, or an ability they have by
 * name): its formula and label, a line for the card, and how a total is judged (`ok`, `crit` for
 * a natural failure). A helper or a creature without scores counts as 10 (+0). `held`: what they
 * hold, when it's been read already (their abilities are looked for there).
 */
function checkPlan(person, actor, check, modifier, checkRules = null, held = null) {
  const mod = (Number(modifier) || 0) + (Number(check.modifier) || 0);
  if (check.kind === 'ability') {
    const item = actor ? (held ? held.filter((d) => d.type === 'osr.ability') : heldDocs(actor.id, 'osr.ability')).find((a) => a.name.trim().toLowerCase() === check.ability.trim().toLowerCase()) : null;
    if (!item || !item.data.formula) return { error: `${person.name} has no ${check.ability || 'such'} ability to roll.` };
    const a = item.data;
    const bonus = (a.modifier ? actor.derived?.abilities?.[a.modifier]?.mod ?? 0 : 0) + mod;
    const t = Number(a.target) || 0;
    const lte = a.comparison === 'lte';
    const sides = Number(/d(\d+)/i.exec(a.formula)?.[1]) || 6;
    return {
      formula: bonus ? `${a.formula} + ${bonus}` : a.formula, label: item.name, detail: `${item.name}${bonus ? ` ${signed(bonus)}` : ''}`,
      judge: (total) => {
        const ok = lte ? total <= t : total >= t;
        const crit = !ok && total - bonus === (lte ? sides : 1);
        return { ok, crit, need: `${lte ? '≤' : '≥'} ${t}`, text: ok ? 'Success' : crit ? 'Failure (natural)' : 'Failure' };
      },
    };
  }
  const a = actor?.derived?.abilities?.[check.score] ?? { effective: 10, mod: 0 };
  const spec = checkSpec(checkRules ?? homebrew().checkRules, { score: a.effective, mod: a.mod }, mod);
  const parts = [spec.rules === 'dolmenwood' ? `${ABILITY_ABBR[check.score]} ${signed(a.mod)}` : `${ABILITY_ABBR[check.score]} ${a.effective}`, mod ? `Modifier ${signed(mod)}` : ''].filter(Boolean);
  return {
    formula: spec.formula, label: check.label, detail: parts.join(' · '),
    judge: (total) => {
      const ok = checkPassed(spec, total);
      const crit = !ok && total - spec.bonus === spec.autoFail;
      return { ok, crit, need: `Needs ${spec.need}`, text: ok ? 'Success' : crit ? `Failure (natural ${spec.autoFail})` : 'Failure' };
    },
  };
}
const verdictRow = (v, label = v.need) => ({ label, value: v.text, tone: v.ok ? 'success' : 'danger' });

/** One person's check on a card of their own, spoken as them. */
function personCheck(person, check, modifier, title) {
  const plan = checkPlan(person, actorOfPerson(person), check, modifier);
  if (plan.error) return plan;
  let out = { ok: false, crit: false };
  rolledCard({ title, subtitle: `${person.name} · ${plan.detail}` }, [{ formula: plan.formula, label: plan.label }], ([r]) => {
    out = plan.judge(r.total);
    return { tone: out.ok ? 'success' : 'danger', rows: [verdictRow(out)] };
  }, speakAs(person));
  return out;
}
/** A saving throw for a person, spoken as them (a helper has none: it fails). */
function personSave(person, key, title) {
  const actor = actorOfPerson(person);
  const target = actor?.derived?.saves?.[key];
  if (target == null) return { ok: false, none: true };
  const always = actor.derived.saveBonuses?.[key]?.always ?? 0;
  let ok = false;
  const sl = saveLabel(homebrew(), key);
  rolledCard({ title, subtitle: `${person.name} · ${sl} save · Target ${target}` }, [{ formula: always ? `${die()} + ${always}` : die(), label: `${sl} save` }], ([r]) => {
    ok = r.total >= target;
    return { tone: ok ? 'success' : 'danger', rows: [{ label: 'Result', value: ok ? 'Success' : 'Failure', tone: ok ? 'success' : 'danger' }] };
  }, speakAs(person));
  return { ok };
}

/** Award gathered firewood: the pieces as items onto the gatherer. Names and counts for the card. */
function awardWood(person, camping, pieces) {
  const got = [];
  for (const { index, count } of pieces) {
    const w = camping.firewood[index];
    if (!w || count < 1) continue;
    try { bringOnto(person.id, w.ref, count); got.push({ name: w.name, count }); }
    catch (e) { tavern.chat.post(`Couldn't give ${person.name} ${count} × ${w.name}: ${e?.message ?? e}`); }
  }
  return got;
}

/** The bedrolls and tents the party carries now, and how many each holds. */
function campBedding(camp, camping) {
  const out = [];
  for (const p of camp.people) {
    for (const item of carried(p)) {
      const b = beddingOf(camping, item);
      if (b) out.push({ item: item.id, carrier: p.id, name: item.name, kind: b.kind, capacity: b.occupants * Math.max(1, quantityOf(item)) });
    }
  }
  return out;
}

const pieceList = (got) => got.map((g) => `${g.count} × ${g.name}`).join(', ');
const nightFire = (camp, camping) => !!camp.fire.result?.ok && camp.fire.result.hours >= camping.fireHours;
const hasFire = (camp) => !!camp.fire.result?.ok && camp.fire.result.hours > 0;

const CAMP_OPS = {
  start(ctx, party, camp, camping) {
    if (!isGm(ctx)) return { error: 'Only the GM starts camp.' };
    if (camp) return { error: 'This party is already doing something: end it first.' };
    const people = campPeople(party);
    if (!people.length) return { error: 'The party has no members.' };
    const next = newCamp({ people, season: ctx.args.season, wood: ctx.args.wood, fireChance: ctx.args.fireChance }, camping);
    tavern.chat.card({ title: 'Making camp', subtitle: party.name, rows: [{ label: 'Season', value: SEASONS[next.season] }, { label: 'Wood', value: camping.woodConditions.find((c) => c.key === next.wood)?.label ?? '' }] });
    return { camp: next };
  },
  end(ctx) {
    if (!isGm(ctx)) return { error: 'Only the GM cancels or finishes camp.' };
    return { camp: null };
  },
  conditions(ctx, party, camp, camping) {
    if (!isGm(ctx)) return { error: 'Only the GM sets the conditions.' };
    if (ctx.args.season in SEASONS) camp.season = ctx.args.season;
    if (camping.woodConditions.some((c) => c.key === ctx.args.wood)) camp.wood = ctx.args.wood;
    if (ctx.args.fireChance !== undefined) camp.fireChance = Math.min(6, Math.max(1, Math.trunc(Number(ctx.args.fireChance)) || 6));
    return { camp };
  },
  stage(ctx, party, camp, camping) {
    if (!isGm(ctx)) return { error: 'Only the GM moves the camp on.' };
    const to = ctx.args.to;
    if (!STAGE_ORDER.includes(to) || to === 'done') return { error: 'No such stage.' };
    if (to !== 'setup' && !camp.setup.resolved) return { error: 'Finish setup first (Resolve setup).' };
    if (to === 'sleep') camp.sleep.bedding = campBedding(camp, camping);
    camp.stage = to;
    return { camp };
  },
  helper(ctx, party, camp) {
    if (!isGm(ctx)) return { error: 'Only the GM adds helpers.' };
    const name = String(ctx.args.name ?? '').trim().slice(0, 80);
    if (!name) return { error: 'Give the helper a name.' };
    camp.people.push({ id: `helper-${Date.now().toString(36)}`, name, kind: 'helper', owners: [] });
    return { camp };
  },
  unhelper(ctx, party, camp) {
    if (!isGm(ctx)) return { error: 'Only the GM removes helpers.' };
    const p = personIn(camp, ctx.args.person);
    if (p?.kind !== 'helper') return { error: 'Not a helper.' };
    camp.people = camp.people.filter((x) => x !== p);
    delete camp.setup.tasks[p.id]; delete camp.camp.tasks[p.id];
    camp.watch.order = camp.watch.order.filter((x) => x !== p.id);
    return { camp };
  },
  task(ctx, party, camp) {
    const p = personIn(camp, ctx.args.person);
    if (!p) return { error: 'Not in the camp.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours to move.` };
    const task = ctx.args.task || null;
    if (camp.stage === 'setup') {
      if (camp.setup.resolved) return { error: 'Setup is done.' };
      if (task && !(task in SETUP_TASKS)) return { error: 'Not a setup task.' };
      if (task) camp.setup.tasks[p.id] = task; else delete camp.setup.tasks[p.id];
      return { camp };
    }
    if (camp.stage === 'camp') {
      if (task && !(task in CAMP_TASKS)) return { error: 'Not a camp activity.' };
      const done = { fire: camp.fire.result, cook: camp.camp.cookResult, camaraderie: camp.camp.entertainResult };
      const had = camp.camp.tasks[p.id];
      if (had && done[had]) return { error: `${p.name} has already done that.` };
      if (task) {
        const other = Object.entries(camp.camp.tasks).find(([id, t]) => t === task && id !== p.id);
        if (other) return { error: `${personIn(camp, other[0])?.name ?? 'Someone'} is already doing that.` };
        camp.camp.tasks[p.id] = task;
      } else delete camp.camp.tasks[p.id];
      if (had === 'cook' && task !== 'cook') camp.camp.cook = null;
      return { camp };
    }
    return { error: 'Nothing to assign now.' };
  },
  'resolve-setup'(ctx, party, camp, camping) {
    if (!isGm(ctx)) return { error: 'Only the GM resolves setup.' };
    if (camp.setup.resolved) return { error: 'Setup is done.' };
    const tasks = camp.setup.tasks;
    if (!Object.values(tasks).includes('campsite')) return { error: 'Someone has to prepare the campsite.' };
    const cond = camping.woodConditions.find((c) => c.key === camp.wood) ?? { label: '', modifier: 0 };
    const formula = cond.modifier ? `${camping.woodDie} ${cond.modifier < 0 ? '-' : '+'} ${Math.abs(cond.modifier)}` : camping.woodDie;
    const items = camping.firewood.some((w) => w.gather);
    // One card for the camp, spoken by the party, with each gatherer's roll on it, rolled as them
    // (an action's calls are few: one card, not one each).
    const { messageId } = tavern.chat.card({ title: 'Camp set up', subtitle: `${party.name}${cond.modifier ? ` · ${cond.label} ${signed(cond.modifier)}` : ''}` });
    for (const p of camp.people) {
      const task = tasks[p.id];
      if (task !== 'firewood') { if (task) camp.setup.results[p.id] = { task }; continue; }
      const hours = Math.max(0, tavern.rolls.onCard(messageId, { formula, label: `${p.name}: hours of wood`, ...speakAs(p) }).total);
      const result = { task, hours };
      if (p.kind === 'helper' || !items) { camp.fire.loose += hours; result.loose = true; } else {
        const pieces = splitWood(camping, hours);
        if (pieces === null) result.pending = true; else result.got = awardWood(p, camping, pieces);
      }
      camp.setup.results[p.id] = result;
    }
    camp.setup.resolved = true;
    camp.stage = 'camp';
    const rows = camp.people.filter((p) => tasks[p.id]).map((p) => {
      const r = camp.setup.results[p.id];
      const what = r.task === 'firewood' ? `${r.hours} hours of wood${r.got?.length ? `: ${pieceList(r.got)}` : r.pending ? ' (to choose)' : r.loose ? ' (to the fire)' : ''}` : SETUP_TASKS[r.task];
      return { label: p.name, value: what };
    });
    tavern.chat.updateCard(messageId, { rows });
    return { camp };
  },
  'take-wood'(ctx, party, camp, camping) {
    const p = personIn(camp, ctx.args.person);
    const r = p && camp.setup.results[p.id];
    if (!r?.pending) return { error: 'No wood to choose.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours.` };
    const picks = (ctx.args.picks ?? []).map((x) => ({ index: Math.trunc(Number(x.index)), count: Math.trunc(Number(x.count)) || 0 })).filter((x) => x.count > 0);
    if (!choiceFits(camping, r.hours, picks)) return { error: `That's more than ${r.hours} hours of wood.` };
    r.got = awardWood(p, camping, picks);
    delete r.pending;
    return { camp };
  },
  offer(ctx, party, camp, camping) {
    if (camp.stage !== 'camp' || camp.fire.result) return { error: 'Wood is offered before the fire is built.' };
    const p = personIn(camp, ctx.args.carrier);
    if (!p) return { error: 'Not in the camp.' };
    if (!mayAct(ctx, p)) return { error: `${p.name}'s things aren't yours to offer.` };
    const item = carried(p).find((i) => i.id === ctx.args.item);
    const w = item && firewoodOf(camping, item);
    if (!w) return { error: 'That isn\'t firewood.' };
    const count = Math.min(quantityOf(item), Math.max(0, Math.trunc(Number(ctx.args.count)) || 0));
    camp.fire.offered = camp.fire.offered.filter((o) => o.item !== item.id);
    if (count > 0) camp.fire.offered.push({ carrier: p.id, item: item.id, name: item.name, hours: w.hours, count });
    return { camp };
  },
  'build-fire'(ctx, party, camp, camping) {
    if (camp.stage !== 'camp') return { error: 'Not now.' };
    if (camp.fire.result) return { error: 'The fire has been tried.' };
    const builderId = Object.entries(camp.camp.tasks).find(([, t]) => t === 'fire')?.[0];
    const p = personIn(camp, builderId);
    if (!p) return { error: 'No one is building the fire.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours.` };
    const offered = [...camp.fire.offered.map((o) => ({ key: o.item, hours: o.hours, count: o.count })), ...(camp.fire.loose ? [{ key: 'loose', hours: 1, count: camp.fire.loose }] : [])];
    const want = Math.max(1, Math.trunc(Number(ctx.args.hours)) || camping.fireHours);
    const plan = burnPlan(offered, want);
    if (!plan.hours) return { error: 'No wood has been offered.' };
    let ok = false;
    rolledCard({ title: 'Building a fire', subtitle: `${p.name} · ${camp.fireChance}-in-6` }, [{ formula: '1d6', label: 'Fire' }], ([r]) => {
      ok = r.total <= camp.fireChance;
      return { tone: ok ? 'success' : 'danger', rows: [{ label: `${camp.fireChance}-in-6`, value: ok ? `Lit: ${plan.hours} hours of fuel` : 'It won\'t catch', tone: ok ? 'success' : 'danger' }] };
    });
    if (ok) {
      for (const b of plan.burn) {
        if (b.key === 'loose') { camp.fire.loose -= b.count; continue; }
        const item = tavern.documents.get(b.key);
        if (item) useUp(item, b.count);
        const o = camp.fire.offered.find((x) => x.item === b.key);
        if (o) o.count -= b.count;
      }
      camp.fire.offered = camp.fire.offered.filter((o) => o.count > 0);
    }
    camp.fire.result = { ok, hours: ok ? plan.hours : 0, by: p.id };
    return { camp };
  },
  // Cooking: anyone offers food their characters carry to the larder; the cook picks what goes in.
  'larder-offer'(ctx, party, camp) {
    if (camp.stage !== 'camp' || camp.camp.cookResult) return { error: 'Not now.' };
    const larder = camp.camp.larder ?? [];
    const wanted = Array.isArray(ctx.args.items) ? ctx.args.items.slice(0, 40) : [];
    const byCarrier = new Map();
    for (const w of wanted) {
      const p = personIn(camp, w.carrier);
      if (!p || p.kind === 'helper') return { error: 'Not in the camp.' };
      if (!mayAct(ctx, p)) return { error: `${p.name}'s things aren't yours to offer.` };
      if (!byCarrier.has(p.id)) byCarrier.set(p.id, carried(p));
      const item = byCarrier.get(p.id).find((i) => i.id === w.item);
      if (!item) return { error: `${p.name} doesn't have that.` };
      if (!larder.some((x) => x.item === item.id)) larder.push({ carrier: p.id, item: item.id, name: item.name });
    }
    camp.camp.larder = larder;
    return { camp };
  },
  'larder-take'(ctx, party, camp) {
    if (camp.camp.cookResult) return { error: 'Supper is made.' };
    const entry = (camp.camp.larder ?? []).find((x) => x.item === ctx.args.item);
    if (!entry) return { error: 'Not in the larder.' };
    if (!mayAct(ctx, personIn(camp, entry.carrier))) return { error: "That isn't yours to take back." };
    camp.camp.larder = camp.camp.larder.filter((x) => x !== entry);
    if (camp.camp.cook?.items?.some((x) => x.item === entry.item)) camp.camp.cook = null;
    return { camp };
  },
  'cook-pick'(ctx, party, camp) {
    const cookId = Object.entries(camp.camp.tasks).find(([, t]) => t === 'cook')?.[0];
    const cook = personIn(camp, cookId);
    if (!cook || camp.camp.cookResult) return { error: 'No one is cooking now.' };
    if (!mayAct(ctx, cook)) return { error: `${cook.name} is the cook: their player picks.` };
    const ids = new Set(Array.isArray(ctx.args.items) ? ctx.args.items : []);
    const items = (camp.camp.larder ?? []).filter((x) => ids.has(x.item));
    camp.camp.cook = items.length ? { items, approved: false } : null;
    return { camp };
  },
  'cook-approve'(ctx, party, camp) {
    if (!isGm(ctx)) return { error: 'Only the GM says what can be cooked.' };
    if (!camp.camp.cook) return { error: 'Nothing to cook yet.' };
    if (ctx.args.ok) camp.camp.cook.approved = true; else camp.camp.cook = null;
    return { camp };
  },
  cook(ctx, party, camp, camping) {
    const cookId = Object.entries(camp.camp.tasks).find(([, t]) => t === 'cook')?.[0];
    const p = personIn(camp, cookId);
    if (!p || camp.camp.cookResult) return { error: 'No one is cooking now.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours.` };
    if (!hasFire(camp)) return { error: 'Cooking needs a fire.' };
    const food = camp.camp.cook;
    if (!food?.items?.length) return { error: 'Pick what goes in first.' };
    if (!food.approved) return { error: 'The GM approves what\'s cooked first.' };
    const check = camping.cooking.checks.find((c) => c.key === ctx.args.check) ?? camping.cooking.checks[0];
    if (!check) return { error: 'Home Brew has no cooking check.' };
    const dish = food.items.map((x) => x.name).join(', ');
    const r = personCheck(p, check, 0, `Cooking: ${dish}`);
    if (r.error) return r;
    // One of each ingredient goes into the pot, whatever comes of it.
    const used = tavern.documents.getMany(food.items.map((x) => x.item));
    for (const item of used) if (item) useUp(item, 1);
    camp.camp.larder = (camp.camp.larder ?? []).filter((x) => !food.items.some((f) => f.item === x.item));
    const result = { ok: r.ok, crit: r.crit, by: p.id };
    if (r.ok) camp.bonus.all += camping.cooking.bonus;
    else if (r.crit) result.ruined = !personSave(p, camping.cooking.critSave, 'Cooking gone wrong').ok;
    camp.camp.cookResult = result;
    tavern.chat.card({ title: r.ok ? 'A hearty supper' : result.ruined ? 'Supper is ruined' : 'A palatable supper', subtitle: `${p.name} · ${dish}`,
      rows: [{ label: '', value: r.ok ? `Everyone ${signed(camping.cooking.bonus)} to rest` : result.ruined ? 'Burnt, spilled or inedible: the ingredients are wasted. Those with nothing else to eat go hungry.' : 'Nothing comes of it.' }] }, speakAs(p));
    return { camp };
  },
  entertain(ctx, party, camp, camping) {
    const id = Object.entries(camp.camp.tasks).find(([, t]) => t === 'camaraderie')?.[0];
    const p = personIn(camp, id);
    if (!p || camp.camp.entertainResult) return { error: 'No one is entertaining now.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours.` };
    const fire = hasFire(camp);
    if (!fire && !camping.camaraderie.withoutFire) return { error: 'Camaraderie needs a fire.' };
    const check = camping.camaraderie.checks.find((c) => c.key === ctx.args.check) ?? camping.camaraderie.checks[0];
    if (!check) return { error: 'Home Brew has no camaraderie check.' };
    const r = personCheck(p, check, fire ? 0 : camping.camaraderie.withoutFirePenalty, `Camaraderie: ${check.label}`);
    if (r.error) return r;
    const result = { ok: r.ok, crit: r.crit, by: p.id, check: check.key };
    if (r.ok) camp.bonus.all += camping.camaraderie.bonus;
    else if (r.crit && !personSave(p, camping.camaraderie.critSave, 'Falling flat').ok) {
      result.ridiculed = true;
      camp.bonus.own[p.id] = (camp.bonus.own[p.id] ?? 0) + camping.camaraderie.failPenalty;
    }
    camp.camp.entertainResult = result;
    tavern.chat.card({ title: r.ok ? 'Spirits lifted' : 'It falls flat', subtitle: p.name,
      rows: [{ label: '', value: r.ok ? `Everyone ${signed(camping.camaraderie.bonus)} to rest` : result.ridiculed ? `Ridicule and discord: ${p.name} ${signed(camping.camaraderie.failPenalty)} to rest` : 'Nothing comes of it.' }] });
    return { camp };
  },
  watches(ctx, party, camp) {
    const mine = camp.people.some((p) => mayAct(ctx, p));
    if (!mine) return { error: 'You have no one in the camp.' };
    const ids = new Set(camp.people.map((p) => p.id));
    camp.watch.order = [...new Set((ctx.args.order ?? []).filter((id) => ids.has(id)))];
    return { camp };
  },
  encounter(ctx, party, camp) {
    if (!isGm(ctx)) return { error: 'Only the GM checks for wandering monsters.' };
    const order = camp.watch.order;
    if (ctx.args.mode === 'none') camp.watch.encounter = { none: true };
    else if (ctx.args.mode === 'clear') camp.watch.encounter = null;
    else {
      if (!order.length) return { error: 'Set the watches first.' };
      const { totals: [n] } = rolledCard({ title: 'Wandering monster', subtitle: party.name }, [{ formula: `1d${order.length}`, label: 'Which watch' }]);
      camp.watch.encounter = { watch: n - 1, person: order[n - 1] };
    }
    return { camp };
  },
  bed(ctx, party, camp) {
    if (camp.stage !== 'sleep' || camp.sleep.results) return { error: 'Not now.' };
    const p = personIn(camp, ctx.args.person);
    if (!p || p.kind === 'helper') return { error: 'Not sleeping here.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours.` };
    const place = { ...(camp.sleep.places[p.id] ?? {}) };
    for (const kind of ['bedroll', 'tent']) {
      if (!(kind in ctx.args)) continue;
      const id = ctx.args[kind] || null;
      if (!id) { delete place[kind]; continue; }
      const b = (camp.sleep.bedding ?? []).find((x) => x.item === id && x.kind === kind);
      if (!b) return { error: `That isn't a ${kind} the party has.` };
      // Its carrier keeps a place in it unless they've lent it out.
      const room = bedRoom(camp, b, p.id);
      if (!room.ok) return { error: room.reserved ? `${b.name} is ${nameOfPerson(camp, b.carrier)}'s, and the place left is theirs unless they lend it out.` : `${b.name} is full.` };
      place[kind] = id;
    }
    camp.sleep.places[p.id] = place;
    return { camp };
  },
  /** Lend a bedroll or tent out (its carrier's place goes to whoever takes it), or keep it again. */
  lend(ctx, party, camp) {
    if (camp.stage !== 'sleep' || camp.sleep.results) return { error: 'Not now.' };
    const b = (camp.sleep.bedding ?? []).find((x) => x.item === ctx.args.item);
    if (!b) return { error: 'Not bedding the party has.' };
    const owner = personIn(camp, b.carrier);
    if (!mayAct(ctx, owner)) return { error: `Only ${owner?.name ?? 'its carrier'}'s player lends it out.` };
    const lent = { ...(camp.sleep.lent ?? {}) };
    if (ctx.args.lent) lent[b.item] = true;
    else {
      delete lent[b.item];
      // Taking it back: there has to be room for its carrier again.
      if (!bedRoom(camp, b, b.carrier).ok) {
        return { error: `${b.name} is full: someone has to move out before ${owner.name} keeps it back.` };
      }
    }
    camp.sleep.lent = lent;
    return { camp };
  },
  sleep(ctx, party, camp, camping) {
    if (!isGm(ctx)) return { error: 'Only the GM says when the camp sleeps.' };
    if (camp.stage !== 'sleep' || camp.sleep.results) return { error: 'Not now.' };
    const fire = nightFire(camp, camping);
    // An action may make 50 calls, so the whole party is one card (spoken by the party, each
    // character's check rolled on it) and batched changes, not a card and an update each.
    const sleepers = camp.people.filter((x) => x.kind !== 'helper');
    const actors = new Map(tavern.documents.getMany(sleepers.map((p) => p.id)).filter(Boolean).map((a) => [a.id, a]));
    const { messageId } = tavern.chat.card({ title: 'Morning', subtitle: `${party.name} · ${fire ? 'a fire through the night' : 'no fire through the night'}` });
    const CON = { kind: 'score', score: 'con', label: 'Constitution', modifier: 0 };
    const checkRules = homebrew().checkRules; // read once, not once a sleeper
    const nights = sleepers.map((p) => {
      const place = camp.sleep.places[p.id] ?? {};
      const difficulty = sleepDifficulty(camping, { fire, bedroll: !!place.bedroll, tent: !!place.tent, season: camp.season });
      const how = sleepCheck(camping, difficulty, camp.bonus.all + (camp.bonus.own[p.id] ?? 0));
      let ok = how.mode === 'pass';
      if (how.mode === 'check') {
        const plan = checkPlan(p, actors.get(p.id), CON, how.modifier, checkRules);
        ok = plan.judge(tavern.rolls.onCard(messageId, { formula: plan.formula, label: `${p.name}: ${DIFFICULTIES[difficulty]}${how.modifier ? ` ${signed(how.modifier)}` : ''}`, ...speakAs(p) }).total).ok;
      }
      return { p, actor: actors.get(p.id), difficulty, ok, healed: 0 };
    });
    // Healing: a number, or rolled once for each who rested.
    const rested = nights.filter((n) => n.ok && n.actor);
    let heals = [];
    if (/^\s*\d+\s*$/.test(camping.restHeal)) heals = rested.map(() => Number(camping.restHeal));
    else if (rested.length) { try { heals = tavern.rolls.evaluateMany(rested.map(() => camping.restHeal)).map((r) => Math.max(0, Math.trunc(r?.total ?? 0))); } catch { heals = []; } }
    rested.forEach((n, i) => { const hp = n.actor.data?.hp ?? {}; n.healed = Math.max(0, Math.min(heals[i] ?? 0, (Number(hp.max) || 0) - (Number(hp.value) || 0))); });
    const healing = rested.filter((n) => n.healed);
    if (healing.length) tavern.documents.updateMany(healing.map((n) => ({ id: n.actor.id, change: [{ op: 'inc', path: 'hp.value', by: n.healed }] })));
    // Exhaustion: a good night takes every copy off; a bad one adds one, up to the most.
    if (camping.exhaustion) {
      const gone = [];
      const tired = [];
      for (const n of nights.filter((x) => x.actor)) {
        const have = exhaustionOn(n.p, camping);
        if (n.ok) gone.push(...have.map((i) => [i.id]));
        else if (have.length < camping.exhaustionMax) tired.push(n.p);
      }
      if (gone.length) tavern.calls.many('documents.delete', gone);
      const a = archiveLink(camping.exhaustion.ref);
      if (a && tired.length) tavern.calls.many('archives.import', tired.map((p) => [a, { into: p.id }]));
      else for (const p of tired) { try { bringOnto(p.id, camping.exhaustion.ref); } catch (e) { tavern.chat.post(`Couldn't make ${p.name} exhausted: ${e?.message ?? e}`); } }
    }
    const bad = nights.filter((n) => !n.ok).map((n) => n.p.name);
    camp.sleep.results = Object.fromEntries(nights.map((n) => [n.p.id, { ok: n.ok, difficulty: n.difficulty, healed: n.healed }]));
    camp.stage = 'done';
    tavern.chat.updateCard(messageId, { rows: [
      ...nights.map((n) => ({ label: n.p.name, value: `${DIFFICULTIES[n.difficulty]}: ${n.ok ? `rested${n.healed ? `, +${n.healed} HP` : ''}` : 'a bad night'}`, tone: n.ok ? 'success' : 'danger' })),
      ...(bad.length ? [{ label: '', value: `${bad.join(', ')} slept badly${camping.exhaustion ? ' and are exhausted' : ''}. Spellcasters among them: each spell memorised or prayed for today has a 1-in-6 chance to fail, its slot left empty.`, tone: 'warning' }] : []),
    ] });
    return { camp };
  },
  hunger(ctx, party, camp, camping) {
    if (!isGm(ctx)) return { error: 'Only the GM says who goes hungry.' };
    if (!camping.cooking.hunger) return { error: 'Home Brew has no Hunger ability.' };
    const p = personIn(camp, ctx.args.person);
    if (!p || p.kind === 'helper') return { error: 'Not a character.' };
    bringOnto(p.id, camping.cooking.hunger.ref);
    camp.hungry = [...new Set([...(camp.hungry ?? []), p.id])];
    return { camp };
  },
};

tavern.actions.register('camp', (ctx) => {
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  const camping = homebrew().activities.camping;
  if (!camping.enabled) return { error: 'Camping is switched off (Home Brew ▸ Activities).' };
  const op = CAMP_OPS[ctx.args.op];
  if (!op) return { error: 'No such camp step.' };
  const camp = campOf(party.id);
  // The party's place in the store is shared with Wilderness: one thing at a time.
  if (camp && camp.kind !== 'camping') return { error: ctx.args.op === 'start' ? 'This party is already doing something: end it first.' : 'The party isn\'t camping.' };
  if (ctx.args.op !== 'start' && !camp) return { error: 'The party isn\'t camping.' };
  const r = op(ctx, party, camp, camping);
  if (r.error) return r;
  saveCamp(party.id, r.camp);
  return { ok: true };
});

// ---- wilderness: fishing, foraging and hunting (shared/activities.js) ----
// The `wild` action, with `op`. It shares the party's place in the store's `activities` area with
// Camping (`kind` tells them apart), so a party does one thing at a time.
// - `suggest`: anyone at the party sheet proposes a pursuit; it waits for the GM.
// - `start` (GM): the pursuit begins: who's there, each with their chance at its check.
// - `conditions` (GM) / `refresh`: a whole day or not, which table; chances worked out again.
// - `check`: the one roll, by whoever has the best chance (the GM may roll with anyone).
// - `find` (GM): what a success found: the linked table rolled, or typed. A creature (a hunt's
//   quarry, a fish that fights) gets an encounter document to drag onto a map.
// - `refind` (GM): forget the find, to roll or type another.
// - `yield` (GM): the fresh rations: a roll, or for a quarry so many for each Hit Point killed.
// - `take` / `split`: rations become items on the party's sheets.
// - `end` (GM; or a suggestion's own player): finished or called off.

/**
 * How a person makes a pursuit's check: `{ formula, label, detail, show, chance, judge }`
 * (`show`: what they need, "5+"; `chance`: 0 to 1, or null when it can't be counted), or `{ error }`.
 * `held`: everything they hold (`heldAll`), for their skill systems, classes and abilities.
 */
function wildPlan(person, actor, held, check, modifier, checkRules) {
  const counted = (plan) => (plan.error ? plan : { ...plan, show: plan.show ?? plan.judge(0).need.replace(/^Needs /, ''), chance: passChance(plan.formula, (t) => plan.judge(t).ok) });
  if (check.kind !== 'skill') {
    const label = check.kind === 'ability' ? check.ability : ABILITIES[check.score];
    return counted(checkPlan(person, actor, { ...check, label }, modifier, checkRules, held));
  }
  const mod = (Number(modifier) || 0) + (Number(check.modifier) || 0);
  const want = check.skill.trim().toLowerCase();
  let best = null;
  if (actor && want) {
    const level = Number(actor.derived?.level) || 1;
    const classes = held.filter((d) => d.type === 'osr.class' && d.parentId === actor.id);
    const boosts = skillBoostsOf(actor.effects);
    for (const doc of held.filter((d) => d.type === 'osr.skills' && d.parentId === actor.id)) {
      const src = skillSourceOf(doc, classes, level);
      const sys = withTable(skillSystemOf(doc.data), src.table, src.advancement);
      const skill = sys.skills.find((s) => s.name.trim().toLowerCase() === want);
      if (!skill) continue;
      const c = skillCheck(sys, skill, { rank: skillStateOf(doc.data).ranks[skill.key] ?? 0, level: src.level, abilities: actor.derived?.abilities ?? {}, modifier: mod, boost: boosts[skill.ref ?? skill.key] });
      if (c.needsAttribute || c.target == null) continue;
      const chance = passChance(c.formula, (t) => checkPasses(c.compare, t, c.target));
      if (!best || (chance ?? -1) > (best.chance ?? -1)) best = { c, chance, system: doc.name };
    }
  }
  if (best) {
    const { c } = best;
    return {
      formula: c.formula, label: c.name, show: c.display, chance: best.chance,
      detail: [best.system, ...c.parts.map((p) => `${p.label} ${p.base ? p.value : signed(p.value)}`)].join(' · '),
      judge: (total) => { const ok = checkPasses(c.compare, total, c.target); return { ok, crit: false, need: `${c.compare === 'lte' ? '≤' : '≥'} ${c.target}`, text: ok ? 'Success' : 'Failure' }; },
    };
  }
  // Without the skill: the settings' own roll (Dolmenwood: everyone's Survival is 6).
  const target = check.target - mod;
  return counted({
    formula: check.dice, label: check.skill || 'Check', show: `${target}+`,
    detail: [`No ${check.skill || 'skill'} of their own`, mod ? `Modifier ${signed(mod)}` : ''].filter(Boolean).join(' · '),
    judge: (total) => { const ok = total >= target; return { ok, crit: false, need: `≥ ${target}`, text: ok ? 'Success' : 'Failure' }; },
  });
}

/** The party for a pursuit: each with their chance at its check (`check`, or `why` not), and who carries its gear. */
function wildPeople(party, hb, pursuit, day) {
  const wild = hb.activities.wilderness;
  const P = wild.pursuits[pursuit];
  const people = campPeople(party);
  const actors = new Map((people.length ? tavern.documents.getMany(people.map((p) => p.id)) : []).filter(Boolean).map((a) => [a.id, a]));
  const needHeld = P.check.kind !== 'score' || P.gear.length > 0;
  const gear = [];
  for (const p of people) {
    const held = needHeld ? heldAll(p.id) : [];
    const plan = wildPlan(p, actors.get(p.id) ?? null, held, P.check, day ? wild.dayBonus : 0, hb.checkRules);
    if (plan.error) { p.check = null; p.why = plan.error; } else p.check = { label: plan.label, show: plan.show, chance: plan.chance };
    if (P.gear.length && held.some((i) => P.gear.some((g) => matchesRef(g, i)))) gear.push(p.id);
  }
  return { people, gear: P.gear.length ? gear : null };
}

/** A creature by name: an archive's first, then the campaign's. Its link and name, or null. */
function creatureNamed(name) {
  const want = String(name ?? '').trim().toLowerCase();
  if (!want) return null;
  try {
    const hit = (tavern.archives.search({ type: 'osr.creature', name })?.entries ?? []).find((e) => String(e.name ?? '').trim().toLowerCase() === want);
    if (hit?.archive && hit.id) return { link: `archive:${hit.archive}/${hit.id}`, name: hit.name };
  } catch { /* no archives to look in */ }
  try {
    const own = tavern.documents.list({ type: 'osr.creature', name }).find((d) => !d.parentId && String(d.name ?? '').trim().toLowerCase() === want);
    if (own) return { link: own.id, name: own.name };
  } catch { /* none */ }
  return null;
}

/** Fresh rations onto people's sheets: one stack each, named after what was found. `[{ id, count }]` → the new items, by person. */
function giveRations(ref, pairs, name) {
  const a = archiveLink(ref.ref);
  const made = a
    ? tavern.calls.many('archives.import', pairs.map((p) => [a, { into: p.id }])).map((ids) => ids?.[0])
    : pairs.map((p) => tavern.documents.copy([ref.ref], { into: p.id })[0]);
  const docs = new Map(tavern.documents.getMany(made.filter(Boolean)).filter(Boolean).map((d) => [d.id, d]));
  const changes = [];
  const out = {};
  pairs.forEach((p, i) => {
    const d = docs.get(made[i]);
    if (!d) return;
    out[p.id] = d.id;
    const change = { ...(name ? { name } : {}), ...(d.data && 'quantity' in d.data ? { data: { quantity: p.count } } : {}) };
    if (Object.keys(change).length) changes.push({ id: d.id, change });
  });
  if (changes.length) tavern.documents.updateMany(changes);
  return out;
}
const rationName = (wild, P, state) => (wild.nameRations && P.ration ? `${P.ration.name}: ${state.quarry?.name ?? state.find?.text ?? ''}`.replace(/: $/, '').slice(0, 100) : '');
/** Delete a hunt's encounter document, if it's still there. */
function dropEncounter(state) {
  if (!state?.quarry?.encounterId) return;
  try { tavern.documents.delete(state.quarry.encounterId); } catch { /* gone already */ }
}

const WILD_OPS = {
  suggest(ctx, party, now, wild) {
    if (now) return { error: now.stage === 'suggested' ? 'A suggestion is already waiting for the GM.' : 'The party is already busy.' };
    if (!wild.suggest && !isGm(ctx)) return { error: 'Only the GM starts these.' };
    const pursuit = String(ctx.args.pursuit ?? '');
    if (!(pursuit in PURSUITS) || !wild.pursuits[pursuit].enabled) return { error: 'Not on offer.' };
    tavern.chat.card({ title: PURSUITS[pursuit], subtitle: party.name, rows: [{ label: '', value: `${ctx.user.name} suggests the party ${PURSUIT_VERBS[pursuit]}. The GM takes it up on the party's Activities tab.` }] });
    return { state: newSuggestion({ pursuit, by: ctx.user }) };
  },
  start(ctx, party, now, wild, hb) {
    if (!isGm(ctx)) return { error: 'Only the GM starts it.' };
    if (now && now.stage !== 'suggested') return { error: 'This party is already doing something: end it first.' };
    const pursuit = String(ctx.args.pursuit ?? now?.pursuit ?? '');
    if (!(pursuit in PURSUITS) || !wild.pursuits[pursuit].enabled) return { error: 'Not on offer.' };
    const { people, gear } = wildPeople(party, hb, pursuit, !!ctx.args.day);
    if (!people.length) return { error: 'The party has no members.' };
    const state = newWild({ pursuit, people, day: ctx.args.day, table: ctx.args.table, gear }, wild);
    const best = bestChance(people).map((id) => personIn(state, id)).filter(Boolean);
    const P = wild.pursuits[pursuit];
    const where = P.tables.length > 1 ? P.tables[state.table]?.label : '';
    tavern.chat.card({
      title: PURSUITS[pursuit], subtitle: [party.name, where].filter(Boolean).join(' · '),
      rows: [
        ...(state.day ? [{ label: 'A whole day', value: `Without travelling: ${signed(wild.dayBonus)}` }] : []),
        ...(best.length ? [{ label: 'Best chance', value: `${best.map((p) => p.name).join(', ')} (${best[0].check.label} ${best[0].check.show})` }] : []),
        ...(gear && !gear.length ? [{ label: '', value: `No one carries ${P.gear.map((g) => g.name).join(' or ')}.`, tone: 'warning' }] : []),
      ],
    });
    return { state };
  },
  conditions(ctx, party, now, wild, hb) {
    if (!isGm(ctx)) return { error: 'Only the GM sets the conditions.' };
    if (now.stage !== 'check' || now.check) return { error: 'The check is made.' };
    const tables = wild.pursuits[now.pursuit].tables;
    if (ctx.args.table !== undefined && tables[Math.trunc(Number(ctx.args.table))]) now.table = Math.trunc(Number(ctx.args.table));
    if (ctx.args.day !== undefined && !!ctx.args.day !== now.day) {
      now.day = !!ctx.args.day;
      Object.assign(now, wildPeople(party, hb, now.pursuit, now.day));
    }
    return { state: now };
  },
  refresh(ctx, party, now, wild, hb) {
    if (now.stage !== 'check' || now.check) return { error: 'The check is made.' };
    Object.assign(now, wildPeople(party, hb, now.pursuit, now.day));
    return { state: now };
  },
  check(ctx, party, now, wild, hb) {
    if (now.stage !== 'check' || now.check) return { error: 'The check is made.' };
    const best = bestChance(now.people);
    const p = personIn(now, ctx.args.person ?? best[0]);
    if (!p) return { error: 'Not one of the party.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours to roll for.` };
    if (!isGm(ctx) && !best.includes(p.id)) return { error: `${nameOfPerson(now, best[0])} has the best chance: the roll is theirs.` };
    const P = wild.pursuits[now.pursuit];
    const plan = wildPlan(p, actorOfPerson(p), P.check.kind === 'score' ? [] : heldAll(p.id), P.check, now.day ? wild.dayBonus : 0, hb.checkRules);
    if (plan.error) return plan;
    let out = { ok: false, text: 'Failure' };
    rolledCard({ title: `${PURSUITS[now.pursuit]}: ${plan.label}`, subtitle: [p.name, plan.detail, now.day ? 'a whole day' : ''].filter(Boolean).join(' · ') }, [{ formula: plan.formula, label: plan.label }], ([r]) => {
      out = plan.judge(r.total);
      return { tone: out.ok ? 'success' : 'danger', rows: [verdictRow(out), { label: '', value: out.ok ? { fishing: 'The party has caught something.', foraging: 'The party has found something to eat.', hunting: 'The party has crept up on game.' }[now.pursuit] : 'Nothing to show for it.' }] };
    }, speakAs(p));
    now.check = { by: p.id, ok: !!out.ok, text: out.text };
    now.stage = out.ok ? 'find' : 'done';
    return { state: now };
  },
  find(ctx, party, now, wild) {
    if (!isGm(ctx)) return { error: 'Only the GM says what was found.' };
    if (now.stage !== 'find' || now.find) return { error: 'Not now.' };
    const P = wild.pursuits[now.pursuit];
    let found;
    if (ctx.args.text !== undefined) {
      const line = String(ctx.args.text ?? '').trim().slice(0, 200);
      if (!line) return { error: 'Say what was found.' };
      found = { text: line, line, from: '', link: null, count: null, countFormula: '', tags: [] };
    } else {
      const t = P.tables[now.table] ?? P.tables[0];
      if (!t) return { error: 'No table is linked (Home Brew ▸ Activities ▸ Wilderness): type what was found.' };
      let r;
      try { r = tavern.tables.roll(t.ref); } catch (e) { return { error: `Couldn't roll ${t.name}: ${e?.message ?? e}` }; }
      found = findOf(r?.lines);
      if (!found) return { error: 'The roll was hidden, or came up empty: type what was found.' };
    }
    // A creature: a hunt's quarry, or a fish that fights. Linked on the line, or (hunting) named by it: "Boar (1d6)".
    let quarry = null;
    if (found.link && ACTOR_TYPES.has(found.link.type)) quarry = { name: found.link.name, link: found.link.id, count: found.count ?? 1, countFormula: found.countFormula };
    else if (now.pursuit === 'hunting' && !found.link) {
      const q = quarryText(found.line) ?? { name: found.text, count: '1' };
      let count = Number(q.count);
      if (!Number.isFinite(count)) { try { count = tavern.rolls.evaluate(q.count).total; } catch { count = 1; } }
      const c = creatureNamed(q.name);
      quarry = { name: c?.name ?? q.name, link: c?.link ?? '', count: Math.max(1, Math.trunc(count) || 1), countFormula: /d/i.test(q.count) ? q.count : '' };
      found.text = quarry.name;
    }
    if (quarry) {
      quarry.size = 'medium';
      if (quarry.link) {
        try {
          const a = archiveLink(quarry.link);
          const doc = a ? tavern.archives.get(a) : tavern.documents.get(quarry.link);
          if (doc?.data?.size in QUARRY_SIZES) quarry.size = doc.data.size;
          quarry.hp = String(doc?.data?.hpDice || doc?.data?.hp?.max || '');
        } catch { /* its size stays the GM's to set */ }
        // The fight: an encounter the GM drags onto a map (TM ADR 0089), with the number that came up.
        try {
          quarry.encounterName = `${PURSUITS[now.pursuit]}: ${quarry.count} × ${quarry.name}`.slice(0, 100);
          quarry.encounterId = tavern.documents.create({ type: 'core.encounter', name: quarry.encounterName, data: { entries: [{ id: `quarry-${Date.now().toString(36)}`, actorId: quarry.link, count: String(quarry.count), loadouts: [] }], hidden: false } });
        } catch (e) { quarry.problem = String(e?.message ?? e); }
      } else quarry.problem = `No creature called ${quarry.name} was found: make its encounter by hand.`;
      const drag = quarry.encounterId ? ` The GM drags **${quarry.encounterName}** from Encounters onto the map.` : '';
      if (now.pursuit === 'hunting') {
        rolledCard(
          { title: `${quarry.count} × ${quarry.name}`, subtitle: `${party.name} · ${PURSUITS.hunting}`, rows: footerRows([`${wild.distanceDice} × ${wild.distanceUnit}′`, quarry.countFormula ? `Number ${quarry.countFormula}` : '']) },
          [{ formula: `${wild.distanceDice} * ${wild.distanceUnit}`, label: 'Distance (feet)' }],
          ([r]) => {
            quarry.distance = r.total;
            return {
              rows: [{ label: 'Distance', value: feet(r.total) }, { label: '', value: 'The party has crept up on them, and has surprise.' }],
              text: `Place on the party: the quarry is at its edge. @aoetemplate[circle]{Distance to the quarry}(radius: ${Math.max(1, Math.round(r.total))})${drag}`,
            };
          },
        );
      } else tavern.chat.card({ title: `${quarry.count} × ${quarry.name}`, subtitle: `${party.name} · ${PURSUITS[now.pursuit]}`, text: `A fight, as any other.${drag}` });
    }
    now.find = { text: found.text, from: found.from, yield: quarry ? '' : tagYield(found.tags) ?? P.yield };
    now.quarry = quarry;
    return { state: now };
  },
  refind(ctx, party, now) {
    if (!isGm(ctx)) return { error: 'Only the GM says what was found.' };
    if (now.stage !== 'find' || !now.find) return { error: 'Not now.' };
    dropEncounter(now);
    now.find = null;
    now.quarry = null;
    return { state: now };
  },
  yield(ctx, party, now, wild) {
    if (!isGm(ctx)) return { error: 'Only the GM settles the yield.' };
    if (now.stage !== 'find' || !now.find) return { error: 'Not now.' };
    const what = now.quarry?.name ?? now.find.text;
    let total = 0;
    let how = '';
    if (now.quarry) {
      const hp = Math.trunc(Number(ctx.args.hp));
      if (!(hp >= 0 && hp <= 100000)) return { error: 'Give the Hit Points of the animals killed.' };
      const size = ctx.args.size in QUARRY_SIZES ? ctx.args.size : now.quarry.size;
      total = quarryRations(wild, size, hp);
      how = `${hp} HP killed × ${wild.perHp[size]} (${QUARRY_SIZES[size]})`;
      tavern.chat.card({ title: `${PURSUITS[now.pursuit]}: ${what}`, subtitle: party.name, rows: [{ label: 'Fresh rations', value: String(total), tone: total ? 'success' : undefined }, { label: '', value: how }] });
    } else {
      const formula = diceText(ctx.args.formula ?? now.find.yield, '');
      if (!formula) return { error: 'Give the yield: a number, or dice (2d6).' };
      how = formula;
      if (/^\d+$/.test(formula)) {
        total = Number(formula);
        tavern.chat.card({ title: `${PURSUITS[now.pursuit]}: ${what}`, subtitle: party.name, rows: [{ label: 'Fresh rations', value: String(total), tone: total ? 'success' : undefined }] });
      } else {
        rolledCard({ title: `${PURSUITS[now.pursuit]}: ${what}`, subtitle: party.name }, [{ formula, label: 'Fresh rations' }], ([r]) => {
          total = Math.max(0, Math.trunc(r.total));
          return { tone: total ? 'success' : undefined, rows: [{ label: 'Fresh rations', value: String(total), tone: total ? 'success' : undefined }] };
        });
      }
    }
    now.rations = { total, left: total, given: {}, items: {}, how };
    now.stage = 'share';
    return { state: now };
  },
  take(ctx, party, now, wild) {
    if (now.stage !== 'share' || !now.rations) return { error: 'There are no rations to take.' };
    const p = personIn(now, ctx.args.person);
    if (!p) return { error: 'Not one of the party.' };
    if (!mayAct(ctx, p)) return { error: `${p.name} isn't yours.` };
    const n = Math.trunc(Number(ctx.args.count));
    if (!(n >= 1)) return { error: 'Take at least one.' };
    if (n > now.rations.left) return { error: `Only ${now.rations.left} left.` };
    const P = wild.pursuits[now.pursuit];
    if (!P.ration) return { error: 'No Fresh ration item is linked (Home Brew ▸ Activities ▸ Wilderness).' };
    // More onto the stack they took before, if it's still theirs; else a new one.
    const had = now.rations.items[p.id];
    let added = false;
    if (had) { try { tavern.documents.update(had, [{ op: 'inc', path: 'quantity', by: n }]); added = true; } catch { added = false; } }
    if (!added) {
      try { Object.assign(now.rations.items, giveRations(P.ration, [{ id: p.id, count: n }], rationName(wild, P, now))); } catch (e) { return { error: `Couldn't give ${p.name} rations: ${e?.message ?? e}` }; }
    }
    now.rations.left -= n;
    now.rations.given[p.id] = (now.rations.given[p.id] ?? 0) + n;
    return { state: now };
  },
  split(ctx, party, now, wild) {
    if (!isGm(ctx)) return { error: 'Only the GM shares them out.' };
    if (now.stage !== 'share' || !now.rations?.left) return { error: 'There are no rations left.' };
    const P = wild.pursuits[now.pursuit];
    if (!P.ration) return { error: 'No Fresh ration item is linked (Home Brew ▸ Activities ▸ Wilderness).' };
    const shares = shareEvenly(now.rations.left, now.people.map((p) => p.id));
    const more = Object.entries(shares).filter(([id]) => now.rations.items[id]);
    const fresh = Object.entries(shares).filter(([id]) => !now.rations.items[id]).map(([id, count]) => ({ id, count }));
    try {
      if (more.length) tavern.documents.updateMany(more.map(([id, count]) => ({ id: now.rations.items[id], change: [{ op: 'inc', path: 'quantity', by: count }] })));
      if (fresh.length) Object.assign(now.rations.items, giveRations(P.ration, fresh, rationName(wild, P, now)));
    } catch (e) { return { error: `Couldn't share them out: ${e?.message ?? e}` }; }
    for (const [id, count] of Object.entries(shares)) now.rations.given[id] = (now.rations.given[id] ?? 0) + count;
    now.rations.left = 0;
    tavern.chat.card({ title: 'Fresh rations shared out', subtitle: party.name, rows: now.people.filter((p) => now.rations.given[p.id]).map((p) => ({ label: p.name, value: String(now.rations.given[p.id]) })) });
    return { state: now };
  },
  end(ctx, party, now) {
    const own = now.stage === 'suggested' && now.by?.id === ctx.user.id;
    if (!isGm(ctx) && !own) return { error: 'Only the GM ends it.' };
    dropEncounter(now);
    return { state: null };
  },
};

tavern.actions.register('wild', (ctx) => {
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  const hb = homebrew();
  const wild = hb.activities.wilderness;
  if (!wild.enabled) return { error: 'Wilderness is switched off (Home Brew ▸ Activities).' };
  const op = WILD_OPS[ctx.args.op];
  if (!op) return { error: 'No such step.' };
  const now = campOf(party.id);
  if (now && now.kind !== 'wilderness') return { error: 'This party is already doing something: end it first.' };
  if (!now && !['suggest', 'start'].includes(ctx.args.op)) return { error: 'Nothing is under way.' };
  const r = op(ctx, party, now, wild, hb);
  if (r.error) return r;
  saveCamp(party.id, r.state);
  return { ok: true };
});

// ---- recovery (plan 012, roadmap G3; shared/activities.js) ----
// The GM's rest somewhere safe, on the party sheet's Activities tab. `recover` with `op`:
// - `rest`: the party rests `days` and wakes at `wake` (HH:MM): each person heals a night's rest a
//   night, or with bedrest a full rest a day; the clock moves on to the wake-up time in one move.
// - `keep` / `getup`: one person kept on bedrest while the clock goes on without the party resting.
//   The store's `recovery` area (by party, then actor) holds `{ since, sinceText, day, days, healed }`;
//   the clock.changed hook below heals them a full rest for each day the clock passes.
// Exhaustion (Camping's ability, when one is set) comes off whoever rests.

/** The copies of Camping's Exhaustion ability someone holds (two calls; none without one set). */
function exhaustionOn(person, camping) {
  return camping.exhaustion ? carried(person).filter((i) => matchesRef(camping.exhaustion, i)) : [];
}
/** Take every Exhaustion copy off these people: the ids of those who had some. */
function clearExhaustion(people, camping) {
  if (!camping.exhaustion) return new Set();
  const gone = [];
  const had = new Set();
  for (const p of people) {
    const have = exhaustionOn(p, camping);
    if (have.length) { had.add(p.id); gone.push(...have.map((i) => [i.id])); }
  }
  if (gone.length) tavern.calls.many('documents.delete', gone);
  return had;
}

const allBedrest = () => { const v = tavern.store.get('recovery'); return v && typeof v === 'object' ? v : {}; };
function saveBedrest(partyId, list) {
  const { [partyId]: _old, ...rest } = allBedrest();
  tavern.store.set('recovery', Object.keys(list).length ? { ...rest, [partyId]: list } : rest);
}
/** The party's members and retainers (characters and creatures), as documents. One call. */
function recoveryPeople(party) {
  const ids = [...new Set([...(party.data.members ?? []), ...(party.data.companions ?? []).filter((c) => c.role === 'retainer').map((c) => c.actorId)])];
  return ids.length ? tavern.documents.getMany(ids.slice(0, 100)).filter((d) => d && ACTOR_TYPES.has(d.type)) : [];
}
/** Roll the healing for each `[doc, { formula, fixed, rolls }]` in one call: the amount for each. */
function rollHealing(plans) {
  const formulas = plans.flatMap(([, h]) => h.rolls);
  let totals = [];
  if (formulas.length) { try { totals = tavern.rolls.evaluateMany(formulas).map((r) => Math.max(0, Math.trunc(r?.total ?? 0))); } catch { totals = []; } }
  let i = 0;
  return plans.map(([, h]) => h.rolls.reduce((n) => n + (totals[i++] ?? 0), h.fixed));
}

const RECOVER_OPS = {
  rest(ctx, party, recovery, camping) {
    const days = Math.trunc(Number(ctx.args.days));
    if (!(days >= 1 && days <= REST_DAYS_MAX)) return { error: `Rest for 1 to ${REST_DAYS_MAX} days.` };
    const wake = wakeOf(ctx.args.wake ?? recovery.wakeAt);
    if (!wake) return { error: 'Wake at a time of day (07:00).' };
    const bedrest = new Set(Array.isArray(ctx.args.bedrest) ? ctx.args.bedrest : []);
    const held = new Set(tavern.clock.get()?.held ?? []);
    const kept = allBedrest()[party.id] ?? {};
    const docs = recoveryPeople(party);
    const resting = docs.filter((d) => !held.has(d.id) && !kept[d.id]);
    const plans = resting.map((d) => [d, restHealing(recovery, { bedrest: bedrest.has(d.id), days })]);
    const amounts = rollHealing(plans);
    const rows = plans.map(([d, h], i) => ({ d, h, bed: bedrest.has(d.id), healed: healedBy(d.data?.hp, amounts[i]) }));
    const healing = rows.filter((r) => r.healed);
    if (healing.length) tavern.documents.updateMany(healing.map((r) => ({ id: r.d.id, change: [{ op: 'inc', path: 'hp.value', by: r.healed }] })));
    const rested = clearExhaustion(resting.map((d) => ({ id: d.id, name: d.name })), camping);
    // Last, so everything above is saved whatever the clock's hooks do: the next wake-up time, then
    // whole days to the last morning (F93).
    let woke;
    try { woke = tavern.clock.advance({ until: { hour: wake.hour, minute: wake.minute }, days: days - 1 }); } catch (e) { woke = null; tavern.chat.post(`The clock couldn't move on: ${e?.message ?? e}`); }
    const left = docs.filter((d) => held.has(d.id) || kept[d.id]);
    tavern.chat.card({
      title: 'Recovery',
      subtitle: `${party.name} · ${days} day${days === 1 ? '' : 's'} of rest${woke?.date?.text ? ` · woke ${woke.date.text}` : ''}`,
      rows: [
        ...rows.map((r) => {
          const hp = r.d.data?.hp ?? {};
          const full = (Number(hp.value) || 0) + r.healed >= (Number(hp.max) || 0);
          return { label: r.d.name, value: `${r.bed ? 'Bedrest' : `${days} night${days === 1 ? '' : 's'}`}: ${r.healed ? `+${r.healed} HP` : 'no HP'}${full ? ' (full)' : ''}${rested.has(r.d.id) ? ', no longer exhausted' : ''}`, tone: r.healed ? 'success' : undefined };
        }),
        ...left.map((d) => ({ label: d.name, value: kept[d.id] ? 'Kept on bedrest (healed as the days pass)' : 'Held by the clock: none of this time', tone: 'warning' })),
      ],
    });
    return { ok: true };
  },
  keep(ctx, party) {
    const id = String(ctx.args.person ?? '');
    const doc = recoveryPeople(party).find((d) => d.id === id);
    if (!doc) return { error: 'Not one of the party.' };
    const list = { ...(allBedrest()[party.id] ?? {}) };
    if (list[id]) return { error: `${doc.name} is already on bedrest.` };
    const now = tavern.clock.get();
    list[id] = { since: now?.dayIndex ?? 0, sinceText: now?.date?.text ?? '', day: now?.dayIndex ?? 0, days: 0, healed: 0, name: doc.name };
    saveBedrest(party.id, list);
    return { ok: true };
  },
  getup(ctx, party) {
    const id = String(ctx.args.person ?? '');
    const list = { ...(allBedrest()[party.id] ?? {}) };
    const e = list[id];
    if (!e) return { error: 'Not on bedrest.' };
    delete list[id];
    saveBedrest(party.id, list);
    tavern.chat.card({ title: 'Up from bedrest', subtitle: party.name, rows: [{ label: e.name ?? 'Someone', value: `${e.days} day${e.days === 1 ? '' : 's'}, +${e.healed} HP` }] });
    return { ok: true };
  },
};

tavern.actions.register('recover', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only the GM rests the party.' };
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  const hb = homebrew();
  if (!hb.activities.recovery.enabled) return { error: 'Recovery is switched off (Home Brew ▸ Activities).' };
  const op = RECOVER_OPS[ctx.args.op];
  if (!op) return { error: 'No such step.' };
  return op(ctx, party, hb.activities.recovery, hb.activities.camping);
});

// Those kept on bedrest heal a full rest for each day the clock passes (not for a party's own time
// being loaded, nor for time the clock holds them through). Going back heals nothing.
const BEDREST_ROLLS_MAX = 100;
tavern.hooks.on('clock.changed', ({ partyId, reason, held }) => {
  if (reason === 'party') return;
  const all = allBedrest();
  const keys = partyId ? (all[partyId] ? [partyId] : []) : Object.keys(all);
  if (!keys.length) return;
  const today = tavern.clock.get()?.dayIndex ?? 0;
  const heldIds = new Set(Array.isArray(held) ? held : []);
  const hb = homebrew();
  const recovery = hb.activities.recovery;
  const due = [];
  const next = {};
  let moved = false;
  for (const k of keys) {
    next[k] = { ...all[k] };
    for (const [id, e] of Object.entries(all[k])) {
      if (today === e.day) continue;
      moved = true;
      next[k][id] = { ...e, day: today };
      if (today > e.day && !heldIds.has(id) && recovery.enabled) due.push({ k, id, n: Math.min(today - e.day, BEDREST_ROLLS_MAX), first: !e.days });
    }
  }
  if (due.length) {
    const docs = new Map(tavern.documents.getMany(due.map((x) => x.id).slice(0, 100)).filter(Boolean).map((d) => [d.id, d]));
    const live = due.filter((x) => docs.has(x.id));
    const amounts = rollHealing(live.map((x) => [docs.get(x.id), restHealing(recovery, { bedrest: true, days: x.n })]));
    const changes = [];
    live.forEach((x, i) => {
      const d = docs.get(x.id);
      const healed = healedBy(d.data?.hp, amounts[i]);
      const e = next[x.k][x.id];
      next[x.k][x.id] = { ...e, days: e.days + x.n, healed: e.healed + healed };
      if (healed) changes.push({ id: d.id, change: [{ op: 'inc', path: 'hp.value', by: healed }] });
    });
    if (changes.length) tavern.documents.updateMany(changes);
    const first = live.filter((x) => x.first).map((x) => ({ id: x.id, name: docs.get(x.id).name }));
    if (first.length) clearExhaustion(first, hb.activities.camping);
    for (const k of keys) {
      const lines = live.filter((x) => x.k === k).map((x) => `${next[k][x.id].name ?? 'Someone'} ${next[k][x.id].days} days, +${next[k][x.id].healed} HP`);
      if (lines.length) logToSession(`**Bedrest:** ${lines.join('; ')}.`, ['recovery'], k);
    }
  }
  if (moved) tavern.store.set('recovery', { ...all, ...next });
});

// Leaving the party ends bedrest.
tavern.hooks.on('document.updated', ({ doc }) => {
  if (doc?.type !== 'core.party') return;
  const list = allBedrest()[doc.id];
  if (!list) return;
  const ids = new Set([...(doc.data?.members ?? []), ...(doc.data?.companions ?? []).filter((c) => c.role === 'retainer').map((c) => c.actorId)]);
  const keep = Object.fromEntries(Object.entries(list).filter(([id]) => ids.has(id)));
  if (Object.keys(keep).length !== Object.keys(list).length) saveBedrest(doc.id, keep);
});

// ---- weather effects (plan 013, roadmap G7; shared/weather.js) ----
// When the active map has OSR's Weather effects layer, everyone with a token on it gets the effects
// Home Brew ▸ Weather keeps for today's weather tags, as one own effect a tag ("Weather: Soaked").
// `syncWeather` works out who should have what and changes only what differs; the store's
// `weatherEffects` area remembers what it put on whom (`{ applied: { [actorId]: { [effectId]: sig } } }`).
// The hook works out the changes (about eight calls); a job makes them, an actor a run.

const weatherState = () => { const v = tavern.store.get('weatherEffects'); return v && typeof v === 'object' ? v : {}; };

/** The kept effects for today's tags. */
const weatherEffectsToday = (w, tags, text) =>
  w.effects.filter((r) => r.effect && tags.includes(r.tag)).map((r) => weatherEffect(r.tag, r.effect, text)).filter(Boolean);

/**
 * The actors with a token on a map: a party's token stands for its members and retainers. Read with
 * `documents.list`, which gives ids and types without preparing anyone (a `getMany` would prepare
 * each actor inside this run, and a run has 50 ms).
 */
function actorsOnMap(map) {
  const onMap = new Set((map?.data?.tokens ?? []).map((t) => t?.actorId).filter(Boolean));
  if (!onMap.size) return [];
  const actors = new Set();
  for (const type of ACTOR_TYPES) for (const d of tavern.documents.list({ type })) actors.add(d.id);
  const out = new Set([...onMap].filter((id) => actors.has(id)));
  for (const p of tavern.documents.list({ type: 'core.party', data: true })) {
    if (!onMap.has(p.id)) continue;
    for (const id of [...(p.data?.members ?? []), ...(p.data?.companions ?? []).filter((c) => c.role === 'retainer').map((c) => c.actorId)]) {
      if (actors.has(id)) out.add(id);
    }
  }
  return [...out].slice(0, 200);
}

// Putting effects on or taking them off sends each actor out prepared again, inside the run that
// changed it, so the changes go to a job: an actor a run, each with its own time (`job.batch`).
const WEATHER_JOB = 'weather-effects';

function syncWeather(why = '') {
  const w = homebrew().weather;
  const map = tavern.maps.active();
  const on = w.enabled && hasWeatherLayer(map);
  let effects = [];
  let actors = [];
  if (on) {
    const today = tavern.weather.get()?.weather ?? null;
    const tags = Array.isArray(today?.tags) ? today.tags.map((t) => String(t).toLowerCase()) : [];
    effects = weatherEffectsToday(w, tags, today?.text ?? '');
    if (effects.length) actors = actorsOnMap(map);
  }
  const state = weatherState();
  const { add, remove, applied } = weatherDiff(state.applied ?? {}, actors, effects);
  // TEMP (2026-12-13): what each sync saw and decided, in the package log, while weather is tried.
  console.info(`weather sync (${why}): map ${map?.id ?? 'none'}, layer ${hasWeatherLayer(map)}, tags [${(tavern.weather.get()?.weather?.tags ?? []).join(', ')}], effects ${effects.map((e) => e.id).join(', ') || 'none'}, actors ${actors.length}, +${add.length} −${remove.length}`);
  if (!add.length && !remove.length) return;
  // By actor: the effect ids to take off and to put on (the effects themselves once, by id).
  const plan = {};
  const byId = {};
  for (const [actor, effectId] of remove) (plan[actor] ??= { remove: [], add: [] }).remove.push(effectId);
  for (const [actor, e] of add) { (plan[actor] ??= { remove: [], add: [] }).add.push(e.id); byId[e.id] = e; }
  // Started first: if core refuses the job (ten already running), nothing is counted as done.
  tavern.jobs.start(WEATHER_JOB, Object.keys(plan), { batch: 1, data: { plan, effects: byId } });
  tavern.store.set('weatherEffects', { ...state, applied });
}
tavern.hooks.on('job.batch', (e) => {
  if (e.name !== WEATHER_JOB) return;
  const failed = [];
  for (const actor of e.items) {
    const p = e.data?.plan?.[actor];
    if (!p) continue;
    for (const id of p.remove) { try { tavern.effects.remove(actor, id); } catch (err) { console.warn(`weather: couldn't take ${id} off ${actor}: ${err?.message ?? err}`); } }
    for (const id of p.add) {
      const effect = e.data.effects?.[id];
      try { if (effect) tavern.effects.add(actor, effect); } catch (err) { console.warn(`weather: couldn't put ${id} on ${actor}: ${err?.message ?? err}`); failed.push([actor, id]); }
    }
  }
  // One that didn't go on isn't counted as on, so the next sync tries again.
  if (failed.length) {
    const state = weatherState();
    const applied = { ...(state.applied ?? {}) };
    for (const [actor, id] of failed) {
      if (!applied[actor]) continue;
      const { [id]: _gone, ...rest } = applied[actor];
      if (Object.keys(rest).length) applied[actor] = rest; else delete applied[actor];
    }
    tavern.store.set('weatherEffects', { ...state, applied });
  }
});
const syncWeatherQuietly = (why) => { try { syncWeather(why); } catch (e) { console.error(`weather sync (${why}) failed: ${e?.message ?? e}`); tavern.chat.post?.(`Weather effects couldn't be updated: ${e?.message ?? e}`); } };
const onActiveMap = (mapId) => !!mapId && tavern.maps.active()?.id === mapId;

// Any day's weather: today's is read afresh, so another day's change simply changes nothing.
tavern.hooks.on('weather.changed', ({ day, today, reason }) => syncWeatherQuietly(`weather.changed ${reason} day ${day}${today ? ' (today)' : ''}`));
tavern.hooks.on('clock.changed', ({ crossed, reason }) => {
  if (reason !== 'party' && (crossed ?? []).some((c) => c.unit === 'day' && c.count > 0)) syncWeatherQuietly('clock.changed');
});
tavern.hooks.on('map.activated', () => syncWeatherQuietly('map.activated'));
tavern.hooks.on('token.created', ({ mapId }) => { if (onActiveMap(mapId)) syncWeatherQuietly('token.created'); });
tavern.hooks.on('token.deleted', ({ mapId }) => { if (onActiveMap(mapId)) syncWeatherQuietly('token.deleted'); });
// The Weather effects layer added to or taken off a map (the active one, or the next to be).
tavern.hooks.on('document.updated', ({ doc, previous }) => {
  if (doc?.type !== 'core.map') return;
  if (hasWeatherLayer(doc) !== hasWeatherLayer(previous) && onActiveMap(doc.id)) syncWeatherQuietly('layer');
});
// A party's members or retainers changed: those it now stands for on the map get the weather (or lose it).
const weatherPartyKey = (p) => JSON.stringify([p?.data?.members ?? [], (p?.data?.companions ?? []).filter((c) => c.role === 'retainer').map((c) => c.actorId)]);
tavern.hooks.on('document.updated', ({ doc, previous }) => {
  if (doc?.type !== 'core.party' || weatherPartyKey(doc) === weatherPartyKey(previous)) return;
  const map = tavern.maps.active();
  if (hasWeatherLayer(map) && (map.data?.tokens ?? []).some((t) => t?.actorId === doc.id)) syncWeatherQuietly('party changed');
});
tavern.hooks.on('store.changed', ({ paths }) => {
  if ((paths ?? []).some((p) => p === 'homebrew' || String(p).startsWith('homebrew.'))) syncWeatherQuietly('homebrew');
});

// ---- retainers (plan 011, roadmap G2; shared/retainers.js) ----
// A character or creature made a member's retainer (a party companion in the `retainer` role, however
// it got there) gets the `retainer` add-on: the GM's button on its sheet, with Loyalty, a Loyalty check
// and notes as the add-on's data, which core keeps from players. Leaving the party takes the button
// off and keeps the data, so a retainer hired again comes back as they were. When Home Brew lets
// players see loyalty, the bare score is copied to the actor's `flags.osr.loyalty` (null otherwise),
// which players' party sheets and the retainer's sheet read. Every change goes through these rules.

const retainerHb = () => homebrew().retainers;
/** The add-on's data on a document as the rules see it (all of it), or null. */
const retainerData = (doc) => doc?.flags?.osr?.addons?.[RETAINER_ADDON] ?? null;
const retainerAttached = (doc) => (doc?.flags?.core?.addons ?? []).some((a) => a === RETAINER_ADDON || a === `osr.${RETAINER_ADDON}`);

/**
 * Bring the players' copy of the score in line: the score when they may see it, else null. One call
 * at most. It rewrites `flags.osr` as `doc` has it, so it goes before any `addons.set` on the same
 * document (which writes the add-on's own path), never after.
 */
function mirrorLoyalty(doc, data, visible) {
  const want = visible && data ? loyaltyOf(data.loyalty) : null;
  const osr = doc.flags?.osr ?? {};
  if ((osr.loyalty ?? null) === want) return false;
  tavern.documents.update(doc.id, { flags: { osr: { ...osr, loyalty: want } } });
  return true;
}

/**
 * Make an actor a retainer of `employerId`: attach the button and, the first time, set their Loyalty
 * from the employer's CHA. Hired again, or moved to another member, they keep their score and notes.
 * `docs` holds the documents already fetched. Three calls at most.
 */
function hireRetainer(actorId, employerId, docs, hb = retainerHb()) {
  const doc = docs.get(actorId);
  if (!doc || !ACTOR_TYPES.has(doc.type)) return false;
  const old = retainerData(doc);
  let data;
  if (old) data = { ...retainerDataOf(old), employerId };
  else {
    const cha = docs.get(employerId)?.derived?.abilities?.cha;
    data = { loyalty: startingLoyalty(cha ? { score: cha.effective, mod: cha.mod } : null, hb.start), notes: '', employerId };
  }
  let changed = mirrorLoyalty(doc, data, hb.visible);
  if (!retainerAttached(doc)) { tavern.addons.attach(actorId, RETAINER_ADDON); changed = true; }
  if (!old || old.employerId !== employerId) { tavern.addons.set(actorId, RETAINER_ADDON, data); changed = true; }
  return changed;
}

/** No longer a retainer: the button goes, the players' copy of the score with it; the data stays. */
function releaseRetainer(doc) {
  if (!doc || !ACTOR_TYPES.has(doc.type)) return;
  if (retainerAttached(doc)) tavern.addons.detach(doc.id, RETAINER_ADDON);
  mirrorLoyalty(doc, null, false);
}

/** The documents for some ids, by id (one call). */
const docsById = (ids) => new Map((ids.length ? tavern.documents.getMany([...new Set(ids)].slice(0, 100)) : []).filter(Boolean).map((d) => [d.id, d]));

// However a retainer joins or leaves a party (the party sheet's drop, a member taken out with
// theirs, core's own tools), the button follows.
tavern.hooks.on('document.updated', ({ doc, previous }) => {
  if (doc?.type !== 'core.party' || !previous) return;
  const after = doc.data?.companions ?? [];
  const { hired, released, moved } = retainerChanges(previous.data?.companions, after);
  if (!hired.length && !released.length && !moved.length) return;
  try {
    const joining = [...hired, ...moved].slice(0, 12);
    const employers = joining.map((id) => after.find((c) => c.role === 'retainer' && c.actorId === id)?.with ?? '');
    const docs = docsById([...joining, ...employers.filter(Boolean), ...released.slice(0, 12)]);
    const hb = retainerHb();
    joining.forEach((id, i) => hireRetainer(id, employers[i], docs, hb));
    for (const id of released.slice(0, 12)) releaseRetainer(docs.get(id));
  } catch (e) { console.warn(`osr: couldn't update ${doc.name}'s retainers: ${e?.message ?? e}`); }
});

/**
 * Every retainer of a party set up as above: those made retainers before the button existed get it,
 * and the players' copies of the scores follow Home Brew. Run by the party sheet when a GM opens it.
 */
tavern.actions.register('retainer-sync', (ctx) => {
  if (ctx.user?.role !== 'gm') return { changed: 0 };
  const party = partyFrom(ctx);
  if (!party) return { error: 'Open this from a party.' };
  const retainers = (party.data.companions ?? []).filter((c) => c.role === 'retainer' && c.actorId).slice(0, 15);
  if (!retainers.length) return { changed: 0 };
  const docs = docsById([...retainers.map((c) => c.actorId), ...retainers.map((c) => c.with).filter(Boolean)]);
  const hb = retainerHb();
  return { changed: retainers.filter((c) => hireRetainer(c.actorId, c.with ?? '', docs, hb)).length };
});

/** A GM changes a retainer's Loyalty or notes: from the Retainer panel or the party sheet. */
tavern.actions.register('retainer-set', (ctx) => {
  if (ctx.user?.role !== 'gm') return { error: "Only a GM changes a retainer's loyalty and notes." };
  const id = String(ctx.args.actorId ?? '');
  const doc = id ? tavern.documents.get(id) : null;
  if (!doc || !ACTOR_TYPES.has(doc.type)) return { error: 'No such character or creature.' };
  const data = retainerDataOf(retainerData(doc));
  if (ctx.args.loyalty !== undefined) data.loyalty = loyaltyOf(ctx.args.loyalty);
  if (typeof ctx.args.notes === 'string') data.notes = ctx.args.notes.slice(0, 20000);
  mirrorLoyalty(doc, retainerAttached(doc) ? data : null, retainerHb().visible);
  tavern.addons.set(id, RETAINER_ADDON, data);
  return { data };
});

/**
 * A Loyalty check (the Referee's call: danger, a hard order, ill treatment): 2d6, passed on Loyalty
 * or less, with the GM's adjustment for the moment. Rolled privately unless players see loyalty.
 * `actorId` for one retainer, or `actorIds` for several at once (the party sheet's Roll for all):
 * a card each, the same adjustment for all.
 */
tavern.actions.register('loyalty-check', (ctx) => {
  if (ctx.user?.role !== 'gm') return { error: 'The Referee calls for loyalty checks.' };
  const ids = [...new Set((Array.isArray(ctx.args.actorIds) ? ctx.args.actorIds : [ctx.args.actorId]).map((v) => String(v ?? '')).filter(Boolean))].slice(0, 20);
  const docs = ids.length > 1 ? docsById(ids) : new Map(ids.map((id) => [id, tavern.documents.get(id)]));
  const found = ids.map((id) => docs.get(id)).filter((d) => d && ACTOR_TYPES.has(d.type));
  if (!found.length) return { error: 'No such character or creature.' };
  const adjust = Math.trunc(asNumber(ctx.args.adjust)) || 0;
  const visible = retainerHb().visible;
  const results = found.map((doc) => {
    const { loyalty } = retainerDataOf(retainerData(doc));
    const target = loyalty + adjust;
    const r = tavern.rolls.roll('2d6', {
      label: 'Loyalty',
      card: { title: 'Loyalty check', subtitle: `${doc.name} · Loyalty ${loyalty}${adjust ? ` ${signed(adjust)}` : ''}`, rows: footerRows([`Passed on ${target} or less`]) },
      ...(visible ? {} : { visibility: 'private' }),
    });
    const total = Number(r.roll?.total);
    if (!Number.isFinite(total)) return { actorId: doc.id, messageId: r.messageId };
    const ok = loyaltyPassed(total, loyalty, adjust);
    tavern.chat.updateCard(r.messageId, { tone: ok ? 'success' : 'danger', rows: [{ label: `≤ ${target}`, value: ok ? 'Stays loyal' : 'Refuses or flees', tone: ok ? 'success' : 'danger' }] });
    return { actorId: doc.id, name: doc.name, passed: ok, total };
  });
  return results.length === 1 && !Array.isArray(ctx.args.actorIds) ? results[0] : { results };
});

// Home Brew changed: players' copies of the scores follow "Players see loyalty", across the parties.
tavern.hooks.on('store.changed', ({ paths }) => {
  if (!(paths ?? []).some((p) => p === 'homebrew' || String(p).startsWith('homebrew.'))) return;
  try {
    const visible = retainerHb().visible;
    const parties = tavern.documents.list({ type: 'core.party', data: true }) ?? [];
    const ids = parties.flatMap((p) => (p.data?.companions ?? []).filter((c) => c.role === 'retainer').map((c) => c.actorId)).slice(0, 40);
    const docs = docsById(ids);
    let writes = 0;
    for (const d of docs.values()) {
      if (writes >= 20) break;
      if (mirrorLoyalty(d, retainerAttached(d) ? retainerData(d) : null, visible)) writes++;
    }
  } catch (e) { console.warn(`osr: couldn't update what players see of loyalty: ${e?.message ?? e}`); }
});
