// Home Brew ▸ Activities: each activity the party sheet's Activities tab offers, grouped under the
// rules it comes from, with its On switch and its settings (shared/activities.js). The Home Brew
// page owns saving; this draws the tab and changes `hb.activities` in place.
//
// Fields carry `data-ap` (a dot path into `hb.activities`, `data-num` / `data-bool` for numbers and
// switches); buttons `data-action` `actAdd` (`data-ap` a list, `data-blank` its kind), `actRemove`
// (`data-ap` a row), `actPick` (`data-ap` a list to add to, or a slot to fill; `data-types`) and
// `actClear`.
import { ABILITIES, SAVES } from '../shared/config.js';
import {
  ACTIVITIES, ACTIVITY_SOURCES, GATHER_MODES, BEDDING_KINDS, SEASONS, DIFFICULTIES, BED_STATES, FIRE_STATES, CHECK_KINDS, CAMPING_DEFAULTS, RECOVERY_DEFAULTS,
} from '../shared/activities.js';
import { esc, icon, options } from './lib.js';
import { pickDocument } from './steps-editor.js';

const ITEM_TYPES = ['osr.item', 'osr.container', 'osr.treasure', 'osr.weapon', 'osr.armor', 'osr.ammunition'];
const EFFECT_TYPES = ['osr.ability'];
const open = new Set(['src:general', 'src:dolmenwood']);
const isOpen = (k) => (open.has(k) ? ' open' : '');

const num = (path, value, extra = '') => `<input type="number" data-ap="${path}" data-num value="${esc(value)}"${extra} />`;
const txt = (path, value, extra = '') => `<input type="text" data-ap="${path}" value="${esc(value)}"${extra} />`;
const sel = (path, src, value) => `<select data-ap="${path}">${options(src, value)}</select>`;
const tick = (path, on, label, extra = '') => `<label class="hb-tick"><input type="checkbox" data-ap="${path}" data-bool${on ? ' checked' : ''}${extra} /> ${esc(label)}</label>`;
const remove = (path) => `<a class="row-remove" data-action="actRemove" data-ap="${path}" title="Delete">${icon('trash')}</a>`;
const addBtn = (path, blank, label) => `<button type="button" class="hb-add" data-action="actAdd" data-ap="${path}" data-blank="${blank}">${icon('plus')} ${esc(label)}</button>`;
const pickBtn = (path, types, label) => `<button type="button" class="hb-add" data-action="actPick" data-ap="${path}" data-types="${types.join(',')}">${icon('search')} ${esc(label)}</button>`;
const itemName = (r) => `<span class="hb-item" title="${esc(r.ref)}">${esc(r.name)}</span>`;
/** A single linked item (Hunger, Exhaustion): its name with Change and Clear, or a Choose button. */
const slot = (path, r, types, label) => (r
  ? `<span class="hb-slot">${itemName(r)}${pickBtn(path, types, 'Change')}<a class="row-remove" data-action="actClear" data-ap="${path}" title="Clear">${icon('times')}</a></span>`
  : pickBtn(path, types, label));

function checkRows(path, checks) {
  const scores = Object.fromEntries(Object.entries(ABILITIES));
  return `<div class="hb-act-head hb-check-head"><span>Name</span><span>Roll</span><span>Ability</span><span title="Added to the check">Mod</span><span></span></div>
    ${checks.map((c, i) => `<div class="hb-act-row hb-check-row">${txt(`${path}.${i}.label`, c.label, ' placeholder="Name"')}${sel(`${path}.${i}.kind`, CHECK_KINDS, c.kind)}
      ${c.kind === 'score' ? sel(`${path}.${i}.score`, scores, c.score) : txt(`${path}.${i}.ability`, c.ability, ' placeholder="The ability\'s name (Cooking, Storytelling)"')}
      ${num(`${path}.${i}.modifier`, c.modifier, ' min="-10" max="10" step="1"')}${remove(`${path}.${i}`)}</div>`).join('') || '<p class="empty-hint">None: the activity can\'t be done.</p>'}
    ${addBtn(path, 'check', 'Add a check')}`;
}

