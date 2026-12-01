// Run: node osr/test/shared.test.mjs
// The OSR rules engine in osr/shared/: container weight (real nesting), access, availability,
// pool cost, bonus slots and learning chance.
import { carriedWeight, childrenIndex, effectiveWeight, contentsWeight, wouldCycle, canHold, coinWeightOf } from '../shared/containers.js';
import {
  homebrewOf, accessMaxLevel, castingEntry, computeCasting, spellAvailability, heldSpellSlugs, poolCost, evaluateArithmetic,
  learnChance, lookupScoreRow, parseSlots, compactPrepared, usesLabel, spellUseState, spellPeriod, addProgressionRow,
  creatureSaveRow, creatureSaveTable,
} from '../shared/magic.js';
import { getModifier, getSystemShock } from '../shared/config.js';
import {
  formulaVars, resolveVars, bakeLevels, saveKey, creatureSaves, attackBonus, armorClassOf, saveNumberOf, reactionBand, moraleResult,
} from '../shared/embeds.js';
import { speedsOf, speedsLine } from '../shared/movement.js';
import { travelPlan, mountedSpeed, vehicleNeeds, vehicleKindOf } from '../shared/travel.js';
import { checkSpec, checkPassed } from '../shared/checks.js';
import { encumbranceOf, itemSlots, bulkOf, encumbranceLine } from '../shared/encumbrance.js';
import { baseLevelOf, castingKey } from '../shared/magic.js';
import { campingOf, splitWood, choiceFits, burnPlan, sleepDifficulty, sleepCheck, matchesRef, newCamp } from '../shared/activities.js';
import { currencyProblems, currencyKindOf, sameKind, mintedData, coinLabel, mergeableCoins, COIN_STATES } from '../shared/currency.js';
import { abilityMethodsOf, builderConfigOf, optionsOnOffer, scoresOf, isAssignment, hitDieFormula, hitDieMax, allowanceLeft, primeRequisitesOf, primePercentOf, draftStep } from '../shared/builder.js';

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
// Home Brew ▸ Creatures: saves by Hit Dice (B/X Fighter), own saves over them.
const hbSaves = homebrewOf(null).creatureSaves;
eq('creature save rows by HD', [0, 0.5, 1, 3, 4, 9, 10, 14, 20].map((hd) => creatureSaveRow(hbSaves, hd).death), [14, 14, 12, 12, 10, 8, 6, 4, 4]);
eq('creature saves from table', creatureSaves([], creatureSaveRow(hbSaves, 5)), { death: 10, ray: 11, hold: 12, breath: 13, spell: 14 });
eq('creature own save over table', creatureSaves([{ label: 'Wands', target: 9 }], creatureSaveRow(hbSaves, 5)), { death: 10, ray: 9, hold: 12, breath: 13, spell: 14 });
eq('save table cleaned and sorted', creatureSaveTable([{ upTo: 6, death: '9' }, { upTo: 2, death: 11 }, { upTo: 6, death: 1 }]).map((r) => [r.upTo, r.death]), [[2, 11], [6, 9]]);
eq('empty save table is the default', creatureSaveTable([]).length, 6);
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

// ---- encumbrance ----
let nid = 0;
const it = (type, parentId, data, name = type) => ({ id: `e${++nid}`, type, name, parentId, data: { quantity: 1, weight: 0, state: 'carried', ...data } });
const PC = 'pc';
// Dolmenwood's example: plate (3) + shield and longsword (2) equipped; a backpack with tinder box, 3 flasks of oil, lantern, rope, waterskin (7 stowed): Speed 30.
const plate = it('osr.armor', PC, { state: 'readied', armorType: 'armor', ac: 16, bulk: 'heavy' });
const shieldI = it('osr.armor', PC, { state: 'readied', armorType: 'shield', ac: 1 });
const sword = it('osr.weapon', PC, { state: 'readied', slots: 1 });
const pack = it('osr.container', PC, { state: 'readied', slotCapacity: 10 });
const packed = [it('osr.item', pack.id, {}), it('osr.item', pack.id, { quantity: 3 }), it('osr.item', pack.id, {}), it('osr.item', pack.id, {}), it('osr.item', pack.id, {})];
let kit = [plate, shieldI, sword, pack, ...packed];
const slotsHb = { encumbranceRules: 'slots' };
let e = encumbranceOf(PC, kit, 120, slotsHb);
eq('slots: Dolmenwood example', [e.equipped.value, e.stowed.value, e.rate, e.base], [5, 7, 90, 90]);
const sack = it('osr.container', PC, { state: 'carried' });
kit = [...kit, sack, it('osr.coins', sack.id, { quantity: 600, denomination: 'gp' })];
e = encumbranceOf(PC, kit, 120, slotsHb);
eq('slots: plus a sack of 600gp: Speed 20', [e.stowed.value, e.rate, e.base], [13, 60, 60]);
eq('slots: over 16 stowed can\'t move', encumbranceOf(PC, [...kit, it('osr.item', PC, { quantity: 4 })], 120, slotsHb).over, true);
eq('item slots', [itemSlots(it('osr.item', PC, { quantity: 7, bundle: 3 })), itemSlots(it('osr.item', PC, { slots: 2, quantity: 1 })), itemSlots(it('osr.coins', PC, { quantity: 101 })), itemSlots(pack), itemSlots(it('osr.armor', PC, { armorType: 'armor', ac: 14 }))], [3, 2, 2, 0, 2]);
eq('bulk by AC', [12, 13, 14, 15].map((ac) => bulkOf({ data: { armorType: 'armor', ac, bulk: 'auto' } })), ['light', 'medium', 'medium', 'heavy']);
eq('dropped and ignored containers', encumbranceOf(PC, [it('osr.item', PC, { state: 'dropped', quantity: 30 }), (() => { const bag = it('osr.container', PC, { weightReduction: 100 }); return bag; })()], 120, slotsHb).stowed.value, 0);

