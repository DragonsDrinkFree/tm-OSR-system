// Run: node osr/test/shared.test.mjs
// The Whiterook rules engine in osr/shared/: container weight (real nesting), access, availability,
// pool cost, bonus slots and learning chance.
import { carriedWeight, childrenIndex, effectiveWeight, contentsWeight, wouldCycle, canHold } from '../shared/containers.js';
import {
  homebrewOf, accessMaxLevel, castingEntry, computeCasting, spellAvailability, heldSpellSlugs, poolCost, evaluateArithmetic,
  learnChance, lookupScoreRow, parseSlots, compactPrepared,
} from '../shared/magic.js';
import { getModifier, getSystemShock } from '../shared/config.js';
import {
  formulaVars, resolveVars, bakeLevels, saveKey, creatureSaves, attackBonus, armorClassOf, saveNumberOf, reactionBand, moraleResult,
} from '../shared/embeds.js';
import { speedsOf, speedsLine } from '../shared/movement.js';
import { checkSpec, checkPassed } from '../shared/checks.js';

let failures = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failures++; console.log(`FAIL ${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
};

// Ability tables.
eq('mod 3', getModifier(3), -3); eq('mod 13', getModifier(13), 1); eq('mod 25', getModifier(25), 3); eq('mod 1', getModifier(1), -3);
eq('shock 16', getSystemShock(16), 95);

// Containers: a 50%-reduction backpack holding rope and coins; a dropped tent doesn't count.
const P = (id, type, parentId, data) => ({ id, type, name: id, parentId, data: { quantity: 1, state: 'carried', ...data } });
const items = [
  P('mail', 'osr.armor', 'pc', { weight: 40, state: 'readied' }),
  P('pack', 'osr.container', 'pc', { weight: 2, weightReduction: 50, capacity: 20 }),
  P('rope', 'osr.item', 'pack', { weight: 10 }),
  P('gold', 'osr.treasure', 'pack', { weight: 0.02, quantity: 300 }),
  P('pouch', 'osr.container', 'pack', { weight: 1 }),
  P('gem', 'osr.treasure', 'pouch', { weight: 1 }),
  P('tent', 'osr.item', 'pc', { weight: 20, state: 'dropped' }),
  P('book', 'osr.container', 'pc', { kind: 'spellbook', weight: 3 }),
  P('sleep', 'osr.spell', 'book', { level: 1, sources: ['arcane'], tags: ['enchantment'] }),
];
const kids = childrenIndex(items);
eq('contents raw', contentsWeight(items[1], kids), 10 + 6 + 2);
eq('pack effective', effectiveWeight(items[1], kids), 2 + 18 * 0.5);
eq('carried', carriedWeight('pc', items), 40 + 11 + 3);
eq('cycle', wouldCycle('pack', 'pouch', kids), true);
eq('no cycle', wouldCycle('pouch', 'book', kids), false);
eq('spell in book', canHold(items[8], items[7]), true);
eq('spell not in pack', canHold(items[8], items[1]), false);

// Access: barred school blocks outright; limited caps; most permissive wins otherwise.
const access = { default: 'limited', defaultMaxLevel: 2, tags: [{ tag: 'necromancy', grade: 'barred' }, { tag: 'evocation', grade: 'full' }] };
eq('access default', accessMaxLevel(access, ['illusion']), 2);
eq('access full wins', accessMaxLevel(access, ['illusion', 'evocation']), Infinity);
eq('access barred', accessMaxLevel(access, ['evocation', 'necromancy']), 0);

// Casting: a book caster with WIS bonus slots, learning from a held spellbook.
const hb = homebrewOf(null);
const mu = { id: 'mu', type: 'osr.class', name: 'Magic-User', parentId: 'pc', data: { level: 3, castings: { main: {
  method: 'vancian-book', source: 'arcane', bonus: { ability: 'wis', table: 'wis-bonus-slots' }, learn: { ability: 'int', table: 'int-learn-chance' },
  progression: { slots: [[1], [2], [2, 1]] }, learned: ['sleep'] } } } };
const abilities = { wis: { effective: 15 }, int: { effective: 17 } };
const summary = computeCasting(abilities, mu, 'main', hb);
eq('slots with WIS 15 bonus (2,1)', summary.slotsMax.slice(0, 3), [4, 2, 0]);
eq('max spell level', summary.maxSpellLevel, 2);
const entry = castingEntry(mu.data.castings.main);
eq('available (learned, held)', spellAvailability(summary, entry, items[8], heldSpellSlugs(items)).state, 'available');
const dropped = items.map((i) => (i.id === 'book' ? { ...i, data: { ...i.data, state: 'dropped' } } : i));
eq('book dropped', spellAvailability(summary, entry, items[8], heldSpellSlugs(dropped)).state, 'nobook');
eq('learn chance INT 17', learnChance(abilities, entry, hb), 75);
eq('score row below lowest', lookupScoreRow(hb.scoreTables[0], 0).chance, 0);
eq('parse slots', parseSlots(' 2, 1,x'), [2, 1, 0]);

// Pool costs.
eq('pool @level', poolCost({ cost: '@level' }, 3), 3);
eq('pool formula', poolCost({ cost: 'floor(@level / 2) + 1' }, 5), 3);
eq('pool blank', poolCost({ cost: '' }, 4), 4);
eq('arith bad', Number.isNaN(evaluateArithmetic('2 +')), true);
eq('compact', compactPrepared([{ slug: 'a', spellId: '1', used: false }, { slug: 'a', spellId: '1', used: true }, { slug: 'b', spellId: '2', used: false }]),
  [{ slug: 'a', spellId: '1', total: 2, remaining: 1 }, { slug: 'b', spellId: '2', total: 1, remaining: 1 }]);

// Embeds: formula variables, baked card text, save names, attack bonuses, targets' numbers, B/X bands.
const mage = {
  type: 'osr.character', data: {},
  derived: { level: 5, attack: { value: 2 }, abilities: { str: { mod: -1 }, int: { mod: 2 }, wis: { mod: 0 }, dex: { mod: 1 }, con: { mod: 0 }, cha: { mod: 1 } },
    casting: { a: { source: 'arcane', castingLevel: 4 }, d: { source: 'divine', castingLevel: 2 } }, ac: { value: 12 }, saves: { spell: 13 }, saveBonuses: { spell: { always: 1 } } },
};
const fireball = { type: 'osr.spell', data: { level: 3, sources: ['arcane'] } };
const vars = formulaVars(mage, fireball);
eq('vars', [vars.charlevel, vars.level, vars.casterlevel, vars.str, vars.int], [5, 3, 4, -1, 2]);
eq('vars no item', [formulaVars(mage).level, formulaVars(mage).casterlevel], [5, 4]);
eq('vars divine', formulaVars(mage, { data: { level: 1, sources: ['divine'] } }).casterlevel, 2);
eq('vars creature', formulaVars({ type: 'osr.creature', data: { level: 6 } }).casterlevel, 6);
eq('resolve', resolveVars('@casterlevel d6 + @level + @str + @derived.x', vars), '4 d6 + 3 + (-1) + @derived.x');
eq('resolve charlevel', resolveVars('1d8+@charlevel', vars), '1d8+5');
eq('bake', bakeLevels('Burns. @damage[@casterlevel d6](type: fire) then @level stays and @save[spell](bonus: "@level")', vars),
  'Burns. @damage[4 d6](type: fire) then @level stays and @save[spell](bonus: "3")');
eq('bake prefixed', bakeLevels('@osr.heal[1d8+@level]{Cure}', vars), '@osr.heal[1d8+3]{Cure}');
eq('bake none', bakeLevels('', vars), '');
eq('save keys', ['spell', 'Doom', 'blast', 'Paralysis', 'wands', 'x'].map(saveKey), ['spell', 'death', 'breath', 'hold', 'ray', null]);
eq('creature saves', creatureSaves([{ label: 'Doom', target: 12 }, { label: 'Spell', target: 15 }]), { death: 12, ray: null, hold: null, breath: null, spell: 15 });
eq('attack bonus', ['flat', 'bonus', 'melee', 'ranged'].map((m) => attackBonus(mage, m).total), [0, 2, 1, 3]);
eq('attack creature', attackBonus({ type: 'osr.creature', data: { attacks: [{ attackBonus: 1 }, { attackBonus: 3 }] } }, 'melee').total, 3);
eq('ac', [armorClassOf(mage), armorClassOf({ type: 'osr.creature', data: { ac: 15 } }), armorClassOf(null)], [12, 15, null]);
eq('save number', [saveNumberOf(mage, 'spell'), saveNumberOf(mage, 'ray'), saveNumberOf({ type: 'osr.creature', data: { saves: [{ label: 'Hold', target: 11 }] } }, 'hold')], [13, null, 11]);
eq('reaction', [2, 5, 8, 11, 12].map((n) => reactionBand(n).label.split(',')[0]), ['Hostile', 'Unfriendly', 'Neutral', 'Indifferent', 'Friendly']);
eq('morale', [moraleResult(8, 7).breaks, moraleResult(7, 7).breaks, moraleResult(12, 12).breaks, moraleResult(2, 2).breaks], [true, false, false, true]);

// Movement: one base (feet per exploration turn), worked out per scale by the campaign's rules.
const bx = speedsOf({ base: 120 }, 'bx');
eq('bx speeds', [bx.encounter, bx.running, bx.exploration, bx.miles, bx.forcedMarch, bx.travelPoints], [40, 120, 120, 24, 36, 0]);
eq('bx slow', [speedsOf({ base: 90 }, 'bx').encounter, speedsOf({ base: 90 }, 'bx').miles, speedsOf({ base: 60 }, 'bx').forcedMarch], [30, 18, 18]);
const dw = speedsOf({ base: 120 }, 'dolmenwood');
eq('dolmenwood speeds', [dw.speed, dw.encounter, dw.running, dw.exploration, dw.miles, dw.forcedMarch, dw.travelPoints], [40, 40, 120, 120, 0, 12, 8]);
eq('dolmenwood encumbered', [40, 30, 20, 10].map((s) => { const r = speedsOf({ base: s * 3 }, 'dolmenwood'); return [r.speed, r.travelPoints, r.forcedMarch]; }), [[40, 8, 12], [30, 6, 9], [20, 4, 6], [10, 2, 3]]);
eq('dolmenwood own TP', [speedsOf({ base: 120, travelPoints: 12 }, 'dolmenwood').travelPoints, speedsOf({ base: 120, travelPoints: 12 }, 'dolmenwood').forcedMarch], [12, 18]);
eq('unknown rules are bx', speedsOf({ base: 120 }, 'x').rules, 'bx');
eq('no movement', speedsOf(undefined, 'bx').encounter, 0);
eq('speeds line', speedsLine(dw), "40' a round (running 120') · 120' a turn · 8 Travel Points a day (forced march 12)");
// Ability checks: B/X d20 at or under the score; Dolmenwood d6 + mod, 4+. Naturals always pass/fail.
const bxc = checkSpec('bx', { score: 13, mod: 1 }, -2);
eq('bx check spec', [bxc.formula, bxc.target, bxc.bonus], ['1d20', 11, 0]);
eq('bx check results', [11, 12, 1, 20].map((t) => checkPassed(bxc, t)), [true, false, true, false]);
eq('bx natural 20 fails even under a high score', checkPassed(checkSpec('bx', { score: 25, mod: 3 }), 20), false);
const dwc = checkSpec('dolmenwood', { score: 13, mod: 1 }, -1);
eq('dw check spec', [dwc.formula, dwc.target, dwc.bonus], ['1d6', 4, 0]);
const dwp = checkSpec('dolmenwood', { score: 16, mod: 2 }, 0);
eq('dw +2', [dwp.formula, checkPassed(dwp, 3), checkPassed(dwp, 4), checkPassed(dwp, 8)], ['1d6 + 2', false, true, true]);
const dwm = checkSpec('dolmenwood', { score: 5, mod: -2 }, -1);
eq('dw -3: natural 6 passes, natural 1 fails', [dwm.formula, checkPassed(dwm, 3), checkPassed(dwm, 2), checkPassed(dwm, -2)], ['1d6 - 3', true, false, false]);
eq('dw +4: natural 1 fails', checkPassed(checkSpec('dolmenwood', { score: 18, mod: 3 }, 1), 5), false);
eq('check rules default', [homebrewOf(null).checkRules, homebrewOf({ checkRules: 'dolmenwood' }).checkRules], ['bx', 'dolmenwood']);
eq('homebrew rules', [homebrewOf(null).movementRules, homebrewOf({ movementRules: 'dolmenwood' }).movementRules, homebrewOf({ movementRules: 'gurps' }).movementRules], ['bx', 'dolmenwood', 'bx']);

console.log(failures ? `${failures} failed` : 'OK');
process.exit(failures ? 1 : 0);
