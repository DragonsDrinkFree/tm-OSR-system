// Activities (Home Brew ▸ Activities; the party sheet's Activities tab; the rules' `camp` action):
// things a party does together by a game's procedure, each grouped under the rules it comes from
// and switched on or off by the GM: Dolmenwood's Camping and Wilderness (fishing, foraging and
// hunting), and Recovery (rest in safety, the GM's).
//
// - Home Brew `activities`: each activity's settings, cleaned here (`activitiesOf`).
// - The store's `activities` area (rules write): a party's activity under way, by the party's id.
//
// Camping runs in four stages (Dolmenwood's six steps, folded together):
// 1. Setup: each character prepares the campsite, fetches firewood or fetches water.
// 2. Camp: build a fire from the wood offered, cook, and entertain.
// 3. Watches: the order of watches, and where a wandering monster turns up.
// 4. Sleep: who sleeps in which bedroll and tent; each character's rest, by the Sleep Difficulty
//    table (fire × bedding × season), with what cooking and camaraderie gave.
import { ABILITIES } from './config.js';

/** Where an activity's rules come from, for the Home Brew grouping. */
export const ACTIVITY_SOURCES = { general: 'General', dolmenwood: 'Dolmenwood' };
/** Each activity: its key, name, where it's from, whether the whole group takes part, and whether only the GM sees it. */
export const ACTIVITIES = [
  { key: 'camping', label: 'Camping', source: 'dolmenwood', group: true, hint: 'Setting up a campsite and sleeping in the wilds: setup, a fire, cooking and camaraderie, watches, and a night\'s rest.' },
  { key: 'wilderness', label: 'Wilderness', source: 'dolmenwood', group: true, hint: 'Finding food in the wild: fishing, foraging and hunting. One check for the party, by whoever has the best chance; then what was found, and the fresh rations it gives.' },
  { key: 'recovery', label: 'Recovery', source: 'general', group: true, gm: true, hint: 'Days of rest somewhere safe (a settlement, an inn): the GM rests the party, with bedrest for some, and the clock moves on to the morning they wake. Only the GM sees it.' },
];

export const CAMP_STAGES = { setup: 'Setup', camp: 'Camp', watch: 'Watches', sleep: 'Sleep', done: 'Morning' };
export const STAGE_ORDER = ['setup', 'camp', 'watch', 'sleep', 'done'];
export const SETUP_TASKS = { campsite: 'Prepare the campsite', firewood: 'Fetch firewood', water: 'Fetch water' };
export const CAMP_TASKS = { fire: 'Build the fire', cook: 'Cook', camaraderie: 'Camaraderie' };
export const SEASONS = { winter: 'Winter', spring: 'Spring', summer: 'Summer', autumn: 'Autumn' };
export const DIFFICULTIES = { easy: 'Easy', moderate: 'Moderate', difficult: 'Difficult', impossible: 'Impossible' };
/** Bedding a character has: none, a bedroll or a tent, or both. */
export const BED_STATES = { none: 'No bedding', one: 'Bedroll or tent', both: 'Bedroll and tent' };
export const FIRE_STATES = { no: 'No fire', yes: 'Campfire' };
export const BEDDING_KINDS = { bedroll: 'Bedroll', tent: 'Tent' };
/** How gathered firewood becomes items. */
export const GATHER_MODES = {
  smallest: 'Always the smallest pieces',
  fewest: 'The fewest pieces (largest first)',
  random: 'A random mix',
  choose: 'The gatherer chooses',
};
export const CHECK_KINDS = { score: 'Ability score check', ability: 'An ability they have (by name)' };
export const SAVE_KEYS = ['death', 'ray', 'hold', 'breath', 'spell'];

// Dolmenwood's Sleep Difficulty table: [fire][bed][season].
const SLEEP_TABLE = {
  no: {
    none: { winter: 'impossible', spring: 'difficult', summer: 'moderate', autumn: 'difficult' },
    one: { winter: 'impossible', spring: 'moderate', summer: 'easy', autumn: 'moderate' },
    both: { winter: 'difficult', spring: 'moderate', summer: 'easy', autumn: 'moderate' },
  },
  yes: {
    none: { winter: 'impossible', spring: 'difficult', summer: 'moderate', autumn: 'difficult' },
    one: { winter: 'difficult', spring: 'easy', summer: 'easy', autumn: 'easy' },
    both: { winter: 'moderate', spring: 'easy', summer: 'easy', autumn: 'easy' },
  },
};