// Basic (armour and treasure).
const chain = it('osr.armor', PC, { state: 'readied', armorType: 'armor', ac: 14, bulk: 'auto' });
const gold = (n, parentId = PC) => it('osr.coins', parentId, { quantity: n, weight: 0.02 });
const armourHb = { encumbranceRules: 'armour', weightUnit: 'lb', treasureLoad: 800 };
eq('armour: unarmoured, light, medium', [encumbranceOf(PC, [], 120, armourHb).rate, encumbranceOf(PC, [it('osr.armor', PC, { state: 'readied', armorType: 'armor', ac: 12 })], 120, armourHb).rate, encumbranceOf(PC, [chain], 120, armourHb).rate], [120, 90, 60]);
eq('armour: chain with 900 coins', encumbranceOf(PC, [chain, gold(900)], 120, armourHb).rate, 30);
eq('armour: stowed armour doesn\'t count', encumbranceOf(PC, [{ ...chain, data: { ...chain.data, state: 'carried' } }], 120, armourHb).rate, 120);
eq('armour: over 1600 treasure', encumbranceOf(PC, [gold(1601)], 120, armourHb).over, true);
eq('armour: gems by weight (lb)', encumbranceOf(PC, [it('osr.treasure', PC, { quantity: 10, weight: 10 })], 120, armourHb).treasure, 1000);

// B/X Basic: 300 / 700 plus treasure.
const bxb = { encumbranceRules: 'bx-basic', weightUnit: 'lb' };
eq('bx-basic: metal armour + 100 coins = 800: 90', [encumbranceOf(PC, [chain, gold(100)], 120, bxb).load, encumbranceOf(PC, [chain, gold(100)], 120, bxb).rate], [800, 90]);
eq('bx-basic: unarmoured + 100 = 400: 120', encumbranceOf(PC, [gold(100)], 120, bxb).rate, 120);
eq('bx-basic: 2400 more is 0', [encumbranceOf(PC, [gold(2100)], 120, bxb).rate, encumbranceOf(PC, [gold(2101)], 120, bxb).rate], [15, 0]);

