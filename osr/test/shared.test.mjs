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
  formulaVars, resolveVars, cardSource, saveKey, creatureSaves, attackBonus, armorClassOf, saveNumberOf, reactionBand, moraleResult,
  usesMaxOf, usesMaxText, usesFormulaOk,
} from '../shared/embeds.js';
import { speedsOf, speedsLine, opposed, meleePairs, engagedIds, meleeAllowance, meleeEffect, meleeMarkOf, meleeSpeeds, MELEE_EFFECT_ID, exploredMultiplierOf, withSpeedBonuses } from '../shared/movement.js';
import { RULESETS, rulesetOf, applyRuleset } from '../shared/rulesets.js';
import { surpriseOf, surpriseByOf, rollKey, isSurprised, surprisedIds, everySideSurprised, distanceRoll, liveRecord, skipChanges } from '../shared/surprise.js';
import { travelPlan, mountedSpeed, vehicleNeeds, vehicleKindOf } from '../shared/travel.js';
import { retainersOf, loyaltyOf, startingLoyalty, retainerDataOf, loyaltyPassed, reachedEmployer, retainerChanges, employerOf } from '../shared/retainers.js';
import { checkSpec, checkPassed } from '../shared/checks.js';
import { encumbranceOf, itemSlots, bulkOf, encumbranceLine } from '../shared/encumbrance.js';
import { baseLevelOf, castingKey } from '../shared/magic.js';
import { weatherOf, weatherDiff, weatherEffect, hasWeatherLayer, effectSignature } from '../shared/weather.js';
import { campingOf, splitWood, choiceFits, burnPlan, sleepDifficulty, sleepCheck, matchesRef, newCamp, recoveryOf, restHealing, healedBy, wakeOf, activitiesOf } from '../shared/activities.js';
import { wildernessOf, diceTotals, passChance, chanceText, bestChance, tagYield, quarryText, findOf, quarryRations, shareEvenly, newWild, newSuggestion, tableLabel, diceText } from '../shared/activities.js';
import { currencyProblems, currencyKindOf, sameKind, mintedData, coinLabel, mergeableCoins, COIN_STATES, shareCoins, coinTransfers, valueText, stackValue } from '../shared/currency.js';
import { placeRef, placeTag, placesOf, durationText, remainingText, nextUseText, dayTurns, turnEnd, timerSeconds, settleTimers, timerKey } from '../shared/console.js';
import { routinesOf, groupNames, usesOf, usesLabel as attackUsesLabel, useRows, refreshRows, spellCasts, refreshCreatureData, attackKey, perRoundOf, attacksLeft, startedRoutine, routineLeft, weaponSettings } from '../shared/creature-attacks.js';
import { skillSystemOf, skillCheck, rankCap, tableValue, systemView, pointsAt, skillPointLines, tableRows, withTable, skillBoostsOf, dedupeSkills } from '../shared/skills.js';

// Sample skill systems for the skill tests: dials and skills of common systems.
const SKILL_PRESETS = {
  thief: {
    label: 'Thief skills (d%)',
    dials: { dice: '1d100', compare: 'lte', applyTo: 'target', target: 'fixed', targetValue: 0, attributes: 'none', advancement: 'auto', firstRank: 1, perRank: 1, untrainedPenalty: 0, compressUntrained: false, banking: 'bank', maxRank: 0 },
    skills: [['climb', 'Climb Sheer Surfaces'], ['traps', 'Find or Remove Traps'], ['hear', 'Hear Noise'], ['hide', 'Hide in Shadows'], ['locks', 'Open Locks'], ['pockets', 'Pick Pockets'], ['silent', 'Move Silently']],
  },
  dolmenwood: {
    label: 'Dolmenwood (d6, lower targets)',
    dials: { dice: '1d6', compare: 'gte', applyTo: 'target', target: 'fixed', targetValue: 6, attributes: 'none', firstRank: 1, perRank: 1, untrainedPenalty: 0, compressUntrained: false, banking: 'bank', maxRank: 4 },
    skills: [['listen', 'Listen'], ['search', 'Search'], ['survival', 'Survival']],
  },
  swn: {
    label: '2d6 + skill + attribute (SWN)',
    dials: { dice: '2d6', compare: 'gte', applyTo: 'roll', target: 'dc', targetValue: 8, attributes: 'modifier', firstRank: 0, perRank: 1, untrainedPenalty: -1, compressUntrained: true, banking: 'bank', maxRank: 5 },
    skills: [['notice', 'Notice', 'wis'], ['sneak', 'Sneak', 'dex'], ['survive', 'Survive', 'con'], ['talk', 'Talk', 'cha'], ['know', 'Know', 'int'], ['exert', 'Exert', 'str']],
  },
  d20: {
    label: 'd20 + rank + attribute',
    dials: { dice: '1d20', compare: 'gte', applyTo: 'roll', target: 'dc', targetValue: 15, attributes: 'modifier', firstRank: 1, perRank: 1, untrainedPenalty: 0, compressUntrained: true, banking: 'bank', maxRank: 0 },
    skills: [['athletics', 'Athletics', 'str', true], ['stealth', 'Stealth', 'dex'], ['lore', 'Lore', 'int'], ['perception', 'Perception', 'wis'], ['persuasion', 'Persuasion', 'cha']],
  },
  under: {
    label: 'Roll under the attribute (d20)',
    dials: { dice: '1d20', compare: 'lte', applyTo: 'target', target: 'fixed', targetValue: 0, attributes: 'score', firstRank: 1, perRank: 1, untrainedPenalty: 0, compressUntrained: true, banking: 'bank', maxRank: 0 },
    skills: [['climb', 'Climb', 'str', true], ['swim', 'Swim', 'str', true], ['sneak', 'Sneak', 'dex'], ['bargain', 'Bargain', 'cha']],
  },
};

