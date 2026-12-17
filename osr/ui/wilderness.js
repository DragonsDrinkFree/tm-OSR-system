// The Activities tab's Wilderness: fishing, foraging and hunting (shared/activities.js; the rules'
// `wild` action). The GM picks one of the three, or a player suggests one and the GM takes it up.
// The party makes one check, rolled by whoever has the best chance; a success is rolled on the
// table Home Brew links (or typed by the GM), and gives fresh rations: a roll, or for a creature an
// encounter to drag onto a map and rations for each Hit Point killed.
//
// activities.js owns the tab, the store and the party; it hands this what it needs (`x`):
// `wild` (the settings), `state` (the pursuit under way, or null), `busy` (another activity's name,
// when the party is at that), `isGm`, `mine(person)`, `userId`, `run(op, args)` and `redraw()`.
import { PURSUITS, PURSUIT_VERBS, PURSUIT_FINDS, WILD_STAGES, QUARRY_SIZES, bestChance, chanceText, quarryRations } from '../shared/activities.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// What the GM has set on the start panel, and typed since, kept across redraws.
const L = { pursuit: '', day: false, table: 0, hp: '', size: '', formula: null, takes: {} };

const nameOf = (s, id) => s.people?.find((p) => p.id === id)?.name ?? 'Someone';
const on = (wild) => Object.keys(PURSUITS).filter((k) => wild.pursuits[k].enabled);
const tableOptions = (P, value) => P.tables.map((t, i) => `<option value="${i}"${i === value ? ' selected' : ''}>${esc(t.label)}</option>`).join('');
const whereLabel = (pursuit) => (pursuit === 'hunting' ? 'Terrain' : 'Table');

/** The GM's panel to start a pursuit (also how a suggestion is taken up). */
function startPanel(x, suggested = null) {
  const { wild } = x;
  const keys = on(wild);
  if (!keys.length) return '<p class="muted">Fishing, foraging and hunting are all switched off (Home Brew ▸ Activities ▸ Wilderness).</p>';
  if (suggested && keys.includes(suggested.pursuit) && L.for !== suggested.started) { L.pursuit = suggested.pursuit; L.for = suggested.started; }
  if (!keys.includes(L.pursuit)) L.pursuit = keys[0];
  const P = wild.pursuits[L.pursuit];
  if (L.table >= P.tables.length) L.table = 0;
  const notes = [
    P.tables.length ? '' : `No table is linked for ${PURSUITS[L.pursuit].toLowerCase()}: you'll type what's found.`,
    P.ration ? '' : 'No Fresh ration item is linked: the rations will be a number to hand out yourself.',
  ].filter(Boolean);
  return `<div class="act-panel"><h2>${suggested ? `${esc(suggested.by?.name)} suggests the party ${esc(PURSUIT_VERBS[suggested.pursuit] ?? '')}` : 'Find food in the wild'}</h2>
    <p class="note">Pick one. The party makes a single check, rolled by whoever has the best chance; a success finds fresh rations.</p>
    <div class="row act-pursuits">${keys.map((k) => `<label class="act-pick-one"><input type="radio" name="wild-pursuit" data-wlocal="pursuit" value="${k}"${k === L.pursuit ? ' checked' : ''} /> ${esc(PURSUITS[k])}</label>`).join('')}</div>
    <div class="row"><label title="The party does nothing else all day, and doesn't travel"><input type="checkbox" data-wlocal="day"${L.day ? ' checked' : ''} /> A whole day, without travelling (${esc(signed(wild.dayBonus))})</label>
      ${P.tables.length > 1 ? `<label>${whereLabel(L.pursuit)} <select data-wlocal="table">${tableOptions(P, L.table)}</select></label>` : ''}
      <button type="button" class="primary" data-wop="start">${esc(PURSUITS[L.pursuit])}</button>
      ${suggested ? '<button type="button" data-wop="end">Not now</button>' : ''}</div>
    ${notes.map((n) => `<p class="note muted">${esc(n)} (Home Brew ▸ Activities ▸ Wilderness)</p>`).join('')}</div>`;
}

