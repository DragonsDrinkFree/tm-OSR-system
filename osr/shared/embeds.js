// The Foundry original's enrichers as Tavern Moot embeds (ADR 0111): the pure parts the rules script uses
// (formula variables, save names, attack bonuses, result bands), kept here so they can be tested.
import { ABILITIES, SAVES, SAVE_PRESETS } from './config.js';
import { evaluateArithmetic } from './magic.js';

/** The `@attack[mode]` modes: flat / bonus / melee / ranged. */
export const ATTACK_MODES = { flat: 'Flat', bonus: 'Attack Bonus', melee: 'Melee', ranged: 'Ranged' };

/**
 * The formula variables an embed's formula may use, for an actor (a character or creature) and the
 * item the text is on (a spell, an ability), as the original resolves them:
 * - `@charlevel`: the actor's level;
 * - `@level`: the item's own level if it has one (a spell), else `@charlevel`;
 * - `@casterlevel`: the casting level of the actor's casting system for the item's source (a
 *   spell's), else its best casting level, else `@charlevel`;
 * - `@str` … `@cha`: the actor's ability modifiers (0 for a creature).
 */
export function formulaVars(actor, item = null) {
  const charlevel = Number(actor?.derived?.level ?? actor?.data?.level) || 0;
  const itemLevel = Number(item?.data?.level);
  const castings = Object.values(actor?.derived?.casting ?? {});
  const sources = item?.data?.sources ?? [];
  const matching = castings.filter((c) => sources.includes(c.source));
  const best = (list) => list.reduce((m, c) => Math.max(m, Number(c.castingLevel) || 0), 0);
  const casterlevel = best(matching) || best(castings) || charlevel;
  const vars = { charlevel, level: Number.isFinite(itemLevel) && itemLevel > 0 ? itemLevel : charlevel, casterlevel };
  for (const k of Object.keys(ABILITIES)) vars[k] = Number(actor?.derived?.abilities?.[k]?.mod) || 0;
  return vars;
}

const VAR = /@(casterlevel|charlevel|classlevel|level|str|int|wis|dex|con|cha)\b/gi;

/** A formula with its `@level`-style variables replaced by numbers (others are left for the roller). */
export function resolveVars(formula, vars) {
  return String(formula ?? '').replace(VAR, (whole, name) => {
    const v = vars[name.toLowerCase()];
    return v === undefined ? whole : v < 0 ? `(${v})` : String(v);
  });
}

/**
 * An ability's uses limit, as written: `uses.maxFormula` (a number or a formula, `@charlevel`,
 * `floor(@classlevel / 2) + 1`…), else the older `uses.max` number (0 there: unlimited). '' when the
 * uses aren't limited.
 */
export function usesMaxText(uses) {
  const text = String(uses?.maxFormula ?? '').trim();
  if (text) return text;
  const n = Math.trunc(Number(uses?.max) || 0);
  return n > 0 ? String(n) : '';
}

/**
 * An ability's most uses with `vars` (formulaVars, plus `classlevel`): a whole number ≥ 0, or null
 * when its uses aren't limited. A formula that can't be worked out gives 0.
 */
export function usesMaxOf(uses, vars) {
  const text = usesMaxText(uses);
  if (!text) return null;
  const n = evaluateArithmetic(resolveVars(text, vars));
  return Number.isFinite(n) ? Math.max(0, Math.min(1000, Math.trunc(n))) : 0;
}

/** Whether a uses formula can be worked out (with every variable 1). */
export const usesFormulaOk = (text) => !String(text ?? '').trim()
  || Number.isFinite(evaluateArithmetic(resolveVars(text, { charlevel: 1, level: 1, classlevel: 1, casterlevel: 1, ...Object.fromEntries(Object.keys(ABILITIES).map((k) => [k, 1])) })));

/**
 * A card's `source` (ADR 0168), for a card whose text is a spell's, ability's or skill's: the document
 * it came from (so core's `@effect` finds its effects there) and the levels fixed as it's posted, which
 * every embed's formula on the card reads first (`@damage[1d6 + @level]`, `@status[held](rounds:
 * @casterlevel)`), core's, ours or a module's.
 */
export function cardSource(documentId, vars) {
  const values = {};
  for (const k of ['level', 'casterlevel', 'charlevel']) if (Number.isFinite(Number(vars?.[k]))) values[k] = Number(vars[k]);
  return { ...(documentId ? { documentId } : {}), values };
}