function camping(c) {
  const P = 'camping';
  const saves = { ...SAVES, ...(names ?? {}) };
  const seasonsHead = Object.values(SEASONS).map((s) => `<span>${esc(s)}</span>`).join('');
  const sleepRows = Object.keys(FIRE_STATES).flatMap((fire) => Object.keys(BED_STATES).map((bed) => `<div class="hb-sleep-row"><span>${esc(FIRE_STATES[fire])}</span><span>${esc(BED_STATES[bed])}</span>
    ${Object.keys(SEASONS).map((season) => sel(`${P}.sleepTable.${fire}.${bed}.${season}`, DIFFICULTIES, c.sleepTable[fire][bed][season])).join('')}</div>`)).join('');
  return `
  <details class="hb-section" data-open="camp:setup"${isOpen('camp:setup')}><summary>Setup and firewood</summary>
    <p class="hint">Each character prepares the campsite (at least one must), fetches firewood or fetches water. Each fetching firewood rolls the wood die plus the conditions the GM sets when camp starts, and finds that many hours of fire. A character carrying firewood keeps what isn't burnt.</p>
    <div class="hb-dials"><label>Wood found (hours) ${txt(`${P}.woodDie`, c.woodDie, ' placeholder="1d6"')}</label><label>Gathered wood comes as ${sel(`${P}.gather`, GATHER_MODES, c.gather)}</label></div>
    <h4>Conditions</h4><div class="hb-act-head"><span>Name</span><span>Modifier</span><span></span></div>
    ${c.woodConditions.map((w, i) => `<div class="hb-act-row">${txt(`${P}.woodConditions.${i}.label`, w.label)}${num(`${P}.woodConditions.${i}.modifier`, w.modifier, ' min="-20" max="20" step="1"')}${remove(`${P}.woodConditions.${i}`)}</div>`).join('')}
    ${addBtn(`${P}.woodConditions`, 'condition', 'Add condition')}
    <h4>Firewood</h4><p class="hint">The items that count as firewood, and how many hours of fire each piece gives. A piece burns whole: a 3-hour log gives 3 hours or none. <b>Found</b>: gathering can turn it up (others, such as bought charcoal, only burn). Characters get these as items, matched on their sheets by where they were copied from, else by type and name.</p>
    <div class="hb-act-head hb-wood-head"><span>Item</span><span>Hours</span><span>Found</span><span></span></div>
    ${c.firewood.map((w, i) => `<div class="hb-act-row hb-wood-row">${itemName(w)}${num(`${P}.firewood.${i}.hours`, w.hours, ' min="1" max="48" step="1"')}<input type="checkbox" data-ap="${P}.firewood.${i}.gather" data-bool${w.gather ? ' checked' : ''} title="Gathering can find it" />${remove(`${P}.firewood.${i}`)}</div>`).join('') || '<p class="empty-hint">None yet: wood that\'s found goes straight into the fire\'s store, without items.</p>'}
    ${pickBtn(`${P}.firewood`, ITEM_TYPES, 'Add firewood item')}</details>
  <details class="hb-section" data-open="camp:fire"${isOpen('camp:fire')}><summary>Fire, cooking and camaraderie</summary>
    <div class="hb-dials"><label title="A fire with fewer hours still lets the camp cook and entertain">Hours for a night's fire ${num(`${P}.fireHours`, c.fireHours, ' min="1" max="24" step="1"')}</label></div>
    <p class="hint">Building the fire: the GM sets its chance (6 in 6 unless conditions are bad) when camp starts. The wood offered then burns: the builder adds pieces up to a night's fire. Fewer hours than that still lets the camp cook and entertain, but doesn't count as a fire for sleep.</p>
    <h4>Cooking</h4><p class="hint">The cook picks something to cook, the GM approves it, and the cook makes a check. Success: everyone gets the bonus to their sleep check. A natural failure (a 1 on Dolmenwood's d6): the cook saves, or the meal is ruined.</p>
    ${checkRows(`${P}.cooking.checks`, c.cooking.checks)}
    <div class="hb-dials"><label>Bonus on success ${num(`${P}.cooking.bonus`, c.cooking.bonus, ' min="-10" max="10" step="1"')}</label><label>Save on a natural failure ${sel(`${P}.cooking.critSave`, saves, c.cooking.critSave)}</label>
      <label title="An ability whose effects say what going hungry does (with core's effect timing). The GM gives it to those who go hungry.">Hunger ${slot(`${P}.cooking.hunger`, c.cooking.hunger, EFFECT_TYPES, 'Choose an ability')}</label></div>
    <h4>Camaraderie</h4><p class="hint">One character entertains, with one of these checks. Success: everyone gets the bonus. A natural failure: they save, or take the penalty to their own sleep check.</p>
    ${checkRows(`${P}.camaraderie.checks`, c.camaraderie.checks)}
    <div class="hb-dials"><label>Bonus on success ${num(`${P}.camaraderie.bonus`, c.camaraderie.bonus, ' min="-10" max="10" step="1"')}</label><label>Penalty on a failed save ${num(`${P}.camaraderie.failPenalty`, c.camaraderie.failPenalty, ' min="-10" max="0" step="1"')}</label>
      <label>Save on a natural failure ${sel(`${P}.camaraderie.critSave`, saves, c.camaraderie.critSave)}</label></div>
    <div class="hb-ticks">${tick(`${P}.camaraderie.withoutFire`, c.camaraderie.withoutFire, 'Camaraderie without a fire')}${c.camaraderie.withoutFire ? `<label>With no fire, the check takes ${num(`${P}.camaraderie.withoutFirePenalty`, c.camaraderie.withoutFirePenalty, ' min="-10" max="0" step="1"')}</label>` : ''}</div></details>
  <details class="hb-section" data-open="camp:watch"${isOpen('camp:watch')}><summary>Watches</summary>
    <p class="hint">The players set the order of watches; the GM checks for a wandering monster and picks the watch it comes on.</p>
    ${tick(`${P}.fallAsleep`, false, 'Falling asleep on watch (1-in-10, or 1-in-6 with Constitution 6 or less)', ' disabled')}<p class="hint">Coming later.</p></details>
  <details class="hb-section" data-open="camp:sleep"${isOpen('camp:sleep')}><summary>Sleep</summary>
    <h4>Bedrolls and tents</h4><p class="hint">Items that count as bedding, and how many sleep in or on each. Characters' bedding is found on the party's sheets.</p>
    <div class="hb-act-head hb-bed-head"><span>Item</span><span>Is a</span><span>Holds</span><span></span></div>
    ${c.bedding.map((b, i) => `<div class="hb-act-row hb-bed-row">${itemName(b)}${sel(`${P}.bedding.${i}.kind`, BEDDING_KINDS, b.kind)}${num(`${P}.bedding.${i}.occupants`, b.occupants, ' min="1" max="20" step="1"')}${remove(`${P}.bedding.${i}`)}</div>`).join('') || '<p class="empty-hint">None yet.</p>'}
    ${pickBtn(`${P}.bedding`, ITEM_TYPES, 'Add bedroll or tent')}
    <h4>Sleep difficulty</h4><p class="hint">By the camp's fire (a night's fire: the hours above), each character's bedding, and the season the GM sets. Easy: a good night's rest. Moderate and Difficult: a Constitution check with the modifier below, plus cooking and camaraderie. Impossible: no rest.</p>
    <div class="hb-sleep-table"><div class="hb-sleep-row hb-sleep-head"><span>Fire</span><span>Bed</span>${seasonsHead}</div>${sleepRows}</div>
    <div class="hb-dials"><label>Moderate: check at ${num(`${P}.difficulty.moderate`, c.difficulty.moderate, ' min="-10" max="10" step="1"')}</label><label>Difficult: check at ${num(`${P}.difficulty.difficult`, c.difficulty.difficult, ' min="-10" max="10" step="1"')}</label></div>
    <h4>Waking</h4>
    <div class="hb-dials"><label title="A number or dice: 1, 1d3">A good night's rest heals ${txt(`${P}.restHeal`, c.restHeal, ' placeholder="1"')}</label>
      <label title="An ability whose effects are a night of exhaustion (Dolmenwood: −1 to attack and damage). Each bad night adds a copy, up to the most below; a good night's rest takes them all off.">Exhaustion ${slot(`${P}.exhaustion`, c.exhaustion, EFFECT_TYPES, 'Choose an ability')}</label>
      <label>At most ${num(`${P}.exhaustionMax`, c.exhaustionMax, ' min="1" max="20" step="1"')} nights</label></div>
    <p class="hint">After a bad night, spellcasters are reminded of the 1-in-6 chance each spell fails to be memorised or prayed for.</p></details>`;
}