function idle(x) {
  const { wild } = x;
  if (x.busy) return `<p class="muted">The party is ${esc(x.busy)}. One thing at a time.</p>`;
  if (x.isGm) return startPanel(x);
  const keys = on(wild);
  if (!wild.suggest || !keys.length) return '<p class="muted">The party isn\'t fishing, foraging or hunting. The GM starts it here.</p>';
  return `<div class="act-panel"><h2>Find food in the wild</h2><p class="note">Suggest one to the GM, who starts it.</p>
    <div class="row">${keys.map((k) => `<button type="button" data-wop="suggest" data-pursuit="${k}">Suggest ${esc(PURSUITS[k].toLowerCase())}</button>`).join('')}</div></div>`;
}

function suggestedView(x) {
  const s = x.state;
  if (x.isGm) return startPanel(x, s);
  return `<div class="act-panel"><h2>${esc(PURSUITS[s.pursuit] ?? 'Wilderness')}</h2><p>${esc(s.by?.name)} suggests the party ${esc(PURSUIT_VERBS[s.pursuit] ?? '')}. Waiting for the GM.</p>
    ${s.by?.id === x.userId ? '<p class="row"><button type="button" data-wop="end">Withdraw</button></p>' : ''}</div>`;
}

function stageBar(x) {
  const s = x.state;
  const labels = { check: 'The check', find: PURSUIT_FINDS[s.pursuit], share: 'Rations' };
  const at = WILD_STAGES.indexOf(s.stage);
  const steps = WILD_STAGES.map((k, i) => `<span class="act-stage${i === at ? ' is-now' : at < 0 || i < at ? (s.stage === 'done' && i > 0 ? '' : ' is-done') : ''}">${esc(labels[k])}</span>`).join('<span class="act-sep">›</span>');
  const over = s.stage === 'done' || (s.stage === 'share' && !s.rations?.left);
  const end = x.isGm ? `<span class="act-cancel"><button type="button" class="${over ? 'primary' : 'act-danger'}" data-wop="end"${over ? '' : ' data-ask="1"'}>${over ? 'Finish' : '✕ Call it off'}</button></span>` : '';
  const P = x.wild.pursuits[s.pursuit];
  const where = P.tables.length > 1 ? P.tables[s.table]?.label : '';
  return `<div class="act-stages"><b class="act-pursuit">${esc(PURSUITS[s.pursuit])}</b>${steps}${end}</div>
    <p class="note">${[where, s.day ? `a whole day (${signed(x.wild.dayBonus)})` : 'while travelling'].filter(Boolean).map(esc).join(' · ')}</p>`;
}

