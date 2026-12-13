// The spellcasting engine (the Foundry original's module/helpers/magic.mjs and data/casting.mjs), ported as pure
// functions over plain documents ({ id, type, name, parentId, data }). The GM-editable registries
// (magic Sources, school/sphere Tags, Casting Methods, Score Tables, base attack die, currencies) live
// in the package store's `homebrew` area; `homebrewOf()` fills in the shipped defaults.
//
// Code branches on a Casting Method's dial values (acquisition / preparation / resource), never on its
// key or label, so GM-defined methods behave like the shipped presets.
import { SPELL_LEVELS, SPELL_PERIODS, SAVES, SAVE_PRESETS, slugify } from './config.js';
import { ABILITY_METHOD_DEFAULTS, abilityMethodsOf } from './builder.js';
import { activitiesOf } from './activities.js';
import { weatherOf } from './weather.js';
import { treasureLogOf, TREASURE_LOG_DEFAULTS } from './currency.js';
import { exploredMultiplierOf } from './movement.js';
import { surpriseOf, surpriseByOf, SURPRISE_DEFAULT } from './surprise.js';
import { retainersOf, RETAINER_DEFAULTS } from './retainers.js';

export const HOMEBREW_DEFAULTS = {
  sources: [
    { key: 'arcane', label: 'Arcane' },
    { key: 'divine', label: 'Divine' },
    { key: 'fairy', label: 'Fairy' },
    { key: 'glamour', label: 'Glamours' },
  ],
  tags: [
    ...['abjuration', 'alteration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy']
      .map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), source: 'arcane' })),
    ...[['animal', 'Animal'], ['charm', 'Charm'], ['combat', 'Combat'], ['divination-sphere', 'Divination (Sphere)'], ['elemental', 'Elemental'],
      ['guardian', 'Guardian'], ['healing', 'Healing'], ['necromantic', 'Necromantic'], ['plant', 'Plant'], ['protection', 'Protection'],
      ['summoning', 'Summoning'], ['sun', 'Sun'], ['weather', 'Weather']].map(([key, label]) => ({ key, label, source: 'divine' })),
  ],
  methods: [
    { key: 'vancian-book', label: 'Vancian (Spellbook)', acquisition: 'book', preparation: 'prepare', resource: 'slots', cost: '', period: 'day', customLabel: '' },
    { key: 'divine-prepared', label: 'Divine (Prepared)', acquisition: 'all', preparation: 'prepare', resource: 'slots', cost: '', period: 'day', customLabel: '' },
    // Dolmenwood's fairy runes: granted one by one (a rune may be granted more than once), each with its own uses and its own
    // refresh by spell level (the class's Uses and Refresh tables: lesser, greater, mighty runes as spell levels 1-3).
    { key: 'fairy-runes', label: 'Fairy Runes', acquisition: 'granted', preparation: 'none', resource: 'perSpell', cost: '', period: 'perSpell', customLabel: '' },
    // Dolmenwood's fairy glamours: every glamour of the source, cast freely, no uses to spend.
    { key: 'fairy-glamour', label: 'Glamours', acquisition: 'all', preparation: 'none', resource: 'unlimited', cost: '', period: 'day', customLabel: '' },
    { key: 'spontaneous-known', label: 'Spontaneous (Known Spells)', acquisition: 'known', preparation: 'none', resource: 'slots', cost: '', period: 'day', customLabel: '' },
    { key: 'mana-pool', label: 'Mana Pool', acquisition: 'known', preparation: 'none', resource: 'pool', cost: '@level', period: 'day', customLabel: '' },
    { key: 'unlimited-known', label: 'Unlimited (Known Spells)', acquisition: 'known', preparation: 'none', resource: 'unlimited', cost: '', period: 'day', customLabel: '' },
  ],
  scoreTables: [
    { key: 'int-learn-chance', label: 'Intelligence: Chance to Learn', rows: [
      { min: 1, chance: 0, slots: '' }, { min: 9, chance: 35, slots: '' }, { min: 10, chance: 45, slots: '' }, { min: 12, chance: 55, slots: '' },
      { min: 14, chance: 65, slots: '' }, { min: 16, chance: 70, slots: '' }, { min: 17, chance: 75, slots: '' }, { min: 18, chance: 85, slots: '' }] },
    { key: 'wis-bonus-slots', label: 'Wisdom: Bonus Spells', rows: [
      { min: 1, chance: 0, slots: '' }, { min: 13, chance: 0, slots: '1' }, { min: 14, chance: 0, slots: '2' }, { min: 15, chance: 0, slots: '2,1' },
      { min: 16, chance: 0, slots: '2,2' }, { min: 17, chance: 0, slots: '2,2,1' }, { min: 18, chance: 0, slots: '2,2,1,1' }] },
  ],
  baseAttackDie: '1d20',
  /** Initiative (Home Brew ▸ Combat): 'side' (1d6 a side) or 'individual' (1d6 + DEX); `initiativeMod`: 'bx' (the
   * DEX initiative adjustment) or 'dex' (the DEX modifier); `ties`: 'together' (both act at once) or 'reroll'. */
  initiative: 'side',
  initiativeMod: 'bx',
  ties: 'together',
  /** Surprise (shared/surprise.js): the chance (`{ chance, die }`: 2-in-6) and who rolls: 'side', 'individual' or 'none'. */
  surprise: { ...SURPRISE_DEFAULT },
  surpriseBy: 'side',
  /** Movement rates (shared/movement.js): 'bx' or 'dolmenwood'. */
  movementRules: 'bx',
  /** Previously explored (shared/movement.js): exploring speed times this on ground already explored; 1 or less turns it off. */
  exploredMultiplier: 3,
  /** Movement in combat (Home Brew ▸ Combat; shared/movement.js): 'free' or 'dolmenwood' (half Speed in melee). */
  combatMovement: 'free',
  /** Ability checks (shared/checks.js): 'bx' (d20 roll-under) or 'dolmenwood' (d6 + modifier, 4+). */
  checkRules: 'bx',
  /** Encumbrance (shared/encumbrance.js): none, armour, bx-basic, bx-weight, weight or slots. */
  encumbranceRules: 'none',
  /** What item weights are in: 'cn' (coins, the default) or 'lb' (10 coins to the pound). */
  weightUnit: 'cn',
  /** Coins counted for all adventuring gear instead of weighing it (OSE 80, Dolmenwood 100); 0 weighs it. */
  gearAllowance: 0,
  /** Basic encumbrance: treasure (coins) from which a character counts as carrying treasure. */
  treasureLoad: 800,
  // Creatures save by Hit Dice (Home Brew ▸ Creatures): each row covers HD up to `upTo` (under 1 HD
  // counts as 0, a normal human); above the last row, the last. B/X (OSE) monsters save as a
  // Fighter of their HD.
  creatureSaves: [
    { upTo: 0, death: 14, ray: 15, hold: 16, breath: 17, spell: 18 },
    { upTo: 3, death: 12, ray: 13, hold: 14, breath: 15, spell: 16 },
    { upTo: 6, death: 10, ray: 11, hold: 12, breath: 13, spell: 14 },
    { upTo: 9, death: 8, ray: 9, hold: 10, breath: 10, spell: 12 },
    { upTo: 12, death: 6, ray: 7, hold: 8, breath: 8, spell: 10 },
    { upTo: 14, death: 4, ray: 5, hold: 6, breath: 5, spell: 8 },
  ],
  // Ways to roll ability scores (Home Brew ▸ Characters), for the character builder; the GM switches
  // on which may be used now on the builder itself.
  abilityMethods: ABILITY_METHOD_DEFAULTS,
  /** Retainers (Home Brew ▸ Characters; shared/retainers.js): how Loyalty starts, whether players see it, leaving at the employer's level. */
  retainers: { ...RETAINER_DEFAULTS },
  // What's written to the session log when coins or treasure change on a character (Home Brew ▸ Currency).
  treasureLog: TREASURE_LOG_DEFAULTS,
  // Denominations (the Home Brew Currency menu) with a value in gp, so treasure can be totalled for XP.
  // They're core's currency register too (shared/currency.js): the manifest's `currency` matches these.
  currencies: [
    { key: 'pp', label: 'Platinum', value: 5 },
    { key: 'gp', label: 'Gold', value: 1 },
    { key: 'ep', label: 'Electrum', value: 0.5 },
    { key: 'sp', label: 'Silver', value: 0.1 },
    { key: 'cp', label: 'Copper', value: 0.01 },
  ],
};

