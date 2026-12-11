// The OSR vehicle sheet, in the creature sheet's look (it borrows its styles: the page is
// `wr-creature wr-vehicle`). A vehicle has a kind (shared/travel.js VEHICLE_KINDS: Wagon, Ship…), and
// the kind says which of its rules apply: a wagon needs draft animals, a ship doesn't. What it carries
// is held items (Cargo). Who rides in it and what pulls it are the party's (its sheet's Travel tab).
import { PHYSICAL_TYPES } from '../shared/config.js';
import { homebrewOf } from '../shared/magic.js';
import { speedsLine } from '../shared/movement.js';
import { roundWeight } from '../shared/containers.js';
import { VEHICLE_KINDS, vehicleKindOf, vehicleNeeds } from '../shared/travel.js';
import { activeSection, inactiveSection, switchOwnEffect } from './effects.js';
import { esc, icon, dis, picture, loadPictures, wirePopovers, toast, guard, setPath, runAction, inputValue } from './lib.js';

const S = { doc: null, hb: homebrewOf(null), tab: 'details', editing: new Set() };
const $root = () => document.getElementById('sheet');
const D = () => S.doc.derived ?? {};
const d = () => S.doc.data ?? {};
const ed = () => !!S.doc.editable;
const editing = (key) => ed() && S.editing.has(key);
const kind = () => VEHICLE_KINDS[vehicleKindOf(S.doc)];

const TABS = [['details', 'Details'], ['cargo', 'Cargo'], ['notes', 'Notes'], ['effects', 'Effects']];

/** Cargo in the campaign's weight unit (capacity is kept in coins; pounds are 10 coins). */
const inLb = () => S.hb.weightUnit === 'lb';
const unit = () => (inLb() ? 'lb' : 'coins');
const capacity = () => (Number(d().cargo) || 0) / (inLb() ? 10 : 1);

