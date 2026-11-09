// Shared toolkit for the OSR sheet pages: document access, controls, and a renderer that draws a
// type's declared layout (from schemas.mjs, generated from tavern.json) in the OSR sheet style.
import { h, signed, clampInt } from './dom.js';
import { SCHEMAS } from './schemas.mjs';

export { h, signed, clampInt, SCHEMAS };

export const kit = { doc: null, nested: [] };
const $ = (id) => document.getElementById(id);
export const editable = () => kit.doc.editable;

// ---- values ----
const walk = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
/** Stored value if there is one, else what the sheet is shown (defaults filled in, effects applied). */
export const val = (path) => walk(kit.doc.base.data, path) ?? walk(kit.doc.data, path);
export const shown = (path) => walk(kit.doc.data, path);
export const derived = (k, d) => kit.doc.derived?.[k] ?? d;
export const kids = (type) => kit.doc.children.filter((c) => c.type === type);
export const overridden = (path) => (kit.doc.overridden || []).includes(`data.${path}`);

// ---- actions ----
export function toast(t) {
  const el = $('toast'); if (!el) return;
  el.textContent = t; el.style.display = 'block';
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.style.display = 'none'), 3500);
}
export const guard = (p) => Promise.resolve(p).catch((e) => toast(String(e?.message || e)));
export const setOn = (id, path, value) => guard(tavern.documents.update(id, [{ op: 'set', path, value }]));
export const set = (path, value) => setOn(kit.doc.id, path, value);
export const putData = (key, value) => guard(tavern.documents.update(kit.doc.id, { data: { [key]: value } }));
export const incOn = (id, path, by, min, max) => guard(tavern.documents.update(id, [{ op: 'inc', path, by, ...(min != null ? { min } : {}), ...(max != null ? { max } : {}) }]));
export const create = (type, name, data = {}, parentId) => guard(tavern.documents.create({ type, name, data, ...(parentId ? { parentId } : {}) }));
export const remove = async (c) => { if (await tavern.ui.confirm(`Delete **${c.name}**?`, { ok: 'Delete' })) guard(tavern.documents.delete(c.id)); };
export const open = (id) => tavern.sheet.open(id).catch(() => undefined);
export const roll = (formula, label) => guard(tavern.rolls.roll(formula, { label }));
export const declared = (ref, row) => guard(tavern.rolls.declared(ref, row != null ? { row } : undefined));
export const card = (title, subtitle) => { try { return guard(tavern.chat.card({ title, subtitle })); } catch { return undefined; } };

// ---- controls ----
const dis = () => (editable() ? {} : { disabled: true });
export function numInput(value, onChange, f = {}) {
  const el = h('input', { type: 'number', value: String(value ?? 0), step: f.integer ? '1' : 'any', ...dis() });
  if (f.min != null) el.min = f.min;
  if (f.max != null) el.max = f.max;
  el.addEventListener('change', () => {
    let n = Number(el.value); if (!Number.isFinite(n)) n = 0;
    if (f.integer) n = Math.trunc(n);
    if (f.min != null) n = Math.max(f.min, n);
    if (f.max != null) n = Math.min(f.max, n);
    onChange(n);
  });
  return el;
}
export function textInput(value, onChange, f = {}) {
  const el = h('input', { type: 'text', value: value ?? '', ...(f.max ? { maxlength: f.max } : {}), ...dis() });
  el.addEventListener('change', () => onChange(el.value));
  return el;
}
export function textArea(value, onChange) {
  const el = h('textarea', { ...dis() }); el.value = value ?? '';
  el.addEventListener('change', () => onChange(el.value));
  return el;
}
export function selectInput(value, options, onChange) {
  const el = h('select', { ...dis() }, ...options.map((o) => h('option', { value: o.value }, o.label)));
  el.value = value ?? '';
  el.addEventListener('change', () => onChange(el.value));
  return el;
}
export const checkInput = (value, onChange) => h('input', { type: 'checkbox', checked: !!value, ...dis(), onchange: (e) => onChange(e.target.checked) });