import { abilityMethodsOf, builderConfigOf, optionsOnOffer, scoresOf, isAssignment, hitDieFormula, hitDieMax, allowanceLeft, primeRequisitesOf, primePercentOf, draftStep, stepOf, isGiveStep, stepHasModifier, stepsToDo, creationSteps } from '../shared/builder.js';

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
// An ability's uses limit: a formula, else the older number (0: unlimited).
eq('uses max', [usesMaxOf({ maxFormula: '@charlevel' }, vars), usesMaxOf({ maxFormula: 'floor(@charlevel / 2) + @int' }, vars), usesMaxOf({ max: 3 }, vars), usesMaxOf({ max: 0 }, vars), usesMaxOf({}, vars)], [5, 4, 3, null, null]);
eq('uses max, formula over number', usesMaxOf({ maxFormula: '2', max: 7 }, vars), 2);
eq('uses max, bad and negative', [usesMaxOf({ maxFormula: '2 +' }, vars), usesMaxOf({ maxFormula: '@str' }, vars)], [0, 0]);
eq('uses max text', [usesMaxText({ max: 3 }), usesMaxText({ maxFormula: ' @charlevel ' }), usesMaxText({ max: 0 })], ['3', '@charlevel', '']);
eq('uses formula ok', [usesFormulaOk('@classlevel + 1'), usesFormulaOk(''), usesFormulaOk('@nope'), usesFormulaOk('2 +')], [true, true, false, false]);
eq('card source', cardSource('sp1', vars), { documentId: 'sp1', values: { level: 3, casterlevel: 4, charlevel: 5 } });
eq('card source, no doc', cardSource(null, { level: 2, casterlevel: 'x' }), { values: { level: 2 } });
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
eq('bx own miles', [speedsOf({ base: 240, miles: 30 }, 'bx').miles, speedsOf({ base: 240, miles: 30 }, 'bx').forcedMarch, speedsOf({ base: 240, miles: 0 }, 'bx').miles], [30, 45, 48]);
eq('own pace kept to its rules', [speedsOf({ base: 240, miles: 30 }, 'dolmenwood').travelPoints, speedsOf({ base: 240, travelPoints: 8 }, 'bx').miles], [16, 48]);
eq('dolmenwood own TP',[speedsOf({ base: 120, travelPoints: 12 }, 'dolmenwood').travelPoints, speedsOf({ base: 120, travelPoints: 12 }, 'dolmenwood').forcedMarch], [12, 18]);
eq('unknown rules are bx', speedsOf({ base: 120 }, 'x').rules, 'bx');
eq('no movement', speedsOf(undefined, 'bx').encounter, 0);
eq('explored speeds', [bx.explored, dw.explored, speedsOf({ base: 120 }, 'bx', 2).explored, speedsOf({ base: 90 }, 'dolmenwood', 1.5).explored, speedsOf({ base: 120 }, 'bx', 1).explored, speedsOf({ base: 120 }, 'bx', 0).explored], [360, 360, 240, 135, 0, 0]);
eq('explored multiplier cleaned', [exploredMultiplierOf(''), exploredMultiplierOf('2.3'), exploredMultiplierOf(-1), exploredMultiplierOf(50), exploredMultiplierOf('x')], [3, 2.5, 0, 10, 3]);
eq('homebrew explored', [homebrewOf(null).exploredMultiplier, homebrewOf({ exploredMultiplier: 0 }).exploredMultiplier, homebrewOf({ exploredMultiplier: '4' }).exploredMultiplier], [3, 0, 4]);
eq('speeds line', speedsLine(dw), "40' a round (running 120') · 120' a turn (explored 360') · 8 Travel Points a day (forced march 12)");
// Dolmenwood combat movement: in melee half Speed, fleeing all of it, else no limit.
eq('melee allowance', [meleeAllowance(40, { engaged: false }), meleeAllowance(40, { engaged: true }), meleeAllowance(30, { engaged: true }), meleeAllowance(40, { engaged: true, fleeing: true })], [null, 20, 15, 40]);
eq('opposed sides', [opposed({ side: 'hostile' }, { side: 'friendly' }), opposed({ side: 'friendly' }, { side: 'secret' }), opposed({ side: 'hostile' }, { side: 'secret' }), opposed({ side: 'neutral' }, { side: 'hostile' }), opposed({ side: 'friendly' }, { side: 'friendly' })], [true, true, false, false, false]);
{
  const cs = [
    { id: 'a', side: 'friendly', tokenId: 't1', mapId: 'm' }, { id: 'b', side: 'friendly', tokenId: 't2', mapId: 'm' },
    { id: 'g', side: 'hostile', tokenId: 't3', mapId: 'm' }, { id: 'd', side: 'hostile', tokenId: 't4', mapId: 'm', defeated: true },
    { id: 'x', side: 'hostile', tokenId: 't5', mapId: 'other' }, { id: 'n', side: 'neutral', tokenId: 't6', mapId: 'm' }, { id: 'u', side: 'hostile' },
  ];
  const pairs = meleePairs(cs);
  eq('melee pairs', pairs.map(([p, q]) => p.id + q.id), ['ag', 'bg']);
  eq('engaged ids', engagedIds(pairs, [true, false]).sort(), ['a', 'g']);
}
// The melee marker: an effect whose one change prepare finds, capping Encounter and Running.
eq('melee effect', [meleeEffect('held').id, meleeEffect('held').timing, meleeEffect('flee').changes, meleeEffect('x')], [MELEE_EFFECT_ID, { kind: 'combat' }, [{ key: 'derived.melee', mode: 'override', value: 'flee' }], null]);
eq('melee mark of', [meleeMarkOf([{ name: 'Bless', changes: [{ key: 'bonuses.attack', value: 1 }] }, meleeEffect('held')]), meleeMarkOf([meleeEffect('flee')]), meleeMarkOf([]), meleeMarkOf(undefined)], ['held', 'flee', null, null]);
{
  const s40 = speedsOf({ base: 120 }, 'dolmenwood');
  const held = meleeSpeeds(s40, 'held');
  eq('melee speeds held', [held.encounter, held.running, held.exploration, held.melee, held.free], [20, 20, 120, 'held', 40]);
  const flee = meleeSpeeds(s40, 'flee');
  eq('melee speeds flee', [flee.encounter, flee.running, flee.melee], [40, 40, 'flee']);
  eq('melee speeds none', meleeSpeeds(s40, null), s40);
}
eq('homebrew combat movement', [homebrewOf(null).combatMovement, homebrewOf({ combatMovement: 'dolmenwood' }).combatMovement, homebrewOf({ combatMovement: 'x' }).combatMovement], ['free', 'dolmenwood', 'free']);
// Rules sets: Dolmenwood sets what it decides; the defaults (and a mix) are Custom.
eq('ruleset of defaults', rulesetOf(homebrewOf(null)), '');
const dwHb = homebrewOf(applyRuleset(homebrewOf(null), 'dolmenwood'));
eq('ruleset applied', [rulesetOf(dwHb), dwHb.movementRules, dwHb.checkRules, dwHb.combatMovement, dwHb.saves.preset], ['dolmenwood', 'dolmenwood', 'dolmenwood', 'dolmenwood', 'dolmenwood']);
eq('ruleset broken by one change', rulesetOf({ ...dwHb, checkRules: 'bx' }), '');
eq('ruleset keeps encumbrance', homebrewOf(applyRuleset(homebrewOf({ encumbranceRules: 'slots' }), 'dolmenwood')).encumbranceRules, 'slots');
eq('ruleset unknown', applyRuleset(dwHb, 'gurps'), dwHb);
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
const glamourMethod = runeHb.methods.find((m) => m.key === 'fairy-glamour');
eq('glamour defaults', [runeHb.sources.some((x) => x.key === 'glamour'), glamourMethod.acquisition, glamourMethod.preparation, glamourMethod.resource, glamourMethod.period], [true, 'all', 'none', 'unlimited', 'day']);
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

// ---- speed bonuses (effects on data.bonuses.speeds.*) ----
{
  const dw = speedsOf({ base: 120 }, 'dolmenwood');
  eq('speed bonus: none leaves them', withSpeedBonuses(dw, {}), dw);
  eq('speed bonus: TP −2, forced march follows', [withSpeedBonuses(dw, { travelPoints: -2 }).travelPoints, withSpeedBonuses(dw, { travelPoints: -2 }).forcedMarch], [6, 10]);
  const slow = speedsOf({ base: 30 }, 'dolmenwood'); // 2 TP, forced 3
  eq('speed bonus: TP to 0 leaves a forced march', [withSpeedBonuses(slow, { travelPoints: -2 }).travelPoints, withSpeedBonuses(slow, { travelPoints: -2 }).forcedMarch], [0, 1]);
  eq('speed bonus: never below 0', withSpeedBonuses(dw, { travelPoints: -50, encounter: -100 }).travelPoints + withSpeedBonuses(dw, { encounter: -100 }).encounter, 0);
  eq('speed bonus: forced march\'s own after', withSpeedBonuses(dw, { travelPoints: -2, forcedMarch: 1 }).forcedMarch, 11);
  const bx = speedsOf({ base: 120 }, 'bx');
  eq('speed bonus: B/X miles, forced march follows', [withSpeedBonuses(bx, { miles: -6 }).miles, withSpeedBonuses(bx, { miles: -6 }).forcedMarch], [18, 30]);
}

