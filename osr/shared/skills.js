// Skill systems (the `osr.skills` document): a set of skills that all roll the same way (d% thief
// skills, Dolmenwood's d6 targets, 2d6 + skill + attribute, d20 + rank, roll under a score). The
// skills are the document's own list, not documents. The character's copy keeps their ranks, the
// points they have to spend, and which class levels have given points already.
//
// Pure functions over plain data, for the rules (prepare, rolls, level-ups) and the sheets alike.
// Code branches on the system's dials, never its name, so any system the GM sets up works the same way.
import { ABILITY_ABBR, slugify } from './config.js';

/** How the roll is compared: at least the target, or at most. */
export const SKILL_COMPARE = { gte: 'Roll ≥ target', lte: 'Roll ≤ target' };
/** Where a skill's value goes: added to the roll, or moving the target (lower for ≥, higher for ≤). */
export const SKILL_APPLY = { roll: 'Added to the roll', target: 'Moves the target' };
/** What the roll is against, when the skill is added to the roll. */
export const SKILL_TARGET = { dc: 'A difficulty the GM sets', fixed: 'A fixed number' };
/** How attributes come in: not at all, their modifier (beside the skill), or their score as the target (roll under). */
export const SKILL_ATTRIBUTES = { none: 'Not used', modifier: 'Its modifier', score: 'Its score is the target' };
/** How skills improve: by themselves from the level table, or by points the character spends on ranks. */
export const SKILL_ADVANCEMENT = { auto: 'Automatic (values by level)', points: 'Skill points (ranks)' };
/** What happens to points not spent: kept for later, or spent at the level-up that gave them. */
export const SKILL_BANKING = { bank: 'Kept for later', spend: 'Spent at the level-up' };

const num = (v, d) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));
const int = (v, d, lo = -1000, hi = 1000) => Math.max(lo, Math.min(hi, Math.trunc(num(v, d))));
const pick = (v, set, d) => (v in set ? v : d);
const abilityKey = (v) => (v in ABILITY_ABBR ? v : '');

/** How long a skill's description (its roll card's text, Markdown) may be. */
export const SKILL_DESCRIPTION_MAX = 6000;

/** One skill, cleaned. `base`: null for the system's own starting value. */
export function skillOf(raw = {}, i = 0) {
  const name = String(raw.name ?? '').trim().slice(0, 80) || `Skill ${i + 1}`;
  return {
    key: slugify(raw.key || name) || `skill-${i + 1}`,
    name,
    attribute: abilityKey(raw.attribute),
    locked: !!raw.locked,
    base: raw.base === '' || raw.base == null || !Number.isFinite(Number(raw.base)) ? null : Math.trunc(Number(raw.base)),
    description: String(raw.description ?? '').slice(0, SKILL_DESCRIPTION_MAX),
  };
}

/** A placeholder key, from a new skill's "Skill 3" (renamed before its key could follow). */
const PLACEHOLDER_KEY = /^skill-\d+(-\d+)?$/;

/**
 * A system's skills, cleaned, keys made unique. `key` is the skill within its system (ranks, a
 * class's values by level); `ref` is the skill across systems: the same ref in two systems is the
 * same skill (shown once), and effects name it (`data.bonuses.skill.<ref>`). They're the same,
 * unless the key is a leftover placeholder (`skill-1`), when the ref is the name's (`listen`): so
 * every system's first skill isn't one skill.
 */
export function skillsOf(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((r, i) => {
    const s = skillOf(r, i);
    let key = s.key;
    for (let n = 2; seen.has(key); n++) key = `${s.key}-${n}`;
    seen.add(key);
    return { ...s, key, ref: PLACEHOLDER_KEY.test(key) ? slugify(s.name) || key : key };
  });
}

