// The GM console's Tracker tab (TM ADR 0174): the day's turns, and what's ticking down.
// - The turn grid: an hour a row, six ten-minute turns in each, filled up to now. Clicking a turn
//   passes time (or goes back) to its end.
// - Timers: plain countdowns ("the patrol returns in 3 turns"), the active party's, in the store's
//   `timers` area. Every change is the rules' `timer` action; the rules mark them done as the clock
//   reaches them and log it to the session. Presets (`timerPresets`) are chosen in the Presets dialog.
// - Running out: effects core times (`effects.running`): a Light spell, a curse, a torch burning as
//   fuel. They wear off by themselves; this only shows them.
import { esc } from './lib.js';
import { dayTurns, turnEnd, durationText, remainingText, nextUseText, timerKey, TIMER_PRESETS, TIMER_UNIT_LABELS, TIMER_UNITS } from '../shared/console.js';

const $ = (id) => document.getElementById(id);
const DAY = 86400;
const S = { reading: null, party: null, timers: {}, presets: null, effects: [], scope: 'party', doneSeen: null };
let stopHolders = null;
let holdersKey = '';
let effTimer = null;

const say = (t) => { $('status').textContent = t || ''; };
async function run(args) {
  try {
    const r = await tavern.actions.run('timer', { ...args, partyId: S.party?.id ?? null });
    if (r && r.error) say(r.error); else say('');
    return r;
  } catch (e) { say(String(e?.message || e)); return null; }
}

// ---- the day's turns ----
function renderGrid() {
  const r = S.reading;
  if (!r) return;
  const { dayStart, hour, turn } = dayTurns(r);
  $('now').textContent = `${r.date?.text ?? ''} · Hour ${hour}, turn ${turn + 1} of 6`;
  const hours = Math.max(24, hour + 1);
  const rows = [];
  for (let h = 0; h < hours; h++) {
    const cells = [];
    for (let t = 0; t < 6; t++) {
      const state = h < hour || (h === hour && t < turn) ? 'done' : h === hour && t === turn ? 'now' : '';
      cells.push(`<button type="button" class="trk-cell ${state}" data-h="${h}" data-t="${t}" title="${h}:${String(t * 10).padStart(2, '0')}–${t === 5 ? `${h + 1}:00` : `${h}:${t * 10 + 10}`}"></button>`);
    }
    rows.push(`<div class="trk-row${h === hour ? ' is-now' : ''}"><span class="trk-hour">${h}</span>${cells.join('')}</div>`);
  }
  $('grid').innerHTML = rows.join('');
  $('grid').dataset.dayStart = String(dayStart);
  $('grid').querySelector('.trk-row.is-now')?.scrollIntoView({ block: 'nearest' });
}
$('grid').addEventListener('click', (ev) => {
  const c = ev.target.closest('.trk-cell');
  if (!c) return;
  const to = turnEnd(Number($('grid').dataset.dayStart), Number(c.dataset.h), Number(c.dataset.t));
  tavern.clock.set(to).catch((e) => say(String(e?.message || e)));
});

// ---- timers ----
const myTimers = () => {
  const v = S.timers?.[timerKey(S.party?.id)];
  return Array.isArray(v) ? v : [];
};

function timerRow(t, clock) {
  const left = Number(t.endsAt) - clock;
  const when = t.done ? "<strong class=\"trk-up\">Time's up</strong>" : `<span class="trk-left">${esc(durationText(left))}</span>`;
  return `<li class="trk-item${t.done ? ' is-done' : ''}">
    <span class="trk-label">${esc(t.label)}</span>${when}
    <span class="trk-btns"><button type="button" class="btn" data-extend="${esc(t.id)}" title="A turn more">+1 turn</button><button type="button" class="link trk-x" data-remove="${esc(t.id)}" title="Remove">×</button></span>
  </li>`;
}

function renderTimers() {
  const clock = S.reading?.clock ?? 0;
  const list = [...myTimers()].sort((a, b) => Number(!!b.done) - Number(!!a.done) || a.endsAt - b.endsAt);
  const short = list.filter((t) => t.done || t.endsAt - clock < DAY);
  const long = list.filter((t) => !t.done && t.endsAt - clock >= DAY);
  $('timers').innerHTML = short.map((t) => timerRow(t, clock)).join('') || '<li class="note">No timers.</li>';
  $('long').innerHTML = long.map((t) => timerRow(t, clock)).join('');
  $('long-head').hidden = !long.length;
  $('done-row').hidden = !list.some((t) => t.done);
  $('party-name').textContent = S.party ? S.party.name : 'no party active';
  // Tell the GM when one runs out while the tab is open (the rules log it to the session too).
  const done = new Set(list.filter((t) => t.done).map((t) => t.id));
  if (S.doneSeen) {
    const fresh = list.filter((t) => t.done && !S.doneSeen.has(t.id));
    if (fresh.length) tavern.ui.notify(`Time's up: ${fresh.map((t) => t.label).join(', ')}`);
  }
  S.doneSeen = done;
}