// ---- weather effects ----
eq('weather: defaults', weatherOf(null), { enabled: true, effects: [{ tag: 'wet', effect: null }, { tag: 'impeded', effect: null }, { tag: 'poor-visibility', effect: null }] });
eq('weather: tags cleaned, first kept', weatherOf({ effects: [{ tag: ' Poor Visibility ' }, { tag: 'poor-visibility', effect: { name: 'X', changes: [] } }, { tag: '' }] }).effects, [{ tag: 'poor-visibility', effect: null }]);
eq('weather: a kept effect stays', weatherOf({ effects: [{ tag: 'wet', effect: { id: 'e1', name: 'Soaked', changes: [{ path: 'a', mode: 'add', value: -1 }, null] } }] }).effects[0].effect, { id: 'e1', name: 'Soaked', changes: [{ path: 'a', mode: 'add', value: -1 }] });
eq('weather: a list is no effect', weatherOf({ effects: [{ tag: 'wet', effect: [] }] }).effects[0].effect, null);
eq('weather: in homebrew', homebrewOf(null).weather.effects.length, 3);
eq('weather: layer', [hasWeatherLayer({ data: { layers: [{ type: 'core.terrain' }, { type: 'osr.weather' }] } }), hasWeatherLayer({ data: { layers: [] } }), hasWeatherLayer(null)], [true, false, false]);
const soaked = weatherEffect('wet', { id: 'e1', name: 'Weather: Soaked', icon: '💧', changes: [{ path: 'a', mode: 'add', value: -1 }] }, 'Rain');
eq('weather: the kept effect, under the tag\'s id', [soaked.id, soaked.name, soaked.icon, soaked.changes.length, soaked.description], ['osr-weather-wet', 'Weather: Soaked', '💧', 1, "Today's weather: Rain."]);
eq('weather: the GM\'s description kept, a missing name made', [weatherEffect('poor-visibility', { description: 'Fog.', changes: [{ path: 'a' }] }).name, weatherEffect('wet', { description: 'Fog.', changes: [{ path: 'a' }] }).description], ['Weather: Poor visibility', 'Fog.']);
eq('weather: an effect that changes nothing, or is off', [weatherEffect('wet', { name: 'Nothing', changes: [] }), weatherEffect('wet', { disabled: true, changes: [{ path: 'a' }] }), weatherEffect('wet', null)], [null, null, null]);
const wd1 = weatherDiff({}, ['a', 'b'], [soaked]);
eq('weather diff: first time adds', [wd1.add.map(([a, e]) => `${a}:${e.id}`), wd1.remove], [['a:osr-weather-wet', 'b:osr-weather-wet'], []]);
const wd2 = weatherDiff(wd1.applied, ['a', 'b'], [soaked]);
eq('weather diff: nothing to do', [wd2.add.length, wd2.remove.length], [0, 0]);
const wd3 = weatherDiff(wd1.applied, ['b', 'c'], []);
eq('weather diff: weather gone, someone left', [wd3.add, wd3.remove.map((x) => x.join(':')).sort(), wd3.applied], [[], ['a:osr-weather-wet', 'b:osr-weather-wet'], {}]);
const changed = { ...soaked, name: 'Weather: Drenched' };
eq('weather diff: a changed effect is put on again', weatherDiff(wd1.applied, ['a'], [changed]).add.length === 1 && weatherDiff(wd1.applied, ['a'], [changed]).applied.a['osr-weather-wet'] === effectSignature(changed), true);

// ---- activities: recovery ----
eq('recovery: defaults', recoveryOf(null), { enabled: true, nightHeal: '1', restHeal: '1d3', wakeAt: '07:00' });
eq('recovery: cleaned', recoveryOf({ nightHeal: 'junk', restHeal: ' 1d4 + 1 ', wakeAt: '25:00' }), { enabled: true, nightHeal: '1', restHeal: '1d4+1', wakeAt: '07:00' });
eq('recovery: wake times', [wakeOf('6:30'), wakeOf('07:60'), wakeOf('x')], [{ hour: 6, minute: 30 }, null, null]);
const rcv = recoveryOf({ nightHeal: '1', restHeal: '1d3' });
eq('recovery: nights multiply a number', restHealing(rcv, { bedrest: false, days: 3 }), { formula: '1', fixed: 3, rolls: [] });
eq('recovery: bedrest rolls a day each', restHealing(rcv, { bedrest: true, days: 3 }), { formula: '1d3', fixed: 0, rolls: ['1d3', '1d3', '1d3'] });
eq('recovery: healing capped at max', [healedBy({ value: 5, max: 7 }, 4), healedBy({ value: 7, max: 7 }, 2), healedBy({ value: -2, max: 6 }, 3)], [2, 0, 3]);
eq('recovery: in activities', activitiesOf({}).recovery.enabled, true);
const dwRec = homebrewOf(applyRuleset(homebrewOf({ activities: { recovery: { wakeAt: '06:00' }, camping: { fireHours: 6 } } }), 'dolmenwood'));
eq('ruleset: recovery set, the rest kept', [dwRec.activities.recovery.nightHeal, dwRec.activities.recovery.wakeAt, dwRec.activities.camping.fireHours, rulesetOf(dwRec)], ['1', '06:00', 6, 'dolmenwood']);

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

