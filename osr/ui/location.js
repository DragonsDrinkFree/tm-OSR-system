// The GM console's Location tab (TM ADR 0174): where the active party is on the active map, and what's
// known there. It follows the party's token (or, while the party is split, a member's token the GM
// picks), and for the cell it stands in shows:
// - every Journal link layer's place there (a hex "1205", a room "Room 3"), top layer first, with the
//   note each is linked to, and Link / Unlink / New note; several places at one spot are tabs, one
//   per layer, and a note added goes to the open tab's place;
// - the cell's terrain and the party's exploration status, each changeable here;
// - the notes kept on each place: session log entries with the place's ref (shared/console.js
//   `placeRef`), found again across every session with `sessions.searchLog`, newest first.
// Overland and dungeon maps aren't told apart: a map gives whatever layers it has.
import { esc } from './lib.js';
import { placesOf, placeTag, durationText } from '../shared/console.js';

const $ = (id) => document.getElementById(id);
const S = {
  party: null, // the active party
  mapId: null, // the active map
  map: null, // its document, as it changes
  follow: '', // the token followed, by the GM's pick (else the party's own, else a member's)
  clock: 0,
  at: null, // `maps.placeAt`'s answer
  places: [], // placesOf(at)
  notes: {}, // place key → log entries
  bodies: {}, // link → rendered HTML of the linked note
  sessions: new Map(), // session id → session (for its name and party)
  partyNames: new Map(),
  tab: '', // the place key whose tab is open (several Journal link layers at one spot)
  linking: null, // the place key whose Link a note… search is open
  query: '', // what's typed in it, kept across redraws
  sig: '',
  seq: 0,
};
let stopMap = null;
let timer = null;

const say = (t) => { $('status-line').textContent = t || ''; };
const guard = (p) => Promise.resolve(p).catch((e) => { say(String(e?.message || e)); return null; });
const layerOf = (type) => (S.map?.data?.layers ?? []).find((l) => l.type === type) ?? null;

/** Tokens the tab can follow: the party's own token, else its members' (the party split up). */
function candidates() {
  const tokens = S.map?.data?.tokens ?? [];
  if (!S.party) return [];
  const own = tokens.filter((t) => t.actorId === S.party.id);
  const members = new Set(S.party.data?.members ?? []);
  const theirs = tokens.filter((t) => members.has(t.actorId) || members.has(t.baseActorId));
  return [...own, ...theirs];
}

function schedule(force = false) {
  if (force) S.sig = '';
  clearTimeout(timer);
  timer = setTimeout(() => refresh().catch((e) => say(String(e?.message || e))), 120);
}

async function refresh() {
  const mine = ++S.seq;
  const empty = (text, keepFollow = false) => {
    $('empty').textContent = text; $('empty').hidden = false; $('here').hidden = true;
    // No token followed: the next one seen is asked about afresh.
    if (!keepFollow) { $('follow').replaceChildren(); S.sig = ''; }
  };
  if (!S.party) return empty('No party is active. Pick one in the header above.');
  if (!S.map) return empty('No map is active. Put the table on a map to follow the party there.');
  const list = candidates();
  if (!list.length) return empty(`${S.party.name} has no token on ${S.map.name}. Drag the party (or a member) onto the map.`);
  const tok = list.find((t) => t.id === S.follow) ?? list[0];
  $('follow').innerHTML = list.map((t) => `<option value="${esc(t.id)}"${t.id === tok.id ? ' selected' : ''}>${esc(t.actorId === S.party.id ? `${t.name} (the party)` : t.name)}</option>`).join('');
  // Ask the server again only when the token moved or the map's layers changed (painted, linked).
  const sig = `${S.map.id}|${tok.id}|${tok.x},${tok.y}|${JSON.stringify(S.map.data?.layers ?? [])}`;
  if (sig === S.sig) return;
  const at = await tavern.maps.placeAt(S.map.id, tok.id, { partyId: S.party.id });
  if (mine !== S.seq) return;
  S.sig = sig;
  S.at = at;
  S.places = placesOf(S.map.id, at);
  // Without a grid, places come only from painted Journal link layers.
  if (!S.places.length) return empty(`${tok.name} isn't in a named place on ${S.map.name}. A grid, or a Journal link layer with painted rooms, gives places to keep notes on.`, true);
  $('empty').hidden = true;
  await Promise.all([loadNotes(), loadBodies()]);
  if (mine !== S.seq) return;
  render();
}

/** Each place's notes, newest first, across every session. */
async function loadNotes() {
  const out = {};
  await Promise.all(S.places.map(async (p) => { out[p.key] = (await guard(tavern.sessions.searchLog({ ref: p.key, limit: 50 }))) ?? []; }));
  const ids = [...new Set(Object.values(out).flat().map((e) => e.sessionId))].filter((id) => !S.sessions.has(id));
  await Promise.all(ids.map(async (id) => { S.sessions.set(id, await guard(tavern.sessions.get(id))); }));
  S.notes = out;
}

