// The party sheet's Activities tab: a sub-tab for each activity switched on in Home Brew ▸
// Activities (shared/activities.js). Camping is the first; Wilderness (fishing, foraging, hunting)
// is drawn by wilderness.js. What's under way is in the store's `activities` area, by the party's
// id (one thing at a time, told apart by `kind`); every change is a rules action (`camp`, `wild`),
// which checks who may move whom. This page shows it, lets each player drag their characters onto tasks, and gives
// the GM the conditions and the buttons that move the camp on.
//
// The party and its actors come from party.js (`window.osrParty`, and the `osr-party` event).
import { homebrewOf } from '../shared/magic.js';
import {
  ACTIVITIES, CAMP_STAGES, STAGE_ORDER, SETUP_TASKS, CAMP_TASKS, SEASONS, DIFFICULTIES, BEDDING_KINDS, firewoodOf, beddingOf, sleepDifficulty, sleepCheck, bedRoom,
  restHealing, REST_DAYS_MAX, PURSUITS,
} from '../shared/activities.js';
import { wildernessView, wireWilderness } from './wilderness.js';

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const opts = (src, value) => Object.entries(src).map(([k, l]) => `<option value="${esc(k)}"${k === value ? ' selected' : ''}>${esc(l)}</option>`).join('');

// `offers`: wood counts typed but not yet confirmed (✓), by item, so a redraw keeps them.
// `rest`: Recovery's panel as the GM fills it in (days, wake-up time, who's on bedrest), kept across redraws.
// `bedrest`: the store's `recovery` area (GM only): those kept on bedrest, by party.
const S = { hb: homebrewOf(null), all: {}, viewer: null, sub: 'camping', mine: {}, minesFor: '', busy: false, offers: {}, rest: { days: 1, wake: '', bed: new Set() }, bedrest: {} };
const party = () => window.osrParty?.party ?? null;
/** What the party is doing now, whichever activity it is; `camp()`: only a camp. */
const activity = () => (party() ? S.all?.[party().id] ?? null : null);
const camp = () => { const a = activity(); return a && (a.kind ?? 'camping') === 'camping' ? a : null; };
const wild = () => { const a = activity(); return a?.kind === 'wilderness' ? a : null; };
const isGm = () => S.viewer?.role === 'gm';
const mine = (p) => isGm() || !!p?.owners?.includes(S.viewer?.id);
const nameOf = (c, id) => c.people.find((p) => p.id === id)?.name ?? '?';
const say = (t) => { const s = $('status'); if (s) s.textContent = t; };

async function run(op, args = {}, action = 'camp') {
  if (S.busy) return;
  S.busy = true;
  try {
    const r = await tavern.actions.run(action, { op, ...args, ...(party() ? { partyId: party().id } : {}) });
    if (r?.error) say(r.error); else say('');
    S.busy = false;
    return r;
  } catch (e) { say(String(e?.message ?? e)); }
  S.busy = false;
  return null;
}

/** The items each of the viewer's characters carries (for offering wood, cooking, and nothing else). */
async function loadMine(c) {
  const ids = c.people.filter((p) => p.kind !== 'helper' && mine(p)).map((p) => p.id);
  const key = `${ids.join(',')}|${c.stage}|${JSON.stringify(c.fire.offered)}|${c.fire.result ? 1 : 0}|${c.camp.cookResult ? 1 : 0}|${(c.camp.larder ?? []).length}`;
  if (key === S.minesFor) return;
  S.minesFor = key;
  const out = {};
  for (const id of ids) {
    try { out[id] = ((await tavern.documents.list({ parentId: id, depth: 'all', data: true })) ?? []).filter((d) => d.type?.startsWith('osr.') && 'quantity' in (d.data ?? {})); } catch { out[id] = []; }
  }
  S.mine = out;
  render();
}

// ---- pieces
const chip = (c, p, extra = '') => `<span class="act-chip${mine(p) ? ' is-mine' : ''}${p.kind === 'helper' ? ' is-helper' : ''}"${mine(p) && !extra.includes('locked') ? ` draggable="true" data-person="${esc(p.id)}"` : ''} title="${p.kind === 'helper' ? 'A helper, for this camp only' : p.kind === 'creature' ? 'A creature' : ''}">${esc(p.name)}${p.kind === 'helper' && isGm() && c.stage === 'setup' ? ` <a class="act-x" data-op="unhelper" data-person="${esc(p.id)}" title="Remove">×</a>` : ''}</span>`;
function zones(c, tasks, assigned, locked) {
  const free = c.people.filter((p) => !assigned[p.id] && (c.stage !== 'camp' || true));
  const zone = (key, label, list) => `<div class="act-zone${locked ? ' is-locked' : ''}" data-zone="${esc(key)}"><div class="act-zone-head">${esc(label)}</div><div class="act-zone-body">${list.map((p) => chip(c, p, locked ? 'locked' : '')).join('') || '<span class="muted">—</span>'}</div></div>`;
  return `<div class="act-zones">${zone('', 'Not doing anything', free)}${Object.entries(tasks).map(([k, l]) => zone(k, l, c.people.filter((p) => assigned[p.id] === k))).join('')}</div>`;
}