// ---- activities: wilderness (fishing, foraging, hunting) ----
const wl = wildernessOf({ dayBonus: 99, pursuits: { fishing: { yield: ' 2D4 ', tables: [{ ref: 't1', name: 'Fishing: Edible Fish' }, { name: 'no ref' }], check: { kind: 'nope', dice: 'junk', target: 0 } }, hunting: { enabled: false, tables: [{ ref: 'b', name: 'Hunting: Game Animals — Bog' }, { ref: 'f', name: 'Hunting: Game Animals — Forest, Boggy', label: 'Wet woods' }] } } });
eq('wild: defaults', (({ enabled, dayBonus, suggest, perHp, distanceDice, distanceUnit }) => [enabled, dayBonus, suggest, perHp, distanceDice, distanceUnit])(wildernessOf(null)), [true, 2, true, { small: 1, medium: 2, large: 4 }, '1d4', 30]);
eq('wild: default yields and check', [wildernessOf(null).pursuits.fishing.yield, wildernessOf(null).pursuits.foraging.yield, wildernessOf(null).pursuits.hunting.yield, wildernessOf(null).pursuits.hunting.check], ['2d6', '1d6', '', { kind: 'skill', skill: 'Survival', score: 'wis', ability: '', modifier: 0, dice: '1d6', target: 6 }]);
eq('wild: settings cleaned', [wl.dayBonus, wl.pursuits.fishing.yield, wl.pursuits.fishing.tables.map((t) => [t.ref, t.label]), wl.pursuits.fishing.check.kind, wl.pursuits.fishing.check.dice, wl.pursuits.fishing.check.target, wl.pursuits.hunting.enabled], [10, '2d4', [['t1', 'Edible Fish']], 'skill', '1d6', 1, false]);
eq('wild: terrain labels from the tables\' names, unless given', wl.pursuits.hunting.tables.map((t) => t.label), ['Bog', 'Wet woods']);
eq('wild: in activities', activitiesOf({}).wilderness.pursuits.foraging.enabled, true);
eq('wild: table labels', [tableLabel('Hunting: Game Animals — Forest, Boggy'), tableLabel('Fishing: Edible Fish'), tableLabel('Fish'), tableLabel('')], ['Forest, Boggy', 'Edible Fish', 'Fish', 'Table']);
eq('wild: dice text', [diceText(' 2D6 '), diceText('1d6 + 1'), diceText('7'), diceText('lots', 'x'), diceText('')], ['2d6', '1d6+1', '7', 'x', '']);
eq('dice: totals of 2d6 + 1', [...diceTotals('2d6 + 1')].map(([t, p]) => [t, Math.round(p * 36)]).filter(([t]) => t === 3 || t === 8 || t === 13), [[3, 1], [8, 6], [13, 1]]);
eq('dice: not counted', [diceTotals('2d6 + 1d4'), diceTotals('junk'), diceTotals('11d6')], [null, null, null]);
eq('chance: a d6 needing 6, then 4 (a whole day)', [passChance('1d6', (t) => t >= 6), passChance('1d6', (t) => t >= 4), passChance('1d100', (t) => t <= 35), passChance('nope', () => true)], [0.166667, 0.5, 0.35, null]);
eq('chance: as text', [chanceText(0.166667), chanceText(1), chanceText(null)], ['17%', '100%', '']);
const hunters = [{ id: 'a', check: { chance: 0.5 } }, { id: 'b', check: { chance: 0.166667 } }, { id: 'c', check: { chance: 0.5 } }, { id: 'd', check: null }];
eq('chance: the best, ties and all', [bestChance(hunters), bestChance([{ id: 'x', check: { chance: null } }, { id: 'y', check: null }]), bestChance([])], [['a', 'c'], ['x'], []]);
eq('yield: a line\'s own', [tagYield(['wet', 'yield:2d4']), tagYield(['Yield: 3']), tagYield(['yield:lots']), tagYield(undefined)], ['2d4', '3', null, null]);
eq('quarry: from a line\'s text', [quarryText('Boar (1d6)'), quarryText('Red Deer (3d10)'), quarryText('A stag'), quarryText('Woad ( 4 )'), quarryText('')], [{ name: 'Boar', count: '1d6' }, { name: 'Red Deer', count: '3d10' }, { name: 'A stag', count: '1' }, { name: 'Woad', count: '4' }, null]);
const forage = findOf([{ depth: 0, range: '1–3', text: 'Fungi', link: { id: 't2', name: 'Foraging: Edible Fungi', type: 'core.table' }, roll: { formula: '1d20', total: 12 } }, { depth: 1, range: '12', text: 'Moonchook', tags: ['gourmet'] }]);
eq('find: the line under a linked table', [forage.text, forage.from, forage.link, forage.tags], ['Moonchook', 'Edible Fungi', null, ['gourmet']]);
const boar = findOf([{ depth: 0, range: '3', text: 'Boar', link: { id: 'archive:dolmenwood-mb/dmb-creature-1', name: 'Boar', type: 'osr.creature' }, count: 4, countFormula: '1d6' }]);
eq('find: a creature and how many', [boar.text, boar.link.type, boar.count, boar.countFormula, boar.from], ['Boar', 'osr.creature', 4, '1d6', '']);
eq('find: nothing came up', [findOf([]), findOf(undefined)], [null, null]);
eq('rations: by size, for each HP', [quarryRations(wl, 'small', 5), quarryRations(wl, 'medium', 13), quarryRations(wl, 'large', 20), quarryRations(wl, 'huge', 3), quarryRations(wl, 'large', -4)], [5, 26, 80, 6, 0]);
eq('rations: shared out evenly', [shareEvenly(7, ['a', 'b', 'c']), shareEvenly(2, ['a', 'b', 'c']), shareEvenly(0, ['a']), shareEvenly(5, [])], [{ a: 3, b: 2, c: 2 }, { a: 1, b: 1 }, {}, {}]);
eq('wild: a new one', (({ kind, stage, pursuit, day, table, check, find, rations }) => [kind, stage, pursuit, day, table, check, find, rations])(newWild({ pursuit: 'hunting', people: [], day: 1, table: 9 }, wl)), ['wilderness', 'check', 'hunting', true, 1, null, null, null]);
eq('wild: a suggestion', (({ kind, stage, pursuit, by }) => [kind, stage, pursuit, by])(newSuggestion({ pursuit: 'fishing', by: { id: 'u1', name: 'Ann', role: 'player' } })), ['wilderness', 'suggested', 'fishing', { id: 'u1', name: 'Ann' }]);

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
  const den5 = [{ id: 'cp', rate: 1 }, { id: 'sp', rate: 10 }, { id: 'ep', rate: 50 }, { id: 'gp', rate: 100 }, { id: 'pp', rate: 500 }];
  eq('loot: a stack worth', [stackValue({ denomination: 'sp', quantity: 7 }, { sp: 10 }), stackValue({ denomination: 'zz', quantity: 7 }, { sp: 10 })], [70, 0]);
  eq('loot: 80 gp, three full shares, whole gp', shareCoins(8000, [{ id: 'a', share: 1 }, { id: 'b', share: 1 }, { id: 'c', share: 1 }], 100), { amounts: { a: 2600, b: 2600, c: 2600 }, left: 200 });
  eq('loot: down to sp', shareCoins(8000, [{ id: 'a', share: 1 }, { id: 'b', share: 1 }, { id: 'c', share: 1 }], 10), { amounts: { a: 2660, b: 2660, c: 2660 }, left: 20 });
  eq('loot: a half-share retainer, a none', shareCoins(10000, [{ id: 'a', share: 1 }, { id: 'b', share: 1 }, { id: 'r', share: 0.5 }, { id: 'n', share: 0 }], 100), { amounts: { a: 4000, b: 4000, r: 2000, n: 0 }, left: 0 });
  eq('loot: thirds exactly', shareCoins(900, [{ id: 'a', share: 1 / 3 }, { id: 'b', share: 2 / 3 }], 100), { amounts: { a: 300, b: 600 }, left: 0 });
  eq('loot: who pays whom', coinTransfers({ a: 10000, b: 0, c: 500 }, { a: 3500, b: 3500, c: 3500 }), [{ from: 'a', to: 'b', amount: 3500 }, { from: 'a', to: 'c', amount: 3000 }]);
  eq('loot: what is over stays', coinTransfers({ a: 10000, b: 0 }, { a: 4000, b: 4000 }), [{ from: 'a', to: 'b', amount: 4000 }]);
  eq('loot: as coins', [valueText(2666, den5), valueText(0, den5), valueText(1234, den5.slice(0, 2))], ['26.66 gp', '0 gp', '123.4 sp']);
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