const ENCUMBRANCE_KEYS = new Set(['none', 'armour', 'bx-basic', 'bx-weight', 'weight', 'slots']);
const nonNegative = (v, d) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Math.max(0, Math.round(Number(v))));

/** The registries as stored, with the shipped defaults for any not set yet. */
export function homebrewOf(stored) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const pick = (k) => (Array.isArray(s[k]) ? s[k] : HOMEBREW_DEFAULTS[k]);
  return {
    sources: pick('sources'), tags: pick('tags'), methods: pick('methods'), scoreTables: pick('scoreTables'), currencies: pick('currencies'),
    baseAttackDie: (typeof s.baseAttackDie === 'string' && s.baseAttackDie.trim()) || HOMEBREW_DEFAULTS.baseAttackDie,
    initiative: s.initiative === 'individual' ? 'individual' : 'side',
    initiativeMod: s.initiativeMod === 'dex' ? 'dex' : 'bx',
    ties: s.ties === 'reroll' ? 'reroll' : 'together',
    movementRules: s.movementRules === 'dolmenwood' ? 'dolmenwood' : HOMEBREW_DEFAULTS.movementRules,
    exploredMultiplier: exploredMultiplierOf(s.exploredMultiplier ?? HOMEBREW_DEFAULTS.exploredMultiplier),
    combatMovement: s.combatMovement === 'dolmenwood' ? 'dolmenwood' : HOMEBREW_DEFAULTS.combatMovement,
    surprise: surpriseOf(s.surprise),
    surpriseBy: surpriseByOf(s.surpriseBy),
    checkRules: s.checkRules === 'dolmenwood' ? 'dolmenwood' : HOMEBREW_DEFAULTS.checkRules,
    encumbranceRules: ENCUMBRANCE_KEYS.has(s.encumbranceRules) ? s.encumbranceRules : HOMEBREW_DEFAULTS.encumbranceRules,
    weightUnit: s.weightUnit === 'lb' ? 'lb' : HOMEBREW_DEFAULTS.weightUnit,
    gearAllowance: nonNegative(s.gearAllowance, HOMEBREW_DEFAULTS.gearAllowance),
    treasureLoad: nonNegative(s.treasureLoad, HOMEBREW_DEFAULTS.treasureLoad),
    creatureSaves: creatureSaveTable(s.creatureSaves),
    abilityMethods: abilityMethodsOf(s.abilityMethods),
    retainers: retainersOf(s.retainers),
    activities: activitiesOf(s.activities),
    weather: weatherOf(s.weather),
    treasureLog: treasureLogOf(s.treasureLog),
    saves: savesOf(s.saves),
  };
}