/** A system's dials and lists, cleaned (from an `osr.skills` document's data). */
export function skillSystemOf(data = {}) {
  const attributes = pick(data.attributes, SKILL_ATTRIBUTES, 'none');
  const applyTo = pick(data.applyTo, SKILL_APPLY, 'roll');
  return {
    identifier: String(data.identifier ?? ''),
    dice: String(data.dice ?? '').trim() || '1d20',
    compare: pick(data.compare, SKILL_COMPARE, 'gte'),
    applyTo,
    // Moving the target only makes sense from a number: the score, or a fixed one.
    target: applyTo === 'target' ? 'fixed' : pick(data.target, SKILL_TARGET, 'dc'),
    targetValue: int(data.targetValue, 0),
    attributes,
    firstRank: int(data.firstRank, 1),
    perRank: int(data.perRank, 1),
    untrainedPenalty: int(data.untrainedPenalty, 0),
    compressUntrained: !!data.compressUntrained,
    // How it advances is the class's (its Skill systems line): `withTable` puts it in.
    advancement: 'points',
    banking: pick(data.banking, SKILL_BANKING, 'bank'),
    maxRank: int(data.maxRank, 0, 0, 100),
    caps: (Array.isArray(data.caps) ? data.caps : []).map((r) => ({ level: int(r?.level, 1, 1, 99), max: int(r?.max, 0, 0, 100) })),
    skills: skillsOf(data.skills),
    // Values by level are a class's (its Grants tab, per system): `withTable` puts them in.
    table: [],
  };
}

/**
 * A class's values by level for a system (`{ "1": { climb: 87 }, "3": { climb: 89 } }`), as
 * sorted rows `[{ level, values }]`. Blank cells are left out.
 */
export function tableRows(table) {
  const src = table && typeof table === 'object' && !Array.isArray(table) ? table : {};
  return Object.entries(src).map(([level, values]) => ({
    level: int(level, 1, 1, 99),
    values: Object.fromEntries(Object.entries(values && typeof values === 'object' ? values : {}).filter(([, v]) => v !== '' && v != null && Number.isFinite(Number(v))).map(([k, v]) => [k, Math.trunc(Number(v))])),
  })).filter((r) => Object.keys(r.values).length).sort((a, b) => a.level - b.level);
}

/** A system as a class advances it: that class's values by level, and its advancement (Automatic, or skill points). */
export const withTable = (sys, rows, advancement = sys.advancement) => ({ ...sys, table: Array.isArray(rows) ? rows : [], advancement: advancement in SKILL_ADVANCEMENT ? advancement : 'points' });

/** The character's side of a system: points to spend, ranks, and the class levels that gave points. */
export function skillStateOf(data = {}) {
  const ranks = {};
  for (const [k, v] of Object.entries(data.ranks ?? {})) { const n = int(v, 0, 0, 100); if (n) ranks[k] = n; }
  const awarded = {};
  for (const [k, v] of Object.entries(data.awarded ?? {})) { const n = int(v, 0, 0, 99); if (n) awarded[k] = n; }
  return { points: int(data.points, 0, 0, 10000), ranks, awarded };
}

/** How classes find a system: its identifier, else its name. */
export const systemSlug = (doc) => slugify(doc?.data?.identifier || doc?.name);

/** A skill's value from the system's level table: the last row at or below `level` that sets it (null: none does). */
export function tableValue(sys, key, level) {
  let v = null;
  for (const r of sys.table) { if (r.level > level) break; if (key in r.values) v = r.values[key]; }
  return v;
}

/** The most ranks a skill may have at `level` (Infinity: no limit). */
export function rankCap(sys, level) {
  let cap = sys.maxRank > 0 ? sys.maxRank : Infinity;
  let row = null;
  for (const r of [...sys.caps].sort((a, b) => a.level - b.level)) if (r.level <= level) row = r;
  if (row) cap = Math.min(cap, row.max);
  return cap;
}

/** What `rank` ranks are worth: the first `firstRank`, each after it `perRank` more. */
export const rankWorth = (sys, rank) => (rank > 0 ? sys.firstRank + (rank - 1) * sys.perRank : 0);

/** The skill that stands for every untrained one, when they're folded together. */
export const UNTRAINED = { key: '', ref: '', name: 'Untrained skill', attribute: '', locked: false, base: null, description: '' };

/**
 * A skill's check, worked out: what's rolled, what it's against, and how it reads on the sheet.
 * `abilities`: the character's (`{ str: { effective, mod } … }`); `attribute`: one chosen for this
 * roll (only when the skill's isn't locked); `dc`: the GM's difficulty; `modifier`: a situational
 * one (onto the roll when the skill adds to it, else moving the target in the roller's favour).
 */