// Skill systems: every kind of roll the dials make.
{
  const ab = { str: { effective: 14, mod: 1 }, dex: { effective: 9, mod: 0 }, wis: { effective: 16, mod: 2 }, int: { effective: 12, mod: 0 } };
  const preset = (k, extra = {}) => skillSystemOf({ ...SKILL_PRESETS[k].dials, skills: SKILL_PRESETS[k].skills.map(([key, name, attribute, locked]) => ({ key, name, attribute, locked })), ...extra });
  // Dolmenwood: d6, 6 untrained, each rank one lower.
  const dw = preset('dolmenwood');
  eq('d6 targets 6, 5, 4', [0, 1, 2].map((rank) => skillCheck(dw, dw.skills[0], { rank }).display), ['6+', '5+', '4+']);
  eq('d6: rolls the die alone', skillCheck(dw, dw.skills[0], { rank: 2 }).formula, '1d6');
  eq('d6: a +1 modifier lowers the target', skillCheck(dw, dw.skills[0], { rank: 1, modifier: 1 }).target, 4);
  // Thief skills from a class's values by level (stored by level on the class's line), with % shown.
  const classTable = { 3: { locks: 20 }, 1: { climb: 87, locks: 10, hear: '' } };
  eq('a class table as rows: sorted, blanks dropped', tableRows(classTable), [{ level: 1, values: { climb: 87, locks: 10 } }, { level: 3, values: { locks: 20 } }]);
  eq('a class line keeps its table', skillPointLines([{ system: 'thief', table: classTable }])[0].table.length, 2);
  eq('the system holds no table of its own', preset('thief', { table: [{ level: 1, values: { climb: 1 } }] }).table, []);
  const th = withTable(preset('thief'), tableRows(classTable), 'auto');
  eq('a class line says how it advances (skill points unless it says)', skillPointLines([{ system: 'a', advancement: 'auto' }, { system: 'b' }]).map((l) => l.advancement), ['auto', 'points']);
  eq('d%: the table by level', [skillCheck(th, th.skills[0], { level: 2 }).display, tableValue(th, 'locks', 2), tableValue(th, 'locks', 5)], ['87%', 10, 20]);
  eq('d%: the table counts as trained', skillCheck(th, th.skills[0], { level: 1 }).trained, true);
  eq('automatic: ranks count for nothing', skillCheck(th, th.skills[0], { level: 2, rank: 3 }).display, '87%');
  const thView = systemView({ id: 't', name: 'Thief', data: { ...th, ranks: { climb: 2 }, points: 4 } }, { level: 1, table: th.table, advancement: 'auto' });
  eq('automatic: no ranks, points or cap on the sheet', [thView.usesRanks, thView.points, thView.cap, thView.all[0].canRaise], [false, 0, null, false]);
  const pts = withTable(skillSystemOf({ ...th, advancement: 'points', perRank: 5 }), th.table);
  eq('skill points: the level table is not read', [skillCheck(pts, pts.skills[0], { level: 2 }).trained, skillCheck(pts, pts.skills[0], { level: 2, rank: 2 }).display], [false, '6%']);
  const recView = systemView({ id: 'p', name: 'Thief', data: { ...pts, ranks: { climb: 1, locks: 3 } } }, { level: 3, table: tableRows({ 1: { climb: 1, locks: 1 }, 3: { climb: 2, locks: 2 } }) });
  eq('skill points: the class table recommends ranks', [recView.all[0].recommended, recView.all[4].recommended, recView.all[2].recommended], ['rank 2', null, null]);
  eq('advancement defaults to skill points', skillSystemOf({}).advancement, 'points');
  // SWN: 2d6 + skill + attribute, untrained -1, level-0 is the first rank.
  const swn = preset('swn');
  const notice = swn.skills[0];
  eq('SWN untrained: -1 + WIS 2', skillCheck(swn, notice, { abilities: ab }).formula, '2d6 + 1');
  eq('SWN level-0 (rank 1): WIS only', skillCheck(swn, notice, { rank: 1, abilities: ab }).formula, '2d6 + 2');
  eq('SWN level-1 (rank 2)', skillCheck(swn, notice, { rank: 2, abilities: ab }).bonus, 3);
  eq('SWN: a suggested attribute can be swapped', skillCheck(swn, notice, { rank: 1, abilities: ab, attribute: 'str' }).bonus, 1);
  eq('SWN: against the difficulty given', skillCheck(swn, notice, { abilities: ab, dc: '9' }).target, 9);
  // d20 + rank + attribute: Athletics is always STR.
  const d20 = preset('d20');
  eq('a locked attribute stays', skillCheck(d20, d20.skills[0], { rank: 2, abilities: ab, attribute: 'wis' }).attribute, 'str');
  eq('d20 + rank 2 + STR 1', skillCheck(d20, d20.skills[0], { rank: 2, abilities: ab }).formula, '1d20 + 3');
  // Roll under the attribute.
  const under = preset('under');
  eq('d20 under STR 14, +1 a rank', [0, 1].map((rank) => skillCheck(under, under.skills[0], { rank, abilities: ab }).display), ['≤ 14', '≤ 15']);
  eq('roll under, no attribute chosen', skillCheck(under, { key: '', name: 'Untrained', attribute: '', locked: false, base: null }, { abilities: ab }).display, '≤ attribute');
  // Caps: the most ranks, and by level.
  const capped = skillSystemOf({ maxRank: 4, caps: [{ level: 1, max: 1 }, { level: 3, max: 2 }] });
  eq('caps by level', [rankCap(capped, 1), rankCap(capped, 2), rankCap(capped, 3), rankCap(capped, 9)], [1, 1, 2, 2]);
  eq('no caps: no limit', rankCap(skillSystemOf({}), 5), Infinity);
  // The sheet's view: untrained skills folded into one row.
  const view = systemView({ id: 's', name: 'Skills', data: { ...SKILL_PRESETS.swn.dials, skills: SKILL_PRESETS.swn.skills.map(([key, name, attribute]) => ({ key, name, attribute })), ranks: { notice: 1 }, points: 2 } }, { level: 1, abilities: ab });
  eq('folded: Notice shows, the rest in one row', [view.rows.map((r) => r.key), view.untrained.untrainedSkills.length, view.all.length], [['notice'], 5, 6]);
  eq('a point and under the cap: can raise', view.rows[0].canRaise, true);
  // Points from a class, formulas allowed.
  const line = skillPointLines([{ system: 'Thief skills', first: '4', perLevel: '@int + 1' }, { system: '' }])[0];
  const F = { resolve: resolveVars, evaluate: evaluateArithmetic };
  eq('points: first level, then by formula', [pointsAt(line, 1, { int: 2 }, F), pointsAt(line, 2, { int: 2 }, F), pointsAt({ perLevel: 'nonsense' }, 2, {}, F)], [4, 3, 0]);

  // Effects on skills, by key: a bonus always stacks, a floor is "at least", the better one.
  const fx = [{ name: 'Elf', changes: [{ key: 'data.bonuses.skillFloor.listen', mode: 'add', value: 5 }] }, { name: 'Keen ears', changes: [{ key: 'bonuses.skill.listen', value: '1' }, { key: 'bonuses.skill.Bad Key', value: 1 }, { key: 'bonuses.skill.search', mode: 'multiply', value: 2 }] }];
  eq('boosts from effects, by key', skillBoostsOf(fx), { listen: { bonus: [{ label: 'Keen ears', value: 1 }], floor: [{ label: 'Elf', value: 5 }] } });
  eq('modes: At least / Set to make a floor (either key), Add on skill a bonus, Multiply / At most nothing', skillBoostsOf([{ name: 'A', changes: [
    { key: 'data.bonuses.skill.listen', mode: 'upgrade', value: 5 }, { key: 'data.bonuses.skill.search', mode: 'override', value: 4 }, { key: 'data.bonuses.skillFloor.survival', mode: 'override', value: 5 },
    { key: 'data.bonuses.skill.climb', mode: 'add', value: 1 }, { key: 'data.bonuses.skill.hide', mode: 'multiply', value: 2 }, { key: 'data.bonuses.skillFloor.hide', mode: 'downgrade', value: 2 }] }]),
    { listen: { bonus: [], floor: [{ label: 'A', value: 5 }] }, search: { bonus: [], floor: [{ label: 'A', value: 4 }] }, survival: { bonus: [], floor: [{ label: 'A', value: 5 }] }, climb: { bonus: [{ label: 'A', value: 1 }], floor: [] } });
  const listen = dw.skills.find((k) => k.key === 'listen');
  const elf = { bonus: [], floor: [{ label: 'Elf', value: 5 }] };
  eq('d6: the Elf floor makes untrained Listen 5+', skillCheck(dw, listen, { boost: elf }).display, '5+');
  eq('d6: ranks better than the floor win (rank 2: 4+)', skillCheck(dw, listen, { rank: 2, boost: elf }).display, '4+');
  eq('d6: the floor shows as the base part', skillCheck(dw, listen, { boost: elf }).parts, [{ label: 'Elf (at least)', value: 5, base: true }]);
  eq('d6: a bonus stacks on the floor (and a +1 modifier)', skillCheck(dw, listen, { boost: { ...elf, bonus: [{ label: 'Keen ears', value: 1 }] }, modifier: 1 }).target, 3);
  eq('a boosted skill is boosted', [skillCheck(dw, listen, { boost: elf }).boosted, skillCheck(dw, listen).boosted], [true, false]);
  const swnNotice = swn.skills[0];
  eq('2d6: a floor of +2 lifts untrained (-1 + WIS 2 = +1) to +2, a bonus adds', [skillCheck(swn, swnNotice, { abilities: ab, boost: { bonus: [], floor: [{ label: 'X', value: 2 }] } }).bonus, skillCheck(swn, swnNotice, { abilities: ab, boost: { bonus: [{ label: 'Y', value: 1 }], floor: [] } }).bonus], [2, 2]);
  const thPct = withTable(preset('thief'), [], 'auto');
  eq('%: a floor raises the chance (roll under), a bonus adds', skillCheck(thPct, thPct.skills[0], { boost: { bonus: [{ label: 'B', value: 5 }], floor: [{ label: 'F', value: 30 }] } }).display, '35%');
  // The same skill in two systems shows once, where it's better.
  const general = systemView({ id: 'g', name: 'Dolmenwood Skills', data: { ...SKILL_PRESETS.dolmenwood.dials, compressUntrained: true, skills: SKILL_PRESETS.dolmenwood.skills.map(([key, name]) => ({ key, name })) } }, { boosts: { listen: elf } });
  const bard = systemView({ id: 'b', name: 'Bard Skills', data: { ...SKILL_PRESETS.dolmenwood.dials, skills: [{ key: 'listen', name: 'Listen' }, { key: 'music', name: 'Music' }] } }, { advancement: 'auto', table: [{ level: 1, values: { listen: 4, music: 5 } }], boosts: { listen: elf } });
  eq('untrained but boosted: not folded (Listen 5+ has its own row)', [general.rows.map((r) => r.key), general.untrained.untrainedSkills.map((k) => k.key)], [['listen'], ['search', 'survival']]);
  const [g2, b2] = dedupeSkills([general, bard]);
  eq('Listen shows in the Bard list (trained, 4+), not the general one', [g2.rows.map((r) => r.key), b2.rows.map((r) => r.key), g2.all.find((r) => r.key === 'listen').elsewhere], [[], ['listen', 'music'], 'Bard Skills']);
  eq('the general list keeps its other untrained skills folded', g2.untrained.untrainedSkills.map((k) => k.key), ['search', 'survival']);
  const [g3] = dedupeSkills([general, { ...bard, all: bard.all.map((r) => ({ ...r, trained: false })), applyTo: 'roll' }]);
  eq('rolled differently and both untrained: the first keeps it', g3.rows.map((r) => r.key), ['listen']);
  // Leftover placeholder keys (skill-1, skill-2: skills renamed from "Skill 1"): across systems they're
  // known by name, so every system's first skill isn't one skill.
  const dwDials = SKILL_PRESETS.dolmenwood.dials;
  const genP = systemView({ id: 'g', name: 'General', data: { ...dwDials, skills: [{ key: 'skill-1', name: 'Listen' }, { key: 'skill-2', name: 'Search' }, { key: 'skill-3', name: 'Survival' }] } },
    { boosts: { listen: { bonus: [], floor: [{ label: 'Elf', value: 5 }] }, search: { bonus: [], floor: [{ label: 'Elf', value: 5 }] } } });
  const bardP = systemView({ id: 'b', name: 'Bard Skills', data: { ...dwDials, skills: [{ key: 'skill-1', name: 'Decipher Document' }, { key: 'skill-2', name: 'Legerdemain' }, { key: 'skill-3', name: 'Listen' }] } },
    { advancement: 'auto', table: [{ level: 1, values: { 'skill-1': 6, 'skill-2': 6, 'skill-3': 5 } }], boosts: { listen: { bonus: [], floor: [{ label: 'Elf', value: 5 }] }, search: { bonus: [], floor: [{ label: 'Elf', value: 5 }] } } });
  eq('placeholder keys: refs from names; the class table still by key', [genP.all.map((r) => r.ref), bardP.all.map((r) => [r.ref, r.display])], [['listen', 'search', 'survival'], [['decipher-document', '6+'], ['legerdemain', '6+'], ['listen', '5+']]]);
  eq('the Elf floor reaches Listen and Search, not Decipher Document', [genP.all.map((r) => r.display), bardP.all[0].boosted], [['5+', '5+', '6+'], false]);
  const [gD, bD] = dedupeSkills([genP, bardP]);
  eq('only Listen is shared (in the Bard list: trained by the table); Search and Survival stay in General', [gD.all.filter((r) => r.elsewhere).map((r) => r.name), bD.all.filter((r) => r.elsewhere).length], [['Listen'], 0]);
}

