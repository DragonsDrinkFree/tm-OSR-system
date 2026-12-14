// The Home Brew window (the Foundry original's module/apps/homebrew-settings.mjs, homebrew-*.hbs) and Currency menu,
// as the system's settings page: Tavern Moot draws it in the system's section of the Game System page,
// for the GM, sized to its content (ADR 0110). The registries live in the package store's `homebrew`
// area (GM writes, everyone reads), where the sheets and the rules script read them live. Every change
// saves at once; rows without a key are dropped and keys are slugified, as in the original.
import { CASTING_ACQUISITIONS, CASTING_PREPARATIONS, CASTING_RESOURCES, METHOD_PERIODS, INITIATIVE_STYLES, INITIATIVE_MODS, INITIATIVE_TIES, SAVES, SAVE_PRESETS, SAVE_NAMINGS, slugify } from '../shared/config.js';
import { homebrewOf, HOMEBREW_DEFAULTS, evaluateArithmetic, creatureSaveTable, savesOf } from '../shared/magic.js';
import { MOVEMENT_RULES, COMBAT_MOVEMENT, speedsOf, speedsLine, exploredMultiplierOf } from '../shared/movement.js';
import { RULESETS, rulesetOf, applyRuleset } from '../shared/rulesets.js';
import { SURPRISE_BY, SURPRISE_DICE, surpriseOf, surpriseByOf } from '../shared/surprise.js';
import { LOYALTY_STARTS, retainersOf } from '../shared/retainers.js';
import { CHECK_RULES, checkRulesHint } from '../shared/checks.js';
import { ENCUMBRANCE_RULES, WEIGHT_UNITS } from '../shared/encumbrance.js';
import { validScoreFormula } from '../shared/builder.js';
import { esc, icon, options, toast, guard } from './lib.js';
import { activitiesOf } from '../shared/activities.js';
import { currencyProblems, treasureLogOf, TREASURE_LOG_WHO, TREASURE_LOG_EVENTS } from '../shared/currency.js';
import { activitiesTab, wireActivities, changeActivity, activityAction, activitiesDefaults } from './homebrew-activities.js';
import { weatherTab, changeWeather, weatherAction } from './homebrew-weather.js';
import { weatherOf } from '../shared/weather.js';

let hb = homebrewOf(null);
let tab = 'magic';
let isGM = false;
// Which Spellcasting sections are open. Sources starts open; the long lists start closed so the page
// stays short (its frame grows to fit it, up to a limit).
const openSections = new Set(['sources']);
const sectionOpen = (k) => (openSections.has(k) ? ' open' : '');
const root = () => document.getElementById('sheet');

const TABS = [['general', 'General'], ['characters', 'Characters'], ['magic', 'Spellcasting'], ['combat', 'Combat'], ['creatures', 'Creatures'], ['activities', 'Activities'], ['weather', 'Weather'], ['currency', 'Currency']];
const row = (registry, index, inner) => `<div class="hb-row" data-registry="${registry}" data-index="${index}">${inner}<a class="row-remove" data-action="removeRow" title="Delete">${icon('trash')}</a></div>`;
const keyLabel = (r) => `<input class="hb-key" type="text" data-key="key" value="${esc(r.key)}" placeholder="Key" /><input class="hb-label" type="text" data-key="label" value="${esc(r.label)}" placeholder="Name" />`;
const add = (registry, label) => `<button type="button" class="hb-add" data-action="addRow" data-registry="${registry}">${icon('plus')} ${label}</button>`;
const none = '<p class="empty-hint">None.</p>';