/** The linked notes, rendered (a campaign note, a tome's page, or an archived entry). */
async function loadBodies() {
  const out = {};
  await Promise.all(S.places.filter((p) => p.link).map(async (p) => {
    const m = /^archive:([^/]+)\/(.+)$/.exec(p.link);
    const doc = m ? await guard(tavern.archives.get({ archive: m[1], entry: m[2] })) : await guard(tavern.documents.get(p.link));
    const body = String(doc?.data?.body ?? '').trim();
    out[p.link] = body ? await guard(tavern.markdown.render(body)) : '<p class="muted">This note is empty.</p>';
  }));
  S.bodies = out;
}

const ago = (clock) => {
  const d = S.clock - Number(clock || 0);
  if (Math.abs(d) < 60) return 'just now';
  return d > 0 ? `${durationText(d)} ago` : `${durationText(-d)} on`;
};

async function noteItem(e) {
  const s = S.sessions.get(e.sessionId);
  const partyName = s?.data?.partyId && s.data.partyId !== S.party?.id ? S.partyNames.get(s.data.partyId) : '';
  const meta = [ago(e.clock), s?.name, partyName].filter(Boolean).map(esc).join(' · ');
  const html = (await guard(tavern.markdown.render(e.message))) ?? esc(e.message);
  return `<li class="loc-note"><div class="loc-note-text">${html}</div><div class="note">${meta}</div></li>`;
}