// Detailed by weight (OSE table) and BECMI: Detailed (B/X table); pounds by default.
const heavy = [it('osr.armor', PC, { state: 'readied', armorType: 'armor', ac: 16, weight: 50 }), it('osr.weapon', PC, { weight: 6 }), it('osr.item', PC, { weight: 5 }), gold(100)];
eq('weight: 500+60+50+100 = 710: 60', [encumbranceOf(PC, heavy, 120, { encumbranceRules: 'weight', weightUnit: 'lb' }).load, encumbranceOf(PC, heavy, 120, { encumbranceRules: 'weight', weightUnit: 'lb' }).rate], [710, 60]);
eq('bx-weight: same load: 90', encumbranceOf(PC, heavy, 120, { encumbranceRules: 'bx-weight', weightUnit: 'lb' }).rate, 90);
eq('weight: gear allowance 80', encumbranceOf(PC, heavy, 120, { encumbranceRules: 'weight', weightUnit: 'lb', gearAllowance: 80 }).load, 740);
eq('weight: coin unit', encumbranceOf(PC, [it('osr.item', PC, { weight: 450 })], 120, { encumbranceRules: 'weight', weightUnit: 'cn' }).rate, 90);
const bag2 = it('osr.container', PC, { weightReduction: 50 });
eq('weight: container reduction', encumbranceOf(PC, [bag2, it('osr.item', bag2.id, { weight: 100 })], 120, { encumbranceRules: 'weight', weightUnit: 'lb' }).load, 500);
eq('weight: share of own base (90 at the 90 rate)', encumbranceOf(PC, [it('osr.item', PC, { weight: 45 })], 90, { encumbranceRules: 'weight', weightUnit: 'lb' }).base, 67);
eq('none: base as entered', [encumbranceOf(PC, heavy, 120, {}).base, encumbranceLine(encumbranceOf(PC, heavy, 120, {}))], [120, '']);
eq('line', encumbranceLine(encumbranceOf(PC, heavy, 120, { encumbranceRules: 'weight', weightUnit: 'lb' })), "60' a turn (710 of 1600 coins)");
eq('homebrew encumbrance', [homebrewOf(null).encumbranceRules, homebrewOf({ encumbranceRules: 'slots' }).encumbranceRules, homebrewOf({ encumbranceRules: 'x' }).encumbranceRules, homebrewOf({ gearAllowance: -5 }).gearAllowance, homebrewOf(null).treasureLoad], ['none', 'slots', 'none', 0, 800]);

// Bars for the sheet: bands with the movement each leaves, and the band the load is in.
const barOfLoad = (items, base, hb) => encumbranceOf(PC, items, base, hb).bars;
eq('bar: weight bands at a 90 base', barOfLoad([it('osr.item', PC, { weight: 45 })], 90, { encumbranceRules: 'weight', weightUnit: 'lb' }).map((b) => [b.value, b.max, b.current, b.bands.map((x) => [x.to, x.move])]),
  [[450, 1600, 1, [[400, 90], [600, 67], [800, 45], [1600, 22]]]]);
eq('bar: B/X past the end', barOfLoad([gold(2500)], 120, { encumbranceRules: 'bx-weight', weightUnit: 'lb' })[0].current, -1);
eq('bar: armour bands for chain, laden', barOfLoad([chain, gold(900)], 120, armourHb).map((b) => [b.label, b.current, b.bands.map((x) => [x.from, x.to, x.move])]),
  [['Treasure (medium armour)', 1, [[0, 800, 60], [800, 1600, 30]]]]);
eq('bar: armour, any treasure laden', barOfLoad([gold(5)], 120, { encumbranceRules: 'armour', weightUnit: 'lb', treasureLoad: 0 })[0].bands.length, 1);
eq('bar: slots, two bars', barOfLoad([plate, shieldI, sword, pack, ...packed], 120, slotsHb).map((b) => [b.id, b.value, b.max, b.current]), [['equipped', 5, 10, 1], ['stowed', 7, 16, 0]]);
eq('bar: none has no bars', encumbranceOf(PC, [], 120, {}).bars, undefined);

// ---- per-spell spends and per-spell refresh (fairy runes) ----
eq('uses label', [usesLabel(1, 'day'), usesLabel(2, 'week'), usesLabel(4, 'day'), usesLabel(1, 'ever'), usesLabel(1, 'level'), usesLabel(2, null)], ['Once per day', 'Twice per week', '4 times per day', 'Once ever', 'Once per level gained', 'Twice (by hand)']);
const runeHb = homebrewOf(null);
const runeMethod = runeHb.methods.find((m) => m.key === 'fairy-runes');
eq('fairy defaults', [runeHb.sources.some((x) => x.key === 'fairy'), runeMethod.resource, runeMethod.period, 'refreshTable' in runeMethod], [true, 'perSpell', 'perSpell', false]);
eq('spell period', [spellPeriod(runeMethod, ['day', 'week'], 2), spellPeriod(runeMethod, ['day'], 2), spellPeriod(runeMethod, ['bogus'], 1), spellPeriod({ period: 'week' }, ['ever'], 1)], ['week', null, null, 'week']);
const COUNTS = Array.from({ length: 14 }, (_, i) => [i < 4 ? 1 : i < 9 ? 2 : 3, 1, 1]);
const REFRESH = Array.from({ length: 14 }, (_, i) => (i < 4 ? ['day', 'level', 'ever'] : i < 9 ? ['day', 'week', 'ever'] : ['day', 'day', 'year']));
const enchanter = (level, method = 'fairy-runes') => ({ id: 'cls', name: 'Enchanter', data: { level, castings: { runes: { method, source: 'fairy', progression: { uses: COUNTS, refresh: REFRESH } } } } });
eq('class refresh table by level', [1, 4, 5, 9, 10, 14].map((l) => computeCasting({}, enchanter(l), 'runes', runeHb).levelPeriods.slice(0, 3).join(',')),
  ['day,level,ever', 'day,level,ever', 'day,week,ever', 'day,week,ever', 'day,day,year', 'day,day,year']);