// ---- generic field rendering ----
/** A control for a manifest field def at `path` (a dotted path from the document's data). */
export function control(f, path) {
  const v = val(path);
  const w = overridden(path) ? { title: 'Changed by an effect' } : {};
  switch (f.type) {
    case 'number': return numInput(v ?? f.default ?? 0, (n) => set(path, n), f);
    case 'text': return textInput(v ?? f.default ?? '', (s) => set(path, s), f);
    case 'markdown': return textArea(v ?? f.default ?? '', (s) => set(path, s));
    case 'boolean': return checkInput(v ?? f.default, (b) => set(path, b));
    case 'select': return selectInput(v ?? f.default ?? f.options[0]?.value, f.options, (s) => set(path, s));
    case 'resource': return h('span', { class: 'pair' },
      numInput(v?.value ?? 0, (n) => set(`${path}.value`, n), { integer: true }), ' / ', numInput(v?.max ?? 0, (n) => set(`${path}.max`, n), { integer: true, min: 0 }));
    case 'tags': return tagsControl(f, v ?? f.default ?? [], (arr) => set(path, arr));
    case 'numbers': return textInput((v ?? f.default ?? []).join(', '), (s) => set(path, s.split(/[,\s]+/).filter(Boolean).map(Number).filter(Number.isFinite)), {});
    case 'image': return imageControl(path, v);
    case 'group': return h('div', { class: 'subgrid' }, ...f.fields.flatMap((g) => labelled(g, `${path}.${g.key}`)));
    case 'list': return listControl(f, path, v || []);
    case 'json': return h('span', { class: 'meta' }, '(structured data)');
    default: return h('span', {}, String(v ?? ''));
  }
}
export function labelled(f, path) {
  if (f.type === 'markdown' || f.type === 'list') return [h('div', { class: 'full' }, h('label', { class: 'lbl' }, f.label), control(f, path))];
  return [h('label', { class: 'lbl', title: f.hint || '' }, f.label), control(f, path)];
}
function tagsControl(f, current, onChange) {
  if (!f.options) return textInput(current.join(', '), (s) => onChange(s.split(',').map((x) => x.trim()).filter(Boolean)));
  return h('span', { class: 'tags' }, ...f.options.map((o) => h('label', { class: 'tag' },
    h('input', { type: 'checkbox', checked: current.includes(o.value), ...dis(), onchange: (e) => onChange(e.target.checked ? [...current, o.value] : current.filter((x) => x !== o.value)) }), ` ${o.label}`)));
}
function imageControl(path, v) {
  const img = h('img', { alt: '', style: 'width:64px;height:64px;object-fit:cover;border:1px solid var(--c-line);border-radius:4px;background:var(--c-raised)' });
  if (v) tavern.assets.image(v).then((src) => (img.src = src)).catch(() => undefined);
  return h('button', { type: 'button', class: 'ghost', title: 'Choose image', onclick: async () => { if (!editable()) return; const p = await tavern.assets.pick({ current: v || undefined }); if (p) set(path, p); } }, img);
}
function listControl(f, path, rows) {
  const blank = Object.fromEntries(f.fields.map((g) => [g.key, g.default ?? (g.type === 'number' ? 0 : g.type === 'tags' || g.type === 'numbers' ? [] : g.type === 'boolean' ? false : g.type === 'select' ? g.options[0]?.value ?? '' : '')]));
  return h('div', { class: 'list' },
    ...rows.map((row, i) => h('div', { class: 'list-row' }, h('div', { class: 'subgrid' }, ...f.fields.flatMap((g) => labelled(g, `${path}.${i}.${g.key}`))),
      editable() ? h('button', { class: 'ghost icon', title: 'Remove', onclick: () => putListRows(path, rows.filter((_, j) => j !== i)) }, '×') : '')),
    editable() && rows.length < (f.maxRows ?? 200) ? h('button', { onclick: () => putListRows(path, [...rows, blank]) }, `+ ${f.label.replace(/s$/, '')}`) : '');
}
const putListRows = (path, rows) => (path.includes('.') ? set(path, rows) : putData(path, rows));

// ---- held documents ----
export const GEAR_TYPES = new Set(['osr.weapon', 'osr.armor', 'osr.container', 'osr.item', 'osr.treasure']);
export function heldList(types, addTypes) {
  const list = kit.doc.children.filter((c) => types.includes(c.type));
  return h('div', {},
    editable() && addTypes?.length ? h('div', { class: 'toolbar' }, ...addTypes.map(([type, label, data]) => h('button', { onclick: () => create(type, `New ${label.toLowerCase()}`, data || {}) }, `+ ${label}`))) : '',
    list.length ? list.map((c) => h('div', { class: 'row' },
      h('button', { class: 'name grow', onclick: () => open(c.id) }, c.name),
      h('span', { class: 'meta' }, c.type.replace('osr.', '')),
      c.data?.quantity != null ? h('span', { class: 'meta' }, `×${c.data.quantity}`) : '',
      editable() ? h('button', { class: 'ghost icon', title: 'Delete', onclick: () => remove(c) }, '×') : '')) : h('p', { class: 'empty' }, 'Nothing here yet. Drop documents onto the sheet or add them above.'));
}