/**
 * The save naming, cleaned: `{ preset, labels, names }`. A preset gives its own labels; `custom` keeps
 * the GM's (a blank one falls back to the OSR name). Only names: the save keys never change.
 */
export function savesOf(stored) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const preset = s.preset === 'custom' || SAVE_PRESETS[s.preset] ? s.preset : 'osr';
  if (preset !== 'custom') return { preset, labels: { ...SAVE_PRESETS[preset].labels }, names: { ...SAVE_PRESETS[preset].names } };
  const labels = Object.fromEntries(Object.keys(SAVES).map((k) => [k, String(s.labels?.[k] ?? '').trim().slice(0, 24) || SAVES[k]]));
  return { preset, labels, names: { ...labels } };
}
/** A save's name under the campaign's naming (`hb` from homebrewOf). */
export const saveLabel = (hb, key) => hb?.saves?.labels?.[key] ?? SAVES[key] ?? key;

const SAVE_KEYS = ['death', 'ray', 'hold', 'breath', 'spell'];
/** The Creatures save table, cleaned: whole numbers, sorted by HD, none repeated; empty: the default. */
export function creatureSaveTable(rows) {
  if (!Array.isArray(rows) || !rows.length) return JSON.parse(JSON.stringify(HOMEBREW_DEFAULTS.creatureSaves));
  const seen = new Set();
  return rows
    .map((r) => Object.fromEntries([['upTo', Math.max(0, Math.trunc(Number(r?.upTo)) || 0)], ...SAVE_KEYS.map((k) => [k, Math.min(30, Math.max(1, Math.trunc(Number(r?.[k])) || 20))])]))
    .sort((a, b) => a.upTo - b.upTo)
    .filter((r) => (seen.has(r.upTo) ? false : seen.add(r.upTo)));
}

