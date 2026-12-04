// The OSR item sheet (ported from the Foundry original's module/sheets/item-sheet.mjs + templates/item/parts/*) for every OSR item
// type: class (level chart + spellcasting systems), ancestry, ability, resource, item, armor, weapon,
// ammunition, container, spell and treasure. Markup mirrors the templates so the ported stylesheet
// applies. Damage is one formula (the original's S/M and L split is simplified away).
import {
  ABILITIES, ABILITY_ABBR, SAVES, REFRESH_PERIODS, ITEM_MATERIALS, ARMOR_TYPES, WEAPON_QUALITIES, AMMO_RECOVERABILITY, CONTAINER_KINDS,
  CASTING_TIME_UNITS, SPELL_LEVELS, SPELL_PERIODS, ACCESS_GRADES, ABILITY_ACTIVATIONS, ABILITY_RESOLUTIONS, TARGET_COMPARISONS, ABILITY_COST_MODES,
  IDENTIFIABLE_TYPES, PHYSICAL_TYPES, slugify,
} from '../shared/config.js';
import { ARMOUR_BULK, bulkOf } from '../shared/encumbrance.js';
import { coinLabel, coinOwesXp, COIN_STATES } from '../shared/currency.js';
import { coinWeightOf, unitWeight } from '../shared/containers.js';
import { homebrewOf, saveLabel, castingsOf, castingEntry, addProgressionRow, trimProgression, LEVEL_FROM, CASTING_HOLDERS } from '../shared/magic.js';
import { esc, icon, signed, chk, dis, options, picture, loadPictures, wirePopovers, openSyncs, restoreSyncs, toast, guard, setPath, runAction, inputValue, rememberFocus, restoreFocus } from './lib.js';
import { stepsEditor, pickTable, pickStepItem, onTableNames, stepAt, changeStep, withField, withStep, withoutStep, withCopy, withMoved, withSorted } from './steps-editor.js';
import { skillDetails, skillList, skillChange, classSkillTable, classTableChange, SKILL_ACTIONS } from './skill-system.js';
import { skillSystemOf } from '../shared/skills.js';
import { usesMaxText, usesFormulaOk } from '../shared/embeds.js';

const S = { doc: null, hb: homebrewOf(null), tab: 'details', smart: true, editing: new Set(), openSkills: new Set(), tagFilter: '', grants: null, synced: new Set() };
const $root = () => document.getElementById('sheet');
const d = () => S.doc.data;
const ed = () => !!S.doc.editable;
const isGM = () => S.doc.viewer?.role === 'gm';
const type = () => S.doc.type;
const identifiable = () => IDENTIFIABLE_TYPES.has(type());
const showIdentified = () => !identifiable() || isGM() || d().identified !== false;
const unknownLabel = () => (type() === 'osr.spell' ? 'Unknown Spell' : 'Unknown Item');
const LABEL = { 'osr.class': 'Class', 'osr.ancestry': 'Ancestry', 'osr.ability': 'Ability', 'osr.skills': 'Skill System', 'osr.resource': 'Resource', 'osr.item': 'Item', 'osr.armor': 'Armor', 'osr.weapon': 'Weapon', 'osr.ammunition': 'Ammunition', 'osr.container': 'Container', 'osr.spell': 'Spell', 'osr.treasure': 'Treasure' };

// ---------------------------------------------------------------- shared bits
const num = (path, value, extra = '') => `<input type="number" data-field="${path}" value="${esc(value ?? 0)}" data-dtype="Number"${extra}${dis(ed())} />`;
const txt = (path, value, extra = '') => `<input type="text" data-field="${path}" value="${esc(value ?? '')}"${extra}${dis(ed())} />`;
const select = (path, src, value, opts) => `<select data-field="${path}"${dis(ed())}>${options(src, value, opts)}</select>`;
const checkbox = (path, value, label, enabled = ed()) => `<label class="checkbox-field"><input type="checkbox" data-field="${path}"${chk(value)}${dis(enabled)} /> ${esc(label)}</label>`;

/** A Markdown field shown rendered, with a pencil to edit it (the original's toggled ProseMirror). */
function markdown(path, value, label) {
  const editing = S.editing.has(path);
  return `<div class="markdown-edit" data-md="${path}">${label ? `<label class="field-label">${esc(label)}</label>` : ''}
    ${editing ? `<textarea data-field="${path}"${dis(ed())}>${esc(value ?? '')}</textarea>` : `<div class="markdown-view" data-md-view="${esc(value ?? '')}"></div>`}
    ${ed() ? `<a class="md-toggle" data-action="toggleEdit" data-path="${path}">${editing ? 'Done' : `${icon('edit')} Edit`}</a>` : ''}</div>`;
}
async function renderMarkdown(root) {
  for (const el of root.querySelectorAll('[data-md-view]')) {
    const text = el.dataset.mdView;
    if (!text) { el.innerHTML = '<p class="empty-hint">Nothing written yet.</p>'; continue; }
    try { el.innerHTML = await tavern.markdown.render(text); } catch { el.textContent = text; }
  }
}

// ---------------------------------------------------------------- header (header.hbs)
function header() {
  const s = d();
  const hide = !showIdentified();
  const shown = s.unidentifiedName || unknownLabel();
  let rows = '';
  const field = (cls, label, control) => `<div class="hdr-field ${cls}"><label>${esc(label)}</label>${control}</div>`;
  if (type() === 'osr.ability') rows = `<div class="item-header-row">${field('category', 'Category', txt('category', s.category, ' placeholder="Thief Skill, Spell-like, …"'))}${field('activation', 'Activation', select('activation', ABILITY_ACTIVATIONS, s.activation ?? 'passive'))}</div>`;
  if (type() === 'osr.resource') rows = `<div class="item-header-row">${field('identifier', 'Identifier', `${txt('identifier', s.identifier, ' placeholder="Blank: from the name"')}<span class="derived">${esc(slugify(s.identifier || S.doc.name))}</span>`)}
    ${field('refresh', 'Refresh', `${select('period', REFRESH_PERIODS, s.period ?? '', { blank: '' })}${s.period === 'custom' ? txt('customLabel', s.customLabel, ' class="custom-refresh" placeholder="When it refreshes"') : ''}`)}</div>`;
  if (type() === 'osr.armor' && !hide) rows = `<div class="item-header-row">${field('armor-type', 'Type', select('armorType', ARMOR_TYPES, s.armorType ?? 'armor'))}${field('armor-ac', 'AC', num('ac', s.ac, ' min="0"'))}
    ${s.armorType === 'shield' ? '' : field('armor-bulk', 'Bulk', `${select('bulk', ARMOUR_BULK, s.bulk ?? 'auto')}${(s.bulk ?? 'auto') === 'auto' ? `<span class="derived">${esc(ARMOUR_BULK[bulkOf({ data: s })])}</span>` : ''}`)}</div>`;
  if (type() === 'osr.weapon' && !hide) rows = `<div class="item-header-row">${field('hdr-bonus', 'Attack Bonus', num('attackBonus', s.attackBonus))}${field('hdr-bonus', 'Damage Bonus', num('damageBonus', s.damageBonus))}</div>`;
  if (type() === 'osr.ammunition' && !hide) rows = `<div class="item-header-row">${field('recoverability', 'Recoverability', select('recoverability', AMMO_RECOVERABILITY, s.recoverability ?? 'half'))}</div>
    <div class="item-header-row">${field('hdr-bonus', 'Attack Bonus', num('attackBonus', s.attackBonus))}${field('hdr-bonus', 'Damage Bonus', num('damageBonus', s.damageBonus))}</div>`;
  if (type() === 'osr.coins') rows = `<div class="item-header-row">${field('denomination', 'Denomination', select('denomination', denominationChoices(s.denomination), s.denomination ?? 'gp'))}</div>`;
  if (type() === 'osr.treasure' && !hide) rows = `<div class="item-header-row">${field('hdr-bonus', 'Value (each)', num('value', s.value, ' min="0" step="any"'))}
    ${field('denomination', 'Denomination', select('denomination', S.hb.currencies.map((c) => ({ key: c.key, label: `${c.label} (${c.key})` })), s.denomination ?? 'gp'))}</div>`;
  const img = picture(s.img || S.doc.picture, type(), 'item-img', 48, hide ? shown : S.doc.name).replace('<img ', '<img data-action="editImage" title="Change picture" ');
  // The name is core's header's (tavern.json `header: "full"`, TM ADR 0129): editable there, and
  // the unidentified name to players (the type's `nameHidden`).
  return `<div class="item-header"><header class="sheet-header">${img}</header>${rows}</div>`;
}

// ---------------------------------------------------------------- tabs
function tabList() {
  const t = [['details', 'Details']];
  if (CASTING_HOLDERS.includes(type())) t.push(['magic', 'Spellcasting']);
  if (GRANTERS.has(type())) t.push(['grants', 'Grants']);
  if (type() === 'osr.skills') t.push(['skills', 'Skills']);
  if (type() === 'osr.weapon') t.push(['weapon', 'Weapon']);
  if (type() === 'osr.ammunition') t.push(['ammoWeapons', 'Weapons']);
  if (type() === 'osr.container') t.push(['contents', 'Contents']);
  if (type() !== 'osr.coins') t.push(['effects', 'Effects']);
  return t;
}
const tab = (id, inner) => `<section class="tab item-body ${id === S.tab ? 'active' : ''}" data-group="primary" data-tab="${id}">${inner}</section>`;

// ---------------------------------------------------------------- details bodies
/** Gear slots and bundle size: under slot encumbrance, on items whose slots aren't fixed (armour by bulk, coins per 100, containers none). */
const slotsShown = () => S.hb?.encumbranceRules === 'slots' && ['osr.item', 'osr.weapon', 'osr.ammunition', 'osr.treasure'].includes(type());
/** Home Brew's denominations as choices ("Gold (gp)"), keeping one that's gone so it still shows. */
const denominationChoices = (current) => {
  const list = S.hb.currencies.map((c) => ({ key: c.key, label: coinLabel(c) }));
  return current && !list.some((c) => c.key === current) ? [...list, { key: current, label: `${current} (not in Home Brew: counts as nothing)` }] : list;
};

