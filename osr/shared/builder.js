// The character builder (ui/builder.html, the rules' builder-* actions): what Home Brew, the GM's
// settings and a player's draft hold, cleaned, and the arithmetic of a draft. The rules roll and
// write; pages only read these.
//
// - Home Brew `abilityMethods`: the ways to roll ability scores ({ key, label, formula, assign }).
//   `assign`: the six rolls are placed on the abilities as the player likes; else down the line.
// - The store's `builder` area (GM writes): which methods are on now, the linked archives, the
//   classes and ancestries on offer, hit points, the rerolls a new allowance comes with, and each
//   player's allowance.
// - The store's `drafts` area (rules write): each player's character in the making, by their key.
import { ABILITIES } from './config.js';

export const ABILITY_KEYS = Object.keys(ABILITIES);

export const ABILITY_METHOD_DEFAULTS = [
  { key: '3d6-line', label: '3d6 down the line', formula: '3d6', assign: false },
  { key: '3d6-assign', label: '3d6, assign as desired', formula: '3d6', assign: true },
  { key: '4d6-line', label: '4d6 drop lowest, down the line', formula: '4d6kh3', assign: false },
  { key: '4d6-assign', label: '4d6 drop lowest, assign as desired', formula: '4d6kh3', assign: true },
];

/** A dice formula a score can be rolled with: dice, keep/drop, plus or minus a number. */
export const validScoreFormula = (f) => /^\s*\d*d\d+((kh|kl|dh|dl|k)\d*)?(\s*[+-]\s*\d+)?\s*$/i.test(String(f ?? ''));

/** Home Brew's methods, cleaned: keyed, labelled, a formula each; empty or missing: the defaults. */
export function abilityMethodsOf(rows) {
  if (!Array.isArray(rows)) return JSON.parse(JSON.stringify(ABILITY_METHOD_DEFAULTS));
  const seen = new Set();
  return rows
    .map((r) => ({ key: String(r?.key ?? '').trim(), label: String(r?.label ?? '').trim(), formula: String(r?.formula ?? '').trim(), assign: !!r?.assign }))
    .filter((r) => r.key && !seen.has(r.key) && seen.add(r.key))
    .map((r) => ({ ...r, label: r.label || r.key, formula: validScoreFormula(r.formula) ? r.formula : '3d6' }));
}

export const REROLL_KINDS = {
  full: { label: 'Reroll all', hint: 'Roll a new set; the old one is gone.' },
  choose: { label: 'Roll a second set', hint: 'Roll a new set, then keep whichever of the two you like.' },
  single: { label: 'Reroll one score', hint: 'Roll one score again; the new roll stands.' },
};
export const HP_RULES = {
  roll: 'Roll the class Hit Die + CON modifier',
  max: 'Maximum: the Hit Die\'s highest + CON modifier',
};

const count = (v) => Math.max(0, Math.min(99, Math.trunc(Number(v)) || 0));
const rerollsOf = (r) => Object.fromEntries(Object.keys(REROLL_KINDS).map((k) => [k, count(r?.[k])]));

/** One option (a class or ancestry in a linked archive): `${archive}/${entry}`. */
export const optionKey = (archive, entry) => `${archive}/${entry}`;

/** The GM's builder settings, cleaned. */
export function builderConfigOf(stored) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const options = {};
  for (const [k, o] of Object.entries(s.options ?? {})) {
    if (!o || typeof o !== 'object' || !o.archive || !o.entry) continue;
    if (o.type !== 'osr.class' && o.type !== 'osr.ancestry') continue;
    options[k] = { archive: String(o.archive), entry: String(o.entry), type: o.type, name: String(o.name ?? o.entry), hitDice: String(o.hitDice ?? ''), raceAsClass: !!o.raceAsClass, enabled: o.enabled !== false };
  }
  const allowances = {};
  for (const [user, a] of Object.entries(s.allowances ?? {})) {
    if (!a || typeof a !== 'object') continue;
    // `used` counts every allowance spent, made or thrown away; `discarded`, those thrown away.
    allowances[user] = { name: String(a.name ?? ''), count: count(a.count), used: count(a.used), discarded: count(a.discarded), rerolls: rerollsOf(a.rerolls) };
  }
  return {
    methods: Object.fromEntries(Object.entries(s.methods ?? {}).map(([k, v]) => [k, !!v])),
    archives: Array.isArray(s.archives) ? s.archives.filter((a) => typeof a === 'string') : [],
    options,
    hp: { rule: s.hp?.rule in HP_RULES ? s.hp.rule : 'roll', minimum: Math.max(1, Math.trunc(Number(s.hp?.minimum)) || 1) },
    rerolls: rerollsOf(s.rerolls),
    allowances,
    // Starting choices: the campaign's own steps, the GM's recipes for classes and ancestries (by option key), and equipment.
    steps: recipeOf(Array.isArray(s.steps) ? { steps: s.steps } : s.steps),
    recipes: Object.fromEntries(Object.entries(s.recipes ?? {}).filter(([, r]) => r && typeof r === 'object').map(([k, r]) => [k, recipeOf(r)])),
    equipment: s.equipment in EQUIPMENT_MODES ? s.equipment : 'kit',
  };
}

