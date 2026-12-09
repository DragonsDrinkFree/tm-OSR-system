// The OSR creature sheet: a stat block in the character sheet's look. Everything is the creature's
// own data (attacks, saves and special abilities are lists on it); what it carries is held items.
// Rolls go through the rules (creature-attack, creature-save, creature-hp, embed-morale), so the
// cards are the same as the combat toolbar's: at your targets, with Apply buttons.
import { PHYSICAL_TYPES, SAVES } from '../shared/config.js';
import { homebrewOf, creatureSaveRow, saveLabel } from '../shared/magic.js';
import { saveKey } from '../shared/embeds.js';
import { childrenIndex, contentsWeight, effectiveWeight, unitWeight, coinWeightOf, roundWeight, wouldCycle, canHold } from '../shared/containers.js';
import { speedsLine } from '../shared/movement.js';
import { activeSection, inactiveSection, switchOwnEffect } from './effects.js';
import { esc, icon, signed, chk, dis, picture, loadPictures, wirePopovers, toast, guard, setPath, runAction, inputValue } from './lib.js';

const S = { doc: null, hb: homebrewOf(null), tab: 'combat', editing: new Set(), collapsed: new Set() };
const $root = () => document.getElementById('sheet');
const D = () => S.doc.derived ?? {};
const d = () => S.doc.data ?? {};
const ed = () => !!S.doc.editable;
const isGM = () => S.doc.viewer?.role === 'gm';
const list = (key) => (Array.isArray(d()[key]) ? d()[key].map((r) => ({ ...r })) : []);
const writeList = (key, rows) => guard(tavern.documents.update(S.doc.id, { data: { [key]: rows } }));
const editing = (key) => ed() && S.editing.has(key);

const TABS = [['combat', 'Combat'], ['details', 'Details'], ['carried', 'Carried'], ['notes', 'Notes'], ['effects', 'Effects']];
const SIZES = { small: 'Small', medium: 'Medium', large: 'Large' };
const ATTACK_TYPES = { attack: 'Attack', breath: 'Breath', spell: 'Spell', other: 'Other' };
const NEW_ATTACK = { attackName: 'Attack', numAttacks: 1, attackBonus: 0, attackDamage: '1d6', attackEffect: '', attackType: 'attack', rangeShort: 0, rangeMedium: 0, rangeLong: 0, attackGroup: '' };

// ---------------------------------------------------------------- header
function header() {
  const hp = d().hp ?? { value: 0, max: 0 };
  const lvl = Number(d().level) || 0;
  const stat = (label, value, extra = '') => `<div class="stat cr-stat"${extra}><span class="stat-label">${label}</span><span class="stat-value">${value}</span></div>`;
  return `<header class="sheet-header creature-header">
    ${picture(d().portrait || S.doc.picture, 'osr.creature', 'profile-img', 100, S.doc.name).replace('<img ', `<img${ed() ? ' data-action="editImage" title="Change portrait"' : ''} `)}
    <div class="header-fields">
      <div class="cr-identity">${[SIZES[d().size] ?? '', d().monsterType, d().alignment].filter(Boolean).map(esc).join(' · ') || '<span class="empty-hint">Creature</span>'}</div>
      <div class="cr-vitals">
        <div class="stat hp-box cr-hp"><span class="hp-legend stat-label">HP</span>
          <div class="hp-panel"><input type="number" data-field="hp.value" value="${hp.value ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <div class="hp-panel"><input type="number" data-field="hp.max" value="${hp.max ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <span class="hp-sublabel hp-sublabel-current">Current</span><span class="hp-sublabel hp-sublabel-max">Max</span></div>
        <div class="cr-stats">
          ${editing('stats')
            ? `<label class="stat cr-stat"><span class="stat-label">Level / HD</span><input type="number" data-field="level" value="${lvl}" data-dtype="Number" /></label>
               <label class="stat cr-stat"><span class="stat-label">HP dice</span><input type="text" data-field="hpDice" value="${esc(d().hpDice ?? '')}" /></label>
               <label class="stat cr-stat"><span class="stat-label">AC</span><input type="number" data-field="ac" value="${d().ac ?? 10}" data-dtype="Number" /></label>
               <label class="stat cr-stat"><span class="stat-label">Morale</span><input type="number" data-field="morale" value="${d().morale ?? 7}" min="2" max="12" data-dtype="Number" /></label>
               <label class="stat cr-stat"><span class="stat-label">XP</span><input type="number" data-field="xpAward" value="${d().xpAward ?? 0}" data-dtype="Number" /></label>`
            : `${stat('Level', lvl, ` title="Hit Dice ${esc(d().hpDice || '')}"`)}
               ${stat('AC', D().ac?.value ?? d().ac ?? 10)}
               <a class="stat cr-stat cr-roll" data-action="rollMorale" title="Roll morale (2d6)"><span class="stat-label">Morale</span><span class="stat-value">${d().morale ?? '—'}</span></a>
               ${stat('XP', d().xpAward ?? 0)}`}
          ${ed() ? `<span class="cr-stat-controls"><a data-action="toggleEdit" data-edit="stats" title="${editing('stats') ? 'Done' : 'Edit level, hit dice, AC, morale and XP'}">${icon(editing('stats') ? 'check' : 'edit')}</a>
            <a data-action="rollHp" title="Roll hit points from ${esc(d().hpDice || '1d8')}">${icon('dice-d20')}</a></span>` : ''}
        </div>
      </div>
      ${D().speeds ? `<p class="hint cr-speeds">${esc(speedsLine(D().speeds))}</p>` : ''}
    </div></header>`;
}