function physicalFields() {
  const s = d();
  const shown = showIdentified();
  return `<div class="sidebar-field flags-row">${checkbox('identified', s.identified !== false, 'Identified', ed() && isGM())}${shown ? checkbox('magic', s.magic, 'Magic') : ''}</div>
    <div class="sidebar-field-row"><div class="sidebar-field"><label>Quantity</label>${num('quantity', s.quantity ?? 1, ' class="item-quantity" min="0"')}</div>
      <div class="sidebar-field"><label>Weight</label>${num('weight', s.weight ?? 0, ' class="item-weight" min="0" step="any"')}</div></div>
    ${slotsShown() ? `<div class="sidebar-field-row"><div class="sidebar-field"><label title="Gear slots per bundle: 1 for most things, 2 bulky or two-handed, 0 tiny">Gear slots</label>${num('slots', s.slots ?? 1, ' min="0" step="any"')}</div>
      <div class="sidebar-field"><label title="How many make a bundle (torches 3, arrows 20); slots count per started bundle">Bundle</label>${num('bundle', s.bundle ?? 1, ' min="1"')}</div></div>` : ''}
    ${shown ? `<div class="sidebar-field cost-field"><label>Cost</label><div class="cost-line">${num('costValue', s.costValue ?? 0, ' class="item-cost" min="0" step="any"')}${select('costDenomination', S.hb.currencies.map((c) => ({ key: c.key, label: c.key })), s.costDenomination ?? 'gp')}</div></div>
      <div class="sidebar-field"><label>Material</label>${select('material', ITEM_MATERIALS, s.material ?? '', { blank: '' })}</div>` : ''}`;
}
function physicalDescription() {
  const s = d();
  if (!showIdentified()) return `<div class="item-main">${markdown('unidentifiedDescription', s.unidentifiedDescription, 'Description')}</div>`;
  return `<div class="item-main">${markdown('description', s.description, 'Description')}
    ${identifiable() ? `<fieldset class="unidentified-fieldset"><legend>Unidentified</legend><p class="hint">What players see until a GM marks it Identified.</p>
      <div class="field-row"><label class="field-label">Name</label>${txt('unidentifiedName', s.unidentifiedName)}</div>${markdown('unidentifiedDescription', s.unidentifiedDescription, 'Description')}</fieldset>` : ''}</div>`;
}
const physicalBody = (extraSidebar = '') => `<div class="item-layout"><div class="item-sidebar">${extraSidebar}${physicalFields()}</div>${physicalDescription()}</div>`;

function treasureSidebar() {
  const s = d();
  if (!showIdentified()) return '';
  return `<div class="sidebar-field flags-row">${checkbox('givesXp', s.givesXp !== false, 'Gives XP')}</div>
    <div class="sidebar-field flags-row">${checkbox('xpAwarded', s.xpAwarded, 'XP awarded', ed() && isGM())}</div>`;
}
/** Coins: how many, each one's weight, and their experience. Worth comes from the denomination. */
function coinsBody() {
  const s = d();
  return `<div class="item-layout"><div class="item-sidebar">
      <div class="sidebar-field-row"><div class="sidebar-field"><label>Quantity</label>${num('quantity', s.quantity ?? 0, ' class="item-quantity" min="0"')}</div>
        <div class="sidebar-field"><label title="A coin weighs a coin, whatever its denomination">Weight (each)</label><span class="derived">1 coin${S.hb?.weightUnit === 'lb' ? ' (0.1 lb)' : ''}</span></div></div>
      <div class="sidebar-field"><label title="Earns XP: still owed, paid out by the party's Distribute XP. No XP: given already, or never will be.">Experience</label>
        <select data-coin-xp${dis(ed() && isGM())}><option value="found"${coinOwesXp(s) ? ' selected' : ''}>Earns XP</option><option value="earned"${coinOwesXp(s) ? '' : ' selected'}>No XP</option></select></div>
    </div><div class="item-main">${markdown('description', s.description, 'Description')}</div></div>`;
}
function containerSidebar() {
  const s = d();
  if (!showIdentified()) return '';
  return `<div class="sidebar-field"><label>Kind</label>${select('kind', CONTAINER_KINDS, s.kind ?? 'generic')}</div>
    <div class="sidebar-field"><label title="Most weight it holds (0 = no limit)">Capacity</label>${num('capacity', s.capacity, ' min="0" step="any"')}</div>
    <div class="sidebar-field"><label title="Percent knocked off the weight of what it holds">Weight Reduction (%)</label>${num('weightReduction', s.weightReduction, ' min="0" max="100"')}</div>
    ${S.hb?.encumbranceRules === 'slots' ? `<div class="sidebar-field"><label title="Gear slots it holds (backpack or sack 10; 0 = no limit)">Slot capacity</label>${num('slotCapacity', s.slotCapacity ?? 0, ' min="0"')}</div>` : ''}`;
}

function abilityBody() {
  const s = d();
  const uses = s.uses ?? {};
  const maxText = usesMaxText(uses);
  const costs = s.costs ?? [];
  const res = s.resolution ?? 'none';
  const modifier = `<div class="field-row"><label class="field-label">Modifier</label>${select('modifier', ABILITY_ABBR, s.modifier ?? '', { blank: '' })}</div>`;
  let block = '';
  if (res === 'formula') block = `<legend>Formula</legend><div class="field-row"><label class="field-label">Formula</label>${txt('formula', s.formula, ' placeholder="1d20"')}</div>${modifier}`;
  if (res === 'target') block = `<legend>Target Number</legend><div class="field-row"><label class="field-label">Formula</label>${txt('formula', s.formula, ' placeholder="1d20"')}</div>
    <div class="field-row"><label class="field-label">Target</label>${select('comparison', TARGET_COMPARISONS, s.comparison ?? 'gte')}${num('target', s.target, ' class="target-number"')}</div>${modifier}`;
  if (res === 'save') block = `<legend>Saving Throw</legend><div class="field-row"><label class="field-label">Save</label>${select('save', S.hb.saves?.labels ?? SAVES, s.save ?? '', { blank: '' })}</div>${modifier}`;
  return `<div class="item-layout"><div class="item-sidebar">
      <div class="sidebar-field"><label>Resolution</label>${select('resolution', ABILITY_RESOLUTIONS, res)}</div>
      <fieldset class="uses-block"><legend>Uses</legend>
        <div class="uses-field"><label>Refresh</label>${select('uses.period', REFRESH_PERIODS, uses.period ?? '', { blank: '' })}${uses.period === 'custom' ? txt('uses.customLabel', uses.customLabel, ' class="custom-refresh" placeholder="When it refreshes"') : ''}</div>
        <div class="uses-field"><label>Max <i class="ic uses-info" title="A number or a formula: @charlevel (the character's level), @classlevel (the granting class's), an ability's modifier (@str, @wis…), floor(@charlevel / 2) + 1. Blank: unlimited.">ⓘ</i></label><input type="text" class="uses-max${usesFormulaOk(maxText) ? '' : ' is-invalid'}" data-uses-max value="${esc(maxText)}" maxlength="200" placeholder="∞"${usesFormulaOk(maxText) ? '' : ' title="This formula can’t be worked out"'}${dis(ed())} /></div>
        ${maxText ? `<div class="uses-field"><label>Left</label>${num('uses.value', uses.value, ' min="0"')}</div>` : ''}</fieldset>
      <fieldset class="costs-block"><legend>Resource Costs</legend>
        ${costs.length ? '<div class="cost-header"><span class="cost-h-slug">Resource</span><span class="cost-h-amount">Amount</span><span class="cost-h-remove"></span></div>' : ''}
        ${costs.map((c, i) => `<div class="cost-row" data-row="${i}"><input type="text" data-list="costs" data-key="slug" value="${esc(c.slug)}" placeholder="Resource id"${dis(ed())} /><input class="cost-amount" type="number" data-list="costs" data-key="amount" value="${esc(c.amount)}" min="0" data-dtype="Number"${dis(ed())} />${ed() ? `<a class="row-remove" data-action="listRemove" data-list="costs" title="Delete">${icon('trash')}</a>` : ''}</div>`).join('') || '<p class="empty-hint cost-empty">No resource costs.</p>'}
        ${ed() ? `<div class="costs-footer"><button type="button" class="add-cost" data-action="listAdd" data-list="costs">${icon('plus')} Add cost</button>${costs.length >= 2 ? select('costMode', ABILITY_COST_MODES, s.costMode ?? 'all') : ''}</div>` : ''}</fieldset>
    </div><div class="item-main">${markdown('description', s.description, 'Description')}${res !== 'none' ? `<fieldset class="resolution-block">${block}</fieldset>` : ''}</div></div>`;
}

function resourceBody() {
  const s = d();
  return `<div class="item-layout"><div class="item-sidebar"><div class="sidebar-field"><label>Maximum</label>${num('max', s.max, ' class="res-max" min="0"')}<span class="derived derived-line">Effects on the character can raise it.</span></div>
    <div class="sidebar-field"><label>Current</label>${num('value', s.value, ' class="res-value" min="0"')}</div></div><div class="item-main">${markdown('description', s.description, 'Description')}</div></div>`;
}