// ---- the GM's console: places, time left, the day's turns, plain timers ----
{
  eq('console: a place ref keys map, layer and place', placeRef('m1', 'L2', '12,5'), 'osr:place:m1/L2/12,5');
  eq('console: a place tag has no stray levels', placeTag('North / South', 'Room  3'), 'location/North - South/Room 3');
  const at = { cell: { col: 12, row: 5, label: '1205' }, places: [
    { layerId: 'L2', layerType: 'core.data-source', layerName: 'Hexes', mode: 'grid', place: { id: '12,5', name: '1205' }, link: 'n1', linkName: 'Gorthstone' },
    { layerId: 'Z', layerType: 'tm.town', layerName: 'Town', mode: 'zones', place: { id: 'z1', name: 'Market' }, link: null },
  ] };
  eq('console: Journal link places, not package zones', placesOf('m1', at).map((p) => [p.key, p.name, p.link]), [['osr:place:m1/L2/12,5', '1205', 'n1']]);
  eq('console: a bare cell when no Journal link layer', placesOf('m1', { cell: { col: 3, row: 4, label: '' }, places: [] }).map((p) => [p.key, p.name]), [['osr:place:m1/cell/3,4', 'Cell 3, 4']]);
  eq('console: no grid, no places', placesOf('m1', { cell: null, places: [] }), []);
  eq('console: durations by turns, hours, days', [0, 30, 300, 600, 1800, 2100, 3600, 5400, 86400, 86400 + 6 * 3600].map(durationText),
    ['now', '30 s', '5 min', '1 turn', '3 turns', '3 turns 5 min', '1 h', '1 h 3 turns', '1 day', '1 day 6 h']);
  eq('console: what an effect has left', [{ remaining: { seconds: 1200 } }, { remaining: { rounds: 1 } }, { remaining: { combat: true } }, { remaining: { combat: true, rounds: 3 } }].map(remainingText),
    ['2 turns', '1 round', 'until the combat ends', 'until the combat ends (3 rounds at most)']);
  eq('console: fuel next used', [nextUseText({ nextUse: { seconds: 600 } }), nextUseText({})], ['uses more in 1 turn', '']);
  const dt = dayTurns({ clock: 100000, date: { hour: 3, minute: 46, second: 40 } });
  eq('console: the day starts back from the hour', [dt.dayStart, dt.hour, dt.turn], [100000 - (3 * 3600 + 46 * 60 + 40), 3, 4]);
  eq('console: a turn ends', turnEnd(0, 2, 5), 3 * 3600);
  eq('console: timer lengths', [timerSeconds(6, 'turn'), timerSeconds('2', 'hour'), timerSeconds(0, 'turn'), timerSeconds(3, 'fortnight')], [3600, 7200, 0, 0]);
  const timers = [{ id: 'a', endsAt: 100 }, { id: 'b', endsAt: 200 }, { id: 'c', endsAt: 50, done: true }];
  const s1 = settleTimers(timers, 150);
  eq('console: timers run out as the clock passes them', [s1.ended.map((t) => t.id), s1.timers.map((t) => !!t.done), s1.changed], [['a'], [true, false, true], true]);
  const s2 = settleTimers(s1.timers, 40);
  eq('console: going back starts them again', [s2.ended.length, s2.timers.map((t) => !!t.done)], [0, [false, false, false]]);
  eq('console: nothing to change', settleTimers(s2.timers, 40).changed, false);
  eq('console: timers kept by party', [timerKey('p1'), timerKey(null)], ['p1', '_']);
}