export const CAMPING_DEFAULTS = {
  enabled: true,
  fireHours: 8,
  woodDie: '1d6',
  woodConditions: [
    { key: 'fair', label: 'Fair', modifier: 0 },
    { key: 'damp', label: 'Damp', modifier: -1 },
    { key: 'snow', label: 'Snow', modifier: -2 },
    { key: 'heavy-rain', label: 'Heavy rain', modifier: -4 },
  ],
  firewood: [],
  gather: 'smallest',
  bedding: [],
  sleepTable: SLEEP_TABLE,
  difficulty: { moderate: 0, difficult: -2 },
  cooking: { checks: [{ key: 'wis', label: 'Wisdom', kind: 'score', score: 'wis', ability: '', modifier: 0 }], bonus: 1, critSave: 'death', hunger: null },
  camaraderie: { checks: [{ key: 'cha', label: 'Charisma', kind: 'score', score: 'cha', ability: '', modifier: 0 }], bonus: 1, failPenalty: -1, critSave: 'death', withoutFire: false, withoutFirePenalty: -1 },
  restHeal: '1',
  exhaustion: null,
  exhaustionMax: 4,
  fallAsleep: false,
};

const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const clamp = (v, lo, hi, d) => Math.min(hi, Math.max(lo, int(v, d)));
const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const slug = (v) => text(v, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** A link to a document or archive entry, as Home Brew keeps it: where, what it's called, and how a copy is known. */
export function itemRefOf(raw) {
  if (!raw || typeof raw !== 'object' || !text(raw.ref, 300)) return null;
  return { ref: text(raw.ref, 300), name: text(raw.name) || 'Item', type: text(raw.type, 112), origin: text(raw.origin, 100) };
}

function checksOf(raw, fallback) {
  const list = (Array.isArray(raw) ? raw : fallback).map((c) => ({
    key: slug(c?.key) || slug(c?.label),
    label: text(c?.label) || text(c?.key),
    kind: c?.kind === 'ability' ? 'ability' : 'score',
    score: c?.score in ABILITIES ? c.score : 'wis',
    ability: text(c?.ability, 120),
    modifier: clamp(c?.modifier, -10, 10, 0),
  })).filter((c) => c.key);
  const seen = new Set();
  return list.filter((c) => (seen.has(c.key) ? false : seen.add(c.key)));
}

function sleepTableOf(raw) {
  const out = {};
  for (const fire of Object.keys(FIRE_STATES)) {
    out[fire] = {};
    for (const bed of Object.keys(BED_STATES)) {
      out[fire][bed] = {};
      for (const season of Object.keys(SEASONS)) {
        const v = raw?.[fire]?.[bed]?.[season];
        out[fire][bed][season] = v in DIFFICULTIES ? v : SLEEP_TABLE[fire][bed][season];
      }
    }
  }
  return out;
}

/** Camping's settings, cleaned. */
export function campingOf(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = CAMPING_DEFAULTS;
  const conditions = (Array.isArray(s.woodConditions) ? s.woodConditions : d.woodConditions)
    .map((c) => ({ key: slug(c?.key) || slug(c?.label), label: text(c?.label) || text(c?.key), modifier: clamp(c?.modifier, -20, 20, 0) }))
    .filter((c) => c.key);
  const firewood = (Array.isArray(s.firewood) ? s.firewood : [])
    .map((w) => { const r = itemRefOf(w); return r && { ...r, hours: clamp(w.hours, 1, 48, 1), gather: w.gather !== false }; })
    .filter(Boolean);
  const bedding = (Array.isArray(s.bedding) ? s.bedding : [])
    .map((b) => { const r = itemRefOf(b); return r && { ...r, kind: b.kind === 'tent' ? 'tent' : 'bedroll', occupants: clamp(b.occupants, 1, 20, 1) }; })
    .filter(Boolean);
  const cook = s.cooking ?? {};
  const cam = s.camaraderie ?? {};
  return {
    enabled: s.enabled === undefined ? d.enabled : !!s.enabled,
    fireHours: clamp(s.fireHours, 1, 24, d.fireHours),
    woodDie: /^\s*\d*d\d+\s*$/i.test(String(s.woodDie ?? '')) ? String(s.woodDie).trim() : d.woodDie,
    woodConditions: conditions.length ? conditions : JSON.parse(JSON.stringify(d.woodConditions)),
    firewood,
    gather: s.gather in GATHER_MODES ? s.gather : d.gather,
    bedding,
    sleepTable: sleepTableOf(s.sleepTable),
    difficulty: { moderate: clamp(s.difficulty?.moderate, -10, 10, 0), difficult: clamp(s.difficulty?.difficult, -10, 10, -2) },
    cooking: {
      checks: checksOf(cook.checks, d.cooking.checks),
      bonus: clamp(cook.bonus, -10, 10, d.cooking.bonus),
      critSave: SAVE_KEYS.includes(cook.critSave) ? cook.critSave : d.cooking.critSave,
      hunger: itemRefOf(cook.hunger),
    },
    camaraderie: {
      checks: checksOf(cam.checks, d.camaraderie.checks),
      bonus: clamp(cam.bonus, -10, 10, d.camaraderie.bonus),
      failPenalty: clamp(cam.failPenalty, -10, 0, d.camaraderie.failPenalty),
      critSave: SAVE_KEYS.includes(cam.critSave) ? cam.critSave : d.camaraderie.critSave,
      withoutFire: !!cam.withoutFire,
      withoutFirePenalty: clamp(cam.withoutFirePenalty, -10, 0, d.camaraderie.withoutFirePenalty),
    },
    restHeal: text(s.restHeal, 40) || d.restHeal,
    exhaustion: itemRefOf(s.exhaustion),
    exhaustionMax: clamp(s.exhaustionMax, 1, 20, d.exhaustionMax),
    fallAsleep: false, // not built yet: Home Brew shows it greyed out
  };
}

// ---- recovery ----
// Rest somewhere safe (plan 012): each night heals `nightHeal`; a full day of bedrest heals `restHeal`
// in its place. Each a number or dice. The defaults: 1 a night, 1d3 a full day of rest.
export const RECOVERY_DEFAULTS = { enabled: true, nightHeal: '1', restHeal: '1d3', wakeAt: '07:00' };
export const REST_DAYS_MAX = 60;
const HEAL_RE = /^\s*(\d+|\d*d\d+(\s*[+-]\s*\d+)?)\s*$/i;
const healText = (v, d) => (HEAL_RE.test(String(v ?? '')) ? String(v).replace(/\s+/g, '') : d);

/** A time of day as `HH:MM`, or null. */
export function wakeOf(v) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(v ?? ''));
  if (!m || Number(m[1]) > 99 || Number(m[2]) > 59) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}