function tabsNav() {
  return `<nav class="sheet-tabs tabs" data-group="primary">${TABS.map(([id, label]) => `<a class="item ${id === S.tab ? 'active' : ''}" data-action="tab" data-tab="${id}">${label}</a>`).join('')}</nav>`;
}
const tab = (id, inner) => `<section class="tab ${id === S.tab ? 'active' : ''}" data-group="primary" data-tab="${id}">${inner}</section>`;

/** A framed group (the character sheet's category look), with an Add link. */
const group = (title, body, add = '') => `<details class="ability-group" open><summary class="block-title"><span>${title}</span>${add}${icon('caret-down', 'caret')}</summary>${body}</details>`;
const addLink = (action, label) => (ed() ? `<a class="add-inline" data-action="${action}" title="${label}">${icon('plus')}</a>` : '');

// ---------------------------------------------------------------- combat
/**
 * Every save: the Creatures table's (Home Brew) for its Hit Dice, unless it has its own. Its own are
 * the `saves` list (by label: Death, Doom, Wands… all read), so older creatures keep theirs.
 */
function saves() {
  const table = creatureSaveRow(S.hb.creatureSaves, d().level);
  const own = {};
  for (const r of d().saves ?? []) { const k = saveKey(r.label, S.hb.saves?.labels); const n = Number(r.target); if (k && n > 0) own[k] = n; }
  return Object.keys(SAVES).map((key) => ({ key, label: saveLabel(S.hb, key), table: table?.[key] ?? null, own: own[key] ?? null, value: D().saves?.[key] ?? own[key] ?? table?.[key] ?? null }));
}

function savesBar() {
  const list = saves();
  if (editing('saves')) {
    return `<div class="cr-saves-edit">${list.map((s) => `<label class="cr-save-edit"><span>${esc(s.label)}</span>
      <input type="number" data-save-key="${s.key}" value="${s.own ?? ''}" placeholder="${s.table ?? ''}" min="1" max="30" title="Blank: ${s.table ?? '—'} from Home Brew ▸ Creatures for ${Number(d().level) || 0} HD" /></label>`).join('')}
      <a class="add-inline" data-action="toggleEdit" data-edit="saves">${icon('check')} Done</a>
      <p class="hint cr-wide">Blank saves follow Home Brew ▸ Creatures for its Hit Dice. Type a number to give it its own.</p></div>`;
  }
  return `<div class="saves-bar">${list.map((s) => `<a class="save${s.own != null ? ' is-own' : ''}" data-action="rollSave" data-save="${s.key}" title="Roll this save${s.own != null ? ` (its own; ${s.table ?? '—'} by its HD)` : ' (by its Hit Dice)'}"><span class="save-label">${esc(s.label)}</span><span class="save-value">${s.value ?? '—'}</span></a>`).join('')}
    ${ed() ? `<a class="save cr-save-edit-link" data-action="toggleEdit" data-edit="saves" title="Edit saves">${icon('edit')}</a>` : ''}</div>`;
}