function magic() {
  return `<div class="homebrew-settings-body"><p class="hint">The world's magic: Sources (arcane, divine…), the schools or spheres that belong to each, the Casting Methods classes pick from, and the Score Tables they read. Classes and spells refer to these by key.</p>
  <details class="hb-section" data-sync="sources"${sectionOpen('sources')}><summary>Sources</summary><p class="hint">Kinds of magic a spell can belong to and a casting system draws on.</p>
    ${hb.sources.map((s, i) => row('sources', i, keyLabel(s))).join('') || none}${add('sources', 'Add source')}</details>
  <details class="hb-section" data-sync="tags"${sectionOpen('tags')}><summary>Schools / Spheres</summary><p class="hint">Tags a spell carries; each belongs to one Source. Class access rules grade them Full, Limited or Barred.</p>
    ${hb.tags.map((t, i) => row('tags', i, `${keyLabel(t)}<select class="hb-source" data-key="source">${options(hb.sources, t.source)}</select>`)).join('') || none}${add('tags', 'Add school / sphere')}</details>
  <details class="hb-section" data-sync="methods"${sectionOpen('methods')}><summary>Casting Methods</summary><p class="hint">How a caster gets spells (all, known, spellbook, granted), whether they prepare, what casting spends (slots, a pool, nothing, each spell's own uses) and when it refreshes. Granted spells have no limit and may be granted more than once. Spending Per spell gives each spell its own uses (the class's table). Refreshing Per spell gives each spell level its own period by casting level, from the class's Refresh table.</p>
    ${hb.methods.map((m, i) => `<fieldset class="hb-method" data-registry="methods" data-index="${i}">${row('methods', i, keyLabel(m))}<div class="hb-dials" data-registry="methods" data-index="${i}">
      <label>Acquisition <select data-key="acquisition">${options(CASTING_ACQUISITIONS, m.acquisition)}</select></label>
      <label>Preparation <select data-key="preparation">${options(CASTING_PREPARATIONS, m.preparation)}</select></label>
      <label>Spends <select data-key="resource">${options(CASTING_RESOURCES, m.resource)}</select></label>
      <label title="Pool cost per spell, e.g. @level or @level * 2 (blank: the spell's level)">Cost <input type="text" data-key="cost" value="${esc(m.cost)}" placeholder="@level" /></label>
      <label title="Per spell: each spell level by the class's Refresh table">Refresh <select data-key="period">${options(METHOD_PERIODS, m.period)}</select></label>
      <label title="Shown when Refresh is Custom">Custom <input type="text" data-key="customLabel" value="${esc(m.customLabel)}" placeholder="When it refreshes" /></label></div></fieldset>`).join('') || none}${add('methods', 'Add casting method')}</details>
  <details class="hb-section" data-sync="scoreTables"${sectionOpen('scoreTables')}><summary>Score Tables</summary><p class="hint">Lookups by ability score: a chance to learn a spell (0-100), and bonus slots per spell level ("2,1" = two 1st, one 2nd). Each row applies from its minimum score up.</p>
    ${hb.scoreTables.map((t, ti) => `<fieldset class="hb-table">${row('scoreTables', ti, keyLabel(t))}<div class="hb-score-header"><span>Min score</span><span>Learn %</span><span>Bonus slots</span><span></span></div>
      ${(t.rows ?? []).map((r, ri) => `<div class="hb-score-row" data-table="${ti}" data-row="${ri}"><input type="number" data-score="min" value="${esc(r.min)}" /><input type="number" data-score="chance" value="${esc(r.chance)}" min="0" max="100" /><input type="text" data-score="slots" value="${esc(r.slots)}" placeholder="2,1" />
        <a class="row-remove" data-action="removeScoreRow" title="Delete">${icon('trash')}</a></div>`).join('')}
      <button type="button" class="hb-add" data-action="addScoreRow" data-table="${ti}">${icon('plus')} Add row</button></fieldset>`).join('') || none}${add('scoreTables', 'Add score table')}</details></div>`;
}
function combat() {
  return `<div class="homebrew-settings-body"><p class="hint">The base die for attacks, saving throws and ability checks.</p><div class="sidebar-field"><label>Base attack die</label>
    <input type="text" data-single="baseAttackDie" value="${esc(hb.baseAttackDie)}" placeholder="1d20" /><p class="hint">e.g. 1d20, 3d6, 2d10. Every attack, save and save-resolved ability rolls this.</p></div>
  <div class="sidebar-field"><label>Initiative</label>
    <select data-single="initiative">${options(INITIATIVE_STYLES, hb.initiative)}</select>
    <p class="hint">${hb.initiative === 'individual' ? 'Each combatant rolls 1d6 plus their DEX adjustment (creatures and others roll 1d6) and acts in that order, still in each phase.' : 'One roll for each side, again every round; the highest side acts first.'}</p></div>
  ${hb.initiative === 'individual' ? `<div class="sidebar-field"><label>DEX adjustment</label><select data-single="initiativeMod">${options(INITIATIVE_MODS, hb.initiativeMod)}</select></div>` : ''}
  <div class="sidebar-field"><label>Ties</label>
    <select data-single="ties">${options(INITIATIVE_TIES, hb.ties)}</select>
    <p class="hint">${hb.ties === 'together' ? 'Tied sides share each phase: both move, then both shoot, cast and fight.' : 'Tied rolls are rolled again.'} Either way, those with a tie-break (Dolmenwood humans' Decisiveness: an effect adding to Bonuses ▸ Initiative tie-break) act first on a tie.</p></div>
  <p class="hint">These apply to combats made from now on, and show in Campaign settings ▸ Homebrew ▸ Combat, unless the GM has made the rules there the campaign's own.</p>
  <div class="sidebar-field"><label>Combat movement</label>
    <select data-single="combatMovement">${options(COMBAT_MOVEMENT, hb.combatMovement)}</select>
    <p class="hint">${esc(COMBAT_MOVEMENT_HINTS[hb.combatMovement] ?? '')}</p></div>
  <div class="sidebar-field"><label>Surprise</label>
    <select data-single="surpriseBy">${options(SURPRISE_BY, hb.surpriseBy)}</select>
    <p class="hint">${esc(SURPRISE_HINTS[hb.surpriseBy] ?? '')}</p></div>
  ${hb.surpriseBy === 'none' ? '' : `<div class="sidebar-field"><label>Surprise chance</label>
    <span style="display:flex;gap:6px;align-items:center"><input type="number" style="width:4em" data-surprise="chance" min="1" max="${hb.surprise.die - 1}" value="${esc(hb.surprise.chance)}" /> in
    <select data-surprise="die">${options(Object.fromEntries(SURPRISE_DICE.map((d) => [String(d), `d${d}`])), String(hb.surprise.die))}</select></span>
    <p class="hint">Surprised on a roll of ${hb.surprise.chance} or less on a d${hb.surprise.die} (an ambushed side: ${Math.min(hb.surprise.chance + 1, hb.surprise.die)} or less).</p></div>`}</div>`;
}
const SURPRISE_HINTS = {
  side: "Combat opens with a Surprise phase (round 1 only). One roll for each side: a player rolls for the party, the Referee for each other side. A surprised side sits out round 1; if every side is surprised, nobody does. The Referee can mark a side Aware (no roll) or a combatant Unaware (always surprised).",
  individual: 'Combat opens with a Surprise phase (round 1 only). Each combatant rolls for itself, and those surprised sit out round 1; if every side is wholly surprised, nobody does. The Referee can mark a combatant Aware (no roll) or Unaware (always surprised).',
  none: 'No Surprise phase: combat starts at Declarations.',
};
const COMBAT_MOVEMENT_HINTS = {
  free: "Each round a combatant moves up to its encounter speed, or runs, in its side's Movement.",
  dolmenwood: "In melee as the round starts (an opponent within a square of it): up to half its Speed. One that declared Retreat flees melee: up to its Speed, with no attack this round; opponents' melee attacks on it get +2 and ignore its shield. Out of melee: up to its Speed, or running (3 × Speed) to flee the encounter. Shown as an In melee or Fleeing melee effect on the combatant, which caps its speeds.",
};
/** Creatures: their saves by Hit Dice. Each row covers HD from the row above's (exclusive) up to its own. */
function creatures() {
  const rows = hb.creatureSaves;
  const range = (r, i) => {
    const from = i === 0 ? 0 : rows[i - 1].upTo + 1;
    const last = i === rows.length - 1;
    if (r.upTo === 0) return 'Under 1 HD';
    if (last) return `${Math.max(from, 1)}+ HD`;
    return `${from >= r.upTo ? `${r.upTo}` : `${Math.max(from, 1)}–${r.upTo}`} HD`;
  };
  return `<div class="homebrew-settings-body"><p class="hint">What a creature saves at, by its Hit Dice. A creature sheet shows all five saves from this table; a save typed on the sheet is the creature's own and replaces that one. The default is B/X (OSE): monsters save as a Fighter of their Hit Dice, and under 1 HD as a normal human. Fractions round down (½ HD is under 1).</p>
    <div class="hb-save-table"><div class="hb-save-head"><span>Up to HD</span>${Object.keys(SAVES).map((k) => `<span>${esc(hb.saves.labels[k])}</span>`).join('')}<span>Covers</span><span></span></div>
    ${rows.map((r, i) => `<div class="hb-save-row" data-save-row="${i}"><input type="number" data-save="upTo" value="${r.upTo}" min="0" step="1" />
      ${Object.keys(SAVES).map((k) => `<input type="number" data-save="${k}" value="${r[k]}" min="1" max="30" step="1" />`).join('')}
      <span class="hint" title="${r.upTo === 0 ? 'A normal human' : ''}">${esc(range(r, i))}</span><a class="row-remove" data-action="removeSaveRow" title="Delete">${icon('trash')}</a></div>`).join('')}</div>
    <button type="button" class="hb-add" data-action="addSaveRow">${icon('plus')} Add row</button>
    <p class="hint">Rows sort by HD as you save. A creature with more Hit Dice than the last row uses the last row.</p></div>`;
}
/** Characters: the ways to roll ability scores the character builder offers. */
function characters() {
  return `<div class="homebrew-settings-body"><p class="hint">Ways to roll ability scores for new characters. The GM switches on which may be used now on the Character Builder widget; players pick one of those. Each rolls six scores with its formula (<code>3d6</code>; <code>4d6kh3</code> keeps the highest three, dropping the lowest). Down the line, they go to STR, DEX, CON, INT, WIS, CHA in order; <b>Assign</b> lets the player place them.</p>
    <div class="hb-score-header hb-method-head"><span>Key</span><span>Name</span><span>Formula</span><span>Assign</span><span></span></div>
    ${hb.abilityMethods.map((m, i) => `<div class="hb-row hb-ability-method" data-registry="abilityMethods" data-index="${i}">${keyLabel(m)}<input class="hb-formula" type="text" data-key="formula" value="${esc(m.formula)}" placeholder="3d6" /><input type="checkbox" data-key="assign" title="Assign as desired (else down the line)"${m.assign ? ' checked' : ''} /><a class="row-remove" data-action="removeRow" title="Delete">${icon('trash')}</a></div>`).join('') || none}
    ${add('abilityMethods', 'Add method')}
    <h4 class="hb-subhead">Retainers</h4>
    <p class="hint">A character or creature made a member's retainer on the party sheet gets a <b>Retainer</b> button on their sheet, for the GM: their Loyalty, a Loyalty check (2d6, passed on Loyalty or less) and notes only GMs read.</p>
    <div class="sidebar-field"><label>Starting loyalty</label>
      <select data-retainers="start">${options(LOYALTY_STARTS, hb.retainers.start)}</select>
      <p class="hint">Set as they're hired, from their employer's CHA (a creature employer: 7). Change it on the Retainer panel or the party sheet.</p></div>
    <label class="checkbox-field"><input type="checkbox" data-retainers="visible"${hb.retainers.visible ? ' checked' : ''} /> Players see loyalty</label>
    <p class="hint">${hb.retainers.visible ? 'Players see each retainer\'s Loyalty, read-only, on the party sheet and the retainer\'s sheet, and the Loyalty check\'s card. Notes stay the GM\'s.' : 'Only GMs see Loyalty, and the Loyalty check is rolled privately.'}</p>
    <label class="checkbox-field"><input type="checkbox" data-retainers="leaves"${hb.retainers.leaves ? ' checked' : ''} /> Retainers leave on reaching their employer's level</label>
    <p class="hint">Dolmenwood: a retainer who reaches their employer's level leaves to make their own way. Marked on the party sheet and the Retainer panel; nothing happens by itself.</p></div>`;
}
function currency() {
  const problems = currencyProblems(hb.currencies);
  return `<div class="homebrew-settings-body"><p class="hint">Denominations for coins, item costs and treasure. Value is what one coin is worth in gold pieces; treasure XP is counted in gp. Coins are named by Name and Key: "Gold (gp)". Every value must be a whole number of the smallest one's (with copper at 0.01: 0.1, 0.5, 1, 5…).</p>
    ${problems.length ? `<div class="hb-problems"><b>Coins keep the last good set until this is fixed:</b><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
    <div class="hb-score-header"><span>Key</span><span>Name</span><span>Value (gp)</span><span></span></div>
    ${hb.currencies.map((c, i) => `<div class="hb-row" data-registry="currencies" data-index="${i}">${keyLabel(c)}<input class="hb-value" type="number" data-key="value" value="${esc(c.value)}" step="any" min="0" /><a class="row-remove" data-action="removeRow" title="Delete">${icon('trash')}</a></div>`).join('') || none}
    ${add('currencies', 'Add denomination')}
    <h4 class="hb-subhead">Treasure log</h4>
    <p class="hint">Coins and treasure changing on characters, written to their party's session log (when a session is in Prep or Active), so you have a record of who added what. Only GMs read session logs.</p>
    <label class="checkbox-field"><input type="checkbox" data-tlog="enabled"${hb.treasureLog.enabled ? ' checked' : ''} /> Log treasure</label>
    ${hb.treasureLog.enabled ? `<div class="hb-tlog"><label>Whose changes <select data-tlog="who">${options(TREASURE_LOG_WHO, hb.treasureLog.who)}</select></label>
      <div class="hb-tlog-events">${Object.entries(TREASURE_LOG_EVENTS).map(([k, l]) => `<label class="checkbox-field"><input type="checkbox" data-tlog="${k}"${hb.treasureLog[k] ? ' checked' : ''} /> ${esc(l)}</label>`).join('')}</div>
      <p class="hint">Gold merging after an XP award isn't logged. Giving part of a stack shows as less on one character and more on the other.</p></div>` : ''}</div>`;
}
/** Saving throws: what the five are called. Content keys stay fixed, so embeds read every naming. */
const savesField = () => `<div class="sidebar-field hb-saves"><label>Saving throws</label>
    <select data-saves="preset">${options(SAVE_NAMINGS, hb.saves.preset)}</select>
    <div class="hb-save-names">${Object.keys(SAVES).map((k) => `<label><span class="hint">${esc(k)}</span><input type="text" data-saves="${k}" value="${esc(hb.saves.labels[k])}" maxlength="24" title="${esc(hb.saves.names[k])}" /></label>`).join('')}</div>
    <p class="hint">What the saves are called on sheets, cards and tables. Typing a name makes it Custom. Only the names change: classes, bonuses and spells keep pointing at the same five saves, so <code>@save[blast]</code>, <code>@save[breath]</code> and <code>@save[Dragon Breath]</code> are one save, and content written for B/X or Dolmenwood works under either naming.</p></div>`;

const general = () => `<div class="homebrew-settings-body">${savesField()}<div class="sidebar-field"><label>Ability checks</label>
    <select data-single="checkRules">${options(CHECK_RULES, hb.checkRules)}</select>
    <p class="hint">${esc(checkRulesHint(hb.checkRules))} Click an ability on a character sheet, or write <code>@check[str]</code>.</p></div>
  <div class="sidebar-field"><label>Movement rules</label>
    <select data-single="movementRules">${options(MOVEMENT_RULES, hb.movementRules)}</select>
    <p class="hint">How a character's base movement (feet per exploration turn) becomes its speed on each movement scale. With 120':</p>
    <p class="hint">${Object.keys(MOVEMENT_RULES).map((k) => `<b>${esc(MOVEMENT_RULES[k])}:</b> ${esc(speedsLine(speedsOf({ base: 120 }, k, hb.exploredMultiplier)))}`).join('<br />')}</p>
    <p class="hint">Dolmenwood's Speed is a third of base movement (Speed 40 = 120'): record base movement as Speed × 3.</p></div>
  <div class="sidebar-field"><label>Previously explored (× exploring speed)</label>
    <input type="number" data-single="exploredMultiplier" value="${esc(hb.exploredMultiplier)}" min="0" max="10" step="0.5" />
    <p class="hint">A second Exploration mode, <b>Previously explored</b>, for ground the party has already explored: its exploring speed times this (Dolmenwood 3×). It isn't detected: switch the token to it from its movement menu. 1 or less turns it off.</p></div>
  <div class="sidebar-field"><label>Encumbrance</label>
    <select data-single="encumbranceRules">${options(ENCUMBRANCE_RULES, hb.encumbranceRules)}</select>
    <p class="hint">${esc(ENCUMBRANCE_HINTS[hb.encumbranceRules] ?? '')} Readied items are equipped; everything else not dropped is stowed. Coins weigh 1 coin each.</p></div>
  ${['bx-basic', 'bx-weight', 'weight', 'armour'].includes(hb.encumbranceRules) ? `<div class="sidebar-field"><label>Item weights are in</label>
    <select data-single="weightUnit">${options(WEIGHT_UNITS, hb.weightUnit)}</select><p class="hint">Coins by default; pounds are 10 coins to the pound.</p></div>` : ''}
  ${['bx-weight', 'weight'].includes(hb.encumbranceRules) ? `<div class="sidebar-field"><label>Adventuring gear counts as (coins)</label>
    <input type="number" data-single="gearAllowance" value="${esc(hb.gearAllowance)}" min="0" step="10" />
    <p class="hint">0 weighs every item. Otherwise gear, containers and ammunition aren't weighed and count as this much together (OSE 80, Dolmenwood 100); armour, weapons and treasure are still weighed.</p></div>` : ''}
  ${hb.encumbranceRules === 'armour' ? `<div class="sidebar-field"><label>Carrying treasure from (coins)</label>
    <input type="number" data-single="treasureLoad" value="${esc(hb.treasureLoad)}" min="0" step="50" />
    <p class="hint">The referee's "significant amount of treasure": from this much a character moves at the slower rate. 1 counts any treasure.</p></div>` : ''}</div>`;

const ENCUMBRANCE_HINTS = {
  none: 'Characters move at their base speed whatever they carry.',
  armour: "Speed by the heaviest readied armour, slower when carrying treasure: none 120'/90', light 90'/60', medium or heavy 60'/30'. Over 1,600 coins of treasure can't move.",
  'bx-basic': "300 coins (no armour or light) or 700 (metal: medium or heavy), plus treasure: up to 400 120', 800 90', 1,200 60', 1,600 30', 2,400 15'; more can't move.",
  'bx-weight': "Everything carried: up to 400 coins 120', 800 90', 1,200 60', 1,600 30', 2,400 15'; more can't move.",
  weight: "Everything carried: up to 400 coins 120' (Speed 40), 600 90', 800 60', 1,600 30'; more can't move.",
  slots: "Equipped 0-3 slots 120' (Speed 40), 4-5 90', 6-7 60', 8-10 30'; stowed 0-10, 11-12, 13-14, 15-16; the slower counts. Over 10 equipped or 16 stowed can't move. Armour takes 1-3 slots by bulk, a shield 1, coins 1 per 100, containers none.",
};

/** The rules set picker: one pick sets every tab's settings that game decides; Custom when they don't all match one. */
function rulesetField() {
  const now = rulesetOf(hb);
  const set = RULESETS[now];
  return `<div class="sidebar-field hb-ruleset"><label>Rules set</label>
    <select data-ruleset${isGM ? '' : ' disabled'}>${now ? '' : '<option value="" selected>Custom</option>'}${Object.entries(RULESETS).map(([k, r]) => `<option value="${k}"${k === now ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
    <p class="hint">${set ? `Every setting ${esc(set.label)} decides is set: movement, ability checks, saving throws, initiative, combat movement, surprise and retainers. Encumbrance is still yours to choose (General).` : 'Your own mix of settings. Pick a rules set to set everything it decides at once; you can change any setting after.'}</p></div>`;
}
function render() {
  const bodies = { general, characters, magic, combat, creatures, currency, activities: () => activitiesTab(hb), weather: () => weatherTab(hb) };
  // A vertical tab rail beside the active tab. The frame grows to fit the page, so nothing
  // scrolls inside: the rail and the tab sit in one row that is as tall as the tab's content.
  root().innerHTML = `<header class="hb-head"><h2 class="hb-title">Home Brew</h2><span class="hint">House rules for this campaign: they apply to every sheet at once.</span></header>
    ${rulesetField()}
    ${isGM ? '' : '<p class="hint hb-readonly">Only a GM can change the house rules.</p>'}
    <div class="hb-layout"><nav class="tabs" data-group="primary">${TABS.map(([id, l]) => `<a class="item ${id === tab ? 'active' : ''}" data-action="tab" data-tab="${id}">${l}</a>`).join('')}</nav>
    ${TABS.map(([id]) => `<section class="tab ${id === tab ? 'active' : ''}" data-tab="${id}">${id === tab ? '<button type="button" class="hb-reset" data-action="reset" title="Put back the shipped defaults for this tab">↺ Reset tab</button>' + bodies[id]() : ''}</section>`).join('')}</div>`;
  wireActivities(root());
  for (const d of root().querySelectorAll('details.hb-section[data-sync]')) {
    d.addEventListener('toggle', () => { if (d.open) openSections.add(d.dataset.sync); else openSections.delete(d.dataset.sync); });
  }
  if (!isGM) {
    for (const el of root().querySelectorAll('section.tab input, section.tab select')) el.disabled = true;
    for (const el of root().querySelectorAll('section.tab [data-action], .hb-reset')) el.hidden = true;
  }
}

// ---- saving (the original's #onSubmit rules) ----
const toKey = (t) => slugify(t);
function clean() {
  const keyed = (rows, extra) => rows.map((r) => ({ ...r, key: toKey(r.key), label: String(r.label ?? '').trim() })).filter((r) => r.key).map((r) => ({ ...r, label: r.label || r.key, ...extra?.(r) }));
  return {
    sources: keyed(hb.sources),
    tags: keyed(hb.tags, (r) => ({ source: r.source ?? '' })),
    methods: keyed(hb.methods, (r) => ({
      acquisition: r.acquisition in CASTING_ACQUISITIONS ? r.acquisition : 'all', preparation: r.preparation in CASTING_PREPARATIONS ? r.preparation : 'none',
      resource: r.resource in CASTING_RESOURCES ? r.resource : 'slots', cost: validCost(r.cost), period: r.period in METHOD_PERIODS ? r.period : 'day', customLabel: String(r.customLabel ?? '').trim(),
    })),
    scoreTables: keyed(hb.scoreTables, (t) => ({ rows: (t.rows ?? []).map((r) => ({ min: Math.trunc(Number(r.min)) || 0, chance: Math.min(100, Math.max(0, Math.trunc(Number(r.chance)) || 0)), slots: String(r.slots ?? '').trim() })) })),
    currencies: keyed(hb.currencies, (c) => ({ value: Math.max(0, Number(c.value) || 0) })),
    baseAttackDie: validDie(hb.baseAttackDie),
    initiative: hb.initiative in INITIATIVE_STYLES ? hb.initiative : 'side',
    initiativeMod: hb.initiativeMod in INITIATIVE_MODS ? hb.initiativeMod : 'bx',
    ties: hb.ties in INITIATIVE_TIES ? hb.ties : 'together',
    movementRules: hb.movementRules in MOVEMENT_RULES ? hb.movementRules : 'bx',
    exploredMultiplier: exploredMultiplierOf(hb.exploredMultiplier),
    combatMovement: hb.combatMovement in COMBAT_MOVEMENT ? hb.combatMovement : 'free',
    surprise: surpriseOf(hb.surprise),
    surpriseBy: surpriseByOf(hb.surpriseBy),
    checkRules: hb.checkRules in CHECK_RULES ? hb.checkRules : 'bx',
    encumbranceRules: hb.encumbranceRules in ENCUMBRANCE_RULES ? hb.encumbranceRules : 'none',
    weightUnit: hb.weightUnit in WEIGHT_UNITS ? hb.weightUnit : 'cn',
    gearAllowance: Math.max(0, Math.round(Number(hb.gearAllowance) || 0)),
    treasureLoad: Math.max(0, Math.round(Number(hb.treasureLoad) || 0)),
    creatureSaves: creatureSaveTable(hb.creatureSaves),
    abilityMethods: keyed(hb.abilityMethods, (m) => ({ formula: validFormula(m.formula), assign: !!m.assign })),
    retainers: retainersOf(hb.retainers),
    activities: activitiesOf(hb.activities),
    weather: weatherOf(hb.weather),
    treasureLog: treasureLogOf(hb.treasureLog),
    saves: (({ preset, labels }) => ({ preset, labels }))(savesOf(hb.saves)), // labels too: the right-click Saving throw menu reads homebrew.saves.labels (labelFrom)
  };
}
function validFormula(v) {
  const f = String(v ?? '').trim();
  if (validScoreFormula(f)) return f;
  if (f) toast(`"${f}" isn't a dice formula; using 3d6.`);
  return '3d6';
}
function validCost(v) {
  const cost = String(v ?? '').trim();
  if (!cost) return '';
  if (Number.isFinite(evaluateArithmetic(cost.replace(/@level/g, '1')))) return cost;
  toast(`"${cost}" isn't a cost formula; cleared.`);
  return '';
}
function validDie(v) {
  const die = String(v ?? '').trim();
  if (/^\s*\d*d\d+(\s*[+-]\s*\d+)?\s*$/i.test(die)) return die;
  toast(`"${die}" isn't a dice formula; using 1d20.`);
  return '1d20';
}
async function save(rerender = false) {
  const next = clean();
  hb = { ...hb, ...next, saves: savesOf(next.saves) };
  await guard(tavern.store.set('homebrew', next));
  if (rerender) tavern.viewer.get().then((v) => { isGM = v?.role === 'gm'; render(); }).catch(() => render());
render();
}

const BLANK = {
  sources: () => ({ key: '', label: '' }),
  tags: () => ({ key: '', label: '', source: hb.sources[0]?.key ?? '' }),
  methods: () => ({ key: '', label: '', acquisition: 'all', preparation: 'none', resource: 'slots', cost: '', period: 'day', customLabel: '' }),
  scoreTables: () => ({ key: '', label: '', rows: [{ min: 1, chance: 0, slots: '' }] }),
  currencies: () => ({ key: '', label: '', value: 1 }),
  abilityMethods: () => ({ key: '', label: '', formula: '3d6', assign: false }),
};

const ACTIONS = {
  tab: (el) => { tab = el.dataset.tab; render(); },
  // A new row is kept in memory until it has a key (a blank-key row would be dropped by the save).
  addRow: (el) => { hb[el.dataset.registry] = [...hb[el.dataset.registry], BLANK[el.dataset.registry]()]; render(); },
  removeRow: async (el) => {
    const r = el.closest('[data-registry]');
    // Coins of a denomination that's gone count as nothing (and aren't touched) until it's back.
    if (r.dataset.registry === 'currencies' && !(await tavern.ui.confirm(`Delete ${hb.currencies[Number(r.dataset.index)]?.label || 'this denomination'}? Coins of it count as nothing until it's added back.`, { ok: 'Delete' }))) return;
    hb[r.dataset.registry].splice(Number(r.dataset.index), 1);
    save(true);
  },
  addScoreRow: (el) => {
    const t = hb.scoreTables[Number(el.dataset.table)];
    const last = t.rows.at(-1);
    t.rows.push({ min: (last?.min ?? 0) + 1, chance: last?.chance ?? 0, slots: last?.slots ?? '' });
    save(true);
  },
  addSaveRow: () => {
    const last = hb.creatureSaves.at(-1) ?? HOMEBREW_DEFAULTS.creatureSaves.at(-1);
    // The next band up, a little better at each save.
    hb.creatureSaves = [...hb.creatureSaves, { ...last, upTo: last.upTo + 2, ...Object.fromEntries(Object.keys(SAVES).map((k) => [k, Math.max(2, last[k] - 2)])) }];
    save(true);
  },
  removeSaveRow: (el) => {
    if (hb.creatureSaves.length <= 1) return toast('The table needs at least one row.');
    hb.creatureSaves.splice(Number(el.closest('[data-save-row]').dataset.saveRow), 1);
    save(true);
  },
  removeScoreRow: (el) => { const r = el.closest('[data-table]'); hb.scoreTables[Number(r.dataset.table)].rows.splice(Number(r.dataset.row), 1); save(true); },
  reset: async () => {
    const keys = { magic: ['sources', 'tags', 'methods', 'scoreTables'], combat: ['baseAttackDie', 'initiative', 'initiativeMod', 'ties', 'combatMovement', 'surprise', 'surpriseBy'], currency: ['currencies', 'treasureLog'], creatures: ['creatureSaves'], characters: ['abilityMethods', 'retainers'], activities: ['activities'], weather: ['weather'], general: ['saves', 'checkRules', 'movementRules', 'exploredMultiplier', 'encumbranceRules', 'weightUnit', 'gearAllowance', 'treasureLoad'] }[tab];
    if (!keys.length || !(await tavern.ui.confirm('Put back the shipped defaults for this tab?', { ok: 'Reset' }))) return;
    for (const k of keys) hb[k] = k === 'activities' ? activitiesOf(activitiesDefaults()) : k === 'weather' ? weatherOf(null) : k === 'saves' ? savesOf(null) : structuredClone(HOMEBREW_DEFAULTS[k]);
    save(true);
  },
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  if (t.dataset.action?.startsWith('wx') && isGM) {
    e.preventDefault();
    weatherAction(hb, t.dataset.action, t, e).then((changed) => { if (changed) save(true); });
    return;
  }
  if (t.dataset.action?.startsWith('act') && isGM) {
    e.preventDefault();
    activityAction(hb, t.dataset.action, t).then((changed) => { if (changed) save(true); });
    return;
  }
  if (!ACTIONS[t.dataset.action]) return;
  if (!isGM && t.dataset.action !== 'tab') return;
  e.preventDefault();
  ACTIONS[t.dataset.action](t);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!isGM) return;
  if (el.dataset.ap) return save(changeActivity(hb, el));
  if (el.dataset.wp) return save(changeWeather(hb, el));
  if ('ruleset' in el.dataset) {
    const set = RULESETS[el.value];
    if (!set) return render();
    return tavern.ui.confirm(`Use ${set.label}'s rules? This sets movement, ability checks, saving throws, initiative, combat movement, surprise and retainers on every tab.`, { ok: 'Use them' })
      .then(async (ok) => {
        if (!ok) return render();
        hb = { ...applyRuleset(hb, el.value) };
        hb.saves = savesOf(hb.saves);
        await save(true);
        // Its calendar, if it has one: core takes it at once for a campaign that hasn't started
        // keeping time, otherwise asks the GM (once per version of it).
        if (set.calendar) {
          const r = await guard(tavern.actions.run('offer-calendar', { ruleset: el.value }));
          if (r?.result === 'adopted') toast(`The campaign now uses ${set.label}'s calendar.`);
        }
      });
  }
  if (el.dataset.single) { hb[el.dataset.single] = el.value; return save(true); }
  if (el.dataset.retainers) { hb.retainers = retainersOf({ ...hb.retainers, [el.dataset.retainers]: el.type === 'checkbox' ? el.checked : el.value }); return save(true); }
  if (el.dataset.surprise) { hb.surprise = surpriseOf({ ...hb.surprise, [el.dataset.surprise]: Number(el.value) }); return save(true); }
  // A preset fills in its names; a name typed over one makes the naming Custom.
  if (el.dataset.tlog) {
    hb.treasureLog = { ...hb.treasureLog, [el.dataset.tlog]: el.type === 'checkbox' ? el.checked : el.value };
    return save(el.dataset.tlog === 'enabled');
  }
  if (el.dataset.saves) {
    hb.saves = el.dataset.saves === 'preset'
      ? (el.value === 'custom' ? { preset: 'custom', labels: { ...hb.saves.labels } } : savesOf({ preset: el.value }))
      : { preset: 'custom', labels: { ...hb.saves.labels, [el.dataset.saves]: el.value } };
    return save(true);
  }
  if (el.dataset.save) {
    const r = el.closest('[data-save-row]');
    hb.creatureSaves[Number(r.dataset.saveRow)][el.dataset.save] = Number(el.value);
    // HD changes re-sort the rows (and their ranges): show the saved order.
    return save(el.dataset.save === 'upTo');
  }
  if (el.dataset.score) {
    const r = el.closest('[data-table]');
    hb.scoreTables[Number(r.dataset.table)].rows[Number(r.dataset.row)][el.dataset.score] = el.type === 'number' ? Number(el.value) : el.value;
    return save();
  }
  const r = el.closest('[data-registry]');
  if (!r || !el.dataset.key) return;
  hb[r.dataset.registry][Number(r.dataset.index)][el.dataset.key] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  // Keys slugify on save, so show the saved form once a key changes; Refresh and Spends change what the method shows.
  save(['key', 'period', 'resource'].includes(el.dataset.key) || r.dataset.registry === 'currencies');
});

tavern.store.subscribe('homebrew', (v) => {
  // Keep unsaved new rows (blank keys) while the GM is typing; otherwise follow the store.
  const pending = Object.values(hb).some((list) => Array.isArray(list) && list.some((r) => r && r.key === ''));
  if (!pending) { hb = homebrewOf(v); render(); }
});
tavern.viewer.get().then((v) => { isGM = v?.role === 'gm'; render(); backfillSaveLabels(); }).catch(() => render());
render();

/**
 * Campaigns saved before the menu read `homebrew.saves.labels` kept only a preset's name there; the
 * GM's first visit writes its labels too, so the right-click Saving throw menu shows them.
 */
async function backfillSaveLabels() {
  if (!isGM) return;
  const stored = await Promise.resolve(tavern.store.get('homebrew')).catch(() => null);
  const s = stored?.saves;
  if (!s || s.preset === 'custom' || s.labels) return;
  const { preset, labels } = savesOf(s);
  if (preset === 'osr') return; // the OSR names are the menu's fallback already
  await guard(tavern.store.set('homebrew', { ...stored, saves: { preset, labels } }));
}