function startView() {
  const cg = S.hb.activities.camping;
  if (wild()) return `<p class="muted">The party is ${esc(wild().stage === 'suggested' ? 'waiting on a suggestion' : PURSUITS[wild().pursuit]?.toLowerCase() ?? 'busy')} (Wilderness). One thing at a time.</p>`;
  if (!isGm()) return '<p class="muted">The party isn\'t camping. The GM starts camp here.</p>';
  return `<div class="act-panel"><h2>Make camp</h2><p class="note">Set the conditions, then start: everyone in the party (members and their retainers) can then be given tasks.</p>
    <div class="row"><label>Season <select id="act-season">${opts(SEASONS, 'autumn')}</select></label>
      <label>Wood <select id="act-wood">${opts(Object.fromEntries(cg.woodConditions.map((w) => [w.key, `${w.label}${w.modifier ? ` (${signed(w.modifier)})` : ''}`])), cg.woodConditions[0]?.key)}</select></label>
      <label title="The chance of getting a fire going">Fire <select id="act-fire">${[6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n}-in-6</option>`).join('')}</select></label>
      <button type="button" class="primary" data-op="start">Make camp</button></div></div>`;
}

function stageBar(c) {
  const at = STAGE_ORDER.indexOf(c.stage);
  const steps = STAGE_ORDER.map((s, i) => `<span class="act-stage${i === at ? ' is-now' : i < at ? ' is-done' : ''}">${esc(CAMP_STAGES[s])}</span>`).join('<span class="act-sep">›</span>');
  const cg = S.hb.activities.camping;
  const wood = cg.woodConditions.find((w) => w.key === c.wood);
  const gm = isGm() ? `<div class="row act-gm">
      <label>Season <select data-cond="season">${opts(SEASONS, c.season)}</select></label>
      <label>Wood <select data-cond="wood">${opts(Object.fromEntries(cg.woodConditions.map((w) => [w.key, w.label])), c.wood)}</select></label>
      <label>Fire <select data-cond="fireChance">${[6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}"${n === c.fireChance ? ' selected' : ''}>${n}-in-6</option>`).join('')}</select></label>
      ${at > 1 && c.stage !== 'done' ? `<button type="button" data-op="stage" data-to="${STAGE_ORDER[at - 1]}">‹ Back</button>` : ''}
      ${c.stage !== 'setup' && at < 3 ? `<button type="button" data-op="stage" data-to="${STAGE_ORDER[at + 1]}">${esc(CAMP_STAGES[STAGE_ORDER[at + 1]])} ›</button>` : ''}
      ${c.stage === 'setup' ? '<button type="button" data-op="helper">+ Helper</button>' : ''}</div>`
    : `<p class="note">${esc(SEASONS[c.season])} · wood ${esc(wood?.label ?? '')} · fire ${c.fireChance}-in-6</p>`;
  // Cancelling: the GM's, at any stage. What's been done stays (items found and burnt, rolls, rest).
  const cancel = isGm() ? `<span class="act-cancel">${c.stage === 'done' ? '<button type="button" class="primary" data-op="end" data-done="1">Finish camp</button>' : '<button type="button" class="act-danger" data-op="end">✕ Cancel camp</button>'}</span>` : '';
  return `<div class="act-stages">${steps}${cancel}</div>${gm}`;
}

function setupView(c) {
  const cg = S.hb.activities.camping;
  if (!c.setup.resolved) {
    return `<p class="note">Drag your characters onto a task. Someone must prepare the campsite; fetching water and firewood can be skipped (a fire can use wood already carried). Each fetching firewood rolls ${esc(cg.woodDie)}${c.wood ? ' plus the conditions' : ''} for the hours of wood they find.</p>
      ${zones(c, SETUP_TASKS, c.setup.tasks, false)}
      ${isGm() ? '<p class="row"><button type="button" class="primary" data-op="resolve-setup">Resolve setup</button></p>' : ''}`;
  }
  return setupResults(c);
}
function setupResults(c) {
  const cg = S.hb.activities.camping;
  const rows = c.people.filter((p) => c.setup.results[p.id]).map((p) => {
    const r = c.setup.results[p.id];
    let what = SETUP_TASKS[r.task];
    if (r.task === 'firewood') {
      what = `${r.hours} hours of wood${r.got?.length ? `: ${r.got.map((g) => `${g.count} × ${esc(g.name)}`).join(', ')}` : r.loose ? ' (to the fire)' : ''}`;
      if (r.pending && mine(p)) {
        what += `<div class="act-choose" data-person="${esc(p.id)}">Choose pieces (up to ${r.hours} hours): ${cg.firewood.map((w, i) => (w.gather ? `<label>${esc(w.name)} (${w.hours}h) <input type="number" min="0" max="${Math.floor(r.hours / w.hours)}" value="0" data-wood="${i}" /></label>` : '')).join('')}<button type="button" data-op="take-wood">Take</button></div>`;
      } else if (r.pending) what += ' (choosing)';
    }
    return `<tr><td>${esc(p.name)}</td><td>${what}</td></tr>`;
  }).join('');
  return `<h2>Setup</h2><table class="act-results"><tbody>${rows || '<tr><td class="muted">No one did anything.</td></tr>'}</tbody></table>`;
}

function campView(c) {
  const cg = S.hb.activities.camping;
  const by = (task) => c.people.find((p) => c.camp.tasks[p.id] === task) ?? null;
  const fire = c.fire.result;
  const lit = !!fire?.ok && fire.hours > 0;
  const offeredHours = c.fire.offered.reduce((n, o) => n + o.hours * o.count, 0) + (c.fire.loose || 0);
  // Fire
  const myWood = Object.entries(S.mine).flatMap(([pid, items]) => items.map((i) => ({ pid, i, w: firewoodOf(cg, i) })).filter((x) => x.w));
  const offerRows = myWood.map(({ pid, i, w }) => {
    const o = c.fire.offered.find((x) => x.item === i.id);
    const have = Number(i.data.quantity) || 0;
    const now = o?.count ?? 0;
    const typed = S.offers[i.id] ?? now;
    const dirty = Number(typed) !== now;
    const state = dirty ? '<span class="act-pending">not offered yet</span>' : now ? `<span class="act-good">✓ ${now} offered</span>` : '<span></span>';
    return `<div class="act-offer-row${dirty ? ' is-dirty' : ''}" data-carrier="${esc(pid)}" data-item="${esc(i.id)}"><div class="act-offer-what">${esc(i.name)} <span class="muted">${w.hours}h each · ${esc(nameOf(c, pid))} has ${have}</span></div>
      <div class="act-offer-cell"><input type="number" min="0" max="${have}" value="${esc(typed)}" data-offer /><button type="button" class="act-tick${dirty ? ' primary' : ''}" data-op="offer" title="Offer this many">✓</button>${state}</div></div>`;
  }).join('');
  const builder = by('fire');
  const burnMax = Math.min(24, offeredHours);
  const firePanel = `<div class="act-panel"><h3>The fire</h3>
    ${fire ? `<p class="${fire.ok ? 'act-good' : 'act-bad'}">${fire.ok ? `Lit by ${esc(nameOf(c, fire.by))}: ${fire.hours} hours of fuel${fire.hours >= cg.fireHours ? ', through the night' : `, not enough for the night (${cg.fireHours})`}.` : `${esc(nameOf(c, fire.by))} couldn't get it going.`}</p>`
    : `<p class="note">The wood store: <b>${offeredHours} hours</b> offered${c.fire.loose ? ` (${c.fire.loose} found loose)` : ''}; a night's fire needs ${cg.fireHours}. Pieces burn whole.</p>
      ${c.fire.offered.length ? `<ul class="act-list">${c.fire.offered.map((o) => `<li>${o.count} × ${esc(o.name)} (${o.hours * o.count}h) from ${esc(nameOf(c, o.carrier))}</li>`).join('')}</ul>` : ''}
      ${offerRows ? `<div class="act-offer"><div class="act-sub">Offer your wood: set how many, then ✓</div>${offerRows}</div>` : ''}
      ${builder ? (mine(builder) ? (burnMax ? `<p class="row"><label>Burn up to <input type="number" id="act-burn" min="1" max="${burnMax}" value="${Math.min(cg.fireHours, burnMax)}" /> of ${burnMax} hours</label><button type="button" class="primary" data-op="build-fire">${esc(builder.name)} builds the fire (${c.fireChance}-in-6)</button></p>` : '<p class="note">No wood offered yet.</p>') : `<p class="note">${esc(builder.name)} is building it.</p>`) : '<p class="note">Drag someone onto Build the fire.</p>'}`}</div>`;
  // Cooking: anyone offers food to the larder (a search of their characters' things); the cook picks.
  const cook = by('cook');
  const food = c.camp.cook;
  const cr = c.camp.cookResult;
  const larder = c.camp.larder ?? [];
  const chosen = new Set((food?.items ?? []).map((x) => x.item));
  const checks = (list, id) => (list.length > 1 ? `<select id="${id}">${list.map((k) => `<option value="${esc(k.key)}">${esc(k.label)}</option>`).join('')}</select>` : '');
  const cookPicks = cook && mine(cook) && !food?.approved;
  const larderRows = larder.map((x) => `<li>${cookPicks ? `<label><input type="checkbox" data-larder="${esc(x.item)}"${chosen.has(x.item) ? ' checked' : ''} /> ` : chosen.has(x.item) ? '<span class="act-good">✓</span> ' : ''}${esc(x.name)} <span class="muted">from ${esc(nameOf(c, x.carrier))}</span>${cookPicks ? '</label>' : ''}${mine(c.people.find((p) => p.id === x.carrier)) ? ` <a class="act-x" data-op="larder-take" data-item="${esc(x.item)}" title="Take it back">×</a>` : ''}</li>`).join('');
  const canOffer = c.people.some((p) => p.kind !== 'helper' && mine(p));
  const cookPanel = `<div class="act-panel"><h3>Cooking</h3>
    ${cr ? `<p class="${cr.ok ? 'act-good' : 'act-bad'}">${cr.ok ? `A hearty supper: everyone ${signed(cg.cooking.bonus)} to rest.` : cr.ruined ? 'Ruined: the ingredients are wasted.' : 'Palatable, nothing more.'}</p>
        ${cr.ruined && isGm() && cg.cooking.hunger ? `<p class="note">Those with nothing else to eat go hungry: ${c.people.filter((p) => p.kind !== 'helper').map((p) => ((c.hungry ?? []).includes(p.id) ? `<span class="act-chip">${esc(p.name)} (hungry)</span>` : `<button type="button" data-op="hunger" data-person="${esc(p.id)}">${esc(p.name)}</button>`)).join(' ')}</p>` : ''}`
    : `<p class="note">${cook ? `${esc(cook.name)} cooks.` : 'Drag someone onto Cook.'} Everyone can offer food; the cook picks what goes in, one of each.</p>
      <div class="act-sub">The larder</div>${larder.length ? `<ul class="act-list act-larder">${larderRows}</ul>` : '<p class="note">Nothing offered yet.</p>'}
      <p class="row">${canOffer ? '<button type="button" data-op="find-food">⌕ Offer food…</button>' : ''}${cookPicks && larder.length ? '<button type="button" data-op="cook-pick">Use the ticked</button>' : ''}</p>
      ${food ? `<p class="note">In the pot: <b>${food.items.map((x) => esc(x.name)).join(', ')}</b>${food.approved ? ' (approved)' : ' (waiting for the GM)'}.</p>` : ''}
      ${isGm() && food && !food.approved ? '<p class="row"><button type="button" data-op="cook-approve" data-ok="1">Approve</button><button type="button" data-op="cook-approve">Not cookable</button></p>' : ''}
      ${food?.approved && cook && mine(cook) ? `<p class="row">${checks(cg.cooking.checks, 'act-cook-check')}<button type="button" class="primary" data-op="cook"${lit ? '' : ' disabled title="Cooking needs a fire"'}>${esc(cook.name)} cooks</button></p>` : ''}`}</div>`;
  // Camaraderie
  const ent = by('camaraderie');
  const er = c.camp.entertainResult;
  const canEnt = lit || cg.camaraderie.withoutFire;
  const entPanel = `<div class="act-panel"><h3>Camaraderie</h3>
    ${er ? `<p class="${er.ok ? 'act-good' : 'act-bad'}">${er.ok ? `Spirits lifted: everyone ${signed(cg.camaraderie.bonus)} to rest.` : er.ridiculed ? `Ridicule and discord: ${esc(nameOf(c, er.by))} ${signed(cg.camaraderie.failPenalty)} to rest.` : 'It falls flat.'}</p>`
    : !ent ? '<p class="note">Drag someone onto Camaraderie.</p>'
      : mine(ent) ? `<p class="row">${checks(cg.camaraderie.checks, 'act-ent-check')}<button type="button" class="primary" data-op="entertain"${canEnt ? '' : ' disabled title="Camaraderie needs a fire"'}>${esc(ent.name)} entertains${!lit && cg.camaraderie.withoutFire ? ` (no fire: ${signed(cg.camaraderie.withoutFirePenalty)})` : ''}</button></p>` : `<p class="note">${esc(ent.name)} entertains.</p>`}</div>`;
  const locked = (k) => (k === 'fire' && fire) || (k === 'cook' && cr) || (k === 'camaraderie' && er);
  const tasks = Object.fromEntries(Object.entries(CAMP_TASKS).map(([k, l]) => [k, `${l}${locked(k) ? ' ✓' : ''}`]));
  return `${setupResults(c)}<h2>Camp</h2><p class="note">One character each builds the fire, cooks and entertains. Cooking and camaraderie need a fire (any fuel); a night's fire needs ${cg.fireHours} hours.</p>
    ${zones(c, tasks, c.camp.tasks, false)}<div class="act-grid">${firePanel}${cookPanel}${entPanel}</div>${bonusLine(c)}`;
}
/** What counts toward each character's rest: where each bonus or penalty came from. */
function restMods(c) {
  const cg = S.hb.activities.camping;
  const out = [];
  if (c.camp.cookResult?.ok) out.push({ label: 'Hearty supper', who: 'Everyone', n: cg.cooking.bonus });
  if (c.camp.entertainResult?.ok) out.push({ label: 'Spirits lifted', who: 'Everyone', n: cg.camaraderie.bonus });
  for (const [id, n] of Object.entries(c.bonus.own)) if (n) out.push({ label: 'Ridiculed', who: nameOf(c, id), n });
  return out;
}
const bonusLine = (c) => {
  const mods = restMods(c);
  if (!mods.length) return '';
  return `<div class="act-mods"><span class="act-sub">To rest</span>${mods.map((m) => `<span class="act-mod ${m.n > 0 ? 'is-up' : 'is-down'}" title="${esc(m.label)}">${esc(m.who)} <b>${signed(m.n)}</b> <small>${esc(m.label)}</small></span>`).join('')}</div>`;
};
/** The camp's fire, as a badge: through the night, too short, or none. */
function fireBadge(c) {
  const cg = S.hb.activities.camping;
  const f = c.fire.result;
  if (f?.ok && f.hours >= cg.fireHours) return `<div class="act-fire is-lit">🔥 <b>Fire lit</b>: ${f.hours} hours, through the night</div>`;
  if (f?.ok) return `<div class="act-fire is-short">🔥 <b>Fire lit</b>, but only ${f.hours} of ${cg.fireHours} hours: no fire through the night</div>`;
  return `<div class="act-fire is-out">✕ <b>No fire</b>${f ? ': it never caught' : ''}</div>`;
}

function watchView(c) {
  const order = c.watch.order.map((id) => c.people.find((p) => p.id === id)).filter(Boolean);
  const off = c.people.filter((p) => !c.watch.order.includes(p.id));
  const enc = c.watch.encounter;
  const rows = order.map((p, i) => `<li class="act-watch" draggable="${c.people.some(mine)}" data-watch="${esc(p.id)}"><span class="act-n">${i + 1}</span>${esc(p.name)}${enc && !enc.none && enc.watch === i ? ' <span class="act-bad">⚠ encounter</span>' : ''}<a class="act-x" data-op="unwatch" data-person="${esc(p.id)}" title="Take off the watch">×</a></li>`).join('');
  return `<h2>Watches</h2><p class="note">Drag to set the order of watches; one character stays awake at a time. (Dolmenwood: 4 two-hour watches; sleeping under 6 hours is no good night's rest.)</p>
    <ol class="act-watches" data-watchlist>${rows || '<li class="muted">No watches set.</li>'}</ol>
    ${off.length ? `<p class="row">${off.map((p) => `<button type="button" data-op="watch-add" data-person="${esc(p.id)}">+ ${esc(p.name)}</button>`).join('')}</p>` : ''}
    <div class="act-panel"><h3>Wandering monsters</h3>
      ${enc ? `<p>${enc.none ? 'No encounter tonight.' : `Something comes during ${esc(nameOf(c, enc.person))}'s watch (watch ${enc.watch + 1}).`}</p>` : '<p class="note">The GM checks for a wandering monster (Dolmenwood: the chance by the terrain). The encounter itself is the GM\'s for now.</p>'}
      ${isGm() ? `<p class="row"><button type="button" data-op="encounter" data-mode="random">An encounter: pick the watch</button><button type="button" data-op="encounter" data-mode="none">No encounter</button>${enc ? '<button type="button" data-op="encounter" data-mode="clear">Clear</button>' : ''}</p>` : ''}
      <p class="note muted">Falling asleep on watch: coming later.</p></div>`;
}

function sleepView(c) {
  const cg = S.hb.activities.camping;
  const fire = !!c.fire.result?.ok && c.fire.result.hours >= cg.fireHours;
  const bedding = c.sleep.bedding ?? [];
  const used = (id, kind) => Object.values(c.sleep.places).filter((pl) => pl[kind] === id).length;
  const pick = (p, kind) => {
    const list = bedding.filter((b) => b.kind === kind);
    const cur = c.sleep.places[p.id]?.[kind] ?? '';
    if (!mine(p) || c.sleep.results) return esc(list.find((b) => b.item === cur)?.name ?? '—');
    // Full, or the last place is its carrier's (until they lend it out): shown, but not choosable.
    const opt = (b) => {
      const room = bedRoom(c, b, p.id);
      const mine = b.item === cur;
      const why = room.ok || mine ? '' : room.reserved ? `, kept for ${nameOf(c, b.carrier)}` : ', full';
      return `<option value="${esc(b.item)}"${mine ? ' selected' : ''}${room.ok || mine ? '' : ' disabled'}>${esc(b.name)} (${b.carrier === p.id ? 'theirs' : esc(nameOf(c, b.carrier))}, ${used(b.item, kind)}/${b.capacity}${why})</option>`;
    };
    return `<select data-bed="${kind}" data-person="${esc(p.id)}"><option value="">None</option>${list.map(opt).join('')}</select>`;
  };
  // The viewer's own bedding: a place in each is theirs unless they lend it out.
  const lendable = bedding.filter((b) => mine(c.people.find((x) => x.id === b.carrier)));
  const lendBox = lendable.length && !c.sleep.results ? `<div class="act-panel"><h3>Your bedding</h3><p class="note">A place in your own bedroll or tent is kept for its carrier. Lend it out to let someone else have that place.</p>
    ${lendable.map((b) => `<label class="act-lend"><input type="checkbox" data-lend="${esc(b.item)}"${c.sleep.lent?.[b.item] ? ' checked' : ''} /> Lend out <b>${esc(b.name)}</b> <span class="muted">(${esc(nameOf(c, b.carrier))}'s ${esc(BEDDING_KINDS[b.kind].toLowerCase())}, holds ${b.capacity})</span></label>`).join('')}</div>` : '';
  const rows = c.people.filter((p) => p.kind !== 'helper').map((p) => {
    const pl = c.sleep.places[p.id] ?? {};
    const d = sleepDifficulty(cg, { fire, bedroll: !!pl.bedroll, tent: !!pl.tent, season: c.season });
    const how = sleepCheck(cg, d, c.bonus.all + (c.bonus.own[p.id] ?? 0));
    const check = how.mode === 'pass' ? '<span class="act-good">No check</span>' : how.mode === 'fail' ? '<span class="act-bad">No rest</span>' : `CON <b class="${how.modifier > 0 ? 'act-good' : how.modifier < 0 ? 'act-bad' : ''}">${signed(how.modifier)}</b>`;
    const res = c.sleep.results?.[p.id];
    return `<tr><td>${esc(p.name)}</td><td>${pick(p, 'bedroll')}</td><td>${pick(p, 'tent')}</td><td><span class="act-diff is-${d}">${esc(DIFFICULTIES[d])}</span></td><td>${check}</td>${res ? `<td class="${res.ok ? 'act-good' : 'act-bad'}">${res.ok ? `Rested${res.healed ? ` (+${res.healed} HP)` : ''}` : 'A bad night'}</td>` : '<td></td>'}</tr>`;
  }).join('');
  return `<h2>Sleep</h2><div class="act-night">${fireBadge(c)}<div class="act-season">${esc(SEASONS[c.season])}</div></div>${bonusLine(c)}
    <p class="note">Choose each character's bedroll and tent from what the party carries. The night's difficulty comes from the fire, the bedding and the season; Moderate and Difficult nights are a Constitution check with the modifier shown.</p>
    <table class="act-sleep"><thead><tr><th>Character</th><th>${esc(BEDDING_KINDS.bedroll)}</th><th>${esc(BEDDING_KINDS.tent)}</th><th>Night</th><th>Check</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    ${lendBox}
    ${!bedding.length ? '<p class="note">No bedrolls or tents found on the party (Home Brew ▸ Activities ▸ Sleep lists what counts).</p>' : ''}
    ${isGm() && !c.sleep.results ? '<p class="row"><button type="button" data-op="stage" data-to="sleep">Look for bedding again</button><button type="button" class="primary" data-op="sleep">Sleep</button></p>' : ''}`;
}

/**
 * Offer food to the larder: a search of what the viewer's characters carry. Tick one or more,
 * then Offer. Drawn over the page; closes on Offer, Cancel or a click outside.
 */
function findFood(c) {
  const cg = S.hb.activities.camping;
  const have = Object.entries(S.mine).flatMap(([pid, items]) => items.filter((i) => !firewoodOf(cg, i) && !beddingOf(cg, i)).map((i) => ({ pid, i })));
  const inLarder = new Set((c.camp.larder ?? []).map((x) => x.item));
  const box = document.createElement('div');
  box.className = 'act-modal';
  box.innerHTML = `<div class="act-modal-box" role="dialog" aria-label="Offer food"><header><b>Offer food to the cook</b><a class="act-x" data-close title="Close">×</a></header>
    <input type="search" class="act-search" placeholder="Search your characters' things" autocomplete="off" />
    <ul class="act-pick">${have.map(({ pid, i }) => `<li data-name="${esc(i.name.toLowerCase())}"><label><input type="checkbox" value="${esc(pid)}|${esc(i.id)}"${inLarder.has(i.id) ? ' checked disabled' : ''} /> ${esc(i.name)} <span class="muted">${esc(nameOf(c, pid))}${Number(i.data?.quantity) > 1 ? ` · ${Number(i.data.quantity)}` : ''}${inLarder.has(i.id) ? ' · in the larder' : ''}</span></label></li>`).join('') || '<li class="muted">Your characters carry nothing.</li>'}</ul>
    <footer><span class="muted" data-count></span><button type="button" data-close>Cancel</button><button type="button" class="primary" data-give>Offer</button></footer></div>`;
  document.body.append(box);
  const input = box.querySelector('.act-search');
  const count = () => { box.querySelector('[data-count]').textContent = `${box.querySelectorAll('.act-pick input:checked:not(:disabled)').length} ticked`; };
  input.addEventListener('input', () => { const q = input.value.trim().toLowerCase(); for (const li of box.querySelectorAll('.act-pick li[data-name]')) li.hidden = !!q && !li.dataset.name.includes(q); });
  box.addEventListener('change', count);
  box.addEventListener('click', async (e) => {
    if (e.target === box || e.target.closest('[data-close]')) { box.remove(); return; }
    if (!e.target.closest('[data-give]')) return;
    const items = [...box.querySelectorAll('.act-pick input:checked:not(:disabled)')].map((el) => { const [carrier, item] = el.value.split('|'); return { carrier, item }; });
    if (!items.length) { box.remove(); return; }
    box.remove();
    await run('larder-offer', { items });
  });
  count();
  input.focus();
}

function campingView() {
  const c = camp();
  if (!c) return startView();
  loadMine(c);
  const body = { setup: setupView, camp: campView, watch: watchView, sleep: sleepView, done: sleepView }[c.stage](c);
  return `${stageBar(c)}${body}`;
}

function render() {
  const root = $('activities');
  if (!root || !party()) return;
  const on = ACTIVITIES.filter((a) => S.hb.activities[a.key]?.enabled && (!a.gm || isGm()));
  if (!on.length) { root.innerHTML = '<p class="muted">No activities are switched on (Home Brew ▸ Activities).</p>'; return; }
  // Something new under way: its tab comes to the front, once (the GM starts fishing, everyone sees it).
  const now = activity();
  const mark = now ? `${now.kind ?? 'camping'}:${now.started ?? ''}` : '';
  if (mark && mark !== S.seen && on.some((a) => a.key === (now.kind ?? 'camping'))) S.sub = now.kind ?? 'camping';
  S.seen = mark;
  if (!on.some((a) => a.key === S.sub)) S.sub = on[0].key;
  const views = { camping: campingView, wilderness: () => wildernessView(wildContext()), recovery: recoveryView };
  root.innerHTML = `<nav class="act-tabs">${on.map((a) => `<button type="button" data-sub="${a.key}" aria-selected="${a.key === S.sub}">${esc(a.label)}</button>`).join('')}</nav>${views[S.sub]()}`;
}

// ---- wilderness (wilderness.js; the rules' `wild` action)
function wildContext() {
  return {
    wild: S.hb.activities.wilderness, state: wild(), busy: camp() ? 'camping' : '', isGm: isGm(), mine, userId: S.viewer?.id ?? '',
    run: (op, args) => run(op, args, 'wild'), redraw: render,
  };
}
wireWilderness(wildContext);

// ---- recovery (the GM's; the rules' `recover` action)
async function runRecover(op, args = {}) {
  if (S.busy) return null;
  S.busy = true;
  try {
    const r = await tavern.actions.run('recover', { op, ...args, ...(party() ? { partyId: party().id } : {}) });
    say(r?.error ?? '');
    return r;
  } catch (e) { say(String(e?.message ?? e)); return null; } finally { S.busy = false; }
}
/** The party's members and retainers, as party.js has them. */
function restPeople() {
  const p = party();
  const docs = window.osrParty?.docs ?? new Map();
  const ids = [...new Set([...(p?.data?.members ?? []), ...(p?.data?.companions ?? []).filter((c) => c.role === 'retainer').map((c) => c.actorId)])];
  return ids.map((id) => docs.get(id)).filter((d) => d && ['osr.character', 'osr.creature'].includes(d.type));
}
const healText = (h, unit, days) => (h.rolls.length ? `+${h.formula} a ${unit} × ${days}` : `+${h.fixed}`);

function recoveryView() {
  const rc = S.hb.activities.recovery;
  if (!S.rest.wake) S.rest.wake = rc.wakeAt;
  const days = S.rest.days;
  const kept = S.bedrest[party()?.id] ?? {};
  const people = restPeople();
  const rows = people.map((d) => {
    const hp = d.data?.hp ?? { value: 0, max: 0 };
    const down = (Number(hp.value) || 0) <= 0;
    const k = kept[d.id];
    const bed = S.rest.bed.has(d.id);
    const h = restHealing(rc, { bedrest: bed, days });
    const what = k
      ? `<td colspan="2" class="rec-kept">On bedrest since ${esc(k.sinceText || 'today')}: ${k.days} day${k.days === 1 ? '' : 's'}, +${k.healed} HP</td><td><button type="button" data-rop="getup" data-person="${esc(d.id)}">Get up</button></td>`
      : `<td><label><input type="checkbox" data-rbed="${esc(d.id)}"${bed ? ' checked' : ''} /> Bedrest</label></td><td class="muted">${esc(healText(h, bed ? 'day' : 'night', days))}</td>
        <td><button type="button" data-rop="keep" data-person="${esc(d.id)}" title="On bedrest from now, without moving the clock: they heal a full rest each day the clock passes, until they get up">Keep on bedrest</button></td>`;
    return `<tr><td>${esc(d.name)}${d.type === 'osr.creature' ? ' <span class="muted">(creature)</span>' : ''}</td><td class="num"><span class="rec-hp${down ? ' is-down' : ''}"${down ? ' title="At 0 HP or less"' : ''}>${esc(hp.value)} / ${esc(hp.max)}</span></td>${what}</tr>`;
  }).join('');
  return `<div class="act-panel"><h2>Recovery</h2>
    <p class="note">Rest the party somewhere safe. Each night heals ${esc(rc.nightHeal)}; a full day of <b>Bedrest</b> heals ${esc(rc.restHeal)} in its place (Home Brew ▸ Activities ▸ Recovery). The clock moves on to the wake-up time on the last morning.</p>
    <table class="act-results rec-table"><thead><tr><th>Who</th><th>HP</th><th></th><th>Heals</th><th></th></tr></thead><tbody>${rows || '<tr><td class="muted">The party has no members.</td></tr>'}</tbody></table>
    <div class="row"><label>Rest for <input type="number" id="rec-days" min="1" max="${REST_DAYS_MAX}" step="1" value="${days}" /> day${days === 1 ? '' : 's'}</label>
      <label>Wake at <input type="time" id="rec-wake" value="${esc(S.rest.wake)}" /></label>
      <button type="button" class="primary" data-rop="rest"${people.length ? '' : ' disabled'}>Rest</button></div>
    ${Object.keys(kept).length ? '<p class="note">Those kept on bedrest are left out of the party\'s rest: the clock it moves heals them.</p>' : ''}</div>`;
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-rop]');
  if (!t || !t.closest('#activities') || t.disabled) return;
  const op = t.dataset.rop;
  if (op === 'rest') {
    const n = S.rest.days;
    const text = `Rest ${party()?.name ?? 'the party'} for ${n} day${n === 1 ? '' : 's'}, waking at ${S.rest.wake}? The clock moves on, and everyone heals.`;
    return Promise.resolve(tavern.ui.confirm(text, { ok: 'Rest' }))
      .then((ok) => ok && runRecover('rest', { days: n, wake: S.rest.wake, bedrest: [...S.rest.bed] }))
      .then((r) => { if (r && !r.error) { S.rest.bed.clear(); render(); } })
      .catch((err) => say(String(err?.message ?? err)));
  }
  return runRecover(op, { person: t.dataset.person });
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.closest?.('#activities')) return;
  if (el.dataset.rbed) { if (el.checked) S.rest.bed.add(el.dataset.rbed); else S.rest.bed.delete(el.dataset.rbed); render(); return; }
  if (el.id === 'rec-days') { S.rest.days = Math.min(REST_DAYS_MAX, Math.max(1, Math.trunc(Number(el.value)) || 1)); render(); return; }
  if (el.id === 'rec-wake' && el.value) S.rest.wake = el.value;
});

// ---- events
document.addEventListener('click', (e) => {
  const sub = e.target.closest('[data-sub]');
  if (sub) { S.sub = sub.dataset.sub; render(); return; }
  const t = e.target.closest('[data-op]');
  if (!t || !t.closest('#activities') || t.disabled) return;
  const c = camp();
  const op = t.dataset.op;
  if (op === 'start') return run('start', { season: $('act-season').value, wood: $('act-wood').value, fireChance: Number($('act-fire').value) });
  if (op === 'end') {
    const text = t.dataset.done ? 'Finish camp? The party can make camp again after.'
      : 'Cancel camp? It stops here, for everyone. What has already happened stays: wood found or burnt, food eaten, rolls made.';
    return Promise.resolve(tavern.ui.confirm(text, { ok: t.dataset.done ? 'Finish camp' : 'Cancel camp' }))
      .then((ok) => ok && run('end')).catch((e) => say(String(e?.message ?? e)));
  }
  if (op === 'helper') return tavern.ui.prompt('A helper for this camp (not a retainer): their name').then((name) => name && run('helper', { name }));
  if (op === 'stage') return run('stage', { to: t.dataset.to });
  if (op === 'take-wood') {
    const box = t.closest('[data-person]');
    return run('take-wood', { person: box.dataset.person, picks: [...box.querySelectorAll('[data-wood]')].map((i) => ({ index: Number(i.dataset.wood), count: Number(i.value) || 0 })) });
  }
  if (op === 'build-fire') return run('build-fire', { hours: Number($('act-burn')?.value) || undefined });
  if (op === 'offer') {
    const tr = t.closest('[data-item]');
    const count = Number(tr.querySelector('[data-offer]').value) || 0;
    return run('offer', { carrier: tr.dataset.carrier, item: tr.dataset.item, count }).then((r) => { if (r && !r.error) { delete S.offers[tr.dataset.item]; render(); } });
  }
  if (op === 'find-food') return findFood(c);
  if (op === 'larder-take') return run('larder-take', { item: t.dataset.item });
  if (op === 'cook-pick') return run('cook-pick', { items: [...document.querySelectorAll('#activities [data-larder]:checked')].map((el) => el.dataset.larder) });
  if (op === 'cook-approve') return run('cook-approve', { ok: !!t.dataset.ok });
  if (op === 'cook') return run('cook', { check: $('act-cook-check')?.value });
  if (op === 'entertain') return run('entertain', { check: $('act-ent-check')?.value });
  if (op === 'watch-add') return run('watches', { order: [...c.watch.order, t.dataset.person] });
  if (op === 'unwatch') return run('watches', { order: c.watch.order.filter((x) => x !== t.dataset.person) });
  if (op === 'encounter') return run('encounter', { mode: t.dataset.mode });
  return run(op, { person: t.dataset.person });
});
// A wood count typed: kept until ✓ sends it, and the row marked as not offered yet.
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset?.offer === undefined || !el.closest('#activities')) return;
  const tr = el.closest('[data-item]');
  S.offers[tr.dataset.item] = el.value;
  tr.classList.add('is-dirty');
  tr.querySelector('.act-tick')?.classList.add('primary');
  const st = tr.querySelector('.act-offer-cell > span');
  if (st) { st.className = 'act-pending'; st.textContent = 'not offered yet'; }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset?.offer !== undefined) e.target.closest('[data-item]')?.querySelector('.act-tick')?.click();
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.closest('#activities')) return;
  if (el.dataset.cond) return run('conditions', { [el.dataset.cond]: el.dataset.cond === 'fireChance' ? Number(el.value) : el.value });
  if (el.dataset.lend) return run('lend', { item: el.dataset.lend, lent: el.checked }).then((r) => { if (!r || r.error) render(); });
  if (el.dataset.bed) return run('bed', { person: el.dataset.person, [el.dataset.bed]: el.value || null });
});
// Dragging: a character onto a task, or a watch up or down the order.
let drag = null;
document.addEventListener('dragstart', (e) => {
  const p = e.target.closest?.('#activities [data-person][draggable="true"]');
  const w = e.target.closest?.('#activities [data-watch][draggable="true"]');
  if (!p && !w) return;
  drag = p ? { person: p.dataset.person } : { watch: w.dataset.watch };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', drag.person ?? drag.watch);
});
document.addEventListener('dragover', (e) => {
  if (!drag) return;
  const z = drag.person ? e.target.closest?.('[data-zone]') : e.target.closest?.('[data-watch]');
  if (!z) return;
  e.preventDefault();
  for (const x of document.querySelectorAll('#activities .is-over')) if (x !== z) x.classList.remove('is-over');
  z.classList.add('is-over');
});
document.addEventListener('drop', (e) => {
  if (!drag) return;
  const d = drag; drag = null;
  for (const x of document.querySelectorAll('#activities .is-over')) x.classList.remove('is-over');
  if (d.person) {
    const z = e.target.closest?.('[data-zone]');
    if (!z) return;
    e.preventDefault();
    run('task', { person: d.person, task: z.dataset.zone || null });
  } else {
    const onto = e.target.closest?.('[data-watch]');
    if (!onto || onto.dataset.watch === d.watch) return;
    e.preventDefault();
    const order = camp().watch.order.filter((x) => x !== d.watch);
    order.splice(order.indexOf(onto.dataset.watch) + (e.offsetY > onto.offsetHeight / 2 ? 1 : 0), 0, d.watch);
    run('watches', { order });
  }
});
document.addEventListener('dragend', () => { drag = null; });

window.addEventListener('osr-party', render);
tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); render(); });
tavern.store.subscribe('activities', (v) => { S.all = v && typeof v === 'object' ? v : {}; render(); });
tavern.viewer?.get?.().then((v) => {
  S.viewer = v;
  if (v?.role === 'gm') tavern.store.subscribe('recovery', (r) => { S.bedrest = r && typeof r === 'object' ? r : {}; render(); });
  render();
}).catch(() => undefined);
render();
