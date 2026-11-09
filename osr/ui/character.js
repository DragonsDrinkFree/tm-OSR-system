// OSR character sheet. A page, not a declarative layout: Whiterook's design (header, saves bar,
// ability column, vitals, favorites, tabs) on TavernMoot's sheet API. Colours come from theme tokens.
import { h, signed, clampInt } from './dom.js';

const ABILITIES = [['str', 'STR'], ['dex', 'DEX'], ['con', 'CON'], ['int', 'INT'], ['wis', 'WIS'], ['cha', 'CHA']];
const TABS = [['core', 'Core'], ['abilities', 'Abilities'], ['magic', 'Magic'], ['inventory', 'Inventory'], ['details', 'Details'], ['effects', 'Effects']];
const GEAR = [['osr.weapon', 'Weapons'], ['osr.armor', 'Armour'], ['osr.container', 'Containers'], ['osr.item', 'Gear'], ['osr.treasure', 'Treasure']];
const GEAR_TYPES = new Set(GEAR.map(([t]) => t));
const PERIOD = { round: 'round', turn: 'turn', rest: 'rest', day: 'day', week: 'week', month: 'month' };

let doc = null;
let tab = 'core';
let nested = []; // gear inside containers: { id, type, name, data, parentId }
let stopNested = null;
let nestedKey = '';
const $ = (id) => document.getElementById(id);

// ---- data helpers ----
const base = () => doc.base.data;
const eff = () => doc.data;
const kids = (type) => doc.children.filter((c) => c.type === type);
const derived = (k, d) => doc.derived?.[k] ?? d;
const editable = () => doc.editable;
const toast = (t) => { const el = $('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => (el.style.display = 'none'), 3500); };
const guard = (p) => p.catch((e) => toast(String(e?.message || e)));
const setOn = (id, path, value) => guard(tavern.documents.update(id, [{ op: 'set', path, value }]));
const set = (path, value) => setOn(doc.id, path, value);
const incOn = (id, path, by, min, max) => guard(tavern.documents.update(id, [{ op: 'inc', path, by, ...(min != null ? { min } : {}), ...(max != null ? { max } : {}) }]));
const create = (type, name, data = {}, parentId) => guard(tavern.documents.create({ type, name, data, ...(parentId ? { parentId } : {}) }));
const remove = async (c) => { if (await tavern.ui.confirm(`Delete **${c.name}**?`, { ok: 'Delete' })) guard(tavern.documents.delete(c.id)); };
const open = (id) => tavern.sheet.open(id).catch(() => undefined);
const roll = (formula, label) => guard(tavern.rolls.roll(formula, { label }));
const card = (title, subtitle) => { try { return guard(tavern.chat.card({ title, subtitle })); } catch { return undefined; } };

function numInput(value, onChange, opts = {}) {
  const el = h('input', { type: 'number', value: String(value ?? 0), ...(editable() ? {} : { disabled: true }) });
  if (opts.min != null) el.min = opts.min;
  el.addEventListener('change', () => onChange(clampInt(el.value, opts.min)));
  return el;
}
function textInput(value, onChange, props = {}) {
  const el = h('input', { type: 'text', value: value ?? '', ...props, ...(editable() ? {} : { disabled: true }) });
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

// ---- derived views ----
function savesFinal() {
  const d = derived('savesFinal');
  if (Array.isArray(d) && d.length) return d;
  return (eff().saves || []).map((s) => ({ label: s.label, target: s.target }));
}
function xpSummary() {
  const klass = kids('osr.class')[0];
  const xp = eff().xp ?? 0;
  const lvl = derived('classLevel', eff().level ?? 1);
  const thr = klass?.data?.xpThresholds ?? [];
  const prev = thr[lvl - 1] ?? 0;
  const next = thr[lvl];
  if (next == null) return { text: `${xp}`, pct: klass ? 100 : 0 };
  return { text: `${xp} / ${next}`, pct: Math.max(0, Math.min(100, ((xp - prev) / Math.max(1, next - prev)) * 100)) };
}

// ---- header ----
function renderHeader() {
  const klass = kids('osr.class');
  const anc = kids('osr.ancestry')[0];
  const lvl = derived('classLevel', eff().level ?? 1);
  const xp = xpSummary();
  const portrait = h('button', { type: 'button', class: 'profile', title: 'Change portrait' }, h('img', { alt: '' }));
  const path = doc.picture;
  if (path) tavern.assets.image(path).then((src) => (portrait.firstChild.src = src)).catch(() => undefined);
  portrait.addEventListener('click', async () => {
    if (!editable()) return;
    const picked = await tavern.assets.pick({ current: doc.base.data.portrait || undefined });
    if (picked) set('portrait', picked);
  });
  const nameInput = h('input', { type: 'text', value: doc.name, ...(editable() ? {} : { disabled: true }) });
  nameInput.addEventListener('change', () => guard(tavern.documents.update(doc.id, { name: nameInput.value })));
  $('header').replaceChildren(
    h('div', { class: 'header-fields' },
      h('h1', { class: 'charname', style: 'margin:0' }, nameInput),
      h('div', { class: 'identity-line' },
        h('div', { class: 'slot' }, h('span', { class: 'slot-label' }, 'Ancestry:'),
          anc ? h('span', { class: 'slot-box' }, h('a', { onclick: () => open(anc.id) }, anc.name),
              editable() ? h('button', { class: 'ghost icon', title: 'Remove', onclick: () => remove(anc) }, '×') : '')
            : h('span', { class: 'slot-box empty', title: 'Drop an ancestry here' }, 'Ancestry')),
        h('div', { class: 'slot grow' }, h('span', { class: 'slot-label' }, 'Background:'),
          textInput(base().background, (v) => set('background', v)))),
      h('div', { class: 'identity-line class-line' },
        h('div', { class: 'class-line-top' },
          h('div', { class: 'slot' }, h('span', { class: 'slot-label' }, 'Class:'),
            klass.length ? h('span', {}, klass.map((c) => `${c.name} (${lvl})`).join(' / '))
              : h('span', { class: 'slot-box empty', title: 'Drop a class here' }, eff().className || 'Class')),
          h('span', { class: 'xp-text' }, xp.text)),
        h('div', { class: 'xp-bar' }, h('div', { style: `width:${xp.pct}%` })))),
    portrait);
}

// ---- tabs ----
function renderTabs() {
  $('tabs').replaceChildren(...TABS.map(([id, label]) => {
    const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === tab) }, label);
    b.addEventListener('click', () => { tab = id; render(); });
    return b;
  }));
}