/** The Creatures table's row for a Hit Dice (fractions round down: ½ HD saves as 0). */
export function creatureSaveRow(table, hd) {
  const rows = creatureSaveTable(table);
  const n = Math.max(0, Math.floor(Number(hd) || 0));
  return rows.find((r) => r.upTo >= n) ?? rows.at(-1);
}

/** Value of one unit of a denomination, in gp (unknown denominations count as 1). */
export function currencyValue(hb, key) {
  const row = hb.currencies.find((c) => c.key === key);
  return row && Number.isFinite(Number(row.value)) ? Number(row.value) : 1;
}

/** "2,2,1" -> [2, 2, 1] (index 0 = spell level 1). */
export function parseSlots(text) {
  const t = String(text ?? '').trim();
  if (!t) return [];
  return t.split(',').map((p) => Math.max(0, Math.trunc(Number(p.trim())) || 0));
}

/** The Score Table row for a score: the highest `min` not above it (below the lowest uses the first). */
export function lookupScoreRow(table, score) {
  const rows = [...(table?.rows ?? [])].sort((a, b) => a.min - b.min);
  if (!rows.length) return null;
  let match = rows[0];
  for (const row of rows) if (row.min <= score) match = row;
  return match;
}

// ---- casting systems ----
// A casting system lives on a class, or on an ability (an ancestry's gift, a GM's grant, a one-time
// power). The document it's on is its holder: it keeps the system's spent slots and spells, and
// gives its level. A class's level is its own; an ability's comes from `levelFrom`.

/** Where a system on an ability takes its level from. */
export const LEVEL_FROM = { character: "The character's level", class: "A class's level", fixed: 'A fixed level' };
/** Can a document hold casting systems? */
export const CASTING_HOLDERS = ['osr.class', 'osr.ability'];