// A give step: an item outright, no table, no roll modifier; the builder has its result already.
{
  const g = stepOf({ kind: 'give', item: 'archive:pkg.osr/thieves-tools', quantity: '3', bonus: '@classlevel', kit: true });
  eq('give step', [g.kind, g.item, g.quantity, isGiveStep(g), stepHasModifier(g)], ['give', 'archive:pkg.osr/thieves-tools', 3, true, false]);
  eq('give step quantity floor', stepOf({ kind: 'give' }).quantity, 1);
  const cfg = builderConfigOf({ equipment: 'kit' });
  const steps = creationSteps(cfg, { classRecipe: { steps: [g, { kind: 'roll', table: 't' }] } });
  const draft = { steps, results: { [steps[0].key]: { lines: [] } } };
  eq('give step not to do', stepsToDo(cfg, draft).map((s) => s.kind), ['roll']);
}

// ---- creature attack routines and uses (shared/creature-attacks.js) ----
{
  const rows = [
    { attackName: 'Claw', numAttacks: 2, attackGroup: 'Melee' },
    { attackName: 'Bite', attackGroup: 'Melee' },
    { attackName: 'Breath', attackGroup: '', usesMax: 3, usesPeriod: 'day' },
    { attackName: 'Tail', attackGroup: ' ' },
  ].map((r, i) => ({ ...r, i }));
  eq('routines: group, then standalones', routinesOf(rows).map((r) => [r.group, r.rows.length]), [['Melee', 2], ['@2', 1], ['@3', 1]]);
  eq('group names', groupNames(rows), ['Melee']);
  eq('uses label', attackUsesLabel(rows[2]), '3/3 a day');
  eq('unlimited', usesOf(rows[0]), null);
  const used = useRows(rows, [2, 2, 0], { id: 'c1', round: 4 });
  eq('two uses', used.rows[2].usesUsed, 2);
  eq('none spent', used.spent, []);
  const recharge = [{ usesMax: 1, usesUsed: 1, usesPeriod: 'recharge', rechargeRounds: 2, usedCombat: 'c1', usedRound: 4 }];
  eq('recharge not yet', refreshRows(recharge, { round: 5, combatId: 'c1' }), null);
  eq('recharge due', refreshRows(recharge, { round: 6, combatId: 'c1' })[0].usesUsed, 0);
  eq('recharge other combat', refreshRows(recharge, { round: 9, combatId: 'c2' }), null);
  eq('encounter end refreshes recharge', refreshRows(recharge, { encounter: true })[0].usesUsed, 0);
  eq('day passes', refreshRows(used.rows, { periods: ['day'] })[2].usesUsed, 0);
  eq('week leaves day', refreshRows(used.rows, { periods: ['week'] }), null);
  eq('spent use refused', useRows([{ usesMax: 1, usesUsed: 1 }], [0]).spent, [0]);
}
{
  // weapons in routines; spells' casts and the creature's refresh
  const rows = [{ attackName: 'Bite', attackGroup: 'Melee', i: 0 }, { weaponId: 'w1', attackGroup: 'Melee' }, { weaponId: 'w2', attackGroup: '' }];
  eq('weapon joins a routine', routinesOf(rows).map((r) => [r.group, r.rows.length]), [['Melee', 2], ['@w:w2', 1]]);
  eq('spell casts', spellCasts({ id: 's', data: { casts: 3 } }, { s: 1 }), { max: 3, used: 1, left: 2 });
  eq('spell casts default 1', spellCasts({ id: 's', data: {} }, {}).left, 1);
  const data = { spellRefresh: 'week', spellsUsed: { s: 1 }, specialAbilities: [{ name: 'Breath', usesMax: 1, usesUsed: 1, usesPeriod: 'recharge', rechargeRounds: 3, usedCombat: 'c', usedRound: 1 }] };
  eq('day: nothing', refreshCreatureData(data, { periods: ['day'] }), null);
  eq('week: spells back', refreshCreatureData(data, { periods: ['week'] }).spellsUsed, {});
  eq('round 4: breath back', refreshCreatureData(data, { round: 4, combatId: 'c' }).specialAbilities[0].usesUsed, 0);
  eq('encounter: spells stay (weekly)', refreshCreatureData(data, { encounter: true }).spellsUsed, undefined);
}
{
  // attacks a round
  const claw = { attackName: 'Claw', numAttacks: 2, attackGroup: 'Melee', i: 0 };
  const bite = { attackName: 'Bite', attackGroup: 'Melee', i: 1 };
  const sword = { weaponId: 'w1', attackGroup: '' };
  const data = { weaponAttacks: { w1: 2 }, attacksUsed: { a0: 1 } };
  eq('keys', [attackKey(claw), attackKey(sword)], ['a0', 'w:w1']);
  eq('weapon per round', perRoundOf(sword, data.weaponAttacks), 2);
  eq('weapon default 1', perRoundOf(sword, {}), 1);
  eq('claw left', attacksLeft(claw, data), { max: 2, used: 1, left: 1 });
  const routines = routinesOf([claw, bite, sword]);
  eq('started routine', startedRoutine(routines, data), 'Melee');
  eq('routine left', routineLeft(routines[0], data), 2);
  eq('round clears attacks', refreshCreatureData(data, { round: 2, combatId: 'c' }).attacksUsed, {});
  eq('day leaves attacks', refreshCreatureData(data, { periods: ['day'] }), null);
}
{
  // a weapon's attack settings on a creature
  eq('weapon settings', weaponSettings({ w: { perRound: 2, bonus: 3, effect: 'Poison' } }, 'w'), { perRound: 2, bonus: 3, effect: 'Poison' });
  eq('weapon settings unset', weaponSettings({}, 'w'), { perRound: 1, bonus: null, effect: '' });
  eq('weapon settings: a bare number is per round', weaponSettings({ w: 3 }, 'w').perRound, 3);
  eq('per round from settings', perRoundOf({ weaponId: 'w' }, { w: { perRound: 2 } }), 2);
}

