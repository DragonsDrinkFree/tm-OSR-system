// Rules sets (the top of Home Brew): one pick sets every Home Brew setting a published game decides,
// across the tabs. Settings a game leaves to the referee (encumbrance, which Dolmenwood offers three
// ways) aren't in it. Only Dolmenwood so far; B/X is the shipped defaults (each tab's Reset).
// `calendar`: one of the manifest's `calendars`, offered to the GM when the rules set is picked
// (core asks once per version of it; F89, ADR 0183). It isn't a setting, so it plays no part in
// telling which rules set the settings match.

export const RULESETS = {
  dolmenwood: {
    label: 'Dolmenwood',
    calendar: 'dolmenwood',
    settings: {
      movementRules: 'dolmenwood',
      exploredMultiplier: 3,
      checkRules: 'dolmenwood',
      combatMovement: 'dolmenwood',
      surprise: { chance: 2, die: 6 },
      surpriseBy: 'side',
      saves: { preset: 'dolmenwood' },
      initiative: 'side',
      ties: 'together',
      baseAttackDie: '1d20',
    },
  },
};

const same = (a, b) => (a && typeof a === 'object' ? Object.entries(a).every(([k, v]) => same(v, b?.[k])) : a === b);

/** The rules set the Home Brew settings (`homebrewOf`'s) match, or '' when none does (Custom). */
export function rulesetOf(hb) {
  return Object.keys(RULESETS).find((k) => same(RULESETS[k].settings, hb)) ?? '';
}

/** The Home Brew settings with a rules set's applied. */
export function applyRuleset(hb, key) {
  const set = RULESETS[key];
  return set ? { ...hb, ...structuredClone(set.settings) } : hb;
}