let rs = computeCasting({}, enchanter(5), 'runes', runeHb);
eq('per-spell summary at 5', [rs.maxSpellLevel, rs.usesMax[0], rs.usesMax[1], rs.usesMax[2], rs.usesMax[3]], [3, { count: 2, period: 'day' }, { count: 1, period: 'week' }, { count: 1, period: 'ever' }, null]);
const lesser = { name: 'Fairy Steed', data: { level: 1, sources: ['fairy'], tags: [] } };
const greater = { name: 'Rune of Vanishing', data: { level: 2, sources: ['fairy'], tags: [] } };
const re = castingEntry({ method: 'fairy-runes', source: 'fairy', knownSpells: ['fairy-steed', 'fairy-steed'], spellUses: { 'fairy-steed': { used: 1, level: 1, at: 5 } } });
const us = spellUseState(rs, re, lesser);
eq('two grants at level 5: 4/day, 1 used', [us.copies, us.max, us.used, us.left, us.period], [2, 4, 1, 3, 'day']);
eq('granted availability', [spellAvailability(rs, re, lesser, new Set()).available, spellAvailability(rs, re, greater, new Set()).state], [true, 'notgranted']);
const re3 = castingEntry({ method: 'fairy-runes', source: 'fairy', knownSpells: ['rune-of-vanishing'], spellUses: { 'rune-of-vanishing': { used: 1, level: 2, at: 3 } } });
eq('level gained: spent at 3', spellUseState(computeCasting({}, enchanter(3), 'runes', runeHb), re3, greater).left, 0);
eq('level gained: back at 4', spellUseState(computeCasting({}, enchanter(4), 'runes', runeHb), re3, greater).left, 1);
// Spends and Refresh are separate dials.
const mixHb = { ...runeHb, methods: [...runeHb.methods, { key: 'daily-runes', label: 'Daily', acquisition: 'granted', preparation: 'none', resource: 'perSpell', period: 'day' },
  { key: 'tiered-slots', label: 'Tiered', acquisition: 'all', preparation: 'none', resource: 'slots', period: 'perSpell' }] };
eq('per-spell spends, plain Refresh ignores the class table', computeCasting({}, enchanter(5, 'daily-runes'), 'runes', mixHb).usesMax.slice(0, 3).map((u) => u.period), ['day', 'day', 'day']);
const tiered = computeCasting({}, { id: 'c', name: 'Mage', data: { level: 1, castings: { main: { method: 'tiered-slots', source: 'arcane', progression: { slots: [[2, 1]], refresh: [['day', 'week']] } } } } }, 'main', mixHb);
eq('slots with a class refresh table', [tiered.slotsMax.slice(0, 2), tiered.levelPeriods.slice(0, 3)], [[2, 1], ['day', 'week', null]]);
const prog = { slots: [], known: [], uses: [[1, 1, 1]], refresh: [['day', 'level']], pool: [], maxLevel: [] };
addProgressionRow(prog, 1);
eq('new level row copies uses and refresh', [prog.uses, prog.refresh], [[[1, 1, 1], [1, 1, 1]], [['day', 'level'], ['day', 'level']]]);

// ---- character builder ----
eq('builder: four default methods', abilityMethodsOf(undefined).map((m) => [m.key, m.formula, m.assign]),
  [['3d6-line', '3d6', false], ['3d6-assign', '3d6', true], ['4d6-line', '4d6kh3', false], ['4d6-assign', '4d6kh3', true]]);