const hhmm = ({ hour, minute }) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/** Recovery's settings, cleaned. */
export function recoveryOf(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = RECOVERY_DEFAULTS;
  const wake = wakeOf(s.wakeAt);
  return {
    enabled: s.enabled === undefined ? d.enabled : !!s.enabled,
    nightHeal: healText(s.nightHeal, d.nightHeal),
    restHeal: healText(s.restHeal, d.restHeal),
    wakeAt: wake && wake.hour < 24 ? hhmm(wake) : d.wakeAt,
  };
}

/**
 * What `days` of rest heal one person: with bedrest, a full rest a day, else a night's rest a night.
 * `{ formula, fixed, rolls }`: a number is multiplied (`fixed`); dice are rolled once a day (`rolls`).
 */
export function restHealing(recovery, { bedrest, days }) {
  const formula = bedrest ? recovery.restHeal : recovery.nightHeal;
  const n = Math.max(0, Math.trunc(Number(days) || 0));
  if (/^\d+$/.test(formula)) return { formula, fixed: Number(formula) * n, rolls: [] };
  return { formula, fixed: 0, rolls: Array(n).fill(formula) };
}

/** HP healed, never over max (and from 0 or less as from anywhere). */
export function healedBy(hp, amount) {
  const value = Number(hp?.value) || 0;
  const max = Number(hp?.max) || 0;
  return Math.max(0, Math.min(Math.max(0, Math.trunc(amount) || 0), max - value));
}

