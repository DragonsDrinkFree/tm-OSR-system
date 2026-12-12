// Surprise (Home Brew ▸ Combat; plan 010, roadmap G1). Round 1 opens with a Surprise phase: each
// side (or, by Individual, each combatant) that isn't Aware rolls its chance (2-in-6 in B/X, OSE and
// Dolmenwood; +1 when ambushed). Those surprised sit out round 1, unless every side is surprised (no
// advantage). The GM can mark a combatant Unaware (stored as asleep): surprised whatever its side rolled. Who rolled
// what is kept by combat in the store's `combatSurprise` area:
// `{ [combatId]: { marks: { [rollKey]: { state, roll? } }, asleep: [combatantId] } }`.

export const SURPRISE_BY = { side: 'Each side rolls once', individual: 'Each combatant rolls', none: 'None: no Surprise phase' };
export const SURPRISE_DICE = [4, 6, 8, 10, 12, 20];
export const SURPRISE_DEFAULT = { chance: 2, die: 6 };

/** The surprise chance as stored, cleaned: `{ chance, die }`, chance 1 to die − 1. */
export function surpriseOf(v) {
  const die = SURPRISE_DICE.includes(Number(v?.die)) ? Number(v.die) : SURPRISE_DEFAULT.die;
  const n = Math.trunc(Number(v?.chance));
  const chance = Number.isFinite(n) && n >= 1 ? Math.min(n, die - 1) : Math.min(SURPRISE_DEFAULT.chance, die - 1);
  return { chance, die };
}
export const surpriseByOf = (v) => (v in SURPRISE_BY ? v : 'side');

/** A combatant's side: its token's disposition, or itself when it has none (added without a token). */
export const sideKey = (c) => (c?.side ? `side:${c.side}` : `c:${c?.id}`);
/** What a roll for a combatant is kept under: its side, or (Individual) itself. */
export const rollKey = (c, by) => (by === 'individual' ? `c:${c?.id}` : sideKey(c));

/** Surprised on a roll of `chance` or less; `ambush` adds 1 to the chance. */
export const isSurprised = (face, chance, ambush = false) => Number(face) <= chance + (ambush ? 1 : 0);

/** The record kept for a combat, cleaned. */
export function surpriseRecord(v) {
  const marks = v?.marks && typeof v.marks === 'object' ? v.marks : {};
  return { marks, asleep: Array.isArray(v?.asleep) ? v.asleep.filter((x) => typeof x === 'string') : [] };
}

/** The combatants that may still act, grouped by side. */
function sidesOf(combatants) {
  const sides = new Map();
  for (const c of combatants ?? []) {
    if (c?.defeated) continue;
    const k = sideKey(c);
    sides.set(k, [...(sides.get(k) ?? []), c]);
  }
  return sides;
}

/** Whether every side there is surprised (two sides at least): then nobody gets a free round. */
export function everySideSurprised(combatants, rec, by) {
  const { marks, asleep } = surpriseRecord(rec);
  const sleeping = new Set(asleep);
  const sides = sidesOf(combatants);
  if (sides.size < 2) return false;
  return [...sides.values()].every((m) => m.every((c) => sleeping.has(c.id) || marks[rollKey(c, by)]?.state === 'surprised'));
}

/**
 * The ids of the combatants that sit out round 1: those whose roll (their side's, or by Individual
 * their own) came up surprised, and the Unaware. When every side is surprised, only the Unaware.
 */
export function surprisedIds(combatants, rec, by) {
  const { marks, asleep } = surpriseRecord(rec);
  const sleeping = new Set(asleep);
  const live = (combatants ?? []).filter((c) => c && !c.defeated);
  const both = everySideSurprised(combatants, rec, by);
  return live.filter((c) => sleeping.has(c.id) || (!both && marks[rollKey(c, by)]?.state === 'surprised')).map((c) => c.id);
}

/** Encounter distance: 2d6 (1d4 when every side is surprised) × 10′ indoors or × 30′ outdoors. */
export function distanceRoll(where, both) {
  const unit = where === 'outdoors' ? 30 : 10;
  return { dice: both ? '1d4' : '2d6', unit, formula: `${both ? '1d4' : '2d6'} * ${unit}` };
}

export const SURPRISED = 'Surprised';

/**
 * The record as it stands in the combat now. In round 1, a roll (or Aware, or Unaware) counts only
 * while someone it covers is done for the Surprise step: stepping back before it undoes that (and
 * core takes the skips away), so the side may roll again. `also`: ids to count as done (the
 * presser, whose button core marks done after the action runs). Other rounds: as kept.
 */
export function liveRecord(data, rec, by, also = []) {
  const r = surpriseRecord(rec);
  if (Number(data?.round) !== 1) return r;
  const extra = new Set(also);
  const done = (c) => extra.has(c.id) || (data?.used?.[c.id]?.done ?? []).includes('surprise');
  const cs = data?.combatants ?? [];
  const marks = Object.fromEntries(Object.entries(r.marks).filter(([k]) => cs.some((c) => rollKey(c, by) === k && done(c))));
  return { marks, asleep: r.asleep.filter((id) => cs.some((c) => c.id === id && done(c))) };
}

/** The combatants core has sitting out round 1 as Surprised (F91 `data.skips`). */
export function surpriseSkipped(data) {
  return (data?.skips ?? []).filter((s) => s?.reason === SURPRISED && s.round <= 1 && s.until >= 1).flatMap((s) => s.combatantIds ?? []);
}

/** What to skip and unskip so that core's Surprised skips match who's surprised now. */
export function skipChanges(data, rec, by) {
  const want = new Set(surprisedIds(data?.combatants, rec, by));
  const had = new Set(surpriseSkipped(data));
  return { skip: [...want].filter((id) => !had.has(id)), unskip: [...had].filter((id) => !want.has(id)) };
}