// ---- class: details (class-body.hbs) ----
const LEVEL_COLS = ['xp', 'attack', ...Object.keys(SAVES)];
function classBody() {
  const s = d();
  const levels = s.levels ?? [];
  const prime = new Set(s.primeRequisites ?? []);
  return `<div class="field-row"><label class="field-label">Hit Dice</label>${txt('hitDice', s.hitDice ?? 'd8', ' class="hit-dice" placeholder="d8"')}</div>
    <div class="field-row"><label class="field-label" title="The abilities this class's XP adjustment looks at. The Character Builder shows them with the new character's scores; the player types the Prime Requisite XP % their rules give.">Prime Requisites</label><div class="multi-checks">${Object.entries(ABILITY_ABBR).map(([k, abbr]) => `<label title="${esc(ABILITIES[k])}"><input type="checkbox" data-tagset="primeRequisites" value="${k}"${chk(prime.has(k))}${dis(ed())} />${abbr}</label>`).join('')}</div></div>
    <div class="field-row prime-notes-row"><label class="field-label" title="How this class's prime requisites adjust XP. The Character Builder shows it beside the prime requisites, so the player can look up their %.">Prime Req. Notes</label><textarea class="prime-notes" data-field="primeNotes" rows="2" maxlength="1000" placeholder="e.g. STR 13–15: +5% XP; STR 16–18: +10% XP"${dis(ed())}>${esc(s.primeNotes ?? '')}</textarea></div>
    <div class="field-row"><label class="field-label" title="B/X's Elf, Dwarf and Halfling: the class is the character's ancestry too. While it's active, an ancestry the character has gives no abilities or effects, and the builder doesn't ask for one.">Race as Class</label><input type="checkbox" data-field="raceAsClass"${chk(!!s.raceAsClass)}${dis(ed())} /><span class="hint">The class is their ancestry too (B/X Elf, Dwarf, Halfling)</span></div>
    <div class="field-row"><label class="field-label">Class XP</label>${num('xp', s.xp, ' class="class-xp"')}<span class="derived">Level ${s.level ?? 1}</span></div>
    <div class="field-row"><label class="field-label">Level</label>${num('level', s.level ?? 1, ' class="class-xp" min="0"')}<span class="hint">Advanced by Level Up on the character sheet</span></div>
    <div class="field-row"><label class="field-label">Active</label><input type="checkbox" data-field="active"${chk(s.active !== false)}${dis(ed())} /></div>
    <fieldset class="level-chart"><legend>Level Chart <a class="smart-toggle${S.smart ? ' is-on' : ''}" data-action="toggleSmartFill" title="Smart fill: a change also fills the rows below that still held the old value">${icon('wand-magic-sparkles')} Smart</a></legend>
      <table class="levels"><thead><tr><th>Level</th><th>XP</th><th>Attack</th>${Object.keys(SAVES).map((k) => `<th title="${esc(S.hb.saves?.names?.[k] ?? '')}">${esc(saveLabel(S.hb, k))}</th>`).join('')}${ed() ? '<th></th>' : ''}</tr></thead>
        <tbody>${levels.map((row, i) => `<tr class="level-row"><td class="level-number">${i + 1}</td>${LEVEL_COLS.map((c) => `<td><input type="number" data-level-row="${i}" data-level-col="${c}" value="${esc(row[c] ?? (c === 'xp' || c === 'attack' ? 0 : 18))}" data-dtype="Number"${c in SAVES ? ' min="0" max="20"' : ''}${dis(ed())} /></td>`).join('')}
          ${ed() ? `<td><a class="row-remove" data-action="removeLevel" data-index="${i}" title="Remove level">${icon('trash')}</a></td>` : ''}</tr>`).join('')}</tbody></table>
      ${ed() ? `<button type="button" class="add-level" data-action="addLevel">${icon('plus')} Add Level</button>` : ''}</fieldset>
    ${markdown('description', s.description, 'Description')}`;
}

// ---- class or ability: spellcasting (class-magic.hbs) ----
/** How many casting levels a system's tables have: a class's level chart; an ability sets its own. */
const castingRows = (e) => (type() === 'osr.class' ? (d().levels ?? []).length : e.rows);

/** An ability's system: where its level comes from, and how many casting levels its tables have. */
function abilityLevelRows(id, e, P) {
  const from = `<select data-cfield="${P('levelFrom')}"${dis(ed())}>${options(LEVEL_FROM, e.levelFrom)}</select>`;
  const what = e.levelFrom === 'fixed' ? `<input type="number" class="short-number" min="1" max="40" data-cfield="${P('fixedLevel')}" value="${e.fixedLevel}" data-dtype="Number" title="The level"${dis(ed())} />`
    : e.levelFrom === 'class' ? `<input type="text" data-cfield="${P('levelClass')}" value="${esc(e.levelClass)}" placeholder="Class name (blank: the highest)"${dis(ed())} />` : '';
  const counts = { character: "the character's level", class: e.levelClass ? `the ${e.levelClass} level` : 'the highest class level', fixed: `level ${e.fixedLevel}` };
  return `<div class="field-row"><label class="field-label">Level From</label>${from}${what}</div>
    <div class="field-row"><label class="field-label">Level Offset</label><input type="number" data-cfield="${P('levelOffset')}" value="${esc(e.levelOffset)}" data-dtype="Number" class="casting-offset"${dis(ed())} /><span class="derived">Casting Level = ${esc(counts[e.levelFrom])}${e.levelOffset ? ` ${e.levelOffset > 0 ? '+' : '−'} ${Math.abs(e.levelOffset)}` : ''}</span></div>
    <div class="field-row"><label class="field-label">Casting Levels</label><input type="number" class="short-number" min="1" max="40" data-cfield="${P('rows')}" value="${e.rows}" data-dtype="Number" title="How many rows its tables have"${dis(ed())} /><span class="hint">Rows in the tables below. One is enough for a power that doesn't grow.</span></div>`;
}