/** The methods a player may use now: Home Brew's, those the GM switched on (none switched on: none). */
export const methodsOnOffer = (methods, config) => methods.filter((m) => config.methods[m.key]);

/** How many characters a player may still make. */
export const allowanceLeft = (config, user) => {
  const a = config.allowances[user];
  return a ? Math.max(0, a.count - a.used) : 0;
};

/** The class and ancestry options a player may pick, by type, in name order. */
export function optionsOnOffer(config, type) {
  return Object.entries(config.options)
    .filter(([, o]) => o.type === type && o.enabled && config.archives.includes(o.archive))
    .map(([key, o]) => ({ key, ...o }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A draft's scores by ability: down the line, the kept set in order; assigned, each ability's chosen
 * roll (null until every ability has one).
 */
export function scoresOf(draft) {
  const set = draft?.sets?.[draft.kept ?? 0];
  if (!set) return null;
  if (!draft.assign) return Object.fromEntries(ABILITY_KEYS.map((k, i) => [k, set[i]?.total ?? null]));
  const a = draft.assignment ?? {};
  if (!isAssignment(a, set.length)) return null;
  return Object.fromEntries(ABILITY_KEYS.map((k) => [k, set[a[k]].total]));
}

/** Does `a` put each of the rolls (0..n-1) on exactly one ability? */
export function isAssignment(a, n = 6) {
  if (!a || typeof a !== 'object') return false;
  const used = ABILITY_KEYS.map((k) => a[k]);
  return used.every((i) => Number.isInteger(i) && i >= 0 && i < n) && new Set(used).size === ABILITY_KEYS.length;
}

/** The Hit Die a class rolls ("d8", "1d8", "d6+1"), as a formula; blank: d6. */
export function hitDieFormula(hitDice) {
  const s = String(hitDice ?? '').trim().toLowerCase();
  const m = /^(\d*)d(\d+)\s*([+-]\s*\d+)?/.exec(s);
  if (!m) return '1d6';
  return `1d${m[2]}${m[3] ? m[3].replace(/\s+/g, '') : ''}`;
}

/** The highest a Hit Die formula can roll ("1d8+1": 9). */
export function hitDieMax(formula) {
  const m = /^1d(\d+)([+-]\d+)?$/.exec(formula);
  return m ? Number(m[1]) + (Number(m[2]) || 0) : 6;
}

// ---- Progression choices: steps that use core tables ----
// A recipe is a list of steps, from three places: the campaign (everyone), the ancestry and the
// class. A class's or ancestry's own recipe is its `data.creation`, so it travels with it; the GM
// may replace it for this campaign (`builder.recipes[optionKey]`). Steps carry a level: the
// builder runs level 1's; a class's later levels come up as the character levels up in it
// (`levelSteps`, the character sheet's level-up panel).
//
// - roll    roll a table `times` times; `unique` rolls again on a repeat. Document lines come up
//           as things the character gets; text lines are noted for the GM.
// - choose  choose up to `count` of a table's document lines.
//
// `kit` marks a step as part of the starting kit: it's skipped when the character buys their
// equipment instead (the campaign's `equipment`: kit, buy, or the player's choice).
// A table is a campaign table's id, or an archived one's link (`archive:<archive>/<entry>`).
// `either` (roll or choose) gives `times` results, each one rolled or picked as the player likes:
// 2 rolls and 2 picks, 4 picks, … Its results so far are the draft's `partials[key]` until all are had.
// - give    an item (`item`: a campaign document's id or an archive link), `quantity` of it, with
//           no table and nothing to choose (a thief's tools). It's had as soon as the step comes up.
export const STEP_KINDS = { roll: 'Roll on a table', choose: 'Choose from a table', either: 'Roll or choose from a table', give: 'Give an item' };
/** A step's default title. */
export const stepKindTitle = (kind) => ({ roll: 'Roll', choose: 'Choose', either: 'Roll or choose', give: 'Given' }[kind] ?? 'Step');
/** Whether a step gives its item outright (no table, no choice). */
export const isGiveStep = (step) => step?.kind === 'give';
/**
 * A rolled line that gives nothing: no document, and text that's blank or says so ("None",
 * "Nothing", "—", "n/a"). It shows as None and isn't listed for the GM to add.
 */
export const isNoneLine = (l) => !l?.link && /^\s*(none|nothing|no\s+\w+|n\/a|-+|—|–)?\s*\.?\s*$/i.test(String(l?.text ?? ''));

/** What an either step has so far: `{ lines, sigs, used }` (used: how many of its `times` are had). */
export const partialOf = (draft, key) => {
  const p = draft?.partials?.[key];
  return { lines: Array.isArray(p?.lines) ? p.lines : [], sigs: Array.isArray(p?.sigs) ? p.sigs : [], used: Math.max(0, Math.trunc(Number(p?.used)) || 0) };
};
export const EQUIPMENT_MODES = { kit: 'Starting kit (the kit steps)', buy: 'Buy with starting gold', choice: "Player's choice" };
const clampInt = (v, lo, hi, d) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const stepId = () => `s${Math.random().toString(36).slice(2, 9)}`;

/**
 * A step's bonus formula, as text. Steps from before it was one: `addLevel` (the class level ticked)
 * becomes `@classlevel`, and a number bonus is added to it.
 */
function bonusOf(raw) {
  if (typeof raw.bonus === 'string') return raw.bonus.trim().slice(0, 80);
  const n = Math.trunc(Number(raw.bonus)) || 0;
  const parts = [raw.addLevel ? '@classlevel' : '', n ? String(n) : ''].filter(Boolean);
  return parts.join(n < 0 ? ' - ' : ' + ').replace('- -', '- ');
}

/** One step, cleaned; null if it isn't one. */
export function stepOf(raw) {
  if (!raw || typeof raw !== 'object' || !(raw.kind in STEP_KINDS)) return null;
  return {
    id: /^[\w-]{1,40}$/.test(String(raw.id ?? '')) ? String(raw.id) : stepId(),
    kind: raw.kind,
    label: String(raw.label ?? '').trim().slice(0, 80),
    table: String(raw.table ?? '').trim().slice(0, 200),
    item: String(raw.item ?? '').trim().slice(0, 200),
    quantity: clampInt(raw.quantity, 1, 9999, 1),
    times: clampInt(raw.times, 1, 20, 1),
    count: clampInt(raw.count, 1, 20, 1),
    unique: !!raw.unique,
    kit: !!raw.kit,
    level: clampInt(raw.level, 1, 20, 1),
    // A roll's modifier: a `bonus` formula (a number, or with @classlevel, @level, @charlevel, @str…:
    // the rules work it out as it's rolled), and one the player types in (`askBonus`). Dolmenwood's
    // Rune Granted: 2d6 + the enchanter's level + any bonus is a bonus of `@classlevel`, asking.
    bonus: bonusOf(raw),
    askBonus: !!raw.askBonus,
  };
}

/** Whether a step's roll has a modifier: a bonus formula, or the player's own (core adds it: TM F62). */
export const stepHasModifier = (step) => !!step && (step.kind === 'roll' || step.kind === 'either') && (!!String(step.bonus ?? '').trim() || !!step.askBonus);
/** The player's own bonus, kept to a sensible size. */
export const playerBonus = (step, extra) => (step?.askBonus ? clampInt(extra, -50, 50, 0) : 0);
/** A step's modifier in words ("+ @classlevel", "+ your bonus"); blank: none. */
export function modifierText(step) {
  if (!stepHasModifier(step)) return '';
  const b = String(step.bonus ?? '').trim();
  return [b ? (/^[-−]/.test(b) ? b : `+ ${b}`) : '', step.askBonus ? '+ your bonus' : ''].filter(Boolean).join(' ');
}
/** A class's steps for one level (2 and up are its level-ups), each keyed by its id. */
export const levelSteps = (recipe, level) => recipeOf(recipe).steps.filter((s) => s.level === level).map((s) => ({ ...s, source: 'class', key: s.id }));

/** A recipe, cleaned: `{ steps }` (at most 30); anything else: none. */
export function recipeOf(raw) {
  const steps = Array.isArray(raw?.steps) ? raw.steps.map(stepOf).filter(Boolean).slice(0, 30) : [];
  const seen = new Set();
  return { steps: steps.filter((s) => !seen.has(s.id) && seen.add(s.id)) };
}
export const blankStep = (kind = 'roll') => stepOf({ kind });

/** An archived table's link split up: `archive:pkg.osr.kits/fighter-armour` → { archive, entry }; else null. */
export function archiveLink(ref) {
  const m = /^archive:(.+)\/([^/]+)$/.exec(String(ref ?? ''));
  return m ? { archive: m[1], entry: m[2] } : null;
}

/** How the character gets equipment: the campaign's mode, or (player's choice) what the player chose. */
export const equipmentOf = (config, draft) => (config.equipment === 'choice' ? draft?.equipment ?? null : config.equipment);

/**
 * The level 1 steps a draft runs, in order: the campaign's, the ancestry's, the class's. Each
 * recipe is the GM's for this campaign if there is one, else the option's own. Each step is
 * keyed by where it's from (`class:<id>`).
 */
export function creationSteps(config, { ancestry, class: cls, ancestryRecipe, classRecipe }) {
  const pick = (key, own) => (key && config.recipes[key] ? config.recipes[key] : recipeOf(own));
  const parts = [['campaign', config.steps], ['ancestry', pick(ancestry, ancestryRecipe)], ['class', pick(cls, classRecipe)]];
  return parts.flatMap(([source, r]) => r.steps.filter((s) => s.level === 1).map((s) => ({ ...s, source, key: `${source}:${s.id}` })));
}

/** The steps a draft still has to do: kit steps are skipped when buying; none until the equipment choice is made. */
export function stepsToDo(config, draft) {
  const mode = equipmentOf(config, draft);
  return (draft?.steps ?? []).filter((s) => !(s.kit && mode === 'buy') && !draft.results?.[s.key]);
}

// ---- Prime requisites: a class marks one or more abilities (`data.primeRequisites`). How they
// adjust XP differs from game to game (B/X: by the one score; OSE: both must be high; some
// classes give a bonus only), so nothing works it out: the player reads their scores and types the
// character's Prime Requisite XP % as their rules say.
export const PRIME_MIN = -100;
export const PRIME_MAX = 100;
/** A class's prime requisites, cleaned: known ability keys, once each, in the usual order. */
export function primeRequisitesOf(raw) {
  const set = new Set(Array.isArray(raw) ? raw.map(String) : []);
  return ABILITY_KEYS.filter((k) => set.has(k));
}
/** A typed Prime Requisite XP %, as a whole number in range; null if it isn't a number. */
export function primePercentOf(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(PRIME_MAX, Math.max(PRIME_MIN, Math.trunc(n))) : null;
}
/** Whether a draft has the prime requisite step: its class marks any. */
export const hasPrimeStep = (draft) => !!draft?.prime?.abilities?.length;

/** Where a draft is: which step the player is on. */
/**
 * A draft's level-1 skill points (`draft.skills`, set as hit points are rolled): one offer per
 * skill system its class advances by points, `{ slug, name, points, cap, banking, skills, ranks }`.
 * What's spent of an offer's points, and the offers whose points must be spent before the
 * character is made (spent at the level-up, points left, a skill under the cap).
 */
export const draftSpent = (o) => Object.values(o?.ranks ?? {}).reduce((n, r) => n + (Number(r) || 0), 0);
export const skillsOwed = (draft) => (draft?.skills ?? []).filter((o) => o.banking === 'spend' && o.points - draftSpent(o) > 0 && o.skills.some((k) => (o.ranks?.[k.key] ?? 0) < o.cap));

export function draftStep(draft, config = null) {
  if (!draft) return 'start';
  if (draft.pending) return 'choose';
  if (!scoresOf(draft)) return draft.assign ? 'assign' : 'scores';
  // A race-as-class class (B/X Elf) is the ancestry too: none to pick.
  if (!draft.ancestry && !draft.raceAsClass) return 'ancestry';
  if (!draft.class) return 'class';
  if (hasPrimeStep(draft) && !Number.isInteger(draft.prime.value)) return 'prime';
  if (!draft.hp) return 'hp';
  if (config && config.equipment === 'choice' && !draft.equipment && (draft.steps ?? []).some((s) => s.kit)) return 'choices';
  if (config && stepsToDo(config, draft).length) return 'choices';
  if (skillsOwed(draft).length) return 'skills';
  return 'name';
}