function recovery(r) {
  const P = 'recovery';
  return `<p class="hint">The GM rests the party on the party sheet's Activities tab: how many days, the time they wake, and who's on <b>Bedrest</b> (a full day of complete rest each day, in place of a night's rest). The clock moves on to the wake-up time. HP never goes over max. Each a number or dice, rolled once a day: 1, 1d3.</p>
    <div class="hb-dials"><label title="Healed for each night of rest, without bedrest.">A night's rest heals ${txt(`${P}.nightHeal`, r.nightHeal, ' placeholder="1"')}</label>
      <label title="Healed for each full day of bedrest. B/X and Dolmenwood: 1d3.">A full day's rest heals ${txt(`${P}.restHeal`, r.restHeal, ' placeholder="1d3"')}</label>
      <label title="Where the panel's Wake at starts">Wake at <input type="time" data-ap="${P}.wakeAt" value="${esc(r.wakeAt)}" /></label></div>
    <p class="hint">Resting takes off Camping's Exhaustion (Camping ▸ Sleep), when one is set.</p>`;
}
const BODIES = { camping, recovery };

/** The Activities tab. */
let names = null; // the campaign's save names, for the crit save pickers
export function activitiesTab(hb) {
  names = hb.saves?.labels ?? null;
  const acts = hb.activities;
  const groups = Object.entries(ACTIVITY_SOURCES).map(([src, label]) => {
    const list = ACTIVITIES.filter((a) => a.source === src);
    return `<details class="hb-section hb-source" data-open="src:${src}"${isOpen(`src:${src}`)}><summary>${esc(label)}</summary>
      ${list.map((a) => `<fieldset class="hb-activity${acts[a.key].enabled ? '' : ' is-off'}"><legend>${tick(`${a.key}.enabled`, acts[a.key].enabled, a.label)}<span class="hint">${a.group ? 'Group activity' : 'Each character'}</span></legend>
        <p class="hint">${esc(a.hint)}</p>${acts[a.key].enabled ? BODIES[a.key](acts[a.key]) : ''}</fieldset>`).join('')}</details>`;
  }).join('');
  return `<div class="homebrew-settings-body"><p class="hint">Things the party does together, by a game's procedure, on the party sheet's <b>Activities</b> tab. They're grouped by the rules they come from. Switch on the ones this campaign uses.</p>${groups}</div>`;
}