// ---- wilderness ----
// Dolmenwood's fishing, foraging and hunting, as one activity: the GM picks one of the three (or a
// player suggests one and the GM takes it up), the party makes one check (whoever has the best
// chance rolls), and a success is rolled on a table the GM has linked here. Fishing and foraging
// give a roll of fresh rations; hunting (or a fish that fights back) gives an encounter to place on
// a map, and rations for each Hit Point killed. No table ships: Home Brew links the campaign's own.
//
// Stages: `suggested` (a player's, waiting for the GM) › `check` › `find` (what was found, and its
// yield) › `share` (the rations handed out); `done` after a failed check.
export const PURSUITS = { fishing: 'Fishing', foraging: 'Foraging', hunting: 'Hunting' };
export const PURSUIT_VERBS = { fishing: 'go fishing', foraging: 'forage', hunting: 'hunt' };
/** What a pursuit's find is called, and its table. */
export const PURSUIT_FINDS = { fishing: 'The catch', foraging: 'The find', hunting: 'The quarry' };
export const WILD_STAGES = ['check', 'find', 'share'];
export const WILD_CHECK_KINDS = { skill: 'A skill (by name)', score: 'Ability score check', ability: 'An ability they have (by name)' };
/** Creature sizes that give rations, with Dolmenwood's rations for each Hit Point killed. */
export const QUARRY_SIZES = { small: 'Small', medium: 'Medium', large: 'Large' };
const WILD_CHECK = { kind: 'skill', skill: 'Survival', score: 'wis', ability: '', modifier: 0, dice: '1d6', target: 6 };
const pursuitDefaults = (over = {}) => ({ enabled: true, check: { ...WILD_CHECK }, tables: [], yield: '', ration: null, gear: [], ...over });
export const WILDERNESS_DEFAULTS = {
  enabled: true,
  dayBonus: 2,
  suggest: true,
  nameRations: true,
  perHp: { small: 1, medium: 2, large: 4 },
  distanceDice: '1d4',
  distanceUnit: 30,
  pursuits: {
    fishing: pursuitDefaults({ yield: '2d6' }),
    foraging: pursuitDefaults({ yield: '1d6' }),
    hunting: pursuitDefaults(),
  },
};
const DICE_RE = /^\s*(\d+|\d*d\d+(\s*[+-]\s*\d+)?)\s*$/i;
/** A number or dice (`2d6`, `1d6+1`, `3`) without spaces, or `d` when it's neither. */
export const diceText = (v, d = '') => (DICE_RE.test(String(v ?? '')) ? String(v).replace(/\s+/g, '').toLowerCase() : d);

function wildCheckOf(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const d = WILD_CHECK;
  return {
    kind: c.kind in WILD_CHECK_KINDS ? c.kind : d.kind,
    skill: c.skill === undefined ? d.skill : text(c.skill, 120),
    score: c.score in ABILITIES ? c.score : d.score,
    ability: text(c.ability, 120),
    modifier: clamp(c.modifier, -10, 10, 0),
    dice: /^\d*d\d+$/i.test(String(c.dice ?? '').trim()) ? String(c.dice).trim().toLowerCase() : d.dice,
    target: clamp(c.target, 1, 100, d.target),
  };
}
/** A table's name without the book's lead-in: "Hunting: Game Animals — Bog" is "Bog". */
export const tableLabel = (name) => text(String(name ?? '').split(/\s+[—–]\s+|:\s+/).pop(), 60) || 'Table';
function pursuitOf(raw, d) {
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: p.enabled === undefined ? d.enabled : !!p.enabled,
    check: wildCheckOf(p.check ?? d.check),
    tables: (Array.isArray(p.tables) ? p.tables : []).map((t) => { const r = itemRefOf(t); return r && { ...r, label: text(t.label, 60) || tableLabel(r.name) }; }).filter(Boolean).slice(0, 40),
    yield: p.yield === undefined ? d.yield : diceText(p.yield, ''),
    ration: itemRefOf(p.ration),
    gear: (Array.isArray(p.gear) ? p.gear : []).map(itemRefOf).filter(Boolean).slice(0, 20),
  };
}
/** Wilderness's settings, cleaned. */
export function wildernessOf(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = WILDERNESS_DEFAULTS;
  return {
    enabled: s.enabled === undefined ? d.enabled : !!s.enabled,
    dayBonus: clamp(s.dayBonus, -10, 10, d.dayBonus),
    suggest: s.suggest === undefined ? d.suggest : !!s.suggest,
    nameRations: s.nameRations === undefined ? d.nameRations : !!s.nameRations,
    perHp: Object.fromEntries(Object.keys(QUARRY_SIZES).map((k) => [k, clamp(s.perHp?.[k], 0, 100, d.perHp[k])])),
    distanceDice: /^\d*d\d+$/i.test(String(s.distanceDice ?? '').trim()) ? String(s.distanceDice).trim().toLowerCase() : d.distanceDice,
    distanceUnit: clamp(s.distanceUnit, 1, 1000, d.distanceUnit),
    pursuits: Object.fromEntries(Object.keys(PURSUITS).map((k) => [k, pursuitOf(s.pursuits?.[k], d.pursuits[k])])),
  };
}