eq('builder: methods cleaned', abilityMethodsOf([{ key: 'x', formula: 'bad' }, { key: 'x' }, { label: 'no key' }]), [{ key: 'x', label: 'x', formula: '3d6', assign: false }]);
eq('builder: hit die formula', ['d8', '1d6', 'd6+1', '2d4', '', 'junk'].map(hitDieFormula), ['1d8', '1d6', '1d6+1', '1d4', '1d6', '1d6']);
eq('builder: hit die max', ['1d8', '1d6+1'].map(hitDieMax), [8, 7]);
const bcfg = builderConfigOf({ archives: ['a'], options: { 'a/1': { archive: 'a', entry: '1', type: 'osr.class', name: 'Thief' }, 'a/2': { archive: 'a', entry: '2', type: 'osr.class', name: 'Cleric', enabled: false }, 'b/3': { archive: 'b', entry: '3', type: 'osr.class', name: 'Bard' }, 'a/4': { archive: 'a', entry: '4', type: 'osr.spell', name: 'Nope' } }, allowances: { p: { count: 2, used: 1 } } });
eq('builder: offered classes (linked, switched on)', optionsOnOffer(bcfg, 'osr.class').map((o) => o.name), ['Thief']);
eq('builder: allowance left', [allowanceLeft(bcfg, 'p'), allowanceLeft(bcfg, 'q')], [1, 0]);
eq('builder: assignment', [isAssignment({ str: 0, dex: 1, con: 2, int: 3, wis: 4, cha: 5 }), isAssignment({ str: 0, dex: 0, con: 2, int: 3, wis: 4, cha: 5 }), isAssignment({ str: 0 })], [true, false, false]);
eq('builder: scores down the line', scoresOf({ assign: false, kept: 0, sets: [[3, 4, 5, 6, 7, 8].map((total) => ({ total }))] }), { str: 3, dex: 4, con: 5, int: 6, wis: 7, cha: 8 });

eq('builder: prime requisites cleaned', [primeRequisitesOf(['wis', 'str', 'str', 'luck', 3]), primeRequisitesOf(null)], [['str', 'wis'], []]);
eq('builder: prime % typed', ['5', '-10', '', 'x', '250', '7.9', null].map(primePercentOf), [5, -10, null, null, 100, 7, null]);
const pDraft = (prime) => ({ assign: false, kept: 0, sets: [[9, 9, 9, 9, 9, 9].map((total) => ({ total }))], ancestry: 'a', class: 'c', ...(prime ? { prime } : {}) });
eq('builder: prime step only for a class that marks any', [draftStep(pDraft({ abilities: ['str'], value: null })), draftStep(pDraft({ abilities: ['str'], value: 0 })), draftStep(pDraft({ abilities: [], value: null })), draftStep(pDraft(null))], ['prime', 'hp', 'hp', 'hp']);

// ---- spellcasting on an ability (an ancestry's gift, a GM's grant) ----
const lvlCtx = { classes: [{ name: 'Fighter', data: { level: 5 } }, { name: 'Magic-User', data: { level: 3 } }], charLevel: 5 };
const gift = (e) => ({ id: 'ab', type: 'osr.ability', name: 'Fairy Glamours', data: { castings: { g: { method: 'tiered-slots', source: 'arcane', progression: { slots: [[1], [1, 1], [2, 1]] }, ...e } } } });
eq('ability: level from the character', baseLevelOf(gift({}), castingEntry(gift({}).data.castings.g), lvlCtx), 5);
eq('ability: level from a named class', baseLevelOf(gift({}), castingEntry({ levelFrom: 'class', levelClass: 'magic-user ' }), lvlCtx), 3);
eq('ability: level from a missing class', baseLevelOf(gift({}), castingEntry({ levelFrom: 'class', levelClass: 'Cleric' }), lvlCtx), 0);
eq('ability: a fixed level', baseLevelOf(gift({}), castingEntry({ levelFrom: 'fixed', fixedLevel: 2 }), lvlCtx), 2);
eq('a class still counts its own level', baseLevelOf({ type: 'osr.class', data: { level: 4 } }, castingEntry({ levelFrom: 'fixed', fixedLevel: 9 }), lvlCtx), 4);
const giftSum = computeCasting({}, gift({ levelFrom: 'fixed', fixedLevel: 2, levelOffset: 1 }), 'g', mixHb, lvlCtx);
eq('ability: casting level and slots', [giftSum.castingLevel, giftSum.slotsMax.slice(0, 2)], [3, [2, 1]]);
eq('ability: keyed by holder', [giftSum.key, giftSum.holderId, giftSum.holderType], [castingKey('ab', 'g'), 'ab', 'osr.ability']);
eq('entry: rows kept in range', [castingEntry({}).rows, castingEntry({ rows: 99 }).rows, castingEntry({ levelFrom: 'nope' }).levelFrom], [1, 40, 'character']);