function classMagic() {
  const castings = castingsOf(S.doc);
  const isClass = type() === 'osr.class';
  const methods = S.hb.methods;
  const smart = `<a class="smart-toggle${S.smart ? ' is-on' : ''}" data-action="toggleSmartFill" title="Smart fill">${icon('wand-magic-sparkles')} Smart</a>`;
  const system = ([id, e]) => {
    const method = methods.find((m) => m.key === e.method) ?? null;
    const tagOptions = S.hb.tags.filter((t) => t.source === e.source);
    const P = (f) => `castings.${id}.${f}`;
    const levels = castingRows(e);
    const sNum = (f, v, extra = '') => `<input type="number" data-cfield="${P(f)}" value="${esc(v ?? 0)}" data-dtype="Number"${extra}${dis(ed())} />`;
    const sSel = (f, src, v, o) => `<select data-cfield="${P(f)}"${dis(ed())}>${options(src, v, o)}</select>`;
    const label = e.name || method?.label || 'New spellcasting system';
    const grid = (key, cols) => {
      const rows = Array.from({ length: levels }, (_, i) => `<tr class="level-row"><td class="level-number">${i + 1}</td>${cols(i)}</tr>`).join('');
      return rows;
    };
    let tables = '';
    if (method?.resource === 'slots') tables += `<table class="levels casting-table"><caption>Spell slots by casting level ${smart}</caption><thead><tr><th>Casting Level</th>${SPELL_LEVELS.map((l) => `<th>${l}</th>`).join('')}</tr></thead>
      <tbody>${grid('slots', (i) => SPELL_LEVELS.map((_, j) => `<td><input type="number" data-prog="${id}|slots|${i}|${j}" value="${e.progression.slots[i]?.[j] ?? 0}" min="0" data-dtype="Number"${dis(ed())} /></td>`).join(''))}</tbody></table>`;
    if (method?.resource === 'pool') tables += `<table class="levels casting-table"><caption>Pool by casting level ${smart}</caption><thead><tr><th>Casting Level</th><th>Pool</th><th>Max Spell Level</th></tr></thead>
      <tbody>${grid('pool', (i) => `<td><input type="number" data-prog="${id}|pool|${i}" value="${e.progression.pool[i] ?? 0}" min="0" data-dtype="Number"${dis(ed())} /></td><td><input type="number" data-prog="${id}|maxLevel|${i}" value="${e.progression.maxLevel[i] ?? 0}" min="0" data-dtype="Number"${dis(ed())} /></td>`)}</tbody></table>`;
    if (method?.resource === 'unlimited') tables += `<table class="levels casting-table"><caption>Highest spell level by casting level ${smart}</caption><thead><tr><th>Casting Level</th><th>Max Spell Level</th></tr></thead>
      <tbody>${grid('max', (i) => `<td><input type="number" data-prog="${id}|maxLevel|${i}" value="${e.progression.maxLevel[i] ?? 0}" min="0" data-dtype="Number"${dis(ed())} /></td>`)}</tbody></table>`;
    if (method?.resource === 'perSpell') tables += `<table class="levels casting-table"><caption>Uses of each spell by casting level ${smart}</caption><thead><tr><th>Casting Level</th>${SPELL_LEVELS.map((l) => `<th>${l}</th>`).join('')}</tr></thead>
      <tbody>${grid('uses', (i) => SPELL_LEVELS.map((_, j) => `<td><input type="number" data-prog="${id}|uses|${i}|${j}" value="${e.progression.uses[i]?.[j] ?? 0}" min="0" data-dtype="Number"${dis(ed())} /></td>`).join(''))}</tbody></table>
      <p class="hint">How many times each spell of a level can be used (0: not at all); a spell granted twice has twice the uses. When they come back is the casting method's Refresh${method.period === 'perSpell' ? ': the Refresh table below' : ''}.</p>`;
    if (method?.period === 'perSpell' && (method.resource === 'slots' || method.resource === 'perSpell')) {
      // Spell levels this class has slots or uses at, at any casting level (at least 1).
      const counts = method.resource === 'slots' ? e.progression.slots : e.progression.uses;
      const cols = SPELL_LEVELS.slice(0, Math.max(1, counts.reduce((top, row) => Math.max(top, ...(row ?? []).map((n, j) => (Number(n) > 0 ? j + 1 : 0))), 0)));
      tables += `<table class="levels casting-table refresh-table"><caption>Refresh by casting level ${smart}</caption><thead><tr><th>Casting Level</th>${cols.map((l) => `<th>${l}</th>`).join('')}</tr></thead>
        <tbody>${grid('refresh', (i) => cols.map((_, j) => `<td><select data-prog="${id}|refresh|${i}|${j}"${dis(ed())}>${options(SPELL_PERIODS, e.progression.refresh[i]?.[j] ?? '', { blank: '' })}</select></td>`).join(''))}</tbody></table>
        <p class="hint">When each spell level's ${method.resource === 'slots' ? 'slots come back (prepared spells at that level clear with them)' : 'uses come back'}. Level gained: once the caster is a level higher than when it was spent. Never, or blank: only by hand.</p>`;
    }
    if (method?.period === 'perSpell' && method.resource === 'pool') tables += '<p class="hint">A pool has no spell levels, so Refresh Per spell never refreshes it: restore it by hand, or give the method a plain Refresh.</p>';
    if (method?.acquisition === 'known') tables += `<table class="levels casting-table"><caption>Spells known by casting level ${smart}</caption><thead><tr><th>Casting Level</th>${SPELL_LEVELS.map((l) => `<th>${l}</th>`).join('')}</tr></thead>
      <tbody>${grid('known', (i) => SPELL_LEVELS.map((_, j) => `<td><input type="number" data-prog="${id}|known|${i}|${j}" value="${e.progression.known[i]?.[j] ?? 0}" min="0" data-dtype="Number"${dis(ed())} /></td>`).join(''))}</tbody></table>`;
    const overrides = e.access.tags.map((o, idx) => {
      const opts = tagOptions.map((t) => ({ key: t.key, label: t.label }));
      if (o.tag && !opts.some((x) => x.key === o.tag)) opts.push({ key: o.tag, label: `${S.hb.tags.find((t) => t.key === o.tag)?.label ?? o.tag} (other source)` });
      return `<div class="access-row"><select class="access-tag" data-cfield="${P(`access.tags.${idx}.tag`)}"${dis(ed())}>${options(opts, o.tag)}</select>
        <select class="access-grade" data-cfield="${P(`access.tags.${idx}.grade`)}"${dis(ed())}>${options(ACCESS_GRADES, o.grade)}</select>
        <input class="access-max${o.grade === 'limited' ? '' : ' is-inactive'}" type="number" data-cfield="${P(`access.tags.${idx}.maxLevel`)}" value="${o.maxLevel ?? 1}" min="1" data-dtype="Number" title="Highest spell level allowed"${o.grade === 'limited' ? '' : ' readonly tabindex="-1"'}${dis(ed())} />
        ${ed() ? `<a class="row-remove" data-action="removeAccessTag" data-casting-id="${id}" data-index="${idx}" title="Delete">${icon('trash')}</a>` : ''}</div>`;
    }).join('');
    return `<details class="casting-config casting-system" open data-sync="casting-${id}" data-casting-id="${id}"><summary class="casting-summary">${icon('caret-down', 'caret')}<span class="cs-title">${esc(label)}</span>${ed() ? `<a class="row-remove" data-action="removeCasting" title="Remove">${icon('trash')}</a>` : ''}</summary>
      <div class="field-row"><label class="field-label">Name</label><input class="casting-name" type="text" data-cfield="${P('name')}" value="${esc(e.name)}" placeholder="Blank: the method's name"${dis(ed())} /></div>
      <div class="field-row"><label class="field-label">Casting Method</label>${sSel('method', methods, e.method, { blank: 'Not a caster' })}</div>
      ${method ? `<div class="field-row"><label class="field-label">Source</label>${sSel('source', S.hb.sources, e.source, { blank: 'No source' })}</div>
        ${isClass ? `<div class="field-row"><label class="field-label">Level Offset</label>${sNum('levelOffset', e.levelOffset, ' class="casting-offset"')}<span class="derived" title="Casting level = class level + offset">Casting Level ${Math.max(0, (Number(d().level) || 0) + e.levelOffset)}</span></div>` : abilityLevelRows(id, e, P)}
        <div class="casting-access"><div class="field-row"><label class="field-label">Access (default)</label><select class="access-grade" data-cfield="${P('access.default')}"${dis(ed())}>${options(ACCESS_GRADES, e.access.default)}</select>
          <input class="access-max${e.access.default === 'limited' ? '' : ' is-inactive'}" type="number" data-cfield="${P('access.defaultMaxLevel')}" value="${e.access.defaultMaxLevel}" min="1" data-dtype="Number"${e.access.default === 'limited' ? '' : ' readonly tabindex="-1"'}${dis(ed())} /></div>
          <p class="hint">How freely it may cast spells of its Source; override per school or sphere below. A barred school blocks a spell outright.</p>
          ${e.source ? (tagOptions.length ? '' : '<p class="hint">This Source has no schools or spheres (Home Brew).</p>') : '<p class="hint">Pick a Source to override schools or spheres.</p>'}
          ${overrides}${ed() && tagOptions.length ? `<button type="button" class="add-level" data-action="addAccessTag" data-casting-id="${id}">${icon('plus')} Add override</button>` : ''}</div>
        ${method.resource === 'slots' ? `<div class="field-row"><label class="field-label">Bonus Slots</label>${sSel('bonus.ability', ABILITY_ABBR, e.bonus.ability, { blank: '' })}${sSel('bonus.table', S.hb.scoreTables, e.bonus.table, { blank: '' })}</div>` : ''}
        ${method.acquisition === 'book' ? `<div class="field-row"><label class="field-label">Chance to Learn</label>${sSel('learn.ability', ABILITY_ABBR, e.learn.ability, { blank: '' })}${sSel('learn.table', S.hb.scoreTables, e.learn.table, { blank: '' })}</div>` : ''}
        ${tables}` : ''}</details>`;
  };
  const intro = isClass ? 'Each spellcasting system has its own Casting Method (Home Brew), Source, access, progression and per-character spells and slots. A class may have several.'
    : "Magic that isn't a class's: an ancestry's gift (an elf's glamours), a GM's grant, a power used once. On a character it shows on the Magic tab beside any class's, with its own spells and uses. An ancestry or class gives it by holding this ability (its Abilities tab). For a one-time power, use a Per spell method whose uses come back Never.";
  return `<p class="hint">${intro}</p>
    ${Object.entries(castings).map(system).join('') || `<p class="empty-hint">${isClass ? 'This class does not cast spells.' : 'This ability gives no spellcasting.'}</p>`}
    ${ed() ? `<button type="button" class="add-level add-casting" data-action="addCasting">${icon('plus')} Add spellcasting system</button>` : ''}`;
}