// ---- core ----
function rollSave(s) { roll('1d20', `${s.label} save (needs ${s.target})`); }
function weaponAttack(w) {
  const missile = (w.data.qualities || []).includes('missile');
  const mod = derived(missile ? 'dexMod' : 'strMod', 0);
  roll(`1d20${signed(derived('attackFinal', eff().attack ?? 0))}${signed(w.data.toHit ?? 0)}${signed(mod)}`, `${w.name} attack`);
}
function weaponDamage(w) {
  const missile = (w.data.qualities || []).includes('missile');
  roll(`${w.data.damage || '1d6'}${missile ? '' : signed(derived('strMod', 0))}`, `${w.name} damage`);
}

function abilityRow(a, compact) {
  const d = a.data;
  const limited = (d.usesMax ?? 0) > 0;
  const ready = !limited || (d.usesValue ?? 0) > 0;
  return h('div', { class: 'row' },
    h('button', { class: 'ghost icon', title: 'Favourite', onclick: () => setOn(a.id, 'favorite', !d.favorite) }, d.favorite ? '★' : '☆'),
    h('button', { class: 'name grow', onclick: () => open(a.id), title: 'Open' }, a.name),
    limited ? h('span', { class: 'meta' }, `${d.usesValue ?? 0}/${d.usesMax}${d.period ? ` per ${PERIOD[d.period] || d.customPeriod || d.period}` : ''}`) : '',
    d.activation === 'toggle' ? h('button', { class: `pill ${d.active ? 'on' : ''}`, onclick: () => setOn(a.id, 'active', !d.active) }, d.active ? 'On' : 'Off') : '',
    d.activation !== 'passive' || d.formula ? h('button', { disabled: !ready, onclick: () => useAbility(a) }, d.formula ? 'Roll' : 'Use') : '',
    compact || !editable() ? '' : h('button', { class: 'ghost icon', title: 'Delete', onclick: () => remove(a) }, '×'));
}
function useAbility(a) {
  const d = a.data;
  if ((d.usesMax ?? 0) > 0) incOn(a.id, 'usesValue', -1, 0);
  if (d.formula) roll(d.formula, a.name); else card(a.name, d.category || 'Ability');
}
function grouped(list) {
  const groups = new Map();
  for (const a of list) { const k = a.data.category || 'Abilities'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
  return groups;
}

function renderCore() {
  const saves = savesFinal();
  const favs = kids('osr.ability').filter((a) => a.data.favorite);
  const weapons = [...doc.children, ...nested].filter((c) => c.type === 'osr.weapon' && c.data.equipped);
  const ac = derived('acFinal', eff().ac ?? 10);
  const atk = derived('attackFinal', eff().attack ?? 0);
  return h('section', { class: 'tab' },
    h('div', { class: 'saves-bar' },
      ...saves.map((s) => h('button', { class: 'save', title: `Roll ${s.label} save`, onclick: () => rollSave(s) },
        h('span', { class: 'save-label' }, s.label), h('span', { class: 'save-value' }, String(s.target)))),
      h('div', { class: 'save dashed' }, h('span', { class: 'save-label' }, 'Magic Res'), h('span', { class: 'save-value' }, signed(eff().magicRes ?? 0, true)))),
    h('div', { class: 'core-layout' },
      h('div', { class: 'abilities-col core-box' }, h('div', { class: 'abilities' }, ...ABILITIES.map(([k, label]) => {
        const score = eff().abilities?.[k] ?? 10;
        const input = numInput(base().abilities?.[k] ?? score, (v) => set(`abilities.${k}`, v), { min: 1 });
        input.className = 'score';
        return h('div', { class: `ability${score !== (base().abilities?.[k] ?? score) ? ' modified' : ''}` },
          h('span', { class: 'name' }, label), input, h('span', { class: 'mod' }, signed(derived(`${k}Mod`, 0), true)));
      }))),
      h('section', { class: 'core-box core-center' }, h('div', { class: 'vitals' },
        h('div', { class: 'hp-box' }, h('span', { class: 'legend' }, 'HP'),
          h('div', { class: 'panel' }, numInput(eff().hp?.value ?? 0, (v) => set('hp.value', v))),
          h('div', { class: 'panel' }, numInput(eff().hp?.max ?? 0, (v) => set('hp.max', v), { min: 0 })),
          h('span', { class: 'sub cur' }, 'Current'), h('span', { class: 'sub max' }, 'Max')),
        h('div', { class: 'vitals-row' },
          h('div', { class: 'stat', title: 'Armour Class: worn armour, shield and base' }, h('span', { class: 'label' }, 'AC'), h('span', { class: 'value' }, String(ac))),
          h('button', { class: 'stat', title: 'Roll an attack', onclick: () => roll(`1d20${signed(atk)}`, 'Attack') }, h('span', { class: 'label' }, 'Attack'), h('span', { class: 'value' }, signed(atk, true)))))),
      h('section', { class: 'core-box favorites' }, h('h3', { class: 'block-title' }, 'Favorites'),
        favs.length ? h('div', {}, ...[...grouped(favs)].map(([cat, list]) => h('div', { class: 'group' }, h('div', { class: 'meta' }, cat), ...list.map((a) => abilityRow(a, true)))))
          : h('p', { class: 'empty' }, 'Nothing favorited yet.')),
      h('section', { class: 'core-box core-bottom' }, h('h3', { class: 'block-title' }, 'Weapons'),
        weapons.length ? h('div', {}, ...weapons.map((w) => h('div', { class: 'row' }, h('span', { class: 'grow' }, w.name), h('span', { class: 'meta' }, w.data.damage || '1d6'),
            h('button', { onclick: () => weaponAttack(w) }, 'Attack'), h('button', { onclick: () => weaponDamage(w) }, 'Damage'))))
          : h('p', { class: 'empty' }, 'Equip a weapon in Inventory to roll it here.'))));
}

// ---- abilities ----
function renderAbilities() {
  const list = kids('osr.ability');
  return h('section', { class: 'tab' },
    editable() ? h('div', { class: 'toolbar' }, h('button', { onclick: () => create('osr.ability', 'New ability', { category: 'Class feature' }) }, '+ Ability')) : '',
    list.length ? h('div', {}, ...[...grouped(list)].map(([cat, items]) => h('div', { class: 'group' }, h('h3', { class: 'block-title' }, cat), ...items.map((a) => abilityRow(a)))))
      : h('p', { class: 'empty' }, 'No abilities. Drop a class or ancestry, or add one.'));
}

// ---- magic ----
function renderMagic() {
  const used = eff().slotsUsed || {};
  const spells = kids('osr.spell');
  const runes = kids('osr.rune');
  const bySource = new Map();
  for (const s of spells) { const k = s.data.source || 'arcane'; if (!bySource.has(k)) bySource.set(k, []); bySource.get(k).push(s); }
  return h('section', { class: 'tab' },
    h('h3', { class: 'block-title' }, 'Spell slots'),
    h('div', { class: 'slots' }, ...[1, 2, 3, 4, 5, 6].map((r) => {
      const max = derived(`slots${r}`, 0);
      const u = used[`r${r}`] ?? 0;
      return h('div', { class: `slot-cell${max ? '' : ' none'}` }, h('span', { class: 'rank' }, `Rank ${r}`),
        h('strong', {}, `${Math.max(0, max - u)}/${max}`),
        editable() ? h('span', {}, h('button', { class: 'icon', title: 'Spend', onclick: () => incOn(doc.id, `slotsUsed.r${r}`, 1, 0, Math.max(max, u)) }, '−'), ' ',
          h('button', { class: 'icon', title: 'Recover', onclick: () => incOn(doc.id, `slotsUsed.r${r}`, -1, 0) }, '+')) : '');
    })),
    editable() ? h('div', { class: 'toolbar' }, h('button', { onclick: () => create('osr.spell', 'New spell', { source: 'arcane', rank: 1 }) }, '+ Spell'),
      h('button', { onclick: () => create('osr.rune', 'New rune', {}) }, '+ Rune')) : '',
    ...[...bySource].map(([src, list]) => h('div', { class: 'group' }, h('h3', { class: 'block-title' }, `${src[0].toUpperCase()}${src.slice(1)} spells`),
      ...list.sort((a, b) => (a.data.rank ?? 0) - (b.data.rank ?? 0) || a.name.localeCompare(b.name)).map((s) => h('div', { class: 'row' },
        h('span', { class: 'pill' }, `R${s.data.rank ?? 0}`),
        h('input', { type: 'checkbox', title: 'Prepared', checked: !!s.data.prepared, onchange: (e) => setOn(s.id, 'prepared', e.target.checked) }),
        h('button', { class: 'name grow', onclick: () => open(s.id) }, s.name),
        h('span', { class: 'meta' }, [s.data.range, s.data.duration].filter(Boolean).join(' · ')),
        h('button', { disabled: !!s.data.cast, onclick: () => castSpell(s) }, s.data.cast ? 'Cast' : 'Cast!'),
        editable() ? h('button', { class: 'ghost icon', onclick: () => remove(s) }, '×') : '')))),
    runes.length ? h('div', { class: 'group' }, h('h3', { class: 'block-title' }, 'Runes'), ...runes.map((r) => {
      const d = r.data;
      return h('div', { class: 'row' }, h('span', { class: 'pill' }, d.magnitude || 'lesser'),
        h('button', { class: 'name grow', onclick: () => open(r.id) }, r.name),
        h('span', { class: 'meta' }, `${d.usesValue ?? 0}/${d.usesMax ?? 0} per ${d.period === 'custom' ? d.customPeriod || 'custom' : d.period || '—'}`),
        h('button', { disabled: (d.usesMax ?? 0) > 0 && (d.usesValue ?? 0) <= 0, onclick: () => useRune(r) }, 'Use'),
        editable() ? h('button', { class: 'ghost icon', onclick: () => remove(r) }, '×') : '');
    })) : '');
}
function castSpell(s) {
  const rank = s.data.rank ?? 0;
  const max = derived(`slots${rank}`, 0);
  if (rank >= 1 && rank <= 6 && max > 0) {
    const u = eff().slotsUsed?.[`r${rank}`] ?? 0;
    if (u >= max && !confirmNoSlot()) return;
    incOn(doc.id, `slotsUsed.r${rank}`, 1, 0, Math.max(max, u));
  }
  setOn(s.id, 'cast', true);
  card(`${s.name} cast`, [s.data.range, s.data.duration].filter(Boolean).join(' · ') || `Rank ${rank}`);
}
const confirmNoSlot = () => true; // Slots are bookkeeping: casting past them is the table's call.
function useRune(r) {
  if ((r.data.usesMax ?? 0) > 0) incOn(r.id, 'usesValue', -1, 0);
  card(`${r.name} rune`, [r.data.range, r.data.duration].filter(Boolean).join(' · ') || r.data.magnitude);
}

// ---- inventory ----
function itemRow(it, depth) {
  const d = it.data;
  const isT = it.type === 'osr.treasure';
  return h('div', { class: `row${depth ? ' child' : ''}` },
    isT ? h('span', { style: 'width:1.1rem' }) : h('input', { type: 'checkbox', title: 'Equipped', checked: !!d.equipped, onchange: (e) => setOn(it.id, 'equipped', e.target.checked) }),
    h('button', { class: 'name grow', onclick: () => open(it.id) }, it.name),
    it.type === 'osr.weapon' ? h('span', { class: 'meta' }, d.damage || '1d6') : '',
    it.type === 'osr.armor' ? h('span', { class: 'meta' }, `AC ${d.ac}${d.armorType === 'shield' ? ' (shield)' : ''}`) : '',
    isT ? h('span', { class: 'meta' }, `${d.value ?? 0} ${d.denomination || 'gp'}${d.givesXp === false ? ' · no XP' : ''}${d.banked ? ' · banked' : ''}`) : '',
    h('span', { class: 'meta', title: 'Weight each' }, `${d.weight ?? 0} cn`),
    numInput(d.quantity ?? 1, (v) => setOn(it.id, 'quantity', v), { min: 0 }),
    editable() ? h('button', { class: 'ghost icon', title: 'Delete', onclick: () => remove(it) }, '×') : '');
}
function renderInventory() {
  const top = doc.children.filter((c) => GEAR_TYPES.has(c.type));
  const rows = (parentId, depth) => {
    const list = parentId ? nested.filter((n) => n.parentId === parentId) : top;
    return list.flatMap((it) => [itemRow(it, depth), ...(it.type === 'osr.container' ? rows(it.id, depth + 1) : [])]);
  };
  const load = derived('load', 0);
  const coins = (c) => h('button', { onclick: () => create('osr.treasure', c.toUpperCase(), { coin: true, denomination: c, value: 1, quantity: 0, weight: 1, givesXp: true }) }, `+ ${c}`);
  return h('section', { class: 'tab' },
    h('div', { class: 'load' }, `Load ${load} coins · speed ${derived('speedBase', eff().movement?.base ?? 120)}' per turn · treasure XP ${derived('treasureXp', 0)}`),
    editable() ? h('div', { class: 'toolbar' },
      h('button', { onclick: () => create('osr.item', 'New item') }, '+ Item'), h('button', { onclick: () => create('osr.weapon', 'New weapon') }, '+ Weapon'),
      h('button', { onclick: () => create('osr.armor', 'New armour') }, '+ Armour'), h('button', { onclick: () => create('osr.container', 'Backpack') }, '+ Container'),
      h('button', { onclick: () => create('osr.treasure', 'Treasure', { givesXp: true }) }, '+ Treasure'), ...['cp', 'sp', 'gp', 'pp'].map(coins)) : '',
    top.length ? h('div', {}, ...rows(null, 0)) : h('p', { class: 'empty' }, 'Nothing carried. Drop items here or add them above.'));
}

// ---- details ----
function renderDetails() {
  const field = (label, input) => [h('label', {}, label), input];
  const gm = doc.viewer?.role === 'gm';
  return h('section', { class: 'tab' },
    h('div', { class: 'field-grid' },
      ...field('Alignment', textInput(base().alignment, (v) => set('alignment', v))),
      ...field('Class (text)', textInput(base().className, (v) => set('className', v))),
      ...field('Level (no class)', numInput(base().level ?? 1, (v) => set('level', v), { min: 0 })),
      ...field('Experience', numInput(base().xp ?? 0, (v) => set('xp', v), { min: 0 })),
      ...field('XP modifier adjustment %', numInput(base().xpAdjust ?? 0, (v) => set('xpAdjust', v))),
      ...field('Magic resistance', numInput(base().magicRes ?? 0, (v) => set('magicRes', v))),
      ...field('Base armour class', numInput(base().ac ?? 10, (v) => set('ac', v))),
      ...field('Attack bonus', numInput(base().attack ?? 0, (v) => set('attack', v))),
      ...field('Base speed (ft/turn)', numInput(base().movement?.base ?? 120, (v) => set('movement.base', v), { min: 0 })),
      ...field('Travel Points per day', numInput(base().movement?.travelPoints ?? 0, (v) => set('movement.travelPoints', v), { min: 0 })),
      ...field('Retainer', h('input', { type: 'checkbox', checked: !!base().retainer, ...(editable() ? {} : { disabled: true }), onchange: (e) => set('retainer', e.target.checked) }))),
    h('h3', { class: 'block-title', style: 'margin-top:1rem' }, 'Saving throws (used when no class provides them)'),
    ...(base().saves || []).map((s, i) => h('div', { class: 'row' }, textInput(s.label, (v) => set(`saves.${i}.label`, v)), numInput(s.target, (v) => set(`saves.${i}.target`, v), { min: 1 }),
      editable() ? h('button', { class: 'ghost icon', onclick: () => guard(tavern.documents.update(doc.id, { data: { saves: base().saves.filter((_, j) => j !== i) } })) }, '×') : '')),
    editable() ? h('div', { class: 'toolbar' }, h('button', { onclick: () => guard(tavern.documents.update(doc.id, [{ op: 'push', path: 'saves', value: { label: 'Save', target: 14 } }])) }, '+ Save')) : '',
    h('h3', { class: 'block-title', style: 'margin-top:1rem' }, 'Notes'),
    notes('notes'), gm ? h('h3', { class: 'block-title' }, 'GM notes') : '', gm ? notes('gmNotes') : '');
}
function notes(key) {
  const t = h('textarea', { ...(editable() ? {} : { disabled: true }) });
  t.value = base()[key] ?? '';
  t.addEventListener('change', () => set(key, t.value));
  return t;
}

// ---- effects ----
function renderEffects() {
  const list = doc.effects || [];
  return h('section', { class: 'tab' }, list.length ? h('div', {}, ...list.map((e) => h('div', { class: 'row' }, h('span', { class: 'grow' }, e.name),
    h('span', { class: 'meta' }, `from ${e.source?.name ?? 'the actor'}`), h('span', { class: 'meta' }, (e.changes || []).map((c) => `${c.key} ${c.mode} ${c.value}`).join('; ')))))
    : h('p', { class: 'empty' }, 'No effects apply. Add one from the sheet\'s menu in the app.'));
}

// ---- render ----
const VIEWS = { core: renderCore, abilities: renderAbilities, magic: renderMagic, inventory: renderInventory, details: renderDetails, effects: renderEffects };
function render() {
  if (!doc) return;
  const keep = $('main').scrollTop;
  renderHeader(); renderTabs();
  $('main').replaceChildren(VIEWS[tab]());
  $('main').scrollTop = keep;
  $('sheet').removeAttribute('aria-busy');
}

/** Gear inside containers: found by walking parents, then watched so edits show live. */
async function loadNested() {
  const containers = doc.children.filter((c) => c.type === 'osr.container').map((c) => c.id);
  if (!containers.length) { nested = []; nestedKey = ''; if (stopNested) { stopNested(); stopNested = null; } return; }
  const all = await tavern.documents.list({});
  const ids = new Set(containers);
  const found = [];
  for (let pass = 0; pass < 4; pass++) {
    for (const d of all) if (!ids.has(d.id) && ids.has(d.parentId) && GEAR_TYPES.has(d.type)) { ids.add(d.id); found.push(d); }
  }
  const key = found.map((f) => f.id).join(',');
  if (key === nestedKey) return;
  nestedKey = key;
  if (stopNested) stopNested();
  const meta = new Map(found.map((f) => [f.id, f]));
  stopNested = found.length ? tavern.documents.subscribe(found.map((f) => f.id), (docs) => {
    nested = docs.filter(Boolean).map((d) => ({ id: d.id, type: d.type, name: d.name, data: d.data, parentId: meta.get(d.id)?.parentId }));
    render();
  }) : null;
  if (!found.length) nested = [];
}

tavern.sheet.subscribe((next) => {
  doc = next;
  render();
  loadNested().then(render).catch(() => undefined);
});