// ---------------------------------------------------------------- header
function header() {
  const hp = d().hp ?? { value: 0, max: 0 };
  const needs = vehicleNeeds(S.doc);
  const stat = (label, value, title = '') => `<div class="stat cr-stat"${title ? ` title="${esc(title)}"` : ''}><span class="stat-label">${label}</span><span class="stat-value">${value}</span></div>`;
  const field = (k, label, extra = '') => `<label class="stat cr-stat"><span class="stat-label">${label}</span><input type="number" data-field="${k}" value="${esc(d()[k] ?? 0)}" data-dtype="Number" min="0"${extra} /></label>`;
  const load = roundWeight(Number(D().cargoLoad) || 0);
  return `<header class="sheet-header creature-header">
    ${picture(d().portrait || S.doc.picture, 'osr.vehicle', 'profile-img', 100, S.doc.name).replace('<img ', `<img${ed() ? ' data-action="editImage" title="Change portrait"' : ''} `)}
    <div class="header-fields">
      <div class="cr-identity">${[kind().label, d().vehicleType].filter(Boolean).map(esc).join(' · ')}</div>
      <div class="cr-vitals">
        <div class="stat hp-box cr-hp"><span class="hp-legend stat-label">HP</span>
          <div class="hp-panel"><input type="number" data-field="hp.value" value="${hp.value ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <div class="hp-panel"><input type="number" data-field="hp.max" value="${hp.max ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <span class="hp-sublabel hp-sublabel-current">Current</span><span class="hp-sublabel hp-sublabel-max">Max</span></div>
        <div class="cr-stats">
          ${editing('stats')
            ? `${field('ac', 'AC', ' min="-10"')}
               <label class="stat cr-stat"><span class="stat-label">HP dice</span><input type="text" data-field="hpDice" value="${esc(d().hpDice ?? '')}" maxlength="20" /></label>
               ${field('crew', 'Crew')}${field('passengers', 'Passengers')}${kind().draftAnimals ? field('draftAnimals', 'Draft animals') : ''}`
            : `${stat('AC', d().ac ?? 10)}
               ${stat('Crew', needs.crew, 'Crew needed aboard')}
               ${stat('Passengers', needs.passengers, 'Passengers it carries, besides the crew')}
               ${kind().draftAnimals ? stat('Draft', needs.animals, 'Draft animals needed to pull it') : ''}
               ${stat('Cargo', `${load}<small>/${roundWeight(capacity())}</small>`, `Cargo carried / capacity, in ${unit()}`)}`}
          ${ed() ? `<span class="cr-stat-controls"><a data-action="toggleEdit" data-edit="stats" title="${editing('stats') ? 'Done' : 'Edit AC, hit dice, crew, passengers and draft animals'}">${icon(editing('stats') ? 'check' : 'edit')}</a>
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
/** A framed group (the character sheet's category look). */
const group = (title, body, add = '') => `<details class="ability-group" open><summary class="block-title"><span>${title}</span>${add}${icon('caret-down', 'caret')}</summary>${body}</details>`;

// ---------------------------------------------------------------- details
function detailsTab() {
  const text = (k, label, max = 60, ph = '') => `<label class="cr-field"><span>${label}</span><input type="text" data-field="${k}" value="${esc(d()[k] ?? '')}" maxlength="${max}" placeholder="${esc(ph)}"${dis(ed())} /></label>`;
  const num = (k, label, extra = '', value = d()[k] ?? 0, title = '') => `<label class="cr-field"${title ? ` title="${esc(title)}"` : ''}><span>${label}</span><input type="number" data-field="${k}" value="${esc(value)}" data-dtype="Number"${extra}${dis(ed())} /></label>`;
  const k = vehicleKindOf(S.doc);
  return tab('details', `
    ${group('Vehicle', `<div class="cr-grid">
      <label class="cr-field"><span>Kind</span><select data-field="kind"${dis(ed())}>${Object.entries(VEHICLE_KINDS).map(([v, x]) => `<option value="${v}"${k === v ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      ${text('vehicleType', 'What it is', 60, k === 'ship' ? 'Riverboat' : 'Covered wagon')}
      ${num('cost', 'Cost (gp)', ' min="0"')}</div>
      <p class="hint">${esc(kind().blurb)}</p>`)}
    ${group('Crew and passengers', `<div class="cr-grid">
      ${num('crew', 'Crew needed', ' min="0"', d().crew ?? 0, 'Aboard at least this many, or it isn\'t ready')}
      ${num('passengers', 'Passengers (besides the crew)', ' min="0"')}
      ${kind().draftAnimals ? num('draftAnimals', 'Draft animals needed', ' min="0"', d().draftAnimals ?? 0, 'Harnessed on the party sheet before it can go') : ''}
      ${num('cargo', 'Cargo capacity (coins)', ' min="0"')}</div>
      <p class="hint">Seat riders${kind().draftAnimals ? ' and harness its draft animals' : ''} on the party sheet's Travel tab. It's ready to go once its crew is aboard${kind().draftAnimals ? ' and its draft animals are harnessed' : ''}, and no more are aboard than it seats (crew and passengers; none set: any number).</p>`)}
    ${group('Combat', `<div class="cr-grid">
      ${num('ac', 'Armour Class')}
      <label class="cr-field"><span>HP dice</span><input type="text" data-field="hpDice" value="${esc(d().hpDice ?? '')}" maxlength="20" placeholder="Fixed HP"${dis(ed())} /></label></div>
      <p class="hint">A vehicle placed that isn't unique rolls its hit points from its HP dice.</p>`)}
    ${group('Movement', `<div class="cr-grid">
      ${num('movement.base', 'Base speed', ' min="0"', d().movement?.base ?? 120)}
      ${D().speeds?.rules === 'dolmenwood'
        ? num('movement.travelPoints', 'Own Travel Points a day', ' min="0"', d().movement?.travelPoints ?? 0, 'Its own Travel Points a day (0: Speed ÷ 5)')
        : num('movement.miles', 'Own miles a day', ' min="0"', d().movement?.miles ?? 0, 'Its own miles a day overland (0: base ÷ 5)')}</div>
      ${D().speeds ? `<p class="hint">${esc(speedsLine(D().speeds))}</p>` : ''}
      <p class="hint">Base speed is feet per exploration turn (B/X; Dolmenwood Speed ×3). Each scale's speed comes from it by Home Brew's movement rules. Its own pace a day overland, if set, replaces the one worked from its speed.</p>`)}`);
}

// ---------------------------------------------------------------- cargo
function cargoTab() {
  const held = (S.doc.children ?? []).filter((x) => PHYSICAL_TYPES.has(x.type));
  const load = Number(D().cargoLoad) || 0;
  const over = capacity() > 0 && load > capacity();
  return tab('cargo', group('Cargo', `<p class="hint${over ? ' cr-over' : ''}">${roundWeight(load)} of ${roundWeight(capacity())} ${unit()}${over ? ': overloaded' : ''}.</p>
    <div class="cr-held" data-drop-target="held">${held.map((x) => `<div class="contained-row" data-item-id="${esc(x.id)}"${ed() ? ` data-drag-document="${esc(x.id)}"` : ''}>${picture(x.data?.img, x.type, 'item-icon', 24)}<a class="contained-name" data-action="openItem">${esc(x.name)}</a>${Number(x.data?.quantity) > 1 ? `<span class="cr-qty">×${x.data.quantity}</span>` : ''}${ed() ? `<a class="row-remove" data-action="removeItem" title="Delete">${icon('times')}</a>` : ''}</div>`).join('') || '<p class="empty-hint">Nothing aboard.</p>'}
    ${ed() ? `<p class="drop-hint">${icon('arrow-down')} Drop items here.</p>` : ''}</div>`));
}

// ---------------------------------------------------------------- notes
function notesTab() {
  const k = 'md:notes';
  const body = editing(k)
    ? `<textarea class="cr-md-edit" rows="12" data-field="notes">${esc(d().notes ?? '')}</textarea>`
    : `<div class="cr-md" data-md-view="${esc(d().notes ?? '')}"></div>`;
  return tab('notes', group('Notes', body, ed() ? `<a class="add-inline" data-action="toggleEdit" data-edit="${k}" title="${editing(k) ? 'Done' : 'Edit'}">${icon(editing(k) ? 'check' : 'edit')}</a>` : ''));
}

// ---------------------------------------------------------------- render
async function renderMarkdown(root) {
  for (const el of root.querySelectorAll('[data-md-view]')) {
    const text = el.dataset.mdView;
    if (!text) { el.innerHTML = '<p class="empty-hint">Nothing written yet.</p>'; continue; }
    try { el.innerHTML = await tavern.markdown.render(text); } catch { el.textContent = text; }
  }
}

// ---------------------------------------------------------------- effects
function effectsTab() {
  const opts = { editable: ed(), item: (id) => (S.doc.children ?? []).find((k) => k.id === id) };
  return tab('effects', `<div class="effects-manager">${activeSection(S.doc, opts)}${inactiveSection(S.doc, opts)}</div>`);
}

function render() {
  if (!S.doc) return;
  const root = $root();
  const keep = root.querySelector('section.tab.active')?.scrollTop ?? 0;
  root.innerHTML = header() + tabsNav() + detailsTab() + cargoTab() + notesTab() + effectsTab();
  root.removeAttribute('aria-busy');
  wirePopovers(root);
  loadPictures(root);
  renderMarkdown(root);
  const active = root.querySelector('section.tab.active');
  if (active) active.scrollTop = keep;
}

// ---------------------------------------------------------------- actions
const at = (e) => (e ? { at: { x: e.clientX, y: e.clientY } } : {});
const ACTIONS = {
  tab: (el) => { S.tab = el.dataset.tab; render(); },
  toggleEdit: (el) => { const k = el.dataset.edit; if (S.editing.has(k)) S.editing.delete(k); else S.editing.add(k); render(); },
  editImage: async () => { const p = await tavern.assets.pick({ current: d().portrait || undefined }); if (p) setPath(S.doc.id, 'portrait', p); },
  rollHp: async () => { if (await tavern.ui.confirm(`Roll **${S.doc.name}**'s hit points (${d().hpDice || '1d8'})? Current and maximum are set to the roll.`, { ok: 'Roll' })) runAction('creature-hp', {}); },
  openItem: (el) => tavern.sheet.open(el.closest('[data-item-id]').dataset.itemId).catch(() => undefined),
  removeItem: async (el) => {
    const id = el.closest('[data-item-id]').dataset.itemId;
    const it = (S.doc.children ?? []).find((x) => x.id === id);
    if (it && await tavern.ui.confirm(`Delete **${it.name}**?`, { ok: 'Delete' })) guard(tavern.documents.delete(id));
  },
  effectCreate: (el, e) => guard(tavern.ui.editEffect(S.doc.id, undefined, at(e))),
  // Its own effect, or one on an item it carries (passed on to it), in core's editor (TM ADR 0130).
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
  if (el.dataset.field) setPath(S.doc.id, el.dataset.field, inputValue(el));
});
// Number inputs don't tick on the scroll wheel (the sheet scrolls instead).
document.addEventListener('wheel', (e) => { if (e.target instanceof HTMLInputElement && e.target.type === 'number' && document.activeElement === e.target) e.target.blur(); }, { passive: true });

// Drops: items onto the vehicle (its cargo); from directories and archives as copies.
tavern.sheet.onDrop(async (dropped) => {
  if (!ed()) return;
  if (!PHYSICAL_TYPES.has(dropped.type)) return toast('Drop items on a vehicle to load them as cargo. Riders and draft animals go on the party sheet.');
  if ((S.doc.children ?? []).some((x) => x.id === dropped.id)) return;
  if (dropped.archived) return guard(tavern.archives.import({ archive: dropped.archived.archiveId, entry: dropped.archived.entryId }, { into: S.doc.id }));
  if (dropped.embedded) return guard(tavern.documents.adopt(dropped.id));
  // Copied whole: its effects (even those that never pass to a holder) and what it holds.
  return guard(tavern.documents.copy([dropped.id]));
});

tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); if (S.doc) render(); });
tavern.sheet.subscribe((doc) => { S.doc = doc; render(); });