// ---- weapon (weapon-tab.hbs) ----
function weaponTab() {
  const s = d();
  const q = s.qualities ?? {};
  const ranges = (g) => `<div class="field-row"><label class="field-label">Ranges</label>${num(`${g}.rangeShort`, s[g]?.rangeShort, ' class="short-number" min="0" step="any" title="Short"')}${num(`${g}.rangeMedium`, s[g]?.rangeMedium, ' class="short-number" min="0" step="any" title="Medium"')}${num(`${g}.rangeLong`, s[g]?.rangeLong, ' class="short-number" min="0" step="any" title="Long"')}</div>`;
  return `<div class="item-layout"><div class="item-sidebar"><fieldset class="qualities-block"><legend>Qualities</legend>${Object.entries(WEAPON_QUALITIES).map(([k, l]) => checkbox(`qualities.${k}`, q[k], l)).join('')}</fieldset></div>
    <div class="item-main">
      ${q.melee ? `<fieldset class="resolution-block quality-block"><legend>Melee</legend><div class="field-row"><label class="field-label">Length</label>${num('melee.length', s.melee?.length, ' class="short-number" min="0" step="any"')}<label class="field-label">Speed</label>${num('melee.speed', s.melee?.speed, ' class="short-number" min="0" step="any"')}</div>
        <div class="field-row"><label class="field-label">Damage</label>${txt('melee.damage', s.melee?.damage, ' placeholder="1d6"')}</div></fieldset>` : ''}
      ${q.missile ? `<fieldset class="resolution-block quality-block"><legend>Missile</legend><div class="field-row"><label class="field-label">Weapon ID</label>${txt('missile.weaponId', s.missile?.weaponId, ` placeholder="${esc(S.doc.name)}"`)}</div>${ranges('missile')}<p class="hint">Missile damage comes from the ammunition's row for this Weapon ID.</p></fieldset>` : ''}
      ${q.thrown ? `<fieldset class="resolution-block quality-block"><legend>Thrown</legend><div class="field-row"><label class="field-label">Damage</label>${txt('thrown.damage', s.thrown?.damage, ' placeholder="1d6"')}</div>${ranges('thrown')}</fieldset>` : ''}
      ${q.melee || q.missile || q.thrown ? '' : '<p class="empty-hint">Tick Melee, Thrown or Missile to give it an attack.</p>'}</div></div>`;
}

function ammoTab() {
  const rows = d().weaponDamages ?? [];
  return `<fieldset class="resolution-block weapon-damages-block"><legend>Compatible Weapons</legend>
    ${rows.length ? `<div class="wd-header"><span>Weapon ID</span><span>Damage</span>${ed() ? '<span class="wd-h-remove"></span>' : ''}</div>` : ''}
    ${rows.map((r, i) => `<div class="wd-row" data-row="${i}"><input type="text" data-list="weaponDamages" data-key="weaponId" value="${esc(r.weaponId)}" placeholder="Weapon ID"${dis(ed())} /><input type="text" data-list="weaponDamages" data-key="damage" value="${esc(r.damage)}" placeholder="1d6"${dis(ed())} />
      ${ed() ? `<a class="row-remove" data-action="listRemove" data-list="weaponDamages" title="Delete">${icon('trash')}</a>` : ''}</div>`).join('') || '<p class="empty-hint">No compatible weapons yet.</p>'}
    ${ed() ? `<button type="button" class="add-cost" data-action="listAdd" data-list="weaponDamages">${icon('plus')} Add weapon</button>` : ''}</fieldset>`;
}

function contentsTab() {
  const kids = S.doc.children ?? [];
  const s = d();
  const weight = kids.reduce((n, k) => n + unitWeight(k, coinWeightOf(S.hb)) * (Number(k.data?.quantity) || 0), 0);
  const counted = weight * (1 - (Number(s.weightReduction) || 0) / 100);
  const over = (s.capacity ?? 0) > 0 && weight > s.capacity;
  return `<fieldset class="resolution-block container-contents-block" data-drop-target="contents"><legend>Contents</legend>
    <p class="container-summary${over ? ' over-capacity' : ''}">Weight: ${Math.round(weight * 100) / 100}${s.capacity ? ` / ${s.capacity}` : ''}${s.weightReduction ? ` · Reduction ${s.weightReduction}% → ${Math.round(counted * 100) / 100}` : ''}</p>
    ${kids.map((k) => `<div class="contained-row" data-contained-id="${k.id}"${ed() ? ` data-drag-document="${esc(k.id)}"` : ''}>${picture(k.data?.img, k.type, 'item-icon', 24)}<a class="contained-name" data-action="openContained">${esc(isGM() || k.data?.identified !== false ? k.name : k.data?.unidentifiedName || 'Unknown Item')}</a>
      ${k.type === 'osr.container' ? icon('box-open') : ''}${k.type === 'osr.spell' ? `${icon('sparkles')}<span class="contained-qty"></span><span class="contained-weight"></span>`
        : `<input type="number" class="contained-qty" data-contained-qty value="${k.data?.quantity ?? 1}" min="0" step="1" title="Quantity"${dis(ed())} /><span class="contained-weight" title="Weight">${k.data?.weight ?? 0}</span>`}
      ${ed() ? `<a class="row-remove" data-action="removeContained" title="Delete">${icon('times')}</a>` : ''}</div>`).join('') || '<p class="empty-hint">Empty.</p>'}
    ${ed() ? `<p class="drop-hint">${icon('arrow-down')} Drop items here${s.kind === 'spellbook' ? ' (spells too)' : ''}.</p>` : ''}</fieldset>`;
}

function spellBody() {
  const s = d();
  const shown = showIdentified();
  const chosen = new Set(s.sources ?? []);
  const tags = new Set(s.tags ?? []);
  const tagRows = S.hb.tags.filter((t) => chosen.has(t.source) || tags.has(t.key));
  for (const k of tags) if (!S.hb.tags.some((t) => t.key === k)) tagRows.push({ key: k, label: `${k} (removed)`, source: '' });
  const srcLabel = new Map(S.hb.sources.map((x) => [x.key, x.label]));
  return `<div class="item-layout"><div class="item-sidebar">
      <div class="sidebar-field flags-row">${checkbox('identified', s.identified !== false, 'Identified', ed() && isGM())}</div>
      ${shown ? `<div class="sidebar-field"><label>Identifier</label>${txt('identifier', s.identifier, ' placeholder="Blank: from the name"')}<span class="derived">${esc(s.identifier || slugify(S.doc.name))}</span></div>
      <div class="sidebar-field"><label>Level</label>${num('level', s.level ?? 1, ' class="spell-level" min="1"')}</div>
      <div class="sidebar-field"><label>Sources</label><div class="multi-checks">${S.hb.sources.map((x) => `<label><input type="checkbox" data-tagset="sources" value="${esc(x.key)}"${chk(chosen.has(x.key))}${dis(ed())} />${esc(x.label)}</label>`).join('')}</div></div>
      <div class="sidebar-field tag-picker"><label>Schools / Spheres</label>
        ${tagRows.length ? `<input type="search" class="tag-filter" autocomplete="off" placeholder="Filter" value="${esc(S.tagFilter)}" /><div class="tag-checks">${tagRows.map((t) => `<label data-tag-label="${esc(t.label.toLowerCase())}"><input type="checkbox" data-tagset="tags" value="${esc(t.key)}"${chk(tags.has(t.key))}${dis(ed())} />${esc(t.label)}${chosen.size > 1 && srcLabel.has(t.source) ? ` (${esc(srcLabel.get(t.source))})` : ''}${t.source && !chosen.has(t.source) ? ' — source not chosen' : ''}</label>`).join('')}</div>`
          : `<p class="hint">${chosen.size ? 'No schools or spheres for these sources.' : 'Pick a Source first.'}</p>`}</div>
      <div class="sidebar-field"><label>Casting Time</label><div class="field-row">${num('castingTimeValue', s.castingTimeValue ?? 1, ' class="short-number" min="0"')}${select('castingTimeUnit', CASTING_TIME_UNITS, s.castingTimeUnit ?? 'round')}</div></div>` : ''}
    </div><div class="item-main-column">${physicalDescription()}</div></div>`;
}

function details() {
  switch (type()) {
    case 'osr.class': return classBody();
    case 'osr.ancestry': return markdown('description', d().description, 'Description');
    case 'osr.ability': return abilityBody();
    case 'osr.skills': return skillDetails({ doc: S.doc, ed: ed(), markdown });
    case 'osr.resource': return resourceBody();
    case 'osr.spell': return spellBody();
    case 'osr.container': return physicalBody(containerSidebar());
    case 'osr.treasure': return physicalBody(treasureSidebar());
    case 'osr.coins': return coinsBody();
    default: return physicalBody();
  }
}

// ---- class and ancestry: the abilities they grant ----
const GRANTERS = new Set(['osr.class', 'osr.ancestry']);
/** What they hold to grant. */
const GRANTED = new Set(['osr.ability', 'osr.skills']);
const ACTOR_TYPES = new Set(['osr.character', 'osr.creature']);

/**
 * Where this class or ancestry is, and what it grants: the abilities it holds, each with the level
 * that grants it (`grantLevel`). On a character, the copies they have of them (beside it, marked
 * `grantedBy` it and `grantedFrom` the template; the rules add and remove them as the level
 * changes), and any it gave them before levels were tracked (no `grantedFrom`).
 */
async function loadGrants() {
  if (!GRANTERS.has(type())) return;
  const id = S.doc.id;
  const mine = await tavern.documents.get(id);
  const holder = mine?.parentId ? await tavern.documents.get(mine.parentId) : null;
  const actorId = holder && ACTOR_TYPES.has(holder.type) ? holder.id : null;
  let granted = [];
  if (actorId) {
    const near = [...((await tavern.documents.list({ type: 'osr.ability', parentId: actorId })) ?? []), ...((await tavern.documents.list({ type: 'osr.skills', parentId: actorId })) ?? [])].slice(0, 100);
    granted = (near.length ? (await tavern.documents.getMany(near.map((a) => a.id))) ?? [] : []).filter((a) => a?.data?.grantedBy === id);
  }
  // A class's Skill systems lines: the systems they might name (the directory's and the character's), for their tables.
  const candidates = type() === 'osr.class'
    ? ((await tavern.documents.list({ type: 'osr.skills', data: true })) ?? []).filter((k) => !k.parentId || k.parentId === actorId).slice(0, 100) : [];
  if (S.doc?.id !== id) return; // another document opened meanwhile
  S.skillCandidates = candidates;
  S.grants = { actorId, actorName: holder?.name ?? '', granted };
  render();
  // Opened on a character for the first time: make sure they have what they've reached (a class
  // that came before the rules granted on arrival). Idempotent: nothing to give, nothing done.
  if (actorId && ed() && !S.synced.has(id)) {
    S.synced.add(id);
    const before = granted.length;
    await runAction('grants-sync', { actorId });
    if (S.doc?.id === id) { await loadGrants(); if ((S.grants?.granted.length ?? 0) > before) toast(`${holder.name} was given the abilities they'd reached.`); }
  }
}

