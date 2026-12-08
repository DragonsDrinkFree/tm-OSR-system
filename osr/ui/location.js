// The GM console's Location tab (TM ADR 0174): where the active party is on the active map, and what's
// known there. It follows the party's token (or, while the party is split, a member's token the GM
// picks), and for the cell it stands in shows:
// - every Journal link layer's place there (a hex "1205", a room "Room 3"), top layer first, with the
//   note each is linked to (a campaign note or an archived entry), and Link / Unlink / New note: a
//   layer's tome, campaign or archived (ADR 0177), is searched first, as a dynamic note does.
//   Several places at one spot are tabs, one per layer, and a note added goes to the open tab's place;
// - the cell's terrain, and the party's exploration status (changeable here);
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
  tomes: {}, // layer id → its tome ({ link, name, archived, archive, entry }), or null: any note
  linkNames: {}, // link → the linked note's (or page's) own name
  sessions: new Map(), // session id → session (for its name and party)
  partyNames: new Map(),
  tab: '', // the place key whose tab is open (several Journal link layers at one spot)
  linking: null, // the place key whose Link a note… search is open
  query: '', // what's typed in it, kept across redraws
  everywhere: false, // it searches all notes (campaign and archives), not only the layer's tome
  sig: '',
  seq: 0,
};
let stopMap = null;
let timer = null;

const say = (t) => { $('status-line').textContent = t || ''; };
const guard = (p) => Promise.resolve(p).catch((e) => { say(String(e?.message || e)); return null; });
const layerOf = (type) => (S.map?.data?.layers ?? []).find((l) => l.type === type) ?? null;
const NOTE = 'core.note';
const TOME = 'core.tome';
/** An archived entry's link (`archive:<archive>/<entry>`), split; null for a campaign document's id. */
const archived = (link) => { const m = /^archive:([^/]+)\/(.+)$/.exec(String(link ?? '')); return m ? { archive: m[1], entry: m[2] } : null; };
const getLinked = (link) => { const a = archived(link); return a ? tavern.archives.get(a) : tavern.documents.get(link); };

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
  await Promise.all([loadNotes(), loadBodies(), loadTomes()]);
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
  const names = {}; // each link's own name: a tome's page by itself, without the tome's
  await Promise.all(S.places.filter((p) => p.link).map(async (p) => {
    const doc = await guard(getLinked(p.link));
    const body = String(doc?.data?.body ?? '').trim();
    out[p.link] = body ? await guard(tavern.markdown.render(body)) : '<p class="muted">This note is empty.</p>';
    names[p.link] = doc?.name ?? '';
  }));
  S.bodies = out;
  S.linkNames = names;
}

/**
 * Each Journal link layer's tome here (ADR 0177): a campaign tome's id, or an archived tome's
 * `archive:<archive>/<entry>` link, read for its name. One that's gone (a tome archived after it was
 * chosen keeps its old id) is `gone`: the layer is then searched as Any note.
 */