/** Keep which sections are open across redraws. */
export function wireActivities(root) {
  for (const d of root.querySelectorAll('details[data-open]')) d.addEventListener('toggle', () => { if (d.open) open.add(d.dataset.open); else open.delete(d.dataset.open); });
}

// ---- changes
const BLANK = {
  condition: () => ({ key: '', label: 'New condition', modifier: 0 }),
  check: () => ({ key: '', label: 'New check', kind: 'score', score: 'wis', ability: '', modifier: 0 }),
};
const at = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
function setAt(obj, path, value) {
  const ks = path.split('.');
  const last = ks.pop();
  const o = ks.reduce((x, k) => x[k], obj);
  o[last] = value;
}

/** A field changed: set it in `hb.activities`. True when the tab should be drawn again. */
export function changeActivity(hb, el) {
  const path = el.dataset.ap;
  const v = el.dataset.bool !== undefined ? el.checked : el.dataset.num !== undefined ? Number(el.value) : el.value;
  // A check's key follows its name, so a renamed check stays one row.
  if (/\.checks\.\d+\.label$/.test(path)) setAt(hb.activities, path.replace(/label$/, 'key'), '');
  if (/\.woodConditions\.\d+\.label$/.test(path)) setAt(hb.activities, path.replace(/label$/, 'key'), '');
  setAt(hb.activities, path, v);
  return el.dataset.bool !== undefined || el.tagName === 'SELECT';
}

/** A button: true when something changed (save it). */
export async function activityAction(hb, action, el) {
  const path = el.dataset.ap;
  if (action === 'actAdd') { at(hb.activities, path).push(BLANK[el.dataset.blank]()); return true; }
  if (action === 'actRemove') {
    const ks = path.split('.');
    const i = Number(ks.pop());
    at(hb.activities, ks.join('.')).splice(i, 1);
    return true;
  }
  if (action === 'actClear') { setAt(hb.activities, path, null); return true; }
  if (action === 'actPick') {
    const types = el.dataset.types.split(',');
    return new Promise((resolve) => {
      pickDocument((ref, found) => {
        const item = { ref, name: found.name || 'Item', type: found.type, origin: found.origin };
        const here = at(hb.activities, path);
        if (Array.isArray(here)) {
          if (here.some((x) => x.ref === ref)) return resolve(false);
          here.push(path.endsWith('bedding') ? { ...item, kind: /tent/i.test(item.name) ? 'tent' : 'bedroll', occupants: /tent/i.test(item.name) ? 2 : 1 } : { ...item, hours: 1, gather: true });
        } else setAt(hb.activities, path, item);
        resolve(true);
      }, { types, title: types.includes('osr.ability') ? 'Choose an ability' : 'Choose an item', noun: types.includes('osr.ability') ? 'abilities' : 'items' });
    });
  }
  return false;
}

/** The shipped defaults for the tab. */
export const activitiesDefaults = () => ({ camping: JSON.parse(JSON.stringify(CAMPING_DEFAULTS)), recovery: { ...RECOVERY_DEFAULTS } });