/**
 * Each total a roll can come to, and how likely: `2d6 + 1` gives 3 to 13. One kind of die (at most
 * 10 of them, 1,000 sides) with a number added or taken away; null for anything else.
 */
export function diceTotals(formula) {
  const m = /^\s*(\d*)d(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i.exec(String(formula ?? ''));
  if (!m) return null;
  const n = Number(m[1] || 1);
  const sides = Number(m[2]);
  if (n < 1 || n > 10 || sides < 1 || sides > 1000) return null;
  const plus = (m[3] === '-' ? -1 : 1) * Number(m[4] || 0);
  let dist = new Map([[0, 1]]);
  for (let i = 0; i < n; i++) {
    const next = new Map();
    for (const [t, p] of dist) for (let f = 1; f <= sides; f++) next.set(t + f, (next.get(t + f) ?? 0) + p / sides);
    dist = next;
  }
  return new Map([...dist].map(([t, p]) => [t + plus, p]));
}
/** The chance a roll passes, by whatever judges its total (`passes(total)`); null when the roll can't be counted. */
export function passChance(formula, passes) {
  const dist = diceTotals(formula);
  if (!dist) return null;
  let p = 0;
  for (const [t, q] of dist) if (passes(t)) p += q;
  return Math.round(p * 1e6) / 1e6;
}
/** "33%"; a chance that can't be counted is blank. */
export const chanceText = (c) => (c == null ? '' : `${Math.round(c * 100)}%`);
/** Those with the best chance (every one of them, when they tie); none can be counted: everyone. */
export function bestChance(people) {
  const known = people.filter((p) => p.check && p.check.chance != null);
  if (!known.length) return people.filter((p) => p.check).map((p) => p.id);
  const top = Math.max(...known.map((p) => p.check.chance));
  return known.filter((p) => p.check.chance >= top - 1e-9).map((p) => p.id);
}

/** A table line's own yield: its `yield:2d4` tag (a number or dice), else null. */
export function tagYield(tags) {
  for (const t of tags ?? []) {
    const m = /^yield\s*:\s*(.+)$/i.exec(String(t));
    if (m && diceText(m[1])) return diceText(m[1]);
  }
  return null;
}
/** "Boar (1d6)", "Red Deer (3d10)", "2 Boars": a line's creature and how many, when the line itself carries no count. */
export function quarryText(textLine) {
  const s = String(textLine ?? '').trim();
  const m = /^(.+?)\s*\(\s*(\d+|\d*d\d+(?:\s*[+-]\s*\d+)?)\s*\)\s*$/i.exec(s);
  if (m) return { name: m[1].trim(), count: diceText(m[2], '1') };
  return s ? { name: s, count: '1' } : null;
}
/**
 * What a table's roll found: the last line that isn't another table (a linked table's own lines
 * follow it, deeper), with the table lines above it as where it's from ("Edible Fungi").
 * `{ text, from, link, count, countFormula, tags }`, or null with no lines.
 */
export function findOf(lines) {
  const list = (Array.isArray(lines) ? lines : []).filter((l) => l && typeof l === 'object');
  const leaves = list.filter((l) => l.link?.type !== 'core.table');
  const leaf = leaves[leaves.length - 1] ?? list[list.length - 1];
  if (!leaf) return null;
  const from = list.filter((l) => l.link?.type === 'core.table' && l !== leaf).map((l) => text(l.link?.name || l.text, 120)).filter(Boolean);
  return {
    text: text(leaf.link?.name || leaf.text, 200) || 'Something',
    line: text(leaf.text, 200),
    from: from.map(tableLabel).join(' › '),
    link: leaf.link && leaf.link.type !== 'core.table' ? { id: String(leaf.link.id), name: text(leaf.link.name), type: text(leaf.link.type, 112) } : null,
    count: Number.isFinite(Number(leaf.count)) ? Math.max(0, Math.trunc(Number(leaf.count))) : null,
    countFormula: text(leaf.countFormula, 40),
    tags: (Array.isArray(leaf.tags) ? leaf.tags : []).map((t) => text(t, 40)).filter(Boolean),
  };
}
/** Fresh rations from the Hit Points of animals killed, by their size (an unknown size counts as Medium). */
export function quarryRations(wild, size, hp) {
  const per = wild.perHp[size in QUARRY_SIZES ? size : 'medium'];
  return Math.max(0, Math.trunc(Number(hp) || 0)) * per;
}
/** What's left, shared out evenly: `{ id: count }` (the first get the odd ones; none get nothing listed). */
export function shareEvenly(total, ids) {
  const n = Math.max(0, Math.trunc(Number(total) || 0));
  if (!ids.length || !n) return {};
  const each = Math.floor(n / ids.length);
  const odd = n % ids.length;
  return Object.fromEntries(ids.map((id, i) => [id, each + (i < odd ? 1 : 0)]).filter(([, c]) => c > 0));
}
/** A player's suggestion, waiting for the GM. */
export const newSuggestion = ({ pursuit, by }) => ({ kind: 'wilderness', stage: 'suggested', started: Date.now(), pursuit, by: { id: String(by?.id ?? ''), name: text(by?.name, 80) || 'A player' } });
/** A pursuit under way: who's there (each with their `check`), and the GM's conditions. */
export function newWild({ pursuit, people, day, table, gear }, wild) {
  const tables = wild.pursuits[pursuit].tables;
  return {
    kind: 'wilderness', stage: 'check', started: Date.now(), pursuit,
    day: !!day,
    table: tables.length ? Math.min(tables.length - 1, Math.max(0, Math.trunc(Number(table)) || 0)) : 0,
    people, gear: gear ?? null,
    check: null, find: null, quarry: null, rations: null,
  };
}

/** Every activity's settings, cleaned. */
export function activitiesOf(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return { camping: campingOf(s.camping), wilderness: wildernessOf(s.wilderness), recovery: recoveryOf(s.recovery) };
}

// ---- firewood ----
/** Whether a held item is one of the registered kinds: the same original (its copy's origin), else the same type and name. */
export function matchesRef(ref, item) {
  if (!ref || !item) return false;
  const origin = item.flags?.core?.origin || item.id;
  if (ref.origin && origin === ref.origin) return true;
  return (!ref.type || ref.type === item.type) && String(item.name ?? '').trim().toLowerCase() === ref.name.trim().toLowerCase();
}
export const firewoodOf = (camping, item) => camping.firewood.find((w) => matchesRef(w, item)) ?? null;
export const beddingOf = (camping, item) => camping.bedding.find((b) => matchesRef(b, item)) ?? null;

/**
 * Hours of wood found as pieces: `[{ index, count }]` into `camping.firewood` (the ones that can be
 * found). `smallest`: all of the smallest; `fewest`: largest first; `random`: a random mix (`rand`
 * gives 0 to 1). Hours a piece can't make up are lost. `choose` gives null: the gatherer picks.
 */
export function splitWood(camping, hours, mode = camping.gather, rand = Math.random) {
  const kinds = camping.firewood.map((w, index) => ({ index, hours: w.hours, gather: w.gather })).filter((w) => w.gather && w.hours > 0);
  if (!kinds.length || hours < 1 || mode === 'choose') return mode === 'choose' && kinds.length && hours >= 1 ? null : [];
  const counts = new Map();
  const add = (index) => counts.set(index, (counts.get(index) ?? 0) + 1);
  let left = Math.trunc(hours);
  if (mode === 'smallest') {
    const small = [...kinds].sort((a, b) => a.hours - b.hours)[0];
    for (; left >= small.hours; left -= small.hours) add(small.index);
  } else if (mode === 'fewest') {
    for (const k of [...kinds].sort((a, b) => b.hours - a.hours)) for (; left >= k.hours; left -= k.hours) add(k.index);
  } else {
    for (let guard = 0; guard < 200; guard++) {
      const fits = kinds.filter((k) => k.hours <= left);
      if (!fits.length) break;
      const k = fits[Math.min(fits.length - 1, Math.floor(rand() * fits.length))];
      add(k.index); left -= k.hours;
    }
  }
  return [...counts].map(([index, count]) => ({ index, count })).sort((a, b) => a.index - b.index);
}

/** Whether a gatherer's chosen pieces fit the hours found. */
export function choiceFits(camping, hours, picks) {
  let used = 0;
  for (const p of picks ?? []) {
    const w = camping.firewood[p.index];
    if (!w || !w.gather || !Number.isInteger(p.count) || p.count < 0) return false;
    used += w.hours * p.count;
  }
  return used <= hours;
}

/**
 * What to burn for a fire of `want` hours from what's offered (`[{ key, hours, count }]`): each piece
 * burns whole, so the fewest hours at or over `want`, then the fewest pieces. With too little,
 * all of it. `[{ key, count }]` and the hours they give.
 */
export function burnPlan(offered, want) {
  const pieces = [];
  for (const o of offered) for (let i = 0; i < Math.max(0, Math.trunc(o.count)); i++) pieces.push({ key: o.key, hours: Math.max(0, Math.trunc(o.hours)) });
  const total = pieces.reduce((n, p) => n + p.hours, 0);
  const take = (list) => {
    const m = new Map();
    for (const p of list) m.set(p.key, (m.get(p.key) ?? 0) + 1);
    return { burn: [...m].map(([key, count]) => ({ key, count })), hours: list.reduce((n, p) => n + p.hours, 0) };
  };
  if (total <= want) return take(pieces);
  // Fewest hours reaching `want` (then fewest pieces): a small knapsack over hours up to want + the biggest piece.
  const cap = want + Math.max(...pieces.map((p) => p.hours));
  let best = new Map([[0, []]]);
  for (const p of pieces) {
    const next = new Map(best);
    for (const [h, list] of best) {
      const nh = h + p.hours;
      if (nh > cap) continue;
      const had = next.get(nh);
      if (!had || had.length > list.length + 1) next.set(nh, [...list, p]);
    }
    best = next;
  }
  const hit = [...best.keys()].filter((h) => h >= want).sort((a, b) => a - b)[0];
  return take(best.get(hit) ?? pieces);
}

// ---- sleep ----
/** How hard a character's night is: the table's difficulty for their fire, bedding and the season. */
export function sleepDifficulty(camping, { fire, bedroll, tent, season }) {
  const bed = bedroll && tent ? 'both' : bedroll || tent ? 'one' : 'none';
  return camping.sleepTable[fire ? 'yes' : 'no'][bed][season in SEASONS ? season : 'autumn'];
}
/** What a difficulty asks: `pass`, `fail`, or a Constitution check with a modifier. */
export function sleepCheck(camping, difficulty, bonus = 0) {
  if (difficulty === 'easy') return { mode: 'pass' };
  if (difficulty === 'impossible') return { mode: 'fail' };
  return { mode: 'check', modifier: (camping.difficulty[difficulty] ?? 0) + bonus };
}

/** A blank camp: the GM's conditions and who's there. */
export function newCamp({ people, season, wood, fireChance }, camping) {
  return {
    kind: 'camping', stage: 'setup', started: Date.now(),
    season: season in SEASONS ? season : 'autumn',
    wood: camping.woodConditions.some((c) => c.key === wood) ? wood : camping.woodConditions[0]?.key ?? '',
    fireChance: clamp(fireChance, 1, 6, 6),
    people,
    setup: { tasks: {}, results: {}, resolved: false },
    fire: { offered: [], loose: 0, result: null },
    camp: { tasks: {}, larder: [], cook: null, cookResult: null, entertain: null, entertainResult: null },
    bonus: { all: 0, own: {} },
    watch: { order: [], encounter: null },
    sleep: { places: {}, results: null },
  };
}

/**
 * Whether someone fits in a bedroll or tent (`bedding` row: `item`, `kind`, `carrier`, `capacity`).
 * Its carrier always has a place in it, unless they've lent it out (`camp.sleep.lent[item]`):
 * until then one place is kept for them, and only the rest are for others.
 * `{ ok, used, free, reserved }`: `free` is the places left for this person.
 */
export function bedRoom(camp, b, personId) {
  const places = camp.sleep?.places ?? {};
  const inIt = Object.entries(places).filter(([who, pl]) => who !== personId && pl[b.kind] === b.item).map(([who]) => who);
  const carrierIn = inIt.includes(b.carrier);
  const reserved = !!b.carrier && !camp.sleep?.lent?.[b.item] && !carrierIn && personId !== b.carrier;
  const free = b.capacity - inIt.length - (reserved ? 1 : 0);
  return { ok: free > 0, used: inIt.length + (Object.entries(places).some(([who, pl]) => who === personId && pl[b.kind] === b.item) ? 1 : 0), free, reserved };
}