// ---- presets: a dialog to search and choose (there can be many) ----
const allPresets = () => S.presets ?? TIMER_PRESETS;
const presetLength = (p) => `${p.amount} ${TIMER_UNIT_LABELS[p.unit]?.toLowerCase() ?? p.unit}`;
function shownPresets() {
  const q = $('preset-q').value.trim().toLowerCase();
  return [...allPresets()]
    .filter((p) => !q || String(p.label).toLowerCase().includes(q))
    .sort((a, b) => String(a.label).localeCompare(String(b.label)));
}
function renderPresets() {
  if (!$('preset-dlg').open) return;
  const total = allPresets().length;
  $('presets').innerHTML = shownPresets().map((p) => `<li class="trk-item">
    <button type="button" class="link trk-label trk-pick" data-preset="${esc(p.id)}">${esc(p.label)}</button>
    <span class="trk-left">${esc(presetLength(p))}</span>
    <button type="button" class="link trk-x" data-unpreset="${esc(p.id)}" title="Remove this preset">×</button>
  </li>`).join('') || `<li class="note">${total ? 'No preset matches.' : 'No presets: fill in a timer and press Save as preset.'}</li>`;
}
function startPreset(id) {
  const p = allPresets().find((x) => x.id === id);
  if (!p) return;
  $('preset-dlg').close();
  run({ op: 'add', label: p.label, amount: p.amount, unit: p.unit });
}
$('t-presets').addEventListener('click', () => {
  $('preset-q').value = '';
  $('preset-dlg').showModal();
  renderPresets();
  $('preset-q').focus();
});
$('preset-close').addEventListener('click', () => $('preset-dlg').close());
$('preset-dlg').addEventListener('click', (ev) => { if (ev.target === $('preset-dlg')) $('preset-dlg').close(); }); // the backdrop
$('preset-q').addEventListener('input', renderPresets);
$('preset-q').addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  const first = shownPresets()[0];
  if (first) startPreset(first.id);
});

$('t-unit').innerHTML = Object.keys(TIMER_UNITS).map((u) => `<option value="${u}"${u === 'turn' ? ' selected' : ''}>${TIMER_UNIT_LABELS[u]}</option>`).join('');
const form = () => ({ label: $('t-label').value.trim(), amount: Number($('t-amount').value), unit: $('t-unit').value });
$('t-add').addEventListener('click', async () => {
  const r = await run({ op: 'add', ...form() });
  if (r && !r.error) $('t-label').value = '';
});
$('t-label').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('t-add').click(); } });
$('t-preset').addEventListener('click', async () => {
  const r = await run({ op: 'preset-save', ...form() });
  if (r && !r.error) say(`Saved "${form().label}" as a preset.`);
});
$('clear-done').addEventListener('click', () => run({ op: 'clear-done' }));
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-preset], [data-unpreset], [data-extend], [data-remove], [data-holder]');
  if (!b) return;
  if (b.dataset.preset) startPreset(b.dataset.preset);
  else if (b.dataset.unpreset) run({ op: 'preset-remove', id: b.dataset.unpreset });
  else if (b.dataset.extend) run({ op: 'extend', id: b.dataset.extend, amount: 1, unit: 'turn' });
  else if (b.dataset.remove) run({ op: 'remove', id: b.dataset.remove });
  else if (b.dataset.holder) tavern.sheet.open(b.dataset.holder).catch(() => undefined);
});

// ---- effects running out ----
async function loadEffects() {
  if (S.scope === 'party' && !S.party) { S.effects = []; renderEffects(); return; }
  try {
    S.effects = (await tavern.effects.running(S.scope === 'party' ? { partyId: S.party.id } : {})) ?? [];
  } catch (e) { S.effects = []; say(String(e?.message || e)); }
  renderEffects();
  watchHolders();
}
const loadEffectsSoon = () => { clearTimeout(effTimer); effTimer = setTimeout(loadEffects, 150); };

function renderEffects() {
  if (S.scope === 'party' && !S.party) { $('effects').innerHTML = '<li class="note">No party is active.</li>'; return; }
  $('effects').innerHTML = S.effects.map((e) => {
    const on = e.docId !== e.holderId ? `${e.docName} (${e.holderName})` : e.holderName;
    const left = remainingText(e);
    const fuel = nextUseText(e);
    return `<li class="trk-item${e.hidden ? ' is-hidden' : ''}">
      <span class="trk-label">${e.icon && !/[/.]/.test(e.icon) ? `${esc(e.icon)} ` : ''}${esc(e.name)}${e.hidden ? ' <span class="muted" title="Hidden from players">(hidden)</span>' : ''}</span>
      <button type="button" class="link" data-holder="${esc(e.holderId)}">${esc(on)}</button>
      <span class="trk-left">${esc([left, fuel].filter(Boolean).join(', '))}</span>
    </li>`;
  }).join('') || '<li class="note">Nothing is running out.</li>';
}

/** Follow the documents the effects are on (and the party's members), to read them again as they change. */
function watchHolders() {
  const ids = [...new Set([...S.effects.map((e) => e.holderId), ...(S.scope === 'party' ? S.party?.data?.members ?? [] : [])])].slice(0, 100);
  const key = ids.join(',');
  if (key === holdersKey) return;
  holdersKey = key;
  if (stopHolders) stopHolders();
  stopHolders = ids.length ? tavern.documents.subscribe(ids, () => loadEffectsSoon()) : null;
}
$('scope').addEventListener('change', () => { S.scope = $('scope').value; holdersKey = ''; loadEffects(); });

// ---- following the campaign ----
tavern.clock.subscribe((r) => { S.reading = r; renderGrid(); renderTimers(); loadEffectsSoon(); });
tavern.parties.subscribe((p) => {
  const changed = p?.id !== S.party?.id;
  S.party = p;
  if (changed) { S.doneSeen = null; holdersKey = ''; }
  renderTimers();
  loadEffectsSoon();
});
tavern.store.subscribe('timers', (v) => { S.timers = v && typeof v === 'object' ? v : {}; renderTimers(); });
tavern.store.subscribe('timerPresets', (v) => { S.presets = Array.isArray(v) ? v : null; renderPresets(); });
renderPresets();