function attackLine(a) {
  const n = Math.max(1, Number(a.numAttacks) || 1);
  const type = a.attackType ?? 'attack';
  const range = (Number(a.rangeShort) || 0) > 0 ? `${a.rangeShort}/${a.rangeMedium || '—'}/${a.rangeLong || '—'}` : '';
  return [type === 'attack' ? `${signed(a.attackBonus)} to hit` : ATTACK_TYPES[type], a.attackDamage, range && `range ${range}`].filter(Boolean).join(' · ') + (n > 1 ? ` · ×${n}` : '');
}

function attackRow(a, i) {
  const key = `attack:${i}`;
  if (editing(key)) {
    const f = (k, label, type = 'text', extra = '') => `<label class="cr-field"><span>${label}</span><input type="${type}" data-list="attacks" data-key="${k}" value="${esc(a[k] ?? '')}"${type === 'number' ? ' data-dtype="Number"' : ''}${extra} /></label>`;
    return `<li class="ability-item cr-edit-row" data-row="${i}"><div class="cr-edit-grid">
      ${f('attackName', 'Name')}${f('numAttacks', 'Number', 'number', ' min="1"')}${f('attackBonus', 'Bonus', 'number')}${f('attackDamage', 'Damage')}
      <label class="cr-field"><span>Type</span><select data-list="attacks" data-key="attackType">${Object.entries(ATTACK_TYPES).map(([v, l]) => `<option value="${v}"${(a.attackType ?? 'attack') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      ${f('attackGroup', 'Routine')}${f('rangeShort', 'Short', 'number', ' min="0"')}${f('rangeMedium', 'Medium', 'number', ' min="0"')}${f('rangeLong', 'Long', 'number', ' min="0"')}
      <label class="cr-field cr-wide"><span>Effect</span><input type="text" data-list="attacks" data-key="attackEffect" value="${esc(a.attackEffect ?? '')}" /></label>
    </div><span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Done">${icon('check')}</a><a data-action="removeRow" data-list="attacks" title="Delete">${icon('trash')}</a></span></li>`;
  }
  const roll = `<a class="ability-use-trigger" data-action="rollAttack" title="Roll at your targets"><span class="ability-icon-wrap">${picture(d().portrait || S.doc.picture, 'osr.creature', 'ability-icon', 24)}${icon('dice-d20', 'ability-icon-d20')}</span><span class="ability-title">${esc(a.attackName || 'Attack')}</span></a>`;
  return `<li class="ability-item" data-row="${i}">${roll}<span class="cr-attack-line">${esc(attackLine(a))}</span>
    ${a.attackEffect ? `<span class="ability-target" title="Effect">${esc(a.attackEffect)}</span>` : ''}
    ${ed() ? `<span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Edit">${icon('edit')}</a></span>` : ''}</li>`;
}

function attacksBlock() {
  const rows = list('attacks');
  // Attacks sharing a Routine are made together (the combat toolbar's buttons); listed together.
  const routines = new Map();
  rows.forEach((a, i) => { const g = String(a.attackGroup ?? '').trim(); if (!routines.has(g)) routines.set(g, []); routines.get(g).push([a, i]); });
  const body = [...routines].map(([g, rs]) => `${g && routines.size > 1 ? `<div class="cr-routine"><span>${esc(g)}</span>${rs.length > 1 ? `<a class="add-inline" data-action="rollRoutine" data-group="${esc(g)}" title="Roll every attack in this routine">${icon('dice-d20')} All</a>` : ''}</div>` : ''}
    <ul class="ability-list">${rs.map(([a, i]) => attackRow(a, i)).join('')}</ul>`).join('');
  return group('Attacks', body || '<p class="empty-hint">No attacks.</p>', addLink('addAttack', 'Add an attack'));
}

function specialRow(s, i) {
  const key = `special:${i}`;
  if (editing(key)) {
    return `<li class="ability-item cr-edit-row" data-row="${i}"><div class="cr-edit-stack">
      <input type="text" data-list="specialAbilities" data-key="name" value="${esc(s.name ?? '')}" placeholder="Name" />
      <textarea rows="4" data-list="specialAbilities" data-key="description" placeholder="What it does (Markdown; @save, @damage… work)">${esc(s.description ?? '')}</textarea></div>
      <span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Done">${icon('check')}</a><a data-action="removeRow" data-list="specialAbilities" title="Delete">${icon('trash')}</a></span></li>`;
  }
  return `<li class="ability-item cr-special" data-row="${i}"><div class="cr-special-body"><span class="ability-title">${esc(s.name || 'Ability')}</span>
    <div class="cr-md" data-md-view="${esc(s.description ?? '')}"></div></div>
    ${ed() ? `<span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Edit">${icon('edit')}</a></span>` : ''}</li>`;
}

function combatTab() {
  const specials = list('specialAbilities');
  return tab('combat', `${savesBar()}
    <div class="cr-combat">${attacksBlock()}
      ${group('Special abilities', `<ul class="ability-list">${specials.map(specialRow).join('') || '<li class="empty-hint">None.</li>'}</ul>`, addLink('addSpecial', 'Add a special ability'))}</div>`);
}

// ---------------------------------------------------------------- details
function detailsTab() {
  const text = (k, label, max = 200) => `<label class="cr-field"><span>${label}</span><input type="text" data-field="${k}" value="${esc(d()[k] ?? '')}" maxlength="${max}"${dis(ed())} /></label>`;
  const num = (k, label, extra = '', value = d()[k] ?? 0) => `<label class="cr-field"><span>${label}</span><input type="number" data-field="${k}" value="${esc(value)}" data-dtype="Number"${extra}${dis(ed())} /></label>`;
  return tab('details', `
    ${group('Identity', `<div class="cr-grid">
      ${text('monsterType', 'Type', 40)}
      <label class="cr-field"><span>Size</span><select data-field="size"${dis(ed())}>${Object.entries(SIZES).map(([v, l]) => `<option value="${v}"${d().size === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      ${text('alignment', 'Alignment', 40)}${text('intelligence', 'Intelligence', 40)}${text('speech', 'Speech')}</div>`)}
    ${group('Encounters', `<div class="cr-grid">
      ${text('encounters', 'Number appearing', 40)}${num('lairChance', 'Lair chance (%)', ' min="0" max="100"')}${text('treasureType', 'Treasure type', 60)}${text('possessions', 'Possessions')}</div>`)}
    ${group('Movement and riding', `<div class="cr-grid">
      ${num('movement.base', 'Base speed', ' min="0"', d().movement?.base ?? 120)}
      ${num('movement.travelPoints', 'Travel Points a day', ' min="0"', d().movement?.travelPoints ?? 0)}
      <label class="cr-field cr-check"><input type="checkbox" data-field="mount"${chk(d().mount)}${dis(ed())} /><span>Can be ridden / pack animal</span></label>
      ${num('carry', 'Carrying capacity (coins)', ' min="0"')}</div>
      ${D().speeds ? `<p class="hint">${esc(speedsLine(D().speeds))}</p>` : ''}
      <p class="hint">Base speed is feet per exploration turn (B/X; Dolmenwood Speed ×3). A creature that can be ridden takes one rider on a map (Ride).</p>`)}`);
}

// ---------------------------------------------------------------- carried
// Weights are in the campaign's weight unit; Carrying capacity is kept in coins (pounds are 10 coins).
const inLb = () => S.hb.weightUnit === 'lb';
const unit = () => (inLb() ? 'lb' : 'coins');
const capacity = () => (Number(d().carry) || 0) / (inLb() ? 10 : 1);
const fmt = (n) => roundWeight(n).toLocaleString();
const pct = (n, max) => `${Math.max(0, Math.min(100, (n / max) * 100)).toFixed(2)}%`;

/** Carried weight against Carrying capacity, in the character sheet's encumbrance-bar look. */
function loadBar() {
  const load = Number(D().carriedWeight) || 0;
  const max = capacity();
  if (!max) return `<p class="hint">Carried Weight: ${fmt(load)} ${unit()}${ed() ? ' (set its Carrying capacity on Details for a bar)' : ''}.</p>`;
  const over = load > max;
  return `<div class="encumbrance-bars"><div class="enc-bar${over ? ' over-capacity' : ''}">
    <div class="enc-head"><span class="enc-label">Load</span><span class="enc-now">Carried Weight: ${fmt(load)} / ${fmt(max)} ${unit()}${over ? ' · <strong>overloaded</strong>' : ''}</span></div>
    <div class="enc-track" role="meter" aria-label="Load" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${Math.min(load, max)}"><div class="enc-band enc-band-0${over ? '' : ' is-current'}" style="left:0;width:100%"></div><div class="enc-fill" style="width:${pct(load, max)}"></div><span class="enc-needle" style="left:${pct(load, max)}"></span></div>
    <div class="enc-ticks"><span class="enc-tick" style="left:0"><span>0</span></span><span class="enc-tick" style="left:100%"><span>${fmt(max)}</span></span></div></div></div>`;
}

/** Everything it holds: its children plus what sits inside containers (from its rules). */
function allItems() {
  const direct = (S.doc.children ?? []).map((c) => ({ id: c.id, type: c.type, name: c.name, parentId: S.doc.id, data: c.data ?? {} }));
  return [...direct, ...(D().nested ?? [])];
}

/** One carried row and, for an open container, its contents beneath it. */
function heldRow(k, kids, depth, seen) {
  if (seen.has(k.id)) return '';
  seen.add(k.id);
  const box = k.type === 'osr.container';
  const coin = coinWeightOf(S.hb);
  const open = box && !S.collapsed.has(k.id);
  let load = '';
  if (box) {
    const contents = contentsWeight(k, kids, coin);
    const cap = Number(k.data?.capacity) || 0;
    const red = Number(k.data?.weightReduction) || 0;
    load = `<span class="container-load${cap > 0 && contents > cap ? ' cr-over' : ''}" title="Contents weight">${fmt(contents)}${cap ? `/${fmt(cap)}` : ''}${red ? `<span class="container-reduction">−${red}%</span>` : ''}</span>`;
  }
  const qty = Number(k.data?.quantity);
  const weight = box ? effectiveWeight(k, kids, coin) : unitWeight(k, coin) * (qty || 0);
  // A drop on a container (or anything in one) files the item in that container.
  const into = box ? k.id : k.parentId === S.doc.id ? 'held' : k.parentId;
  const row = `<div class="contained-row${box ? ' container-row' : ''}" data-item-id="${esc(k.id)}" data-drop-target="${esc(into)}" style="--depth:${depth}"${ed() ? ` data-drag-document="${esc(k.id)}"` : ''}>
    ${box ? `<a class="container-toggle" data-action="toggleContainer" title="Show or hide contents">${icon(open ? 'caret-down' : 'caret-right')}</a>` : ''}${picture(k.data?.img, k.type, 'item-icon', 24)}<a class="contained-name" data-action="openItem">${esc(k.name)}</a>${qty > 1 ? `<span class="cr-qty">×${qty}</span>` : ''}${load}
    <span class="cr-weight" title="Weight (${unit()})">${fmt(weight)}</span>${ed() ? `<a class="row-remove" data-action="removeItem" title="Delete">${icon('times')}</a>` : ''}</div>`;
  const inside = open ? (kids.get(k.id) ?? []).filter((c) => PHYSICAL_TYPES.has(c.type)).map((c) => heldRow(c, kids, depth + 1, seen)).join('') : '';
  return row + inside;
}

function carriedTab() {
  const items = allItems();
  const kids = childrenIndex(items);
  const seen = new Set();
  const top = (kids.get(S.doc.id) ?? []).filter((k) => PHYSICAL_TYPES.has(k.type));
  return tab('carried', `
    ${group('Carried', `${loadBar()}<div class="cr-held" data-drop-target="held">${top.map((k) => heldRow(k, kids, 0, seen)).join('') || '<p class="empty-hint">Nothing.</p>'}
      ${ed() ? `<p class="drop-hint">${icon('arrow-down')} Drop items here; onto a container to put them in it.</p>` : ''}</div>`)}`);
}

// ---------------------------------------------------------------- notes
function mdBlock(key, title) {
  const k = `md:${key}`;
  const body = editing(k)
    ? `<textarea class="cr-md-edit" rows="10" data-field="${key}">${esc(d()[key] ?? '')}</textarea>`
    : `<div class="cr-md" data-md-view="${esc(d()[key] ?? '')}"></div>`;
  return group(title, body, ed() ? `<a class="add-inline" data-action="toggleEdit" data-edit="${k}" title="${editing(k) ? 'Done' : 'Edit'}">${icon(editing(k) ? 'check' : 'edit')}</a>` : '');
}
function notesTab() {
  return tab('notes', `${mdBlock('behaviour', 'Behaviour')}${mdBlock('notes', 'Notes')}${isGM() ? mdBlock('gmNotes', 'GM notes') : ''}`);
}

// ---------------------------------------------------------------- effects
function effectsTab() {
  const opts = { editable: ed(), item: (id) => (S.doc.children ?? []).find((k) => k.id === id) };
  return tab('effects', `<div class="effects-manager">${activeSection(S.doc, opts)}${inactiveSection(S.doc, opts)}</div>`);
}

// ---------------------------------------------------------------- render
async function renderMarkdown(root) {
  for (const el of root.querySelectorAll('[data-md-view]')) {
    const text = el.dataset.mdView;
    if (!text) { el.innerHTML = '<p class="empty-hint">Nothing written yet.</p>'; continue; }
    try { el.innerHTML = await tavern.markdown.render(text); } catch { el.textContent = text; }
  }
}

function render() {
  if (!S.doc) return;
  const root = $root();
  const keep = root.querySelector('section.tab.active')?.scrollTop ?? 0;
  root.innerHTML = header() + tabsNav() + combatTab() + detailsTab() + carriedTab() + notesTab() + effectsTab();
  root.removeAttribute('aria-busy');
  wirePopovers(root);
  loadPictures(root);
  renderMarkdown(root);
  const active = root.querySelector('section.tab.active');
  if (active) active.scrollTop = keep;
}

// ---------------------------------------------------------------- actions
const rowOf = (el) => Number(el.closest('[data-row]')?.dataset.row);
const at = (e) => (e ? { at: { x: e.clientX, y: e.clientY } } : {});

const ACTIONS = {
  tab: (el) => { S.tab = el.dataset.tab; render(); },
  toggleEdit: (el) => { const k = el.dataset.edit; if (S.editing.has(k)) S.editing.delete(k); else S.editing.add(k); render(); },
  editImage: async () => { const p = await tavern.assets.pick({ current: d().portrait || undefined }); if (p) setPath(S.doc.id, 'portrait', p); },
  rollHp: async () => { if (await tavern.ui.confirm(`Roll **${S.doc.name}**'s hit points (${d().hpDice || '1d8'})? Current and maximum are set to the roll.`, { ok: 'Roll' })) runAction('creature-hp', {}); },
  rollMorale: () => runAction('embed-morale', {}),
  rollSave: (el) => runAction('creature-save', { key: el.dataset.save }),
  rollAttack: (el) => runAction('creature-attack', { row: rowOf(el) }),
  rollRoutine: (el) => runAction('creature-attack', { group: el.dataset.group }),
  addAttack: async () => { const rows = list('attacks'); rows.push({ ...NEW_ATTACK }); S.editing.add(`attack:${rows.length - 1}`); await writeList('attacks', rows); },
  addSpecial: async () => { const rows = list('specialAbilities'); rows.push({ name: 'Ability', description: '' }); S.editing.add(`special:${rows.length - 1}`); await writeList('specialAbilities', rows); },
  removeRow: async (el) => {
    const key = el.dataset.list;
    const i = rowOf(el);
    const rows = list(key);
    const name = rows[i]?.attackName || rows[i]?.name || rows[i]?.label || 'this row';
    if (!(await tavern.ui.confirm(`Delete **${name}**?`, { ok: 'Delete' }))) return;
    rows.splice(i, 1);
    // Rows after it move up: so do their open editors.
    const prefix = key === 'attacks' ? 'attack' : key === 'specialAbilities' ? 'special' : null;
    if (prefix) S.editing = new Set([...S.editing].filter((k) => !k.startsWith(`${prefix}:`)));
    await writeList(key, rows);
  },
  openItem: (el) => tavern.sheet.open(el.closest('[data-item-id]').dataset.itemId).catch(() => undefined),
  removeItem: async (el) => {
    const id = el.closest('[data-item-id]').dataset.itemId;
    const it = allItems().find((k) => k.id === id);
    if (it && await tavern.ui.confirm(`Delete **${it.name}**?${it.type === 'osr.container' ? ' Its contents go with it.' : ''}`, { ok: 'Delete' })) guard(tavern.documents.delete(id));
  },
  toggleContainer: (el) => { const id = el.closest('[data-item-id]')?.dataset.itemId; if (!id) return; if (S.collapsed.has(id)) S.collapsed.delete(id); else S.collapsed.add(id); render(); },
  effectCreate: (el, e) => guard(tavern.ui.editEffect(S.doc.id, undefined, at(e))),
  // Its own effect, or one on an item it holds (passed on to it), in core's editor (TM ADR 0130).
  effectEdit: (el, e) => { const r = el.closest('[data-effect-id]'); guard(tavern.ui.editEffect(r?.dataset.parentId || S.doc.id, r?.dataset.effectId, at(e))); },
  effectDelete: async (el) => {
    const id = el.closest('[data-effect-id]')?.dataset.effectId;
    if (id && await tavern.ui.confirm('Delete this effect?', { ok: 'Delete' })) guard(tavern.effects.remove(S.doc.id, id));
  },
  effectSwitch: (el) => switchOwnEffect(S.doc, el),
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('#sheet [data-action]');
  if (!t) return;
  const fn = ACTIONS[t.dataset.action];
  if (!fn) return;
  e.preventDefault();
  fn(t, e);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.closest('#sheet') || !ed()) return;
  if (el.dataset.field) return setPath(S.doc.id, el.dataset.field, inputValue(el));
  if (el.dataset.saveKey) {
    // Its own saves, as rows by label; a blank one follows the table again.
    const own = Object.fromEntries(saves().filter((x) => x.own != null).map((x) => [x.key, x.own]));
    const n = Math.trunc(Number(el.value));
    if (el.value.trim() && n > 0) own[el.dataset.saveKey] = Math.min(30, n); else delete own[el.dataset.saveKey];
    return writeList('saves', Object.entries(own).map(([k, target]) => ({ label: SAVES[k], target })));
  }
  if (el.dataset.list) {
    const rows = list(el.dataset.list);
    const i = rowOf(el);
    if (!rows[i]) return;
    rows[i] = { ...rows[i], [el.dataset.key]: inputValue(el) };
    return writeList(el.dataset.list, rows);
  }
});
// Number inputs don't tick on the scroll wheel (the sheet scrolls instead).
document.addEventListener('wheel', (e) => { if (e.target instanceof HTMLInputElement && e.target.type === 'number' && document.activeElement === e.target) e.target.blur(); }, { passive: true });

