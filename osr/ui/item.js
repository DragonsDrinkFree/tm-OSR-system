// The OSR item sheet: one page for every item-like type (gear, weapon, armour, container, treasure,
// ancestry, class, ability, spell, rune). Fields and tabs come from the type's declared layout;
// the class gets a level-by-level progression table.
import { kit, h, SCHEMAS, start, nameHeader, tabsBar, layoutTab, effectsList, heldList, addable, val, putData, editable, numInput, derived, toast } from './kit.js';

let tab = new URLSearchParams(location.search).get('tab') || null;
const $ = (id) => document.getElementById(id);

/** The quick facts shown beside the name. */
function facts(type) {
  const d = (k) => val(k);
  switch (type) {
    case 'osr.weapon': return [`Damage ${d('damage') || '1d6'}`, d('toHit') ? `To-hit ${d('toHit') > 0 ? '+' : ''}${d('toHit')}` : ''];
    case 'osr.armor': return [`AC ${d('ac')}${d('armorType') === 'shield' ? ' (shield bonus)' : ''}`, d('bulk') ? `${d('bulk')} bulk` : ''];
    case 'osr.container': return [`Capacity ${d('capacityCoins')} coins`];
    case 'osr.treasure': return [`${d('value') ?? 0} ${d('denomination') || 'gp'} each`, d('givesXp') === false ? 'No XP' : 'Gives XP', d('banked') ? 'Banked' : ''];
    case 'osr.spell': return [`${cap(d('source') || 'arcane')} rank ${d('rank') ?? 0}`, d('range'), d('duration')];
    case 'osr.rune': return [cap(d('magnitude') || 'lesser'), `${d('usesValue') ?? 0}/${d('usesMax') ?? 0} per ${d('period') || '—'}`];
    case 'osr.ability': return [d('category'), cap(d('activation') || 'passive')];
    case 'osr.class': return [`Hit die ${d('hitDie') || '1d6'}`, d('spellSource') ? `Casts ${d('spellSource')}` : ''];
    case 'osr.ancestry': return [cap(d('size') || 'medium'), d('creatureType')];
    case 'osr.item': return [d('availability') === 'foraged' ? `Foraged ${d('foragedType') || ''}` : '', d('isAmmo') ? 'Ammunition' : ''];
    default: return [];
  }
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// ---- class progression table ----
function classTable() {
  const xp = val('xpThresholds') || [];
  const atk = val('attackProgression') || [];
  const saves = val('saves') || [];
  const skills = val('skillProgressions') || [];
  const slots = val('spellSlots') || [];
  const casts = !!val('spellSource');
  const levels = Math.max(1, xp.length, atk.length, slots.length, ...saves.map((s) => s.progression?.length || 0), ...skills.map((s) => s.progression?.length || 0));
  const cell = (value, onChange, f = {}) => h('td', {}, numInput(value ?? 0, onChange, { integer: true, ...f }));
  const arr = (a, i, v, fill = 0) => { const out = [...a]; while (out.length <= i) out.push(out.at(-1) ?? fill); out[i] = v; return out; };
  const colHead = (label, onRemove) => h('th', {}, label, editable() && onRemove ? h('button', { class: 'ghost icon', title: 'Remove column', onclick: onRemove }, '×') : '');
  const head = h('tr', {}, h('th', {}, 'Lv'), h('th', {}, 'XP'), h('th', {}, 'Attack'),
    ...saves.map((s, j) => colHead(s.label, () => putData('saves', saves.filter((_, k) => k !== j)))),
    ...(casts ? [1, 2, 3, 4, 5, 6].map((r) => h('th', {}, `R${r}`)) : []),
    ...skills.map((s, j) => colHead(s.label, () => putData('skillProgressions', skills.filter((_, k) => k !== j)))));
  const rows = Array.from({ length: levels }, (_, i) => h('tr', {},
    h('td', {}, String(i + 1)),
    cell(xp[i], (v) => putData('xpThresholds', arr(xp, i, v)), { min: 0 }),
    cell(atk[i], (v) => putData('attackProgression', arr(atk, i, v))),
    ...saves.map((s, j) => cell(s.progression?.[i], (v) => putData('saves', saves.map((x, k) => (k === j ? { ...x, progression: arr(x.progression || [], i, v) } : x))), { min: 1, max: 30 })),
    ...(casts ? [1, 2, 3, 4, 5, 6].map((r) => cell(slots[i]?.[`r${r}`], (v) => {
      const next = [...slots]; while (next.length <= i) next.push({ ...(next.at(-1) || {}) });
      next[i] = { ...next[i], [`r${r}`]: v }; putData('spellSlots', next);
    }, { min: 0 })) : []),
    ...skills.map((s, j) => cell(s.progression?.[i], (v) => putData('skillProgressions', skills.map((x, k) => (k === j ? { ...x, progression: arr(x.progression || [], i, v) } : x))), { min: 2, max: 6 }))));
  const addColumn = (key, list, label) => async () => {
    const name = await tavern.ui.prompt(`${label} name`, '');
    if (name) putData(key, [...list, { label: name.slice(0, 60), progression: Array(levels).fill(key === 'saves' ? 14 : 6) }]);
  };
  const grow = () => {
    putData('xpThresholds', [...xp, (xp.at(-1) ?? 0) * 2 || 2000]);
    putData('attackProgression', [...atk, atk.at(-1) ?? 0]);
  };
  return h('section', { class: 'tab' },
    editable() ? h('div', { class: 'toolbar' }, h('button', { onclick: grow }, '+ Level'), h('button', { onclick: addColumn('saves', saves, 'Save') }, '+ Save'), h('button', { onclick: addColumn('skillProgressions', skills, 'Skill') }, '+ Skill')) : '',
    h('div', { class: 'table-wrap' }, h('table', { class: 'prog' }, h('thead', {}, head), h('tbody', {}, ...rows))),
    h('p', { class: 'note' }, 'XP is the total needed to reach each level. Saves and skills are the target to meet or beat. Attack is a bonus.'));
}

// ---- tabs ----
function tabsFor(type) {
  const schema = SCHEMAS[type];
  const tabs = schema.layout.tabs.map((t) => [t.label, t]);
  const out = [];
  for (const [label, t] of tabs) {
    if (type === 'osr.class' && label === 'Progression') out.push(['Progression', () => classTable()]);
    else if (label === 'Details' || label === 'Class') out.push([label, () => layoutTab(type, t)]);
    else if (label === 'Notes') out.push([type === 'osr.spell' || type === 'osr.rune' || type === 'osr.ability' ? 'Description' : 'Notes', () => layoutTab(type, t)]);
    else out.push([label, () => layoutTab(type, t)]);
  }
  const holds = (schema.contains || []).length && !['osr.item', 'osr.weapon', 'osr.armor', 'osr.treasure', 'osr.spell', 'osr.rune', 'osr.ability'].includes(type);
  if (holds && !schema.layout.tabs.some((t) => t.sections.some((s) => s.items.some((i) => i.items)))) {
    out.push(['Contents', () => h('section', { class: 'tab' }, heldList(null, addable(type)))]);
  }
  out.push(['Effects', () => h('section', { class: 'tab' }, effectsList())]);
  return out;
}

function render() {
  const d = kit.doc;
  const schema = SCHEMAS[d.type];
  if (!schema) { $('main').replaceChildren(h('p', { class: 'empty' }, `This sheet doesn't draw ${d.type}.`)); return; }
  const tabs = tabsFor(d.type);
  if (!tab || !tabs.some(([id]) => id === tab)) tab = tabs[0][0];
  $('header').replaceChildren(...nameHeader({ typeLabel: schema.label, facts: facts(d.type) }));
  $('tabs').replaceChildren(tabsBar(tabs.map(([id]) => [id, id]), tab, (id) => { tab = id; render(); }));
  const keep = $('main').scrollTop;
  $('main').replaceChildren(tabs.find(([id]) => id === tab)[1]());
  $('main').scrollTop = keep;
}

start(render);