export function skillCheck(sys, skill, { rank: ranks = 0, level = 1, abilities = {}, attribute, dc, modifier = 0, boost = null } = {}) {
  // Automatic: the level table sets the value, ranks don't count. Skill points: ranks, no table.
  const auto = sys.advancement === 'auto';
  const rank = auto ? 0 : ranks;
  const tv = auto && skill.key ? tableValue(sys, skill.key, level) : null;
  const trained = rank > 0 || tv !== null;
  const attr = sys.attributes === 'none' ? '' : (!skill.locked && abilityKey(attribute)) || skill.attribute || '';
  const a = attr ? abilities[attr] ?? {} : {};
  const mod = sys.attributes === 'modifier' && attr ? Number(a.mod) || 0 : 0;
  const score = sys.attributes === 'score' && attr ? Number(a.effective ?? a.value) || 0 : null;
  const penalty = trained ? 0 : sys.untrainedPenalty;
  const worth = rankWorth(sys, rank);
  const extra = Math.trunc(Number(modifier) || 0);
  const parts = [];
  if (tv !== null) parts.push({ label: 'Level table', value: tv, base: true });
  else if (skill.base !== null) parts.push({ label: 'Base', value: skill.base, base: true });
  if (worth) parts.push({ label: `Rank ${rank}`, value: worth });
  if (mod) parts.push({ label: ABILITY_ABBR[attr], value: mod });
  if (penalty) parts.push({ label: 'Untrained', value: penalty });
  // Effects on the skill (an ancestry's, say: `skillBoostsOf`). A floor sets the value to at least
  // its own, if that's better (the best floor counts); bonuses then add, in the roller's favour.
  const bonuses = (boost?.bonus ?? []).filter((b) => b.value);
  const floors = boost?.floor ?? [];
  const plus = bonuses.reduce((n, b) => n + b.value, 0);
  const after = [...bonuses.map((b) => ({ label: b.label, value: b.value })), ...(extra ? [{ label: 'Modifier', value: extra }] : [])];
  const out = { key: skill.key, ref: skill.ref ?? skill.key, name: skill.name, rank, trained, attribute: attr, dice: sys.dice, compare: sys.compare, boosted: !!(bonuses.length || floors.length) };
  const floorPart = (f) => ({ label: `${f.label} (at least)`, value: f.value, base: true });
  if (sys.applyTo === 'roll') {
    let natural = (tv ?? skill.base ?? 0) + worth + mod + penalty;
    let own = parts;
    const best = floors.reduce((m, f) => (m === null || f.value > m.value ? f : m), null);
    if (best && best.value > natural) { natural = best.value; own = [floorPart(best)]; }
    const bonus = natural + plus + extra;
    const dcN = dc === '' || dc == null || !Number.isFinite(Number(dc)) ? null : Math.trunc(Number(dc));
    out.parts = [...own, ...after];
    out.bonus = bonus;
    out.formula = bonus ? `${sys.dice} ${bonus < 0 ? '-' : '+'} ${Math.abs(bonus)}` : sys.dice;
    out.target = score !== null ? score : sys.target === 'fixed' ? sys.targetValue : dcN;
  } else {
    const start = score !== null ? score + (tv ?? skill.base ?? 0) : tv ?? skill.base ?? sys.targetValue;
    const dir = sys.compare === 'gte' ? -1 : 1;
    let natural = start + dir * (worth + mod + penalty);
    // Shown as what each does to the target: a rank takes one off a d6's 6, adds to a % chance.
    let own = [
      ...(score !== null ? [{ label: `${ABILITY_ABBR[attr]} score`, value: score, base: true }] : []),
      ...(tv === null && skill.base === null && score === null ? [{ label: 'Untrained target', value: sys.targetValue, base: true }] : []),
      ...parts.map((p) => (p.base ? p : { ...p, value: p.value * dir })),
    ];
    // A floor is a target: better is lower when rolling over it, higher when rolling under.
    const better = (x, y) => (dir < 0 ? x < y : x > y);
    const best = floors.reduce((m, f) => (m === null || better(f.value, m.value) ? f : m), null);
    if (best && better(best.value, natural)) { natural = best.value; own = [floorPart(best)]; }
    out.bonus = 0;
    out.formula = sys.dice;
    out.target = natural + dir * (plus + extra);
    out.parts = [...own, ...after.map((p) => ({ ...p, value: p.value * dir }))];
  }
  // Rolling under a score that isn't chosen yet: say so, rather than a target of nothing.
  out.needsAttribute = sys.attributes === 'score' && !attr;
  out.display = out.needsAttribute ? (sys.compare === 'gte' ? 'vs attribute' : '≤ attribute') : checkLabel(sys, out);
  return out;
}