// Drops: items onto the creature (what it carries), onto a container row (or anything in one) into
// that container; its own rows move between containers and back out. From directories and archives
// as copies.
tavern.sheet.onDrop(async (dropped) => {
  if (!ed()) return;
  if (!PHYSICAL_TYPES.has(dropped.type)) return toast('Drop items on a creature for what it carries.');
  const items = allItems();
  const targetKey = dropped.target && dropped.target !== 'held' ? dropped.target : '';
  const target = targetKey ? items.find((i) => i.id === targetKey) : null;
  if (target && !canHold(dropped, target)) return toast('That can only go in a container.');
  const into = target ? target.id : S.doc.id;
  const mine = items.find((i) => i.id === dropped.id);
  if (mine) {
    if (into === mine.id || into === mine.parentId) return;
    if (target && wouldCycle(mine.id, target.id, childrenIndex(items))) return toast('A container cannot go inside itself.');
    return guard(tavern.documents.move(mine.id, into));
  }
  if (dropped.archived) return guard(tavern.archives.import({ archive: dropped.archived.archiveId, entry: dropped.archived.entryId }, { into }));
  if (dropped.embedded) {
    const ok = await guard(tavern.documents.adopt(dropped.id));
    if (ok && target) await guard(tavern.documents.move(dropped.id, target.id));
    return;
  }
  // Copied whole: its effects (even those that never pass to a holder) and what it holds.
  return guard(tavern.documents.copy([dropped.id], { into }));
});

tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); if (S.doc) render(); });
tavern.sheet.subscribe((doc) => { S.doc = doc; render(); });