function grantsTab() {
  const g = S.grants;
  if (!g) return '<p class="empty-hint">Loading…</p>';
  const isClass = type() === 'osr.class';
  const what = isClass ? 'class' : 'ancestry';
  const levelOf = (a) => Number(a.data?.grantLevel) || 1;
  const held = (S.doc.children ?? []).filter((k) => GRANTED.has(k.type)).sort((a, b) => levelOf(a) - levelOf(b) || a.name.localeCompare(b.name));
  const kindOf = (a) => (a.type === 'osr.skills' ? 'Skill system' : a.data?.category || '');
  const has = new Set(g.granted.map((a) => a.data?.grantedFrom).filter(Boolean));
  const status = (a) => !g.actorId ? '' : has.has(a.id) ? `<span class="grant-status is-granted" title="${esc(g.actorName)} has it">${icon('check')}</span>` : '<span class="grant-status" title="Not reached yet"></span>';
  const remove = ed() ? `<a class="row-remove" data-action="removeGrant" title="Delete">${icon('times')}</a>` : '';
  const row = (a) => `<div class="contained-row grant-row" data-contained-id="${esc(a.id)}"${ed() ? ` data-drag-document="${esc(a.id)}"` : ''}>${picture(a.data?.img, a.type, 'item-icon', 24)}<a class="contained-name" data-action="openContained">${esc(a.name)}</a>
    <span class="grant-category">${esc(kindOf(a))}</span>
    <input type="number" class="grant-level" data-grant-level="${esc(a.id)}" min="1" max="99" step="1" value="${levelOf(a)}" title="Granted at level"${ed() ? '' : ' disabled'} />${status(a)}${remove}</div>`;
  const head = `<div class="contained-row grant-head"><span class="item-icon"></span><span class="contained-name">Ability or skill system</span><span class="grant-category"></span><span class="grant-level">Level</span>${g.actorId ? '<span class="grant-status"></span>' : ''}${ed() ? '<span class="row-remove"></span>' : ''}</div>`;
  const legacy = g.granted.filter((a) => !a.data?.grantedFrom);
  const legacyRow = (a) => `<div class="contained-row" data-contained-id="${esc(a.id)}">${picture(a.data?.img, a.type, 'item-icon', 24)}<a class="contained-name" data-action="openContained">${esc(a.name)}</a><span class="grant-category">${esc(a.data?.category || '')}</span>${remove}</div>`;
  const levelWord = isClass ? `the ${what}'s level` : 'their level';
  return `<fieldset class="resolution-block container-contents-block" data-drop-target="grants"><legend>${g.actorId ? `Grants ${esc(g.actorName)}` : 'Grants'}</legend>
    ${held.length ? head + held.map(row).join('') : '<p class="empty-hint">No abilities or skill systems.</p>'}
    <p class="hint">${g.actorId
      ? `${icon('check')}: ${esc(g.actorName)} has a copy. The rest come when ${levelWord} reaches theirs, and go if it falls below. Changing the ${what} in the directory doesn't change these.`
      : `Whoever takes this ${what} gets a copy of each, with its effects, once ${isClass ? 'their level in it' : 'their level'} reaches the ability's. They go when the ${what} is removed.`}</p>
    ${ed() ? `<p class="grant-new"><button type="button" class="add-level" data-action="newGrant" data-type="osr.ability">${icon('plus')} New ability</button><button type="button" class="add-level" data-action="newGrant" data-type="osr.skills">${icon('plus')} New skill system</button></p>
      <p class="drop-hint">${icon('arrow-down')} Drop abilities and skill systems here.</p>` : ''}</fieldset>
    ${choicesBlock()}
    ${isClass ? skillSystemsBlock(held) : ''}
    ${legacy.length ? `<fieldset class="resolution-block container-contents-block"><legend>Given earlier</legend>${legacy.map(legacyRow).join('')}
      <p class="hint">Given before levels were tracked. They go with the ${what}.</p></fieldset>` : ''}`;
}

/**
 * A class's skill systems: lines naming a system (its identifier, or its name), each with the
 * points it gives at level 1 and at each level after (skill points systems), and a table by this
 * class's levels (Automatic: the skills' values; skill points: the ranks it recommends).
 * The systems are found among this class's own, the character's, and the directory's.
 */
function skillSystemsBlock(held) {
  const lines = d().skillPoints ?? [];
  const systems = new Map();
  for (const k of [...(S.skillCandidates ?? []), ...held.filter((k) => k.type === 'osr.skills')]) systems.set(slugify(k.data?.identifier || k.name), k);
  const known = [...new Set([...systems.keys(), ...lines.map((l) => l.system)].filter(Boolean))];
  const levels = Math.max(1, (d().levels ?? []).length);
  const line = (l, i) => {
    const doc = systems.get(slugify(l.system ?? ''));
    const sys = doc ? skillSystemOf(doc.data) : null;
    const auto = l.advancement === 'auto';
    const set = Object.keys(l.table ?? {}).length;
    const points = auto ? '<span class="hint sk-auto-note">Advances automatically: no points</span>'
      : `<label>Level 1 <input type="text" data-list="skillPoints" data-key="first" value="${esc(l.first ?? '')}" placeholder="0" title="Points at level 1: a number or formula"${dis(ed())} /></label>
        <label>Each level after <input type="text" data-list="skillPoints" data-key="perLevel" value="${esc(l.perLevel ?? '')}" placeholder="0" title="Points at each level after: a number or formula"${dis(ed())} /></label>`;
    return `<div class="sk-line" data-row="${i}"><div class="sk-line-head">
        <input type="text" class="sk-line-system" data-list="skillPoints" data-key="system" value="${esc(l.system ?? '')}" list="sk-systems" placeholder="Skill system"${dis(ed())} />
        ${doc ? `<span class="sk-line-name" title="${esc(doc.name)}">${esc(doc.name)}</span>` : ''}
        <select class="sk-line-adv" data-list="skillPoints" data-key="advancement" title="How this class advances it: skill points spent on ranks, or automatically from its values by level"${dis(ed())}><option value="points"${auto ? '' : ' selected'}>Skill points</option><option value="auto"${auto ? ' selected' : ''}>Automatic</option></select>${points}
        ${ed() ? `<a class="row-remove" data-action="listRemove" data-list="skillPoints" title="Delete">${icon('trash')}</a>` : ''}</div>
      <details class="sk-line-table" data-sync="sk-line-${i}"${auto && !set ? ' open' : ''}><summary>${icon('caret-down', 'caret')} ${auto ? 'Values by level' : 'Recommended ranks by level'}${set ? '' : ' <span class="hint">(none set)</span>'}</summary>
        ${sys?.skills.length && ed() ? `<div class="sk-table-tools"><a class="smart-toggle${S.smart ? ' is-on' : ''}" data-action="toggleSmartFill" title="Smart fill: a change also fills the rows below that showed the old value">${icon('wand-magic-sparkles')} Smart</a></div>` : ''}
        ${classSkillTable({ line: l, index: i, sys, levels, ed: ed() })}
        <p class="hint">${auto ? "Each skill's value at each of this class's levels" : 'The ranks this class suggests each skill have by each level; the level-up shows them beside the points to spend'}. A blank cell keeps the value above (shown faintly); with <b>Smart</b> on, a change fills the rows below that showed the old value.</p></details></div>`;
  };
  return `<fieldset class="resolution-block sk-points"><legend>Skill systems</legend>
    ${lines.length ? lines.map(line).join('') : '<p class="empty-hint">Advances no skill systems.</p>'}
    <datalist id="sk-systems">${known.map((k) => `<option value="${esc(k)}"></option>`).join('')}</datalist>
    ${ed() ? `<button type="button" class="add-level" data-action="listAdd" data-list="skillPoints">${icon('plus')} Add skill system</button>` : ''}
    <p class="hint">For a skill system the character has (this class's, or any other with that identifier). Points are paid as each class level is reached: a number or a formula (<code>2 + @int</code>, <code>@classlevel</code>). The values by level go by this class's level, so one system can advance differently in each class.</p></fieldset>`;
}

/** Copy dropped abilities and skill systems (with their flags, so their effects) into this class or ancestry, as templates. */
async function copyAbilities(ids, into) {
  const docs = (await Promise.all(ids.map((id) => tavern.documents.get(id)))).filter(Boolean);
  const fresh = (a) => (a.type === 'osr.skills' ? { points: 0, ranks: {}, awarded: {} } : {});
  const entries = (withFlags) => docs.map((a) => ({ id: a.id, type: a.type, name: a.name, data: { ...a.data, ...fresh(a), grantedBy: '', grantedFrom: '' }, ...(withFlags ? { flags: a.flags ?? {} } : {}) }));
  try {
    await tavern.documents.createMany(entries(true), { into });
  } catch {
    await guard(tavern.documents.createMany(entries(false), { into }));
    toast('Copied without its effects.');
  }
}

/** On a character: have the rules give them what's now reached (and take what isn't), then show it. */
async function syncGrants() {
  if (S.grants?.actorId) await runAction('grants-sync', { actorId: S.grants.actorId });
  return loadGrants();
}

/** A change as the effect list shows it: "skill.listen ≥ 5", "abilities.str.bonus +1". */
const MODE_SIGN = { override: '=', upgrade: '≥', downgrade: '≤', multiply: '×' };
const changeText = (c) => `${String(c.key).replace(/^data\./, '')} ${!c.mode || c.mode === 'add' ? signed(c.value) : `${MODE_SIGN[c.mode] ?? '='} ${c.value}`}`;

function effectsTab() {
  // Its own effects (TM F64). `S.doc.effects` are those that apply to it, which an item's own
  // don't: they go to whoever holds it.
  const list = S.doc.ownEffects ?? S.doc.effects ?? [];
  return `<div class="effects-manager"><div class="effects-section"><div class="effects-section-header"><h3 class="block-title">Effects</h3>${ed() ? `<a class="effect-control add" data-action="effectCreate">${icon('plus')} Add</a>` : ''}</div>
    <ul class="effects-list">${list.map((e) => `<li class="effect-row" data-effect-id="${esc(e.id)}"><span class="effect-img">${icon('sparkles')}</span><span class="effect-name">${esc(e.name)}</span>
      <span class="effect-duration">${esc((e.changes ?? []).map(changeText).join(', '))}${e.disabled ? ' (off)' : ''}</span>
      ${ed() ? `<span class="effect-controls"><a class="effect-control" data-action="effectEdit" title="Edit">${icon('edit')}</a><a class="effect-control" data-action="effectDelete" title="Delete">${icon('trash')}</a></span>` : ''}</li>`).join('') || '<li class="effect-empty empty-hint">No effects.</li>'}</ul>
    <p class="hint">An item's effects apply to the character holding it${type() === 'osr.ability' ? ' (a toggle ability: only while it is on)' : ''}.</p></div></div>`;
}

