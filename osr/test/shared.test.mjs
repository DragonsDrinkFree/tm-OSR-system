// Run: node osr/test/shared.test.mjs
// The Whiterook rules engine in osr/shared/: container weight (real nesting), access, availability,
// pool cost, bonus slots and learning chance.
import { carriedWeight, childrenIndex, effectiveWeight, contentsWeight, wouldCycle, canHold } from '../shared/containers.js';
import {
  homebrewOf, accessMaxLevel, castingEntry, computeCasting, spellAvailability, heldSpellSlugs, poolCost, evaluateArithmetic,
  learnChance, lookupScoreRow, parseSlots, compactPrepared,
} from '../shared/magic.js';
import { getModifier, getSystemShock } from '../shared/config.js';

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

console.log(failures ? `${failures} failed` : 'OK');
process.exit(failures ? 1 : 0);