async function loadTomes() {
  const out = {};
  const layers = S.map?.data?.layers ?? [];
  await Promise.all([...new Set(S.places.map((p) => p.layerId))].map(async (id) => {
    const link = layers.find((l) => l.id === id)?.data?.tome;
    if (!link) { out[id] = null; return; }
    const at = archived(link);
    const doc = await guard(getLinked(link));
    out[id] = { link, name: doc?.name ?? '', gone: doc?.type !== TOME, archived: !!at, ...(at ?? {}) };
  }));
  S.tomes = out;
}
const tomeOf = (p) => { const t = S.tomes[p.layerId]; return t && !t.gone ? t : null; };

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

  // Terrain (shown; painted on the map) and exploration (a picker to change it).
  const terrainLayer = layerOf('core.terrain');
  $('terrain-field').hidden = !terrainLayer || !at.cell;
  if (terrainLayer && at.cell) $('terrain').textContent = at.terrain?.name ?? '(unpainted)';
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
    const tome = tomeOf(p);
    const linkBtns = !canLink ? ''
      : p.link
        ? `<button type="button" class="btn" data-op="open" data-key="${esc(p.key)}">Open ↗</button> <button type="button" class="btn" data-op="link" data-key="${esc(p.key)}">Relink…</button> <button type="button" class="btn" data-op="unlink" data-key="${esc(p.key)}">Unlink</button>`
        : `<button type="button" class="btn" data-op="link" data-key="${esc(p.key)}">Link a note…</button>${tome?.archived ? '' : ` <button type="button" class="btn" data-op="new" data-key="${esc(p.key)}"${tome ? ` title="A new page of ${esc(tome.name)}"` : ''}>${tome ? 'New page' : 'New note'}</button>`}`;
    const search = S.linking === p.key ? searchBox(p, tome) : '';
    const body = p.link ? `<details class="loc-linked" open><summary>${esc(S.linkNames[p.link] || p.linkName || 'Linked note')}</summary><div class="loc-body">${S.bodies[p.link] ?? ''}</div></details>` : '';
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
// As a dynamic note's Link a note… (ADR 0048, 0177): a layer with a tome searches its pages (a
// campaign tome's, or an archived tome's, which stay in the archive and link as `archive:` entries),
// with Search all notes for everything; a layer without one searches every note, campaign and archives.
let noteIndex = null; // the campaign's notes, read once when a search opens
const pageCache = new Map(); // campaign tome id → its pages [{ id, name, link }], read once
let searchSeq = 0;
let archiveTimer = null;

function searchBox(p, tome) {
  const key = esc(p.key);
  const inTome = tome && !S.everywhere;
  const head = !tome ? ''
    : inTome
      ? `<p class="note loc-scope">Pages of 📖 ${esc(tome.name)}${tome.archived ? ' <span class="loc-tag">archived</span>' : ''} <button type="button" class="link" data-op="scope" data-key="${key}">Search all notes</button></p>`
      : `<p class="note loc-scope">All notes <button type="button" class="link" data-op="scope" data-key="${key}">Only pages of ${esc(tome.name)}</button></p>`;
  const gone = S.tomes[p.layerId]?.gone ? `<p class="note">This layer's tome is gone (archived or deleted since it was chosen): choose it again in the layer's settings. Searching all notes.</p>` : '';
  const ph = inTome ? `Find a page in ${tome.name}` : 'Find a note by name';
  return `<div class="loc-search">${gone}${head}<input type="search" data-search="${key}" placeholder="${esc(ph)}" /><ul class="loc-results" data-results="${key}"></ul></div>`;
}

/** A campaign tome's pages (all of them: a tome is read whole into the campaign anyway). */
async function pagesOf(tome) {
  if (pageCache.has(tome.link)) return pageCache.get(tome.link);
  const pages = ((await guard(tavern.documents.list({ type: NOTE, parentId: tome.link }))) ?? []).map((d) => ({ id: d.id, name: d.name, link: d.id }));
  pageCache.set(tome.link, pages);
  return pages;
}

/** An archived tome's pages with part of a name, searched in the archive (`within`, F80). */
async function archivedPages(tome, name) {
  const r = await guard(tavern.archives.search({ archive: tome.archive, within: tome.entry, type: NOTE, ...(name ? { name } : {}), limit: 50 }));
  return (r?.entries ?? []).map((e) => ({ id: e.id, name: e.name, link: `archive:${tome.archive}/${e.id}`, archived: true }));
}

const resultLine = (key, h) => `<li><button type="button" class="link" data-op="pick" data-key="${esc(key)}" data-note="${esc(h.link)}">${esc(h.name)}</button>${h.archived ? ' <span class="loc-tag">archived</span>' : ''}</li>`;