// ---------------------------------------------------------------- render
onTableNames(() => render());
function render() {
  if (!S.doc) return;
  const root = $root();
  const open = openSyncs(root);
  const focus = rememberFocus(root);
  const scroll = root.querySelector('section.tab.active')?.scrollTop ?? 0;
  const tabs = tabList();
  if (!tabs.some(([id]) => id === S.tab)) S.tab = 'details';
  const body = {
    details: details, magic: classMagic, grants: grantsTab, weapon: weaponTab, ammoWeapons: ammoTab, contents: contentsTab, effects: effectsTab,
    skills: () => skillList({ doc: S.doc, ed: ed(), onActor: S.skillOnActor, open: S.openSkills }),
  };
  root.innerHTML = header()
    + `<nav class="sheet-tabs tabs" data-group="primary">${tabs.map(([id, l]) => `<a class="item ${id === S.tab ? 'active' : ''}" data-action="tab" data-tab="${id}">${l}</a>`).join('')}</nav>`
    + tabs.map(([id]) => tab(id, id === S.tab ? body[id]() : '')).join('');
  restoreSyncs(root, open);
  wirePopovers(root);
  loadPictures(root);
  renderMarkdown(root);
  applyTagFilter();
  const active = root.querySelector('section.tab.active');
  if (active) active.scrollTop = scroll;
  restoreFocus(root, focus);
  document.title = `${LABEL[type()] ?? 'Item'}: ${showIdentified() ? S.doc.name : d().unidentifiedName || unknownLabel()}`;
}
function applyTagFilter() {
  const needle = S.tagFilter.trim().toLowerCase();
  for (const l of document.querySelectorAll('[data-tag-label]')) l.hidden = !!needle && !l.dataset.tagLabel.includes(needle);
}

// ---------------------------------------------------------------- Progression choices (data.creation)
/**
 * What a character of this class or ancestry rolls or chooses, level by level: steps that use core
 * tables (shared/builder.js). Level 1's are the Character Builder's; a class's later levels come up
 * in the level-up panel. They're this document's own, so they travel with it through archives; a
 * campaign can still use its own version of level 1's, set on the builder's settings.
 */
/**
 * Rolls and choices (on the Grants tab): what a character of this class or ancestry rolls or
 * chooses from tables, by level. Level 1's are the Character Builder's; later levels', the level-up's.
 */
function choicesBlock() {
  const what = type() === 'osr.class' ? 'class' : 'ancestry';
  return `<fieldset class="resolution-block creation-tab"><legend>Rolls and choices</legend>
    ${stepsEditor('own', d().creation, { editable: ed() })}
    <p class="hint">What a character of this ${what} rolls or chooses from tables, by level. <b>Lvl 1</b> steps are the Character Builder's: kit rolls, a starting spell, a glamour.${what === 'class' ? ' Steps for later levels come up when the character levels up in it (a new rune each level, say).' : ''} <b>Roll on a table</b> rolls it (a number of times, optionally with no repeats); <b>Choose from a table</b> picks up to a number of its lines. Document lines come onto the character as copies, a line's count as their quantity. <b>Kit</b> steps are skipped when the character buys equipment instead.</p>
    <p class="hint">Use tables players can roll (and, to choose from, see the lines of). If this ${what} is kept in an archive, use tables in the same archive, so they travel with it.</p></fieldset>`;
}
const writeCreation = (recipe) => writeData({ creation: recipe });

// ---------------------------------------------------------------- writes
const writeData = (patch) => guard(tavern.documents.update(S.doc.id, { data: patch }));
const writeCastings = (castings) => writeData({ castings });
const listOf = (key) => (d()[key] ?? []).map((r) => ({ ...r }));
const BLANK = { costs: { slug: '', amount: 1 }, weaponDamages: { weaponId: '', damage: '' }, skillPoints: { system: '', advancement: 'points', first: '', perLevel: '', table: {} } };

/** Smart fill-down: rows below a changed cell that still held its old value follow it. */
function fillDown(column, row, oldValue, newValue) {
  const out = [];
  if (oldValue === newValue) return out;
  for (let i = row + 1; i < column.length; i++) { if (column[i] !== oldValue) break; out.push(i); }
  return out;
}

const ACTIONS = {
  tab: (el) => { S.tab = el.dataset.tab; render(); if (S.tab === 'grants') loadGrants(); },
  // A Skill System's own buttons (skill-system.js): each gives the data to write.
  // A skill's description, opened below its row (or closed).
  skillDesc: (el) => { const k = el.dataset.skillKey; if (S.openSkills.has(k)) S.openSkills.delete(k); else S.openSkills.add(k); render(); },
  ...Object.fromEntries(Object.entries(SKILL_ACTIONS).map(([k, fn]) => [k, (el) => { const p = fn(el, d()); if (p) writeData(p); }])),
  addStep: () => writeCreation(withStep(d().creation)),
  removeStep: (el) => writeCreation(withoutStep(d().creation, el)),
  copyStep: (el) => writeCreation(withCopy(d().creation, el)),
  moveStep: (el) => { if (!el.classList.contains('is-off')) writeCreation(withMoved(d().creation, el, Number(el.dataset.delta))); },
  sortSteps: () => writeCreation(withSorted(d().creation)),
  pickTable: (el) => {
    const { index } = stepAt(el);
    pickTable((ref) => writeCreation(withField(d().creation, index, 'table', ref)), { current: d().creation?.steps?.[index]?.table });
  },
  pickStepItem: (el) => {
    const { index } = stepAt(el);
    pickStepItem((ref) => writeCreation(withField(d().creation, index, 'item', ref)), { current: d().creation?.steps?.[index]?.item });
  },
  editImage: async () => { if (!ed()) return; const p = await tavern.assets.pick({ current: d().img || undefined }); if (p) setPath(S.doc.id, 'img', p); },
  toggleEdit: (el) => { const p = el.dataset.path; if (S.editing.has(p)) S.editing.delete(p); else S.editing.add(p); render(); },
  toggleSmartFill: () => { S.smart = !S.smart; for (const b of document.querySelectorAll('.smart-toggle')) b.classList.toggle('is-on', S.smart); },
  listAdd: (el) => writeData({ [el.dataset.list]: [...listOf(el.dataset.list), { ...BLANK[el.dataset.list] }] }),
  listRemove: (el) => { const i = Number(el.closest('[data-row]').dataset.row); const rows = listOf(el.dataset.list); rows.splice(i, 1); writeData({ [el.dataset.list]: rows }); },
  addLevel: () => {
    const levels = listOf('levels');
    const prev = levels[levels.length - 1];
    const castings = castingsOf(S.doc);
    for (const e of Object.values(castings)) addProgressionRow(e.progression, levels.length);
    levels.push(prev ? { ...prev } : { xp: 0, attack: 0, death: 18, ray: 18, hold: 18, breath: 18, spell: 18 });
    writeData({ levels, castings });
  },
  removeLevel: (el) => {
    const levels = listOf('levels');
    levels.splice(Number(el.dataset.index), 1);
    const castings = castingsOf(S.doc);
    for (const e of Object.values(castings)) trimProgression(e.progression, levels.length);
    writeData({ levels, castings });
  },
  addCasting: () => writeCastings({ ...castingsOf(S.doc), [`c${Math.random().toString(36).slice(2, 10)}`]: castingEntry({}) }),
  removeCasting: async (el) => {
    const id = el.closest('[data-casting-id]').dataset.castingId;
    if (!(await tavern.ui.confirm('Remove this spellcasting system? Characters holding this class lose its slots, prepared, known and learned spells.', { ok: 'Remove' }))) return;
    const castings = castingsOf(S.doc);
    delete castings[id];
    writeCastings(castings);
  },
  addAccessTag: (el) => {
    const id = el.dataset.castingId;
    const castings = castingsOf(S.doc);
    castings[id].access.tags.push({ tag: S.hb.tags.find((t) => t.source === castings[id].source)?.key ?? '', grade: 'full', maxLevel: 1 });
    writeCastings(castings);
  },
  removeAccessTag: (el) => {
    const castings = castingsOf(S.doc);
    castings[el.dataset.castingId].access.tags.splice(Number(el.dataset.index), 1);
    writeCastings(castings);
  },
  openContained: (el) => tavern.sheet.open(el.closest('[data-contained-id]').dataset.containedId).catch(() => undefined),
  removeContained: async (el) => {
    const id = el.closest('[data-contained-id]').dataset.containedId;
    const kid = (S.doc.children ?? []).find((k) => k.id === id);
    if (kid && await tavern.ui.confirm(`Delete **${kid.name}** from this container?`, { ok: 'Delete' })) guard(tavern.documents.delete(id));
  },
  // A new ability or skill system made here, inside this class or ancestry (granted at level 1), and opened to fill in.
  newGrant: async (el) => {
    const t = el.dataset.type;
    const data = t === 'osr.skills' ? { grantLevel: 1 } : { grantLevel: 1, category: type() === 'osr.class' ? 'Class Feature' : 'Ancestry Trait' };
    const id = await guard(tavern.documents.create({ type: t, name: t === 'osr.skills' ? 'New Skill System' : 'New Ability', data }));
    if (typeof id !== 'string') return;
    await syncGrants();
    tavern.sheet.open(id).catch(() => undefined);
  },
  removeGrant: async (el) => {
    const id = el.closest('[data-contained-id]').dataset.containedId;
    const name = el.closest('[data-contained-id]').querySelector('.contained-name')?.textContent ?? 'this ability';
    const what = type() === 'osr.class' ? 'class' : 'ancestry';
    const copy = S.grants?.granted.some((a) => a.id === id);
    const msg = copy ? `Delete **${name}** from ${S.grants.actorName}?`
      : `Delete **${name}** from this ${what}?${S.grants?.actorId ? ` ${S.grants.actorName} loses their copy.` : ''}`;
    if (await tavern.ui.confirm(msg, { ok: 'Delete' })) { await guard(tavern.documents.delete(id)); loadGrants(); }
  },
  effectCreate: (el, e) => editEffect(null, e),
  effectEdit: (el, e) => editEffect(el.closest('[data-effect-id]')?.dataset.effectId, e),
  effectDelete: async (el) => {
    const id = el.closest('[data-effect-id]')?.dataset.effectId;
    if (id && await tavern.ui.confirm('Delete this effect?', { ok: 'Delete' })) guard(tavern.effects.remove(S.doc.id, id));
  },
};