/** A casting system with every field present (stored entries may be partial). */
export function castingEntry(entry = {}) {
  const e = entry || {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  return {
    name: e.name ?? '', method: e.method ?? '', source: e.source ?? '', levelOffset: Number(e.levelOffset) || 0,
    // On an ability only: what its level is (see LEVEL_FROM), the class named (blank: the highest), a
    // fixed level, and how many casting levels its tables have.
    levelFrom: e.levelFrom in LEVEL_FROM ? e.levelFrom : 'character', levelClass: String(e.levelClass ?? ''),
    fixedLevel: Math.max(1, Math.trunc(Number(e.fixedLevel)) || 1), rows: Math.max(1, Math.min(40, Math.trunc(Number(e.rows)) || 1)),
    access: { default: e.access?.default ?? 'full', defaultMaxLevel: Number(e.access?.defaultMaxLevel) || 1, tags: arr(e.access?.tags) },
    bonus: { ability: e.bonus?.ability ?? '', table: e.bonus?.table ?? '' },
    learn: { ability: e.learn?.ability ?? 'int', table: e.learn?.table ?? '' },
    progression: { slots: arr(e.progression?.slots), pool: arr(e.progression?.pool), maxLevel: arr(e.progression?.maxLevel), known: arr(e.progression?.known), uses: arr(e.progression?.uses), refresh: arr(e.progression?.refresh) },
    // Per-spell spends: { [slug]: { used, level, at } } (`at` the casting level it was last used at, for once-per-level).
    spellUses: e.spellUses && typeof e.spellUses === 'object' && !Array.isArray(e.spellUses) ? e.spellUses : {},
    slotsUsed: arr(e.slotsUsed), pool: { used: Number(e.pool?.used) || 0 }, prepared: arr(e.prepared),
    knownSpells: arr(e.knownSpells), learned: arr(e.learned), failedLearn: arr(e.failedLearn),
  };
}

/** A holder's castings map (a class's or an ability's), every entry filled in. */
export function castingsOf(holder) {
  const raw = holder?.data?.castings && typeof holder.data.castings === 'object' ? holder.data.castings : {};
  return Object.fromEntries(Object.entries(raw).map(([id, e]) => [id, castingEntry(e)]));
}

/** The key of one system on a character (`derived.casting`): its holder's id and its own. */
export const castingKey = (holderId, id) => `${holderId}:${id}`;

/**
 * The level a system's casting level counts from: a class's level; on an ability, the character's
 * level, a class's (named, else the highest), or a fixed one. `classes` are the character's active
 * classes; `charLevel` its level.
 */
export function baseLevelOf(holder, entry, { classes = [], charLevel = 0 } = {}) {
  if (holder?.type !== 'osr.ability') return Number(holder?.data?.level) || 0;
  if (entry.levelFrom === 'fixed') return entry.fixedLevel;
  if (entry.levelFrom === 'class') {
    const want = entry.levelClass.trim().toLowerCase();
    const levels = classes.filter((c) => !want || c.name.trim().toLowerCase() === want).map((c) => Number(c.data?.level) || 0);
    return levels.length ? Math.max(...levels) : 0;
  }
  return charLevel;
}

/** Casting level and the progression row at it, for one system at `baseLevel` (its class's level, say). */
export function castingRow(entry, baseLevel) {
  const castingLevel = Math.max(0, baseLevel + entry.levelOffset);
  const at = castingLevel - 1;
  const p = entry.progression;
  return {
    castingLevel,
    row: at >= 0
      ? { slots: p.slots[at] ?? [], pool: p.pool[at] ?? 0, maxLevel: p.maxLevel[at] ?? 0, known: p.known[at] ?? [], uses: p.uses?.[at] ?? [], refresh: p.refresh?.[at] ?? [] }
      : { slots: [], pool: 0, maxLevel: 0, known: [], uses: [], refresh: [] },
  };
}

/** Preparation only means anything with slots to prepare into. */
export const isPreparing = (method) => method?.preparation === 'prepare' && method?.resource === 'slots';

/**
 * One casting system's numbers for a character: its method, slot maxima (progression plus ability
 * bonus slots, only at levels that already have slots), pool maximum, known counts and the highest
 * castable level. Null when the system's method no longer exists. `holder` is the class or ability
 * it's on; `ctx` (`classes`, `charLevel`) gives an ability's level (baseLevelOf).
 */
export function computeCasting(abilities, holder, id, hb, ctx = {}) {
  const entry = castingsOf(holder)[id];
  const method = hb.methods.find((m) => m.key === entry?.method);
  if (!entry || !method) return null;
  const level = baseLevelOf(holder, entry, ctx);
  const { castingLevel, row } = castingRow(entry, level);
  const slotsMax = SPELL_LEVELS.map((_, i) => (method.resource === 'slots' ? Number(row.slots[i]) || 0 : 0));
  if (method.resource === 'slots' && entry.bonus.ability && entry.bonus.table) {
    const score = abilities?.[entry.bonus.ability]?.effective ?? 0;
    const extra = parseSlots(lookupScoreRow(hb.scoreTables.find((t) => t.key === entry.bonus.table), score)?.slots);
    SPELL_LEVELS.forEach((_, i) => { if (slotsMax[i] > 0) slotsMax[i] += extra[i] ?? 0; });
  }
  const poolMax = method.resource === 'pool' ? Number(row.pool) || 0 : 0;
  const knownMax = SPELL_LEVELS.map((_, i) => (method.acquisition === 'known' ? Number(row.known[i]) || 0 : 0));
  // When each spell level refreshes at this casting level: the method's period, or (Refresh Per spell) the class's Refresh table.
  const levelPeriods = SPELL_LEVELS.map((l) => spellPeriod(method, row.refresh, l));
  // Per spell: each spell's uses at this casting level (the class's table) and when they come back; null where it has none.
  const usesMax = SPELL_LEVELS.map((_, i) => {
    const count = method.resource === 'perSpell' ? Math.max(0, Math.trunc(Number(row.uses[i]) || 0)) : 0;
    return count ? { count, period: levelPeriods[i] } : null;
  });
  const maxSpellLevel = method.resource === 'slots' ? slotsMax.reduce((top, n, i) => (n > 0 ? i + 1 : top), 0)
    : method.resource === 'perSpell' ? usesMax.reduce((top, u, i) => (u ? i + 1 : top), 0)
      : Number(row.maxLevel) || 0;
  return {
    id, key: castingKey(holder.id, id), holderId: holder.id, holderName: holder.name, holderType: holder.type ?? 'osr.class', baseLevel: level,
    name: entry.name || method.label, method, source: entry.source,
    castingLevel, slotsMax, poolMax, knownMax, usesMax, levelPeriods, maxSpellLevel,
  };
}

// ---- spells ----

export const spellSlug = (spell) => spell.data?.identifier || slugify(spell.name);

/**
 * The highest spell level Access allows for a spell with these tags (0 none, Infinity any). An
 * explicitly barred tag blocks it outright; otherwise the most permissive tag wins.
 */
export function accessMaxLevel(access, spellTags) {
  const overrides = new Map((access.tags ?? []).map((t) => [t.tag, t]));
  const entries = (spellTags.length ? spellTags : [null]).map((tag) => {
    const own = tag ? overrides.get(tag) : null;
    return own ? { grade: own.grade, maxLevel: Number(own.maxLevel) || 1, explicit: true } : { grade: access.default, maxLevel: access.defaultMaxLevel, explicit: false };
  });
  if (entries.some((e) => e.explicit && e.grade === 'barred')) return 0;
  return Math.max(...entries.map((e) => (e.grade === 'full' ? Infinity : e.grade === 'limited' ? e.maxLevel : 0)));
}

/** Whether a system's Access permits a spell at all (its Source, and its level within the tags' grades). */
export function canAccess(entry, spell) {
  if (!entry.method || !entry.source) return false;
  const d = spell.data ?? {};
  if (!(d.sources ?? []).includes(entry.source)) return false;
  return (Number(d.level) || 1) <= accessMaxLevel(entry.access, d.tags ?? []);
}

/** Spellbooks still with the character: held (anywhere) and not Dropped. */
export function heldBookIds(items) {
  return new Set(items.filter((i) => i.type === 'osr.container' && i.data?.kind === 'spellbook' && i.data?.state !== 'dropped').map((i) => i.id));
}

/** Slugs of every spell with a copy in a held spellbook. */
export function heldSpellSlugs(items) {
  const books = heldBookIds(items);
  return new Set(items.filter((i) => i.type === 'osr.spell' && books.has(i.parentId)).map(spellSlug));
}

/**
 * Whether (and why not) a system can use a spell now: `available`, `noaccess`, `toohigh`, `notknown`,
 * `unlearned` (book, not learned) or `nobook` (learned, but no held book has a copy).
 */
export function spellAvailability(summary, entry, spell, held) {
  if (!canAccess(entry, spell)) return { available: false, state: 'noaccess' };
  if ((Number(spell.data?.level) || 1) > summary.maxSpellLevel) return { available: false, state: 'toohigh' };
  const slug = spellSlug(spell);
  switch (summary.method.acquisition) {
    case 'granted': return entry.knownSpells.includes(slug) ? { available: true, state: 'available' } : { available: false, state: 'notgranted' };
    case 'known': return entry.knownSpells.includes(slug) ? { available: true, state: 'available' } : { available: false, state: 'notknown' };
    case 'book':
      if (!entry.learned.includes(slug)) return { available: false, state: 'unlearned' };
      return held.has(slug) ? { available: true, state: 'available' } : { available: false, state: 'nobook' };
    default: return { available: true, state: 'available' };
  }
}

export const STATE_LABELS = { available: 'Available', noaccess: 'No access', toohigh: 'Too high', notknown: 'Not known', unlearned: 'Not learned', nobook: 'Book not held', notgranted: 'Not granted' };

/** Chance (0-100) to learn from a book: the chosen ability looked up in the chosen Score Table. */
export function learnChance(abilities, entry, hb) {
  const { ability, table } = entry.learn;
  if (!ability || !table) return 100;
  const row = lookupScoreRow(hb.scoreTables.find((t) => t.key === table), abilities?.[ability]?.effective ?? 0);
  return row ? Math.min(100, Math.max(0, Number(row.chance) || 0)) : 100;
}

/** Points a pool method spends for a spell of `level`: the method's cost formula (`@level`), else the level. */
export function poolCost(method, level) {
  if (!method.cost) return level;
  const total = evaluateArithmetic(String(method.cost).replace(/@level/g, String(level)));
  return Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : level;
}

// ---- per-spell uses (Dolmenwood's fairy runes) ----

/**
 * When a spell level refreshes: the method's own period, or (Refresh Per spell) the class's Refresh
 * table cell at this casting level (`refreshRow`, a period per spell level). Null when it says nothing:
 * refreshed by hand only.
 */
export function spellPeriod(method, refreshRow, spellLevel) {
  if (method?.period !== 'perSpell') return method?.period || null;
  const p = (Array.isArray(refreshRow) ? refreshRow : [])[spellLevel - 1];
  return p in SPELL_PERIODS ? p : null;
}

/** "Twice per day", "Once per level gained", "Once ever", "4 times per week", "Once (by hand)". */
export function usesLabel(count, period) {
  const times = count === 1 ? 'Once' : count === 2 ? 'Twice' : count === 3 ? 'Thrice' : `${count} times`;
  if (period === 'ever') return `${times} ever`;
  if (period === 'level') return `${times} per level gained`;
  if (!period || period === 'custom') return `${times} (by hand)`;
  return `${times} per ${period}`;
}

/** How many copies of a spell a Granted system holds (each grant adds its allowance); 1 otherwise. */
export function spellCopies(summary, entry, slug) {
  return summary.method.acquisition === 'granted' ? entry.knownSpells.filter((s) => s === slug).length : 1;
}

/**
 * A spell's uses under a per-spell system now: its allowance at the caster's current level, times its
 * copies, and how many are used. A once-per-level use comes back once the casting level is higher than
 * the level it was spent at.
 */
export function spellUseState(summary, entry, spell) {
  const level = Number(spell.data?.level) || 1;
  const slug = spellSlug(spell);
  const allowance = summary.usesMax?.[level - 1] ?? null;
  const copies = spellCopies(summary, entry, slug);
  const st = entry.spellUses?.[slug] ?? {};
  let used = Math.max(0, Number(st.used) || 0);
  if (allowance?.period === 'level' && summary.castingLevel > (Number(st.at) || 0)) used = 0;
  const max = allowance ? allowance.count * copies : 0;
  return { slug, level, allowance, copies, used: Math.min(used, max), max, left: Math.max(0, max - used), period: allowance?.period ?? null };
}

/** Several copies of one prepared spell collapse into a row with total and remaining casts. */
export function compactPrepared(entries) {
  const rows = new Map();
  for (const e of entries) {
    const row = rows.get(e.slug) ?? { slug: e.slug, spellId: e.spellId, total: 0, remaining: 0 };
    row.total += 1;
    if (!e.used) row.remaining += 1;
    if (!row.spellId && e.spellId) row.spellId = e.spellId;
    rows.set(e.slug, row);
  }
  return [...rows.values()];
}

/** Empty prepared slots at a level. */
export function emptySlotCount(summary, entry, level) {
  const max = summary.slotsMax[level - 1] ?? 0;
  return Math.max(0, max - entry.prepared.filter((p) => p.slotLevel === level).length);
}

/** The tag labels a system shows for a spell: only tags of the Source it draws on. */
export function visibleTagLabels(entry, spell, tagInfo) {
  return (spell.data?.tags ?? []).filter((k) => !tagInfo.has(k) || tagInfo.get(k).source === entry.source).map((k) => tagInfo.get(k)?.label ?? k);
}

/** Pad a new level row onto every progression array (copying the last row), as the original's addProgressionRow. */
export function addProgressionRow(progression, count) {
  for (const key of ['slots', 'known', 'uses', 'refresh']) {
    progression[key] ??= [];
    while (progression[key].length < count) progression[key].push([]);
    progression[key].push([...(progression[key][count - 1] ?? [])]);
  }
  for (const key of ['pool', 'maxLevel']) {
    progression[key] ??= [];
    while (progression[key].length < count) progression[key].push(0);
    progression[key].push(progression[key][count - 1] ?? 0);
  }
}

/** Trim progression arrays to `count` rows. */
export function trimProgression(progression, count) {
  for (const key of ['slots', 'known', 'uses', 'refresh', 'pool', 'maxLevel']) if (progression[key]) progression[key].length = Math.min(progression[key].length, count);
}

/**
 * A tiny arithmetic evaluator for pool costs ("@level * 2", "floor(@level / 2) + 1"): numbers,
 * + - * / ( ), floor / ceil / round / min / max. NaN for anything else.
 */
export function evaluateArithmetic(text) {
  const src = String(text);
  let i = 0;
  const peek = () => { while (src[i] === ' ') i++; return src[i]; };
  const fail = () => { throw new Error('bad formula'); };
  const FNS = { floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max, abs: Math.abs };
  function primary() {
    const c = peek();
    if (c === '(') { i++; const v = expr(); if (peek() !== ')') fail(); i++; return v; }
    if (c === '-') { i++; return -primary(); }
    const m = /^(\d+(\.\d+)?)/.exec(src.slice(i));
    if (m) { i += m[0].length; return Number(m[0]); }
    const f = /^([a-z]+)\s*\(/.exec(src.slice(i));
    if (f && FNS[f[1]]) {
      i += f[0].length;
      const args = [expr()];
      while (peek() === ',') { i++; args.push(expr()); }
      if (peek() !== ')') fail();
      i++;
      return FNS[f[1]](...args);
    }
    return fail();
  }
  function term() { let v = primary(); for (;;) { const c = peek(); if (c === '*') { i++; v *= primary(); } else if (c === '/') { i++; v /= primary(); } else return v; } }
  function expr() { let v = term(); for (;;) { const c = peek(); if (c === '+') { i++; v += term(); } else if (c === '-') { i++; v -= term(); } else return v; } }
  try { const v = expr(); return peek() === undefined ? v : NaN; } catch { return NaN; }
}