// ---- activities: camping ----
const cg = campingOf({ firewood: [{ ref: 'small', name: 'Small log', hours: 1 }, { ref: 'big', name: 'Large log', hours: 3 }, { ref: 'coal', name: 'Charcoal', hours: 2, gather: false }] });
eq('camping: defaults', [cg.enabled, cg.fireHours, cg.woodDie, cg.woodConditions.map((w) => w.modifier), cg.cooking.checks[0].score, cg.camaraderie.checks[0].score], [true, 8, '1d6', [0, -1, -2, -4], 'wis', 'cha']);
eq('camping: settings cleaned', campingOf({ fireHours: 99, gather: 'nope', woodDie: 'junk', bedding: [{ ref: 't', name: 'Tent', kind: 'tent', occupants: 0 }, { name: 'no ref' }] }).bedding, [{ ref: 't', name: 'Tent', type: '', origin: '', kind: 'tent', occupants: 1 }]);
eq('camping: hours clamped, bad die fixed', [campingOf({ fireHours: 99 }).fireHours, campingOf({ woodDie: 'junk' }).woodDie, campingOf({ gather: 'nope' }).gather], [24, '1d6', 'smallest']);
eq('wood: smallest', splitWood(cg, 5, 'smallest'), [{ index: 0, count: 5 }]);
eq('wood: fewest', splitWood(cg, 5, 'fewest'), [{ index: 0, count: 2 }, { index: 1, count: 1 }]);
eq('wood: random never over', splitWood(cg, 5, 'random', () => 0.99).reduce((n, p) => n + cg.firewood[p.index].hours * p.count, 0) <= 5, true);
eq('wood: charcoal is never found', splitWood(cg, 6, 'fewest').some((p) => p.index === 2), false);
eq('wood: choose waits for the gatherer', splitWood(cg, 4, 'choose'), null);
eq('wood: none found', [splitWood(cg, 0, 'smallest'), splitWood(campingOf({}), 4, 'smallest')], [[], []]);
eq('wood: a choice must fit', [choiceFits(cg, 4, [{ index: 1, count: 1 }, { index: 0, count: 1 }]), choiceFits(cg, 4, [{ index: 1, count: 2 }]), choiceFits(cg, 4, [{ index: 2, count: 1 }])], [true, false, false]);
eq('burn: least over 8 hours', burnPlan([{ key: 'big', hours: 3, count: 3 }, { key: 'small', hours: 1, count: 2 }], 8), { burn: [{ key: 'big', count: 2 }, { key: 'small', count: 2 }], hours: 8 });
eq('burn: whole logs only', burnPlan([{ key: 'big', hours: 3, count: 3 }], 8).hours, 9);
eq('burn: too little, all of it', burnPlan([{ key: 'big', hours: 3, count: 1 }, { key: 'loose', hours: 1, count: 2 }], 8), { burn: [{ key: 'big', count: 1 }, { key: 'loose', count: 2 }], hours: 5 });
eq('sleep: the table', [sleepDifficulty(cg, { fire: true, bedroll: true, tent: true, season: 'winter' }), sleepDifficulty(cg, { fire: false, bedroll: false, tent: false, season: 'winter' }), sleepDifficulty(cg, { fire: false, bedroll: true, tent: false, season: 'summer' })], ['moderate', 'impossible', 'easy']);
eq('sleep: what each asks', [sleepCheck(cg, 'easy'), sleepCheck(cg, 'impossible'), sleepCheck(cg, 'difficult', 1)], [{ mode: 'pass' }, { mode: 'fail' }, { mode: 'check', modifier: -1 }]);
eq('items: matched by origin, else type and name', [matchesRef({ name: 'Log', type: 'osr.item', origin: 'o1' }, { id: 'x', name: 'Other', flags: { core: { origin: 'o1' } } }), matchesRef({ name: 'Log', type: 'osr.item', origin: 'o1' }, { id: 'y', type: 'osr.item', name: ' log ' }), matchesRef({ name: 'Log', type: 'osr.item', origin: 'o1' }, { id: 'z', type: 'osr.weapon', name: 'Log' })], [true, true, false]);
eq('camp: a new one', (({ stage, season, wood, fireChance }) => [stage, season, wood, fireChance])(newCamp({ people: [], season: 'nope', wood: 'damp', fireChance: 9 }, cg)), ['setup', 'autumn', 'damp', 6]);

