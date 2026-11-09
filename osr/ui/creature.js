// The OSR creature sheet: a stat-block dashboard in the character sheet's style, with the full
// declared fields behind it. Rolls (attacks, damage, saves, morale, hit points) use the creature's
// own declared rolls.
import { kit, h, signed, SCHEMAS, start, nameHeader, tabsBar, layoutTab, effectsList, val, derived, editable, numInput, set, declared, roll } from './kit.js';

const TYPE = 'osr.creature';
let tab = new URLSearchParams(location.search).get('tab') || 'Core';
const $ = (id) => document.getElementById(id);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

function statRow(label, node) {
  return h('div', { class: 'ability' }, h('span', { class: 'name', style: 'width:4.6rem' }, label), node);
}

function core() {
  const d = kit.doc;
  const saves = val('saves') || [];
  const attacks = val('attacks') || [];
  const abilities = val('specialAbilities') || [];
  const hp = val('hp') || { value: 0, max: 0 };
  const rollsFor = (ref) => new Map((d.rolls || []).filter((r) => r.ref === ref).map((r) => [r.row, r]));
  const attackRolls = rollsFor('attack');
  return h('section', { class: 'tab' },
    h('div', { class: 'saves-bar' },
      ...saves.map((s, i) => h('button', { class: 'save', title: `Roll ${s.label} save`, onclick: () => declared('save', i) },
        h('span', { class: 'save-label' }, s.label), h('span', { class: 'save-value' }, String(s.target)))),
      h('button', { class: 'save dashed', title: 'Roll morale (2d6)', onclick: () => declared('morale') }, h('span', { class: 'save-label' }, 'Morale'), h('span', { class: 'save-value' }, String(val('morale') ?? 7)))),
    h('div', { class: 'core-layout', style: 'height:auto' },
      h('div', { class: 'abilities-col core-box' }, h('div', { class: 'abilities' },
        statRow('Level', numInput(val('level') ?? 1, (v) => set('level', v), { min: 0 })),
        statRow('HP dice', h('input', { type: 'text', value: val('hpDice') || '', ...(editable() ? {} : { disabled: true }), onchange: (e) => set('hpDice', e.target.value) })),
        statRow('XP', numInput(val('xpAward') ?? 0, (v) => set('xpAward', v), { integer: true, min: 0 })),
        statRow('Speed', numInput(val('movement.base') ?? 120, (v) => set('movement.base', v), { integer: true, min: 0 })),
        statRow('Lair %', numInput(val('lairChance') ?? 0, (v) => set('lairChance', v), { integer: true, min: 0, max: 100 })))),
      h('section', { class: 'core-box core-center' }, h('div', { class: 'vitals' },
        h('div', { class: 'hp-box' }, h('span', { class: 'legend' }, 'HP'),
          h('div', { class: 'panel' }, numInput(hp.value, (v) => set('hp.value', v), { integer: true })),
          h('div', { class: 'panel' }, numInput(hp.max, (v) => set('hp.max', v), { integer: true, min: 0 })),
          h('span', { class: 'sub cur' }, 'Current'), h('span', { class: 'sub max' }, 'Max')),
        h('div', { class: 'vitals-row' },
          h('div', { class: 'stat' }, h('span', { class: 'label' }, 'AC'), numInput(val('ac') ?? 10, (v) => set('ac', v), { integer: true })),
          h('button', { class: 'stat', title: 'Roll hit points', onclick: () => declared('hitdice') }, h('span', { class: 'label' }, 'Roll HP'), h('span', { class: 'value' }, val('hpDice') || '—'))))),
      h('section', { class: 'core-box creature-attacks' }, h('h3', { class: 'block-title' }, 'Attacks'),
        attacks.length ? attacks.map((a, i) => h('div', { class: 'row' },
          h('span', { class: 'grow' }, `${a.numAttacks > 1 ? `${a.numAttacks}× ` : ''}${a.attackName || 'Attack'}`, a.attackEffect ? h('span', { class: 'meta' }, ` · ${a.attackEffect}`) : ''),
          h('span', { class: 'meta' }, `${signed(a.attackBonus, true)} · ${a.attackDamage || '—'}`),
          attackRolls.has(i) || true ? h('button', { onclick: () => declared('attack', i) }, 'Attack') : '',
          a.attackDamage ? h('button', { onclick: () => declared('damage', i) }, 'Damage') : '')) : h('p', { class: 'empty' }, 'No attacks. Add them on the Stat block tab.')),
      h('section', { class: 'core-box creature-abilities' }, h('h3', { class: 'block-title' }, 'Special abilities'),
        abilities.length ? abilities.map((a) => h('div', { class: 'group' }, h('strong', {}, a.name), h('div', { class: 'meta', style: 'white-space:pre-wrap' }, a.description || ''))) : h('p', { class: 'empty' }, 'None.'))));
}

function tabs() {
  const layout = SCHEMAS[TYPE].layout.tabs;
  const find = (label) => layout.find((t) => t.label === label);
  return [
    ['Core', core],
    ['Stat block', () => layoutTab(TYPE, find('Stat block'))],
    ['Lore', () => layoutTab(TYPE, find('Lore'))],
    ['Items', () => layoutTab(TYPE, find('Items'))],
    ['Notes', () => layoutTab(TYPE, find('Notes'))],
    ['Effects', () => h('section', { class: 'tab' }, effectsList())],
  ];
}

function render() {
  const d = kit.doc;
  const list = tabs();
  if (!list.some(([id]) => id === tab)) tab = 'Core';
  $('header').replaceChildren(...nameHeader({
    typeLabel: 'Creature', imageKey: 'portrait',
    facts: [`${cap(val('size') || 'medium')}`, val('monsterType') ? cap(val('monsterType')) : '', val('alignment') ? cap(val('alignment')) : '', val('intelligence') ? `Int: ${val('intelligence')}` : '', val('encounters') ? `No. appearing ${val('encounters')}` : ''],
  }));
  $('tabs').replaceChildren(tabsBar(list.map(([id]) => [id, id]), tab, (id) => { tab = id; render(); }));
  const keep = $('main').scrollTop;
  $('main').replaceChildren(list.find(([id]) => id === tab)[1]());
  $('main').scrollTop = keep;
}

start(render);
