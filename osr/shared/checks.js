// Ability checks, by the campaign's check rules (Home Brew ▸ General).
//
// B/X (the common optional rule, as OSE): roll d20 at or under the ability score. A modifier makes
// it easier (+) or harder (-) by raising or lowering the score to beat. A natural 1 always succeeds
// and a natural 20 always fails.
// Dolmenwood: d6 + the ability modifier + the difficulty modifier, 4 or more succeeds. A natural 6
// always succeeds and a natural 1 always fails.

export const CHECK_RULES = { bx: 'B/X', dolmenwood: 'Dolmenwood' };

const term = (n) => (n > 0 ? ` + ${n}` : n < 0 ? ` - ${-n}` : '');

/** How to roll a check: its formula, what the natural die is, and what it needs. */
export function checkSpec(rules, { score, mod }, modifier = 0) {
  const m = Math.trunc(Number(modifier) || 0);
  if (rules === 'dolmenwood') {
    const bonus = (Math.trunc(Number(mod) || 0)) + m;
    return { rules: 'dolmenwood', formula: `1d6${term(bonus)}`, bonus, target: 4, need: '4+', autoPass: 6, autoFail: 1 };
  }
  const target = (Math.trunc(Number(score) || 0)) + m;
  return { rules: 'bx', formula: '1d20', bonus: 0, target, need: `${target} or under`, autoPass: 1, autoFail: 20 };
}

/** Whether a rolled total passes (the natural die is the total less the flat bonus). */
export function checkPassed(spec, total) {
  const natural = total - spec.bonus;
  if (natural === spec.autoPass) return true;
  if (natural === spec.autoFail) return false;
  return spec.rules === 'dolmenwood' ? total >= spec.target : total <= spec.target;
}

/** "Roll d20 at or under the score (1 always succeeds, 20 always fails)", for hints. */
export function checkRulesHint(rules) {
  return rules === 'dolmenwood'
    ? 'd6 + ability modifier ± difficulty, 4 or more succeeds (a natural 6 always succeeds, a 1 always fails).'
    : 'd20 at or under the ability score, ± the modifier (a natural 1 always succeeds, a 20 always fails).';
}