async function searchNotes(box) {
  const mine = ++searchSeq;
  const key = box.dataset.search;
  const out = document.querySelector(`[data-results="${CSS.escape(key)}"]`);
  const place = S.places.find((p) => p.key === key);
  if (!out || !place) return;
  const tome = tomeOf(place);
  const inTome = tome && !S.everywhere;
  const q = box.value.trim().toLowerCase();
  const want = q || String(place.name ?? '').toLowerCase();
  const named = (n) => !want || n.name.toLowerCase().includes(want);
  const draw = (hits, more = '') => {
    if (mine !== searchSeq) return;
    const exact = hits.some((h) => h.name.toLowerCase() === q);
    // A new page in a campaign tome, or a new note; an archived tome gets none (archives are written in the Archives tool).
    const create = q && !exact && !(inTome && tome.archived)
      ? `<li><button type="button" class="link" data-op="new" data-key="${esc(key)}" data-name="${esc(box.value.trim())}">${esc(inTome ? `+ New page “${box.value.trim()}” in ${tome.name}` : `+ New note “${box.value.trim()}”`)}</button></li>` : '';
    out.innerHTML = (hits.length ? hits.map((h) => resultLine(key, h)).join('') : `<li class="note">${inTome ? `No page of ${esc(tome.name)} by that name.` : 'No note by that name.'}</li>`) + more + create;
  };
  if (inTome && !tome.archived) return draw((await pagesOf(tome)).filter(named).slice(0, 50));
  clearTimeout(archiveTimer);
  if (inTome) {
    // An archived tome's pages, searched in the archive as you type.
    out.innerHTML = '<li class="note">Searching the archive…</li>';
    archiveTimer = setTimeout(async () => {
      if (mine !== searchSeq) return;
      draw(await archivedPages(tome, want));
    }, q ? 250 : 0);
    return;
  }
  if (!noteIndex) noteIndex = (await guard(tavern.documents.list({ type: NOTE }))) ?? [];
  const local = noteIndex.filter(named).slice(0, 12).map((n) => ({ id: n.id, name: n.name, link: n.id }));
  draw(local, want ? '<li class="note">Searching archives…</li>' : '');
  // Archived notes too, as you type (each a link to where it's kept).
  if (!want) return;
  archiveTimer = setTimeout(async () => {
    if (mine !== searchSeq) return;
    const r = await guard(tavern.archives.search({ type: NOTE, name: want, limit: 12 }));
    draw(local, (r?.entries ?? []).map((e) => resultLine(key, { name: e.name, link: `archive:${e.archive}/${e.id}`, archived: true })).join(''));
  }, q ? 250 : 0);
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
  if (op === 'open') return guard(archived(p.link) ? tavern.sheet.openLink(p.link) : tavern.sheet.open(p.link));
  if (op === 'link') { S.linking = S.linking === p.key ? null : p.key; S.query = ''; S.everywhere = false; return render(); }
  if (op === 'scope') { S.everywhere = !S.everywhere; return render(); }
  if (op === 'pick') return linkPlace(p, b.dataset.note);
  if (op === 'unlink') return linkPlace(p, null);
  if (op === 'new') {
    // In a campaign tome, a new page of it; none is offered for an archived tome.
    const tome = tomeOf(p);
    const inTome = tome && !(S.linking === p.key && S.everywhere);
    if (inTome && tome.archived) return;
    const id = await guard(tavern.documents.create({ type: NOTE, name: b.dataset.name || p.name, data: { body: '' }, parentId: inTome ? tome.link : null }));
    if (!id) return;
    noteIndex = null;
    if (inTome) pageCache.delete(tome.link);
    await linkPlace(p, id);
    guard(tavern.sheet.open(id));
  }
});
document.addEventListener('input', (ev) => { if (ev.target.matches('[data-search]')) { S.query = ev.target.value; searchNotes(ev.target); } });

// ---- terrain and exploration ----
const cellKey = () => (S.at?.cell ? `${S.at.cell.col},${S.at.cell.row}` : null);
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
$('reload').addEventListener('click', () => { S.sessions.clear(); noteIndex = null; pageCache.clear(); schedule(true); });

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