async function render() {
  const at = S.at;
  $('here').hidden = !at || !S.places.length;
  if ($('here').hidden) return;
  const names = S.places.map((p) => p.name);
  $('place-title').textContent = [...new Set([at.cell?.label, ...names].filter(Boolean))].join(' · ') || S.map.name;

  // Terrain and exploration: what's there, and a picker to change it.
  const terrainLayer = layerOf('core.terrain');
  $('terrain-field').hidden = !terrainLayer || !at.cell;
  if (terrainLayer && at.cell) {
    const ts = terrainLayer.data?.terrains ?? [];
    $('terrain').innerHTML = `<option value="">(unpainted)</option>${ts.map((t) => `<option value="${t.id}"${at.terrain?.id === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}`;
  }
  const exploreLayer = layerOf('core.exploration');
  $('status-field').hidden = !exploreLayer || !at.cell;
  if (exploreLayer && at.cell) {
    const ss = exploreLayer.data?.statuses ?? (at.exploration ? [at.exploration.status] : []);
    $('status').innerHTML = ss.map((s) => `<option value="${esc(s.id)}"${at.exploration?.status?.id === s.id ? ' selected' : ''}>${esc(s.label ?? s.name)}</option>`).join('');
  }

  // Several places here (a hex on one Journal link layer, a room on another): one tab each, by layer.
  if (!S.places.some((p) => p.key === S.tab)) S.tab = S.places[0].key;
  const tabbed = S.places.length > 1;
  const tabs = tabbed
    ? `<nav class="tabs loc-tabs" role="tablist">${S.places.map((p) => `<button type="button" role="tab" data-op="tab" data-key="${esc(p.key)}" aria-selected="${p.key === S.tab}" title="${esc(`${p.layerName}: ${p.name}`)}">${esc(p.layerName)}</button>`).join('')}</nav>` : '';
  const sections = [];
  for (const p of S.places.filter((x) => x.key === S.tab)) {
    const notes = S.notes[p.key] ?? [];
    const items = (await Promise.all(notes.map(noteItem))).join('');
    const canLink = p.mode !== 'cell';
    const linkBtns = !canLink ? ''
      : p.link
        ? `<button type="button" class="btn" data-op="open" data-key="${esc(p.key)}">Open ↗</button> <button type="button" class="btn" data-op="link" data-key="${esc(p.key)}">Relink…</button> <button type="button" class="btn" data-op="unlink" data-key="${esc(p.key)}">Unlink</button>`
        : `<button type="button" class="btn" data-op="link" data-key="${esc(p.key)}">Link a note…</button> <button type="button" class="btn" data-op="new" data-key="${esc(p.key)}">New note</button>`;
    const search = S.linking === p.key
      ? `<div class="loc-search"><input type="search" data-search="${esc(p.key)}" placeholder="Find a note by name" /><ul class="loc-results" data-results="${esc(p.key)}"></ul></div>` : '';
    const body = p.link ? `<details class="loc-linked" open><summary>${esc(p.linkName || 'Linked note')}</summary><div class="loc-body">${S.bodies[p.link] ?? ''}</div></details>` : '';
    sections.push(`<section class="loc-place${tabbed ? ' tabbed' : ''}" role="${tabbed ? 'tabpanel' : 'region'}">
      <div class="loc-head"><h2>${esc(p.layerName)}: ${esc(p.name)}</h2><span class="loc-btns">${linkBtns}</span></div>
      ${search}${body}
      <h3>Notes here <span class="muted">(${notes.length})</span></h3>
      ${items ? `<ul class="loc-notes">${items}</ul>` : '<p class="note">None yet. Notes added below are kept in the session log and come back here whenever the party returns.</p>'}
    </section>`);
  }
  $('places').innerHTML = tabs + sections.join('');
  // A note goes to the open tab's place.
  const cur = S.places.find((p) => p.key === S.tab);
  $('note-head').textContent = tabbed && cur ? `Add a note to ${cur.layerName}: ${cur.name}` : 'Add a note here';
  $('note-hint').textContent = S.places.length ? '' : 'There is no place here to keep notes on.';
  $('note-add').disabled = !S.places.length;
  const box = document.querySelector('[data-search]');
  if (box) { box.value = S.query; box.focus(); searchNotes(box); }
}

// ---- linking a place to a note ----
let noteIndex = null; // the campaign's notes, read once when a search opens
async function searchNotes(box) {
  const key = box.dataset.search;
  const out = document.querySelector(`[data-results="${CSS.escape(key)}"]`);
  if (!noteIndex) noteIndex = (await guard(tavern.documents.list({ type: 'core.note' }))) ?? [];
  const q = box.value.trim().toLowerCase();
  const place = S.places.find((p) => p.key === key);
  const want = q || String(place?.name ?? '').toLowerCase();
  const hits = noteIndex.filter((n) => !want || n.name.toLowerCase().includes(want)).slice(0, 12);
  out.innerHTML = hits.length ? hits.map((n) => `<li><button type="button" class="link" data-op="pick" data-key="${esc(key)}" data-note="${esc(n.id)}">${esc(n.name)}</button></li>`).join('') : '<li class="note">No note by that name.</li>';
}

async function linkPlace(p, link) {
  await guard(tavern.maps.link(S.mapId, p.layerId, p.rawId, link));
  S.linking = null;
  schedule(true);
}

document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-op]');
  if (!b) return;
  const p = S.places.find((x) => x.key === b.dataset.key);
  if (!p) return;
  const op = b.dataset.op;
  if (op === 'tab') { if (S.tab !== p.key) { S.tab = p.key; S.linking = null; S.query = ''; render(); } return; }
  if (op === 'open') return guard(p.link.startsWith('archive:') ? tavern.sheet.openLink(p.link) : tavern.sheet.open(p.link));
  if (op === 'link') { S.linking = S.linking === p.key ? null : p.key; S.query = ''; return render(); }
  if (op === 'pick') return linkPlace(p, b.dataset.note);
  if (op === 'unlink') return linkPlace(p, null);
  if (op === 'new') {
    const id = await guard(tavern.documents.create({ type: 'core.note', name: p.name, data: { body: '' }, parentId: null }));
    if (!id) return;
    noteIndex = null;
    await linkPlace(p, id);
    guard(tavern.sheet.open(id));
  }
});
document.addEventListener('input', (ev) => { if (ev.target.matches('[data-search]')) { S.query = ev.target.value; searchNotes(ev.target); } });

// ---- terrain and exploration ----
const cellKey = () => (S.at?.cell ? `${S.at.cell.col},${S.at.cell.row}` : null);
$('terrain').addEventListener('change', async () => {
  const key = cellKey();
  if (!key) return;
  const v = $('terrain').value;
  await guard(tavern.maps.setTerrain(S.mapId, { [key]: v ? Number(v) : null }));
  schedule(true);
});
$('status').addEventListener('change', async () => {
  const key = cellKey();
  if (!key || !S.party) return;
  await guard(tavern.maps.setExploration(S.mapId, S.party.id, { [key]: $('status').value }));
  schedule(true);
});

// ---- notes ----
async function addNote() {
  const text = $('note-text').value.trim();
  const p = S.places.find((x) => x.key === S.tab) ?? S.places[0];
  if (!text || !p) return;
  $('note-add').disabled = true;
  const entry = await guard(tavern.sessions.addLog({ message: text, tags: [placeTag(S.map?.name, p.name)], ref: p.key, partyId: S.party?.id }));
  $('note-add').disabled = false;
  if (entry === null) return say(`No session of ${S.party?.name ?? 'this party'} is in Prep or Active, so the note had nowhere to go. Start one on the Sessions tab.`);
  if (!entry) return;
  $('note-text').value = '';
  say('');
  schedule(true);
}
$('note-add').addEventListener('click', addNote);
$('note-text').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); addNote(); } });

$('follow').addEventListener('change', () => { S.follow = $('follow').value; schedule(true); });
$('reload').addEventListener('click', () => { S.sessions.clear(); noteIndex = null; schedule(true); });

// ---- following the campaign ----
tavern.parties.subscribe((p) => {
  if (p?.id !== S.party?.id) S.follow = '';
  S.party = p;
  schedule(true);
});
tavern.maps.subscribe((m) => {
  if ((m?.id ?? null) === S.mapId) return;
  S.mapId = m?.id ?? null;
  S.map = m;
  S.follow = '';
  if (stopMap) stopMap();
  stopMap = null;
  if (S.mapId) stopMap = tavern.documents.subscribe([S.mapId], ([doc]) => { S.map = doc; schedule(); });
  schedule(true);
});
tavern.clock.subscribe((r) => { S.clock = r?.clock ?? 0; });
tavern.parties.list().then((list) => { for (const p of list ?? []) S.partyNames.set(p.id, p.name); }).catch(() => undefined);