// ---- money (TM ADR 0157): Home Brew's denominations as core's register
{
  const rows = homebrewOf(null).currencies;
  const kind = currencyKindOf(rows);
  eq('currency: the defaults, smallest first, rated in copper', kind.denominations.map((d) => [d.id, d.rate, d.label, d.abbr]), [['cp', 1, 'Copper (cp)', 'cp'], ['sp', 10, 'Silver (sp)', 'sp'], ['ep', 50, 'Electrum (ep)', 'ep'], ['gp', 100, 'Gold (gp)', 'gp'], ['pp', 500, 'Platinum (pp)', 'pp']]);
  eq('currency: held as osr.coins', kind.held, { as: 'items', type: 'osr.coins', denomination: 'denomination' });
  eq('currency: the defaults are fine', currencyProblems(rows), []);
  eq('currency: a value not whole in the smallest', currencyProblems([{ key: 'cp', label: 'Copper', value: 0.01 }, { key: 'odd', label: 'Odd', value: 0.015 }]).length, 1);
  eq('currency: bad key, twice, equal worth, none', [currencyProblems([{ key: '9x', label: 'A', value: 1 }]).length, currencyProblems([{ key: 'gp', label: 'A', value: 1 }, { key: 'gp', label: 'B', value: 2 }]).length, currencyProblems([{ key: 'a', label: 'A', value: 1 }, { key: 'b', label: 'B', value: 1 }]).length, currencyProblems([]).length], [1, 1, 1, 1]);
  eq("currency: core can't take it, no kind", currencyKindOf([{ key: 'Gold', label: 'G', value: 1 }]), null);
  eq('currency: a Dolmenwood-ish set (pellucidium 100 gp)', currencyKindOf([{ key: 'cp', label: 'Copper', value: 0.01 }, { key: 'pd', label: 'Pellucidium', value: 100 }]).denominations.map((d) => d.rate), [1, 10000]);
  eq('currency: same kind', [sameKind(kind, currencyKindOf(rows)), sameKind(kind, currencyKindOf(rows.map((r) => (r.key === 'gp' ? { ...r, label: 'Crown' } : r))))], [true, false]);
  eq('currency: coin label', coinLabel({ key: 'gp', label: 'Gold' }), 'Gold (gp)');
  eq('mint: loot is found, a sale earned', [mintedData({ reason: 'loot', data: { state: 'carried' } }), mintedData({ reason: 'sale', data: {} })], [{ state: 'carried', givesXp: true, xpAwarded: false }, { givesXp: true, xpAwarded: true }]);
  eq('mint: change keeps what it came from', mintedData({ reason: 'change', from: { id: 's', data: { xpAwarded: false } }, data: { givesXp: false, xpAwarded: false } }), { givesXp: false, xpAwarded: false });
  eq('coins: two XP states', Object.keys(COIN_STATES), ['found', 'earned']);
  const c = (id, parentId, data) => ({ id, parentId, data: { denomination: 'gp', state: 'carried', ...data } });
  eq('coins: what merges', mergeableCoins([
    c('a', 'pc', { quantity: 5, givesXp: true, xpAwarded: true }), c('b', 'pc', { quantity: 3, givesXp: false, xpAwarded: false }),
    c('c', 'pc', { quantity: 2, givesXp: true, xpAwarded: false }), c('d', 'bag', { quantity: 1, givesXp: true, xpAwarded: true }),
    c('e', 'pc', { quantity: 4, givesXp: true, xpAwarded: true, denomination: 'sp' }),
  ]).map((g) => g.map((x) => x.id)), [['a', 'b']]);
  eq('mint: an unknown reason is found', mintedData({ reason: 'bounty', data: {} }), { givesXp: true, xpAwarded: false });
}

// A coin weighs a coin, whatever its denomination or its item says: 0.1 lb, or 1 in coins.
{
  const items = [
    { id: 'bag', type: 'osr.container', parentId: 'pc', data: { quantity: 1, weight: 1, state: 'carried' } },
    { id: 'gp', type: 'osr.coins', parentId: 'bag', data: { quantity: 50, denomination: 'gp', weight: 5 } },
    { id: 'pp', type: 'osr.coins', parentId: 'pc', data: { quantity: 30, denomination: 'pp', state: 'carried' } },
  ];
  eq('coins weigh a coin: pounds', Math.round(carriedWeight('pc', items, coinWeightOf({ weightUnit: 'lb' })) * 100) / 100, 9);
  eq('coins weigh a coin: coins', carriedWeight('pc', items, coinWeightOf({ weightUnit: 'cn' })), 81);
}

