// The OSR vehicle sheet: hit points, AC, speed and a cargo meter, with the declared fields behind it.
import { kit, h, SCHEMAS, start, nameHeader, tabsBar, layoutTab, effectsList, val, derived, numInput, set, heldList, addable } from './kit.js';

const TYPE = 'osr.vehicle';
let tab = new URLSearchParams(location.search).get('tab') || 'Core';
const $ = (id) => document.getElementById(id);

function core() {
  const hp = val('hp') || { value: 0, max: 0 };
  const cargo = val('cargo') ?? 0;
  const load = derived('cargoLoad', 0);
  const pct = cargo > 0 ? Math.min(100, (load / cargo) * 100) : 0;
  return h('section', { class: 'tab' },
    h('div', { class: 'core-layout', style: 'grid-template-columns:auto auto 1fr; height:auto' },
      h('section', { class: 'core-box core-center', style: 'grid-row:1' }, h('div', { class: 'vitals' },
        h('div', { class: 'hp-box' }, h('span', { class: 'legend' }, 'HP'),
          h('div', { class: 'panel' }, numInput(hp.value, (v) => set('hp.value', v), { integer: true })),
          h('div', { class: 'panel' }, numInput(hp.max, (v) => set('hp.max', v), { integer: true, min: 0 })),
          h('span', { class: 'sub cur' }, 'Current'), h('span', { class: 'sub max' }, 'Max')),
        h('div', { class: 'vitals-row' },
          h('div', { class: 'stat' }, h('span', { class: 'label' }, 'AC'), numInput(val('ac') ?? 10, (v) => set('ac', v), { integer: true })),
          h('div', { class: 'stat' }, h('span', { class: 'label' }, 'Speed'), numInput(val('speed') ?? 0, (v) => set('speed', v), { integer: true, min: 0 }))))),
      h('div', { class: 'abilities-col core-box', style: 'grid-row:1' }, h('div', { class: 'abilities' },
        h('div', { class: 'ability' }, h('span', { class: 'name', style: 'width:5rem' }, 'Passengers'), numInput(val('passengers') ?? 0, (v) => set('passengers', v), { integer: true, min: 0 })),
        h('div', { class: 'ability' }, h('span', { class: 'name', style: 'width:5rem' }, 'Cost'), numInput(val('cost') ?? 0, (v) => set('cost', v), { min: 0 })))),
      h('section', { class: 'core-box', style: 'grid-row:1' }, h('h3', { class: 'block-title' }, 'Crew and draught'),
        h('div', { class: 'grid', style: '--cols:1' }, h('label', { class: 'lbl' }, 'Crew'), h('span', {}, val('crew') || '—'), h('label', { class: 'lbl' }, 'Animals'), h('span', {}, val('animals') || '—')))),
    h('section', { class: 'core-box', style: 'margin-top:.6rem' }, h('h3', { class: 'block-title' }, 'Cargo'),
      h('div', { class: 'meta' }, `${load} / ${cargo} coins`),
      h('div', { class: `meter${load > cargo ? ' over' : ''}` }, h('div', { style: `width:${pct}%` }))));
}

function tabs() {
  const layout = SCHEMAS[TYPE].layout.tabs;
  const find = (label) => layout.find((t) => t.label === label);
  return [
    ['Core', core],
    ['Details', () => layoutTab(TYPE, find('Vehicle'))],
    ['Cargo', () => h('section', { class: 'tab' }, heldList(null, addable(TYPE)))],
    ['Notes', () => layoutTab(TYPE, find('Notes'))],
    ['Effects', () => h('section', { class: 'tab' }, effectsList())],
  ];
}

function render() {
  const list = tabs();
  if (!list.some(([id]) => id === tab)) tab = 'Core';
  $('header').replaceChildren(...nameHeader({ typeLabel: 'Vehicle', imageKey: 'portrait', facts: [val('vehicleType')] }));
  $('tabs').replaceChildren(tabsBar(list.map(([id]) => [id, id]), tab, (id) => { tab = id; render(); }));
  const keep = $('main').scrollTop;
  $('main').replaceChildren(list.find(([id]) => id === tab)[1]());
  $('main').scrollTop = keep;
}

start(render);