/** Add (no id) or edit one of this document's own effects, in core's effect editor (TM ADR 0130). */
function editEffect(effectId, e) {
  const at = e ? { x: e.clientX, y: e.clientY } : undefined;
  guard(tavern.ui.editEffect(S.doc.id, effectId ?? undefined, at ? { at } : {}));
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('#sheet [data-action]');
  if (!t) return;
  const fn = ACTIONS[t.dataset.action];
  if (!fn) return;
  e.preventDefault();
  e.stopPropagation();
  fn(t, e);
});
document.addEventListener('input', (e) => { if (e.target.classList?.contains('tag-filter')) { S.tagFilter = e.target.value; applyTagFilter(); } });
// A skill's description: how it reads on the card follows as it's typed (saved when the box is left).
let descTimer = 0;
document.addEventListener('input', (e) => {
  const box = e.target.closest?.('.sk-desc-panel textarea');
  if (!box) return;
  clearTimeout(descTimer);
  descTimer = setTimeout(() => { const view = box.closest('.sk-desc-panel').querySelector('[data-md-view]'); if (view) { view.dataset.mdView = box.value; renderMarkdown(view.parentElement); } }, 300);
});
// A skill table's column under the pointer (or focused): its skill name lit, to line values up.
function markSkillColumn(td) {
  for (const th of document.querySelectorAll('.sk-table th.is-col')) th.classList.remove('is-col');
  const table = td?.closest('.sk-table');
  if (table) table.querySelectorAll('thead th')[td.cellIndex]?.classList.add('is-col');
}
document.addEventListener('mouseover', (e) => { const td = e.target.closest?.('.sk-table td'); if (td || e.target.closest?.('.sk-table') === null) markSkillColumn(td && td.cellIndex > 0 ? td : null); });
document.addEventListener('focusin', (e) => { const td = e.target.closest?.('.sk-table td'); if (td) markSkillColumn(td); });

document.addEventListener('change', (e) => {
  // A coin stack's experience: one choice, both flags (Earns XP / No XP).
  if (e.target.matches?.('[data-coin-xp]')) { const st = COIN_STATES[e.target.value] ?? COIN_STATES.found; guard(tavern.documents.update(S.doc.id, [{ op: 'set', path: 'givesXp', value: st.data.givesXp }, { op: 'set', path: 'xpAwarded', value: st.data.xpAwarded }])); return; }
  const el = e.target;
  if (!el.closest('#sheet') || !ed() || el.classList.contains('tag-filter')) return;
  if (el.dataset.grantLevel) {
    const level = Math.max(1, Math.min(99, Math.trunc(Number(el.value)) || 1));
    return guard(tavern.documents.update(el.dataset.grantLevel, [{ op: 'set', path: 'grantLevel', value: level }])).then(syncGrants);
  }
  if (el.dataset.sf) return writeCreation(changeStep(d().creation, el));
  if (type() === 'osr.skills') { const p = skillChange(el, d()); if (p) return writeData(p); }
  // An ability's uses limit: the formula, with the older number cleared (so blank is unlimited).
  if (el.dataset.usesMax !== undefined) return guard(tavern.documents.update(S.doc.id, [{ op: 'set', path: 'uses.maxFormula', value: el.value.trim().slice(0, 200) }, { op: 'set', path: 'uses.max', value: 0 }]));
  if (el.dataset.field) return setPath(S.doc.id, el.dataset.field, inputValue(el));
  if (el.dataset.sktLine !== undefined) { const lines = classTableChange(el, d().skillPoints, { smart: S.smart, levels: Math.max(1, (d().levels ?? []).length) }); return lines ? writeData({ skillPoints: lines }) : undefined; }
  if (el.dataset.list) {
    const rows = listOf(el.dataset.list);
    const i = Number(el.closest('[data-row]').dataset.row);
    rows[i] = { ...rows[i], [el.dataset.key]: inputValue(el) };
    return writeData({ [el.dataset.list]: rows });
  }
  if (el.dataset.tagset) {
    const key = el.dataset.tagset;
    const set = new Set(d()[key] ?? []);
    if (el.checked) set.add(el.value); else set.delete(el.value);
    return setPath(S.doc.id, key, [...set]);
  }
  if (el.dataset.containedQty !== undefined) return setPath(el.closest('[data-contained-id]').dataset.containedId, 'quantity', Math.max(0, Math.trunc(Number(el.value) || 0)));
  if (el.dataset.levelRow !== undefined) {
    const levels = listOf('levels');
    const row = Number(el.dataset.levelRow);
    const col = el.dataset.levelCol;
    const value = inputValue(el);
    const old = levels[row]?.[col];
    levels[row] = { ...levels[row], [col]: value };
    if (S.smart && col !== 'xp') for (const r of fillDown(levels.map((l) => l[col]), row, old, value)) levels[r] = { ...levels[r], [col]: value };
    return writeData({ levels });
  }
  if (el.dataset.cfield) {
    const castings = castingsOf(S.doc);
    const parts = el.dataset.cfield.split('.').slice(1);
    let at = castings;
    for (const p of parts.slice(0, -1)) at = at[p] ?? (at[p] = {});
    at[parts.at(-1)] = inputValue(el);
    return writeCastings(castings);
  }
  if (el.dataset.prog) {
    const [id, key, rowText, colText] = el.dataset.prog.split('|');
    const castings = castingsOf(S.doc);
    const p = castings[id].progression;
    const row = Number(rowText);
    const value = inputValue(el);
    const levels = castingRows(castings[id]);
    if (colText === undefined) {
      while (p[key].length < levels) p[key].push(0);
      const old = Number(p[key][row]) || 0;
      p[key][row] = value;
      if (S.smart) for (const r of fillDown(p[key].map(Number), row, old, value)) p[key][r] = value;
    } else {
      const col = Number(colText);
      // Refresh cells are periods ('' for by hand); the rest are counts.
      const isText = key === 'refresh';
      const cell = isText ? (value in SPELL_PERIODS ? value : '') : value;
      p[key] ??= [];
      while (p[key].length < levels) p[key].push([]);
      const column = p[key].map((r) => (isText ? String(r?.[col] ?? '') : Number(r?.[col]) || 0));
      const old = column[row];
      const put = (r) => { const arr = [...(p[key][r] ?? [])]; while (arr.length <= col) arr.push(isText ? '' : 0); arr[col] = cell; p[key][r] = arr; };
      put(row);
      if (S.smart) for (const r of fillDown(column, row, old, cell)) put(r);
    }
    return writeCastings(castings);
  }
});

// Drops on a container's Contents tab file the item inside it (spells only in a spellbook).
tavern.sheet.onDrop(async (dropped) => {
  // One of its own rows dragged back onto it (TM F43): already here.
  if ((S.doc.children ?? []).some((k) => k.id === dropped.id)) return;
  // A class or ancestry: abilities it grants (held as templates; on a character, given to them).
  if (GRANTERS.has(type())) {
    if (!ed()) return;
    if (!GRANTED.has(dropped.type)) return toast(`Drop abilities or skill systems on a ${type() === 'osr.class' ? 'class' : 'ancestry'} to grant them.`);
    if (dropped.archived) { await importArchived(dropped, S.doc.id); return syncGrants(); }
    if (dropped.embedded && !S.grants?.actorId) { await guard(tavern.documents.adopt(dropped.id)); return; }
    await copyAbilities([dropped.id], S.doc.id);
    return syncGrants();
  }
  if (!ed() || type() !== 'osr.container') return toast('Drop items on a container or a character.');
  if (dropped.type === 'osr.spell' ? d().kind !== 'spellbook' : !PHYSICAL_TYPES.has(dropped.type)) return toast(dropped.type === 'osr.spell' ? 'Spells go only in spellbooks.' : 'Only physical items go in a container.');
  if (dropped.id === S.doc.id) return toast('A container cannot go inside itself.');
  if (dropped.archived) return importArchived(dropped, S.doc.id);
  if (dropped.embedded) { await guard(tavern.documents.adopt(dropped.id)); return; }
  // Copied whole: its effects (even those that never pass to a holder) and what it holds.
  guard(tavern.documents.copy([dropped.id]));
});

/** An archive entry dropped here (TM F42): brought in with what it holds and its flags (effects). */
const importArchived = (dropped, into) =>
  guard(tavern.archives.import({ archive: dropped.archived.archiveId, entry: dropped.archived.entryId }, { into }));

tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); render(); });
/** What names a skill system's or resource's effect targets: its name, identifier and skills. */
const targetNames = (doc) => JSON.stringify([doc?.name, doc?.base?.data?.identifier ?? doc?.data?.identifier, doc?.base?.data?.skills ?? doc?.data?.skills ?? null]);
let targetsTimer = 0;
tavern.sheet.subscribe((doc) => {
  const first = S.doc?.id !== doc.id;
  // A GM's skill system or resource changed its names (here, or in an archive, where no hook hears
  // it): the campaign's effect targets set again, once the typing stops.
  if (!first && isGM() && ['osr.skills', 'osr.resource'].includes(doc.type) && targetNames(doc) !== targetNames(S.doc)) {
    clearTimeout(targetsTimer);
    targetsTimer = setTimeout(() => runAction('effect-targets', {}), 1500);
  }
  S.doc = doc;
  render();
  if (first || S.tab === 'grants') loadGrants();
  if (first && type() === 'osr.skills') loadSkillHolder();
  // A GM on a skill system or resource: the campaign's effect targets for skills and pools, set again.
  if (first && isGM() && ['osr.skills', 'osr.resource'].includes(type())) runAction('effect-targets', {}).catch?.(() => undefined);
});

/** Whether this skill system is a character's (or creature's): its Skills tab then shows their ranks. */
async function loadSkillHolder() {
  const id = S.doc.id;
  const mine = await tavern.documents.get(id);
  const holder = mine?.parentId ? await tavern.documents.get(mine.parentId) : null;
  if (S.doc?.id !== id) return;
  S.skillOnActor = !!holder && ACTOR_TYPES.has(holder.type);
  if (S.skillOnActor) render();
}
