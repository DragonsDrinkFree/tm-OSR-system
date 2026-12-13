// Retainer loyalty (plan 011, roadmap G2). A character or creature made a member's retainer on the
// party sheet gets the system's `retainer` add-on (TM ADR 0162): a button in its sheet's view bar,
// for the GM only, opening its Loyalty, a Loyalty check and the GM's notes. They're the add-on's
// data (`flags.osr.addons.retainer`: `{ loyalty, notes, employerId }`), which core never sends to
// players. When Home Brew lets players see loyalty, the rules copy the bare score to
// `flags.osr.loyalty`, which the party sheet and the retainer's own sheet show them.

export const RETAINER_ADDON = 'retainer';

/** How a new retainer's Loyalty is set from their employer's Charisma. */
export const LOYALTY_STARTS = {
  bx: "B/X: by the employer's CHA (3: 4, 4–5: 5, 6–8: 6, 9–12: 7, 13–15: 8, 16–17: 9, 18: 10)",
  dolmenwood: "Dolmenwood: 7 + the employer's CHA modifier",
};
export const RETAINER_DEFAULTS = { start: 'bx', visible: false, leaves: false };

/** Home Brew ▸ Characters ▸ Retainers, cleaned. */
export function retainersOf(v) {
  const s = v && typeof v === 'object' ? v : {};
  return { start: s.start in LOYALTY_STARTS ? s.start : RETAINER_DEFAULTS.start, visible: s.visible === true, leaves: s.leaves === true };
}

/** B/X: Loyalty by the employer's Charisma score (OSE's retainer table). */
const BX_LOYALTY = [[18, 10], [16, 9], [13, 8], [9, 7], [6, 6], [4, 5], [0, 4]];

export const LOYALTY_MIN = 2;
export const LOYALTY_MAX = 12;
/** A Loyalty score as kept: a whole number, 2 to 12 (7 when there's none). */
export function loyaltyOf(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && v !== '' && v != null ? Math.min(LOYALTY_MAX, Math.max(LOYALTY_MIN, n)) : 7;
}

/**
 * A new retainer's Loyalty from their employer's CHA (`{ score, mod }`, as `derived.abilities.cha`
 * has them: `effective` and `mod`). No CHA (a creature employer): 7.
 */
export function startingLoyalty(cha, rule) {
  const score = Number(cha?.score);
  if (!Number.isFinite(score) || score <= 0) return 7;
  if (rule === 'dolmenwood') return loyaltyOf(7 + (Number(cha.mod) || 0));
  return BX_LOYALTY.find(([min]) => score >= min)[1];
}

/** The add-on's data, cleaned. */
export function retainerDataOf(v) {
  const s = v && typeof v === 'object' ? v : {};
  return {
    loyalty: loyaltyOf(s.loyalty),
    notes: typeof s.notes === 'string' ? s.notes.slice(0, 20000) : '',
    employerId: typeof s.employerId === 'string' ? s.employerId : '',
  };
}

/** A Loyalty check: 2d6, passed on Loyalty (plus any adjustment) or less. */
export function loyaltyPassed(total, loyalty, adjust = 0) {
  return Number(total) <= loyaltyOf(loyalty) + (Number(adjust) || 0);
}

/** Dolmenwood: a retainer who has reached their employer's level leaves to make their own way. */
export function reachedEmployer(retainerLevel, employerLevel) {
  const r = Number(retainerLevel) || 0;
  const e = Number(employerLevel) || 0;
  return r > 0 && e > 0 && r >= e;
}

/** The ids of the retainers among a party's companions. */
export const retainerIdsOf = (companions) => new Set((companions ?? []).filter((c) => c?.role === 'retainer' && c.actorId).map((c) => c.actorId));

/** A retainer's employer among a party's companions (the member they're `with`). */
export const employerOf = (companions, actorId) => (companions ?? []).find((c) => c?.role === 'retainer' && c.actorId === actorId)?.with ?? '';

/**
 * Who joined and who left as retainers between two companion lists, and who stayed but changed
 * employer (`moved`).
 */
export function retainerChanges(before, after) {
  const was = retainerIdsOf(before);
  const now = retainerIdsOf(after);
  return {
    hired: [...now].filter((id) => !was.has(id)),
    released: [...was].filter((id) => !now.has(id)),
    moved: [...now].filter((id) => was.has(id) && employerOf(before, id) !== employerOf(after, id)),
  };
}