/**
 * A save's key from what was written, under any naming: the key (`breath`), an OSR, B/X or
 * Dolmenwood name, short or long (`Blast`, `Wands`, `Paralysis or Turn to Stone`, `Death Ray or
 * Poison`), or the campaign's own names (`labels`, from Home Brew). So `@save[blast]` and
 * `@save[breath]` are the same save whichever naming the campaign uses.
 */
export function saveKey(written, labels = null) {
  const s = String(written ?? '').trim().toLowerCase().replace(/^(save\s+)?(vs\.?|versus)\s+/, '').replace(/\s+save$/, '');
  if (!s) return null;
  if (s in SAVES) return s;
  for (const [key, label] of Object.entries(labels ?? {})) if (String(label).trim().toLowerCase() === s) return key;
  for (const p of Object.values(SAVE_PRESETS)) {
    for (const key of Object.keys(SAVES)) if (p.labels[key].toLowerCase() === s || p.names[key].toLowerCase() === s) return key;
  }
  // Words, in this order (so "Magic Wands" is Wands, not magic: Spell).
  const words = [
    ['ray', ['wand', 'ray']],
    ['death', ['death', 'doom', 'poison']],
    ['hold', ['hold', 'para', 'petri', 'stone']],
    ['breath', ['breath', 'blast', 'dragon']],
    ['spell', ['spell', 'magic', 'staff', 'staves', 'rod']],
  ];
  for (const [key, ws] of words) if (ws.some((w) => s.startsWith(w) || s.includes(` ${w}`))) return key;
  return null;
}

/**
 * A creature's saves, `{ death: 12, … }`: the Creatures table's row for its Hit Dice (`tableRow`, from
 * `creatureSaveRow`), with its own `{ label, target }` rows over those.
 */
export function creatureSaves(rows, tableRow = null) {
  // From the Creatures table's row for its HD (when given), then its own saves over those.
  const out = Object.fromEntries(Object.keys(SAVES).map((k) => [k, tableRow ? Number(tableRow[k]) || null : null]));
  for (const r of rows ?? []) {
    const key = saveKey(r.label);
    const n = Number(r.target);
    if (key && Number.isFinite(n) && n > 0) out[key] = n;
  }
  return out;
}

/** The attack bonus `@attack[mode]` adds, and what it's made of (for the card). */
export function attackBonus(actor, mode) {
  if (mode === 'flat') return { total: 0, parts: [] };
  if (actor?.type === 'osr.creature') {
    const best = (actor.data.attacks ?? []).reduce((m, a) => Math.max(m, Number(a.attackBonus) || 0), 0);
    return { total: best, parts: best ? [['Attack', best]] : [] };
  }
  const parts = [['Attack', Number(actor?.derived?.attack?.value) || 0]];
  if (mode === 'melee') parts.push(['STR', Number(actor?.derived?.abilities?.str?.mod) || 0]);
  if (mode === 'ranged') parts.push(['DEX', Number(actor?.derived?.abilities?.dex?.mod) || 0]);
  const shown = parts.filter(([, v]) => v);
  return { total: parts.reduce((n, [, v]) => n + v, 0), parts: shown };
}

/** A target's Armor Class, if it has one. */
export function armorClassOf(doc) {
  if (!doc) return null;
  const v = doc.derived?.ac?.value ?? doc.data?.ac;
  return Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null;
}

/** A target's save number for a key, if it has one. */
export function saveNumberOf(doc, key) {
  if (!doc) return null;
  const v = doc.derived?.saves?.[key] ?? (doc.type === 'osr.creature' ? creatureSaves(doc.data?.saves)[key] : null);
  return Number.isFinite(Number(v)) && v !== null ? Number(v) : null;
}

/** B/X reaction roll (2d6 + CHA): the band a total falls in. */
export function reactionBand(total) {
  if (total <= 2) return { label: 'Hostile, attacks', tone: 'danger' };
  if (total <= 5) return { label: 'Unfriendly, may attack', tone: 'warning' };
  if (total <= 8) return { label: 'Neutral, uncertain', tone: 'info' };
  if (total <= 11) return { label: 'Indifferent, uninterested', tone: 'info' };
  return { label: 'Friendly, helpful', tone: 'success' };
}

/** B/X morale (2d6 against the score): above it, the creature flees or surrenders. 2 never breaks, 12 always does. */
export function moraleResult(total, score) {
  if (score >= 12) return { breaks: false, label: 'Fights to the death', tone: 'success' };
  if (score <= 2) return { breaks: true, label: 'Breaks', tone: 'danger' };
  return total > score ? { breaks: true, label: 'Breaks: flees or surrenders', tone: 'danger' } : { breaks: false, label: 'Stands firm', tone: 'success' };
}