/** "+3", "+3 vs 8", "4+", "45%", "≤ 12". */
export function checkLabel(sys, c) {
  if (sys.applyTo === 'roll') {
    const b = `${c.bonus < 0 ? '−' : '+'}${Math.abs(c.bonus)}`;
    return c.target === null || c.target === undefined || (sys.target === 'dc' && sys.attributes !== 'score') ? b : `${b} ${sys.compare === 'gte' ? 'vs' : '≤'} ${c.target}`;
  }
  if (sys.compare === 'gte') return `${c.target}+`;
  return /^1?d100$|^1?d%$/i.test(sys.dice) ? `${c.target}%` : `≤ ${c.target}`;
}

/** Whether a roll's total makes it. */
export const checkPasses = (compare, total, target) => (compare === 'lte' ? total <= target : total >= target);

/** How a system rolls, in words ("2d6 + skill + attribute modifier vs difficulty"). */
export function systemSummary(sys) {
  const attr = sys.attributes === 'modifier' ? ' + attribute' : '';
  if (sys.applyTo === 'roll') {
    const vs = sys.attributes === 'score' ? 'the attribute' : sys.target === 'fixed' ? String(sys.targetValue) : 'a difficulty';
    return `${sys.dice} + skill${attr} ${sys.compare === 'gte' ? '≥' : '≤'} ${vs}`;
  }
  const from = sys.attributes === 'score' ? 'the attribute + skill' : 'the skill’s target';
  return `${sys.dice} ${sys.compare === 'gte' ? '≥' : '≤'} ${from}${attr}`;
}

/**
 * The skill points a class's line (`{ system, first, perLevel }`) gives at a class level: `first`
 * at level 1, `perLevel` after. Formulas may use @classlevel, @level, @int and the rest (`vars`).
 * `resolve` and `evaluate` are the shared formula helpers (kept out of this module's imports).
 */