/** What a type's `contains` offers to add, as [type, label] pairs. */
export function addable(typeName) {
  const contains = SCHEMAS[typeName]?.contains ?? ['item'];
  const types = contains.flatMap((c) => (c === 'item' ? ['osr.item', 'osr.weapon', 'osr.armor', 'osr.container', 'osr.treasure', 'osr.ability', 'osr.spell', 'osr.rune', 'osr.class', 'osr.ancestry'] : [c]));
  return types.filter((t) => SCHEMAS[t]).map((t) => [t, SCHEMAS[t].label]);
}

// ---- a declared layout tab ----
function layoutItem(typeName, item) {
  const schema = SCHEMAS[typeName];
  if (item.field) {
    const f = schema.fields.find((x) => x.key === item.field);
    return f ? labelled(f, f.key) : [];
  }
  if (item.derived) return [h('label', { class: 'lbl' }, item.derived), h('span', { class: 'derived' }, String(derived(item.derived, '—')))];
  if (item.roll) {
    const rolls = (kit.doc.rolls || []).filter((r) => r.ref === item.roll);
    return rolls.map((r) => h('div', { class: 'full' }, h('button', { onclick: () => declared(r.ref, r.row) }, `${r.label}`)));
  }
  if (item.items) return [h('div', { class: 'full' }, heldList(null || ALL, addable(typeName)))];
  if (item.effects) return [h('div', { class: 'full' }, effectsList())];
  return [];
}
const ALL = ['osr.item', 'osr.weapon', 'osr.armor', 'osr.container', 'osr.treasure', 'osr.ability', 'osr.spell', 'osr.rune', 'osr.class', 'osr.ancestry'];

export function effectsList() {
  const list = kit.doc.effects || [];
  return list.length ? h('div', {}, ...list.map((e) => h('div', { class: 'row' }, h('span', { class: 'grow' }, e.name),
    h('span', { class: 'meta' }, `from ${e.source?.name ?? 'here'}`), h('span', { class: 'meta' }, (e.changes || []).map((c) => `${c.key} ${c.mode} ${c.value}`).join('; ')))))
    : h('p', { class: 'empty' }, 'No effects apply.');
}

export function layoutTab(typeName, tab) {
  return h('section', { class: 'tab' }, ...tab.sections.map((sec) => h('div', { class: 'group' },
    sec.label ? h('h3', { class: 'block-title' }, sec.label) : '',
    h('div', { class: 'grid', style: `--cols:${sec.columns ?? 1}` }, ...sec.items.flatMap((it) => layoutItem(typeName, it))))));
}

// ---- shell: tabs ----
export function tabsBar(tabs, current, onPick) {
  return h('nav', { class: 'tabs', role: 'tablist' }, ...tabs.map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === current), onclick: () => onPick(id) }, label)));
}

/** Start a page: calls `render()` on every document change. */
export function start(render) {
  tavern.sheet.subscribe((next) => { kit.doc = next; render(); $('sheet')?.removeAttribute('aria-busy'); });
}

/** The header shared by item-like pages: picture, name, a type chip, and quick facts. */
export function nameHeader({ typeLabel, facts = [], imageKey = 'image', extra }) {
  const d = kit.doc;
  const pic = h('button', { type: 'button', class: 'profile', title: 'Change picture' }, h('img', { alt: '' }));
  if (d.picture) tavern.assets.image(d.picture).then((src) => (pic.firstChild.src = src)).catch(() => undefined);
  pic.addEventListener('click', async () => { if (!editable()) return; const p = await tavern.assets.pick({ current: d.base.data[imageKey] || undefined }); if (p) set(imageKey, p); });
  const name = h('input', { type: 'text', value: d.name, ...dis() });
  name.addEventListener('change', () => guard(tavern.documents.update(d.id, { name: name.value })));
  return [h('div', { class: 'header-fields' }, h('h1', { class: 'charname', style: 'margin:0' }, name),
    h('div', { class: 'identity-line' }, h('span', { class: 'slot-box' }, typeLabel), ...facts.filter(Boolean).map((f) => h('span', { class: 'slot-label' }, f)), extra || '')), pic];
}