function checkView(x) {
  const s = x.state;
  const { wild } = x;
  const P = wild.pursuits[s.pursuit];
  const best = bestChance(s.people);
  const rows = s.people.map((p) => {
    const top = best.includes(p.id);
    const c = p.check;
    const can = c && (x.isGm || (top && x.mine(p)));
    const roll = can ? `<button type="button"${top ? ' class="primary"' : ' title="Not the best chance: the GM\'s call"'} data-wop="check" data-person="${esc(p.id)}">${top ? 'Roll' : 'Roll instead'}</button>` : '';
    return `<tr class="${top ? 'is-best' : ''}"><td>${esc(p.name)}${p.kind === 'creature' ? ' <span class="muted">(creature)</span>' : ''}${top ? ' <span class="act-best" title="The best chance in the party">★</span>' : ''}</td>
      <td>${c ? `${esc(c.label)} <b>${esc(c.show)}</b>` : `<span class="muted">${esc(p.why ?? 'No check')}</span>`}</td><td class="num">${c ? esc(chanceText(c.chance)) : ''}</td><td>${roll}</td></tr>`;
  }).join('');
  const gear = s.gear && !s.gear.length ? `<p class="note warn">No one carries ${esc(P.gear.map((g) => g.name).join(' or '))}.</p>`
    : s.gear ? `<p class="note">${esc(P.gear.map((g) => g.name).join(', '))}: ${esc(s.gear.map((id) => nameOf(s, id)).join(', '))}.</p>` : '';
  const gm = x.isGm ? `<div class="row act-gm"><label><input type="checkbox" data-wcond="day"${s.day ? ' checked' : ''} /> A whole day, without travelling (${esc(signed(wild.dayBonus))})</label>
      ${P.tables.length > 1 ? `<label>${whereLabel(s.pursuit)} <select data-wcond="table">${tableOptions(P, s.table)}</select></label>` : ''}</div>` : '';
  return `${gm}${gear}
    <p class="note">One roll for the party, by whoever has the best chance (★). Switched something on or off that changes it? <a class="act-link" data-wop="refresh">Work the chances out again</a>.</p>
    <table class="act-results act-wild"><thead><tr><th>Who</th><th>Check</th><th>Chance</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

const checkLine = (s) => (s.check ? `<p class="${s.check.ok ? 'act-good' : 'act-bad'}">${esc(nameOf(s, s.check.by))} made the check: ${esc(s.check.text)}.</p>` : '');

function findView(x) {
  const s = x.state;
  const { wild } = x;
  const P = wild.pursuits[s.pursuit];
  const title = PURSUIT_FINDS[s.pursuit];
  if (!s.find) {
    const t = P.tables[s.table] ?? P.tables[0];
    return `${checkLine(s)}<div class="act-panel"><h3>${esc(title)}</h3>
      ${x.isGm ? `<p class="row">${t ? `<button type="button" class="primary" data-wop="find">Roll ${esc(t.label)}</button>` : ''}<button type="button" data-wop="find-text">Type what was found…</button></p>
        ${t ? '' : '<p class="note muted">No table is linked for this (Home Brew ▸ Activities ▸ Wilderness).</p>'}
        <p class="note">Something the place itself offers (a hex's own plants or game) can be typed in place of the roll.</p>` : '<p class="note">The GM rolls what was found.</p>'}</div>`;
  }
  const q = s.quarry;
  if (!q) {
    const formula = L.formula ?? s.find.yield;
    return `${checkLine(s)}<div class="act-panel"><h3>${esc(title)}</h3>
      <p class="act-found">${s.find.from ? `<span class="muted">${esc(s.find.from)}:</span> ` : ''}<b>${esc(s.find.text)}</b></p>
      ${x.isGm ? `<p class="row"><label title="A number or dice. The line's own yield, when the table gives one; else Home Brew's.">Fresh rations <input type="text" class="act-formula" data-wlocal="formula" value="${esc(formula)}" placeholder="2d6" /></label>
        <button type="button" class="primary" data-wop="yield">Roll the yield</button><button type="button" data-wop="refind" title="Forget this, to roll or type another">Something else</button></p>
        <p class="note">Its line in chat says what else it does. Change the yield here if it says so.</p>` : '<p class="note">The GM settles how many rations it gives.</p>'}</div>`;
  }
  const size = L.size in QUARRY_SIZES ? L.size : q.size;
  const hp = L.hp === '' ? '' : Math.max(0, Math.trunc(Number(L.hp)) || 0);
  const chip = q.encounterId
    ? `<p class="row"><span class="act-chip act-drag" data-drag-document="${esc(q.encounterId)}" title="Drag onto a map to place them">⚔ ${esc(q.encounterName)}</span><span class="note">Drag it onto the map (it's in Encounters too), then add them to a combat.</span><a class="act-link" data-wopen="${esc(q.encounterId)}">Open</a></p>`
    : `<p class="note warn">${esc(q.problem ?? 'No encounter was made.')}</p>`;
  return `${checkLine(s)}<div class="act-panel"><h3>${esc(title)}</h3>
    <p class="act-found"><b>${esc(q.count)} × ${esc(q.name)}</b> <span class="muted">${esc(QUARRY_SIZES[q.size] ?? '')}${q.hp ? ` · ${esc(q.hp)} HP each` : ''}${q.countFormula ? ` · ${esc(q.countFormula)} rolled` : ''}</span></p>
    ${q.distance ? `<p>${esc(Math.round(q.distance))}′ away. ${s.pursuit === 'hunting' ? 'The party has crept up on them, and has surprise.' : ''}</p>` : ''}
    ${x.isGm ? `${chip}
      <p class="row"><label title="The Hit Points of every animal killed, added together">HP killed <input type="number" min="0" step="1" class="act-hp" data-wlocal="hp" value="${esc(L.hp)}" /></label>
        <label>Size <select data-wlocal="size">${Object.entries(QUARRY_SIZES).map(([k, l]) => `<option value="${k}"${k === size ? ' selected' : ''}>${esc(l)} (× ${wild.perHp[k]})</option>`).join('')}</select></label>
        <span class="act-sum">${hp === '' ? '' : `= ${plural(quarryRations(wild, size, hp), 'fresh ration')}`}</span>
        <button type="button" class="primary" data-wop="yield"${hp === '' ? ' disabled' : ''}>Settle the yield</button><button type="button" data-wop="refind" title="Forget this (and its encounter), to roll or type another">Something else</button></p>
      <p class="note">After the fight: fresh rations for each Hit Point of the animals killed, by their size. None killed is 0.</p>` : '<p class="note">A fight like any other. What\'s killed becomes fresh rations.</p>'}</div>`;
}

function shareView(x) {
  const s = x.state;
  const r = s.rations;
  const P = x.wild.pursuits[s.pursuit];
  const what = s.quarry?.name ?? s.find?.text ?? '';
  const rows = s.people.map((p) => {
    const can = P.ration && r.left > 0 && x.mine(p);
    const typed = Math.min(r.left, Math.max(1, Math.trunc(Number(L.takes[p.id])) || 1));
    return `<tr><td>${esc(p.name)}</td><td class="num">${r.given[p.id] ?? 0}</td><td>${can ? `<span class="act-take" data-person="${esc(p.id)}"><input type="number" min="1" max="${r.left}" step="1" value="${typed}" data-wtake="${esc(p.id)}" /><button type="button" data-wop="take">Take</button></span>` : ''}</td></tr>`;
  }).join('');
  return `${checkLine(s)}<div class="act-panel"><h3>Fresh rations</h3>
    <p class="act-found"><b>${plural(r.total, 'fresh ration')}</b>${what ? ` of ${esc(what)}` : ''} <span class="muted">${esc(r.how ?? '')}</span>${r.total ? ` · <b>${r.left}</b> left to take` : ''}</p>
    ${!r.total ? '<p class="note">Nothing to share out.</p>' : !P.ration ? '<p class="note warn">No Fresh ration item is linked (Home Brew ▸ Activities ▸ Wilderness): hand these out yourself.</p>'
      : `<table class="act-results act-wild"><thead><tr><th>Who</th><th>Has taken</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        ${x.isGm && r.left ? '<p class="row"><button type="button" data-wop="split">Share the rest out evenly</button></p>' : ''}`}</div>`;
}

/** The Wilderness sub-tab. */
export function wildernessView(x) {
  const s = x.state;
  if (!s) return idle(x);
  if (s.stage === 'suggested') return suggestedView(x);
  const body = s.stage === 'check' ? checkView(x)
    : s.stage === 'find' ? findView(x)
      : s.stage === 'share' ? shareView(x)
        : `${checkLine(s)}<p class="note">Nothing found. ${x.isGm ? 'Finish, and the party can try again another time.' : ''}</p>`;
  return `${stageBar(x)}${body}`;
}

/** Wire the tab's clicks and fields, once. `get()` gives the current `x`. */
export function wireWilderness(get) {
  const inTab = (el) => !!el?.closest?.('#activities');
  document.addEventListener('click', (e) => {
    const open = e.target.closest?.('[data-wopen]');
    if (open && inTab(open)) { tavern.sheet?.open?.(open.dataset.wopen)?.catch?.(() => undefined); return; }
    const t = e.target.closest?.('[data-wop]');
    if (!t || !inTab(t) || t.disabled) return;
    const x = get();
    const op = t.dataset.wop;
    const done = (r) => { if (r && !r.error) { L.hp = ''; L.size = ''; L.formula = null; } return r; };
    if (op === 'start') return x.run('start', { pursuit: L.pursuit, day: L.day, table: L.table }).then((r) => { if (r && !r.error) { L.day = false; } });
    if (op === 'suggest') return x.run('suggest', { pursuit: t.dataset.pursuit });
    if (op === 'check') return x.run('check', { person: t.dataset.person });
    if (op === 'find-text') {
      const hunting = x.state?.pursuit === 'hunting';
      return Promise.resolve(tavern.ui.prompt(hunting ? 'The quarry, and how many: Boar (1d6)' : 'What was found')).then((text) => text && x.run('find', { text })).catch(() => undefined);
    }
    if (op === 'yield') return x.run('yield', x.state?.quarry ? { hp: Number(L.hp) || 0, size: L.size || x.state.quarry.size } : { formula: L.formula ?? x.state?.find?.yield }).then(done);
    if (op === 'refind') return x.run('refind').then(done);
    if (op === 'take') {
      const box = t.closest('[data-person]');
      return x.run('take', { person: box.dataset.person, count: Number(box.querySelector('input').value) || 1 }).then((r) => { if (r && !r.error) delete L.takes[box.dataset.person]; });
    }
    if (op === 'end') {
      const s = x.state;
      const left = s?.rations?.left ?? 0;
      const ask = left ? `Finish? ${plural(left, 'ration')} not taken ${left === 1 ? 'is' : 'are'} lost.` : t.dataset.ask ? `Call off the ${PURSUITS[s?.pursuit]?.toLowerCase() ?? 'activity'}? What has happened stays: rolls made, rations taken.` : '';
      if (!ask) return x.run('end').then(done);
      return Promise.resolve(tavern.ui.confirm(ask, { ok: left ? 'Finish' : 'Call it off' })).then((ok) => ok && x.run('end').then(done)).catch(() => undefined);
    }
    return x.run(op);
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!inTab(el)) return;
    const x = get();
    if (el.dataset.wcond) return x.run('conditions', { [el.dataset.wcond]: el.dataset.wcond === 'day' ? el.checked : Number(el.value) });
    const k = el.dataset.wlocal;
    if (!k) return;
    if (k === 'pursuit') { L.pursuit = el.value; L.table = 0; } else if (k === 'day') L.day = el.checked; else if (k === 'table') L.table = Number(el.value) || 0; else L[k] = el.value;
    if (k !== 'formula') x.redraw();
  });
  // Typed, not yet sent: kept so a redraw (someone else's change) doesn't wipe it.
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!inTab(el)) return;
    if (el.dataset.wtake) L.takes[el.dataset.wtake] = el.value;
    else if (el.dataset.wlocal === 'formula') L.formula = el.value;
    else if (el.dataset.wlocal === 'hp') {
      L.hp = el.value;
      const x = get();
      const sum = el.closest('.row')?.querySelector('.act-sum');
      const q = x.state?.quarry;
      if (sum && q) sum.textContent = el.value === '' ? '' : `= ${plural(quarryRations(x.wild, L.size in QUARRY_SIZES ? L.size : q.size, Math.max(0, Math.trunc(Number(el.value)) || 0)), 'fresh ration')}`;
      const btn = el.closest('.row')?.querySelector('[data-wop="yield"]');
      if (btn) btn.disabled = el.value === '';
    }
  });
}
