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
      retainers: { start: 'dolmenwood', leaves: true },
      activities: { recovery: { nightHeal: '1', restHeal: '1d3' } },
    },
  },
};

const same = (a, b) => (a && typeof a === 'object' ? Object.entries(a).every(([k, v]) => same(v, b?.[k])) : a === b);

/** The rules set the Home Brew settings (`homebrewOf`'s) match, or '' when none does (Custom). */
export function rulesetOf(hb) {
  return Object.keys(RULESETS).find((k) => same(RULESETS[k].settings, hb)) ?? '';
}

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** `over`'s keys onto `base`, object into object, at any depth. */
function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = plain(v) && plain(base[k]) ? merge(base[k], v) : v;
  return out;
}

/**
 * The Home Brew settings with a rules set's applied. A setting that's an object (`retainers`,
 * `activities.recovery`) takes the rules set's keys over the GM's, at any depth, so what the game
 * leaves to the GM (whether players see loyalty, Camping's items) stays as it was.
 */
export function applyRuleset(hb, key) {
  const set = RULESETS[key];
  if (!set) return hb;
  return merge(hb, structuredClone(set.settings));
}