{
  // Travelling Mounted: A and B on horses, C and D in the wagon, F on foot.
  const sp = (miles) => ({ derived: { speeds: { rules: 'bx', miles, forcedMarch: Math.floor(miles * 1.5), travelPoints: 0 } } });
  const docs = {
    a: { type: 'osr.character', ...sp(24) }, b: { type: 'osr.character', ...sp(24) }, c: { type: 'osr.character', ...sp(24) },
    d: { type: 'osr.character', ...sp(18) }, f: { type: 'osr.character', ...sp(12) },
    h1: { type: 'osr.creature', ...sp(48) }, h2: { type: 'osr.creature', ...sp(36) },
    wagon: { type: 'osr.vehicle', data: { crew: 1, passengers: 3, draftAnimals: 2 }, ...sp(18) },
    m1: { type: 'osr.creature', ...sp(24) }, m2: { type: 'osr.creature', ...sp(24) },
  };
  const get = (id) => docs[id] ?? null;
  const party = (teams, extra = {}) => ({
    data: { members: ['a', 'b', 'c', 'd', 'f'], companions: [
      { actorId: 'h1', role: 'mount', with: 'a' }, { actorId: 'h2', role: 'mount', with: 'b' },
      { actorId: 'wagon', role: 'vehicle' }, { actorId: 'm1', role: 'draft' }, { actorId: 'm2', role: 'spare', with: 'c' },
    ] },
    flags: { osr: { mounted: true, aboard: { c: 'wagon', d: 'wagon' }, teams, ...extra } },
  });
  eq('vehicle needs: counts, old text too', [vehicleNeeds(docs.wagon), vehicleNeeds({ data: { animals: '2 mules' } }).animals], [{ crew: 1, passengers: 3, animals: 2 }, 2]);
  let plan = travelPlan(party({ m1: 'wagon' }), get);
  eq('one draft animal short: the wagon is not ready', plan.vehicles[0].problems, ['needs 2 draft animals (has 1)']);
  eq('not ready: C and D walk', plan.riders.map((r) => r.ride), ['mount', 'mount', 'foot', 'foot', 'foot']);
  plan = travelPlan(party({ m1: 'wagon', m2: 'wagon' }), get);
  eq('two harnessed: ready', [plan.vehicles[0].ready, plan.vehicles[0].aboard, plan.vehicles[0].team], [true, ['c', 'd'], ['m1', 'm2']]);
  eq('each rides their own', plan.riders.map((r) => r.actorId), ['h1', 'h2', 'wagon', 'wagon', 'f']);
  const mounted = mountedSpeed(plan, 'miles', get);
  eq('F on foot holds the party to 12', [mounted.speed, mounted.limiting], [12, 'f']);
  eq('sources name who rides', mounted.sources.slice(0, 3), [{ actorId: 'h1', speed: 48, for: 'a' }, { actorId: 'h2', speed: 36, for: 'b' }, { actorId: 'wagon', speed: 18, for: 'c' }]);
  const fRides = { ...party({ m1: 'wagon', m2: 'wagon' }), data: { ...party({}).data, companions: [...party({}).data.companions, { actorId: 'h3', role: 'mount', with: 'f' }] } };
  docs.h3 = { type: 'osr.creature', ...sp(36) };
  eq('F mounted too: the wagon is slowest', mountedSpeed(travelPlan(fRides, get), 'miles', get).speed, 18);
  eq('a wagon cannot force-march', mountedSpeed(travelPlan(fRides, get), 'forcedMarch', get).speed, 18);
  eq("someone's Default mount can't be harnessed", travelPlan(party({ m1: 'wagon', h1: 'wagon' }), get).vehicles[0].team, ['m1']);
  const crowd = travelPlan({ ...party({ m1: 'wagon', m2: 'wagon' }), flags: { osr: { aboard: { a: 'wagon', b: 'wagon', c: 'wagon', d: 'wagon', f: 'wagon' }, teams: { m1: 'wagon', m2: 'wagon' } } } }, get);
  eq('over its seats', crowd.vehicles[0].problems, ['seats 4 (5 aboard)']);
  eq('a ship needs no draft animals', [vehicleNeeds({ data: { kind: 'ship', draftAnimals: 2, crew: 3 } }), vehicleKindOf({ data: { kind: 'zeppelin' } })], [{ crew: 3, passengers: 0, animals: 0 }, 'wagon']);
  docs.wagon = { ...docs.wagon, data: { ...docs.wagon.data, kind: 'ship' } };
  eq('a ship with no team is ready', travelPlan(party({}), get).vehicles[0].ready, true);
  eq('nobody has a speed: null', mountedSpeed(travelPlan(party({}), (id) => (id === 'f' ? { derived: { speeds: { miles: 0 } } } : get(id))), 'miles', (id) => (id === 'f' ? { derived: { speeds: { miles: 0 } } } : get(id))), null);
}

console.log(failures ? `${failures} failed` : 'OK');
process.exit(failures ? 1 : 0);