export function pointsAt(line, level, vars, { resolve, evaluate }) {
  const text = String((level <= 1 ? line?.first : line?.perLevel) ?? '').trim();
  if (!text) return 0;
  const n = evaluate(resolve(text, { ...vars, classlevel: level, level }));
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

/** A class's skill point lines, cleaned. */
export const skillPointLines = (list) => (Array.isArray(list) ? list : []).map((r) => ({
  system: String(r?.system ?? '').trim().slice(0, 80), first: String(r?.first ?? '').trim().slice(0, 80), perLevel: String(r?.perLevel ?? '').trim().slice(0, 80),
  table: tableRows(r?.table),
  advancement: pick(r?.advancement, SKILL_ADVANCEMENT, 'points'),
})).filter((r) => r.system || r.first || r.perLevel || r.table.length);

/**
 * What effects do to skills, by skill key. A floor sets the skill to at least that value (a target
 * for d6 or % skills, a bonus for those added to the roll), the better of it and the skill's own;
 * a bonus adds (always stacks: an elf's +1 to Listen). `data.bonuses.skill.<key>` in the effect
 * editor's Add mode is a bonus, At least or Set to a floor; `data.bonuses.skillFloor.<key>` is a
 * floor in any of those. Multiply and At most mean nothing for a skill. A key reaches that skill
 * in every system the character has. `{ listen: { bonus, floor } }`.
 */
export function skillBoostsOf(effects) {
  const out = {};
  for (const e of effects ?? []) {
    for (const c of e.changes ?? []) {
      const mode = c.mode || 'add';
      if (!['add', 'upgrade', 'override'].includes(mode)) continue;
      const m = /^(?:data\.)?bonuses\.(skill|skillFloor)\.([a-z0-9-]+)$/.exec(String(c.key ?? '').trim());
      const value = Number(c.value);
      if (!m || !Number.isFinite(value)) continue;
      const b = (out[m[2]] ??= { bonus: [], floor: [] });
      (m[1] === 'skill' && mode === 'add' ? b.bonus : b.floor).push({ label: e.name || 'Effect', value: Math.trunc(value) });
    }
  }
  return out;
}

/** Which of two checks of the same skill is better for the roller; null when they can't be compared (rolled differently). */
function betterCheck(a, b) {
  if (a.trained !== b.trained) return a.trained ? a : b;
  if (a.sys.applyTo !== b.sys.applyTo || a.sys.compare !== b.sys.compare || a.sys.dice !== b.sys.dice) return null;
  if (a.sys.applyTo === 'roll') return b.check.bonus > a.check.bonus ? b : a;
  const lower = a.sys.compare === 'gte';
  return (lower ? b.check.target < a.check.target : b.check.target > a.check.target) ? b : a;
}

/**
 * A skill in more than one of a character's systems (Listen in everyone's list and the Bard's)
 * shows once: in the system where it's better (trained before untrained; then the better value,
 * when they roll alike; else the first). The others mark theirs `elsewhere` (that system's name)
 * and leave it out of their rows and Untrained row; it stays in `all`, to buy ranks in.
 */
export function dedupeSkills(views) {
  const byKey = new Map();
  for (const v of views) for (const r of v.all) {
    const at = { v, check: r, trained: r.trained, sys: v };
    const ref = r.ref ?? r.key;
    const had = byKey.get(ref);
    if (!had) { byKey.set(ref, at); continue; }
    byKey.set(ref, betterCheck(had, at) ?? had);
  }
  return views.map((v) => {
    const all = v.all.map((r) => { const best = byKey.get(r.ref ?? r.key); return best && best.v !== v ? { ...r, elsewhere: best.v.name } : r; });
    const here = all.filter((r) => !r.elsewhere);
    const fold = !!v.untrained;
    const left = here.filter((r) => !r.trained && !r.boosted);
    return {
      ...v, all,
      rows: fold ? here.filter((r) => r.trained || r.boosted) : here,
      untrained: fold && left.length ? { ...v.untrained, untrainedSkills: left.map((r) => ({ key: r.key, name: r.name })) } : null,
    };
  });
}

/**
 * A system on a character, for the sheet: each skill's check (folded into one Untrained row when
 * the system says so), the points left, and the cap. `level`: the system's level (its class's);
 * `table`: that class's values by level for it (`tableRows`). Bought with points, the table holds
 * recommended ranks instead: a skill below its class's has `recommended` ("rank 2").
 */
export function systemView(doc, { level = 1, abilities = {}, table = [], advancement = 'points', boosts = {} } = {}) {
  const sys = withTable(skillSystemOf(doc.data), table, advancement);
  const st = skillStateOf(doc.data);
  const points = sys.advancement === 'points';
  const cap = points ? rankCap(sys, level) : 0;
  const rows = sys.skills.map((s) => {
    const rank = st.ranks[s.key] ?? 0;
    const c = skillCheck(sys, s, { rank, level, abilities, boost: boosts[s.ref ?? s.key] });
    const rec = points ? tableValue(sys, s.key, level) : null;
    return { ...c, description: s.description, locked: s.locked, defaultAttribute: s.attribute, canRaise: points && st.points > 0 && rank < cap, canLower: points && rank > 0,
      recommended: rec !== null && rank < rec ? `rank ${rec}` : null };
  });
  const fold = sys.compressUntrained;
  // Folded: untrained skills with nothing on them share one row (one an effect boosts keeps its own).
  const plain = (r) => !r.trained && !r.boosted;
  const untrained = fold && rows.some(plain)
    ? { ...skillCheck(sys, UNTRAINED, { rank: 0, level, abilities }), locked: false, defaultAttribute: '', untrainedSkills: rows.filter(plain).map((r) => ({ key: r.key, name: r.name })) }
    : null;
  return {
    id: doc.id, name: doc.name, img: doc.data?.img ?? '', level, cap: points && Number.isFinite(cap) ? cap : null, points: points ? st.points : 0, banking: sys.banking,
    advancement: sys.advancement,
    summary: systemSummary(sys), attributes: sys.attributes, applyTo: sys.applyTo, target: sys.target, compare: sys.compare, dice: sys.dice,
    rows: fold ? rows.filter((r) => !plain(r)) : rows, all: rows, untrained, grantedBy: doc.data?.grantedBy ?? '',
    usesRanks: points,
  };
}

/** The data keys that define a system (copied from a class's template to the character's copy); the rest are the character's. */
export const SKILL_DEFINITION_KEYS = ['img', 'description', 'identifier', 'dice', 'compare', 'applyTo', 'target', 'targetValue', 'attributes', 'firstRank', 'perRank',
  'untrainedPenalty', 'compressUntrained', 'banking', 'maxRank', 'caps', 'skills', 'effectsOn'];