// ---- surprise (shared/surprise.js) ----
{
  eq('surprise default', surpriseOf(null), { chance: 2, die: 6 });
  eq('surprise chance kept under the die', surpriseOf({ chance: 9, die: 8 }), { chance: 7, die: 8 });
  eq('surprise odd die falls back', surpriseOf({ chance: 3, die: 7 }), { chance: 3, die: 6 });
  eq('surprise by', [surpriseByOf('individual'), surpriseByOf('none'), surpriseByOf('x')], ['individual', 'none', 'side']);
  eq('surprised on 2-in-6', [1, 2, 3].map((f) => isSurprised(f, 2)), [true, true, false]);
  eq('ambush adds one', isSurprised(3, 2, true), true);
  const cs = [
    { id: 'a', side: 'friendly' }, { id: 'b', side: 'friendly' },
    { id: 'g', side: 'hostile' }, { id: 'h', side: 'hostile' }, { id: 'x', side: 'hostile', defeated: true },
  ];
  eq('roll keys', [rollKey(cs[0], 'side'), rollKey(cs[0], 'individual'), rollKey({ id: 'n' }, 'side')], ['side:friendly', 'c:a', 'c:n']);
  const party = { marks: { 'side:friendly': { state: 'surprised' }, 'side:hostile': { state: 'ready' } } };
  eq('a surprised side sits out', surprisedIds(cs, party, 'side'), ['a', 'b']);
  const both = { marks: { 'side:friendly': { state: 'surprised' }, 'side:hostile': { state: 'surprised' } } };
  eq('every side surprised', everySideSurprised(cs, both, 'side'), true);
  eq('every side surprised: nobody sits out', surprisedIds(cs, both, 'side'), []);
  eq('unaware sits out anyway', surprisedIds(cs, { ...both, unaware: ['g'] }, 'side'), ['g']);
  eq('unaware in an aware side', surprisedIds(cs, { marks: { 'side:friendly': { state: 'aware' } }, unaware: ['b'] }, 'side'), ['b']);
  const each = { marks: { 'c:a': { state: 'surprised' }, 'c:b': { state: 'ready' }, 'c:g': { state: 'surprised' }, 'c:h': { state: 'surprised' } } };
  eq('individual', surprisedIds(cs, each, 'individual'), ['a', 'g', 'h']);
  eq('individual: a side half surprised is not every side', everySideSurprised(cs, each, 'individual'), false);
  eq('one side alone is never every side', everySideSurprised([cs[0]], { marks: { 'side:friendly': { state: 'surprised' } } }, 'side'), false);
  eq('nothing rolled', surprisedIds(cs, null, 'side'), []);
  eq('distance indoors', distanceRoll('indoors', false), { dice: '2d6', unit: 10, formula: '2d6 * 10' });
  eq('distance outdoors, both surprised', distanceRoll('outdoors', true).formula, '1d4 * 30');
  // In round 1 a roll counts while someone it covers is done for Surprise (stepping back undoes both).
  const r1 = { round: 1, combatants: cs, used: { a: { done: ['surprise'] } } };
  eq('live: a done side keeps its roll', Object.keys(liveRecord(r1, party, 'side').marks), ['side:friendly']);
  eq('live: the presser counts as done', Object.keys(liveRecord(r1, party, 'side', ['g']).marks), ['side:friendly', 'side:hostile']);
  eq('live: unaware only while done', liveRecord(r1, { unaware: ['a', 'g'] }, 'side').unaware, ['a']);
  eq('live: other rounds as kept', Object.keys(liveRecord({ ...r1, round: 2 }, party, 'side').marks).length, 2);
  eq('skips to write', skipChanges(r1, party, 'side'), { skip: ['a', 'b'], unskip: [] });
  const skipped = { ...r1, skips: [{ combatantIds: ['a', 'b'], round: 1, until: 1, reason: 'Surprised' }, { combatantIds: ['h'], round: 1, until: 1, reason: 'Sits out' }] };
  eq('every side surprised takes them back', skipChanges(skipped, both, 'side'), { skip: [], unskip: ['a', 'b'] });
  eq('skips already right', skipChanges(skipped, party, 'side'), { skip: [], unskip: [] });
  eq('dolmenwood sets surprise', [applyRuleset(homebrewOf(null), 'dolmenwood').surpriseBy, rulesetOf(homebrewOf({ ...applyRuleset(homebrewOf(null), 'dolmenwood'), surpriseBy: 'none' }))], ['side', '']);
}

// ---- retainers (shared/retainers.js) ----
{
  eq('retainer rules default', retainersOf(null), { start: 'bx', visible: false, leaves: false });
  eq('retainer rules cleaned', retainersOf({ start: 'x', visible: 'yes', leaves: true }), { start: 'bx', visible: false, leaves: true });
  eq('loyalty kept 2-12', [loyaltyOf(15), loyaltyOf(0), loyaltyOf('9'), loyaltyOf(null), loyaltyOf('')], [12, 2, 9, 7, 7]);
  eq('B/X loyalty by CHA', [3, 4, 5, 6, 8, 9, 12, 13, 15, 16, 17, 18].map((score) => startingLoyalty({ score }, 'bx')), [4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10]);
  eq('Dolmenwood loyalty: 7 + CHA modifier', [startingLoyalty({ score: 16, mod: 2 }, 'dolmenwood'), startingLoyalty({ score: 4, mod: -2 }, 'dolmenwood')], [9, 5]);
  eq('no CHA (a creature employer): 7', [startingLoyalty(null, 'bx'), startingLoyalty({ score: 0 }, 'dolmenwood')], [7, 7]);
  eq('retainer data cleaned', retainerDataOf({ loyalty: 20, notes: 5 }), { loyalty: 12, notes: '', employerId: '' });
  eq('loyalty check: 2d6 at or under', [loyaltyPassed(7, 7), loyaltyPassed(8, 7), loyaltyPassed(8, 7, 1), loyaltyPassed(7, 7, -1)], [true, false, true, false]);
  eq('reached employer', [reachedEmployer(3, 3), reachedEmployer(2, 3), reachedEmployer(4, 3), reachedEmployer(0, 0)], [true, false, true, false]);
  const before = [{ actorId: 'r1', role: 'retainer', with: 'm1' }, { actorId: 'r2', role: 'retainer', with: 'm1' }, { actorId: 'h', role: 'mount', with: 'm1' }];
  const after = [{ actorId: 'r2', role: 'retainer', with: 'm2' }, { actorId: 'r3', role: 'retainer', with: 'm1' }, { actorId: 'h', role: 'retainer', with: 'm1' }];
  eq('retainer changes', retainerChanges(before, after), { hired: ['r3', 'h'], released: ['r1'], moved: ['r2'] });
  eq('retainer changes from nothing', retainerChanges(undefined, before), { hired: ['r1', 'r2'], released: [], moved: [] });
  eq('employer of', [employerOf(after, 'r2'), employerOf(after, 'x')], ['m2', '']);
  const dw = homebrewOf(applyRuleset(homebrewOf({ retainers: { visible: true } }), 'dolmenwood'));
  eq('dolmenwood sets retainers, keeps who sees loyalty', dw.retainers, { start: 'dolmenwood', visible: true, leaves: true });
  eq('dolmenwood still matched with players seeing loyalty', rulesetOf(dw), 'dolmenwood');
}

console.log(failures ? `${failures} failed` : 'OK');
process.exit(failures ? 1 : 0);
