// The party sheet: Members, Retainers, Travel and XP & Treasure.
// - Retainers and mounts are core companions (TM ADR 0115), each with the member they belong to:
//   role `retainer`, `mount` (the member's Default ride, which the party's Mounted travel counts)
//   or `spare` (their other mounts and vehicles). They aren't members, so the main party is the
//   members alone. Roles are declared in tavern.json `party.roles`; travel in `movement.party`.
// - What the party's companions mean to the game is kept in the party's own flags (`flags.osr`):
//   `retainers` (each retainer's XP and loot share) and `rides` (whether a
//   mount or vehicle is a Mount or a Vehicle).
// - XP & Treasure: the GM awards XP to the party's pool (`award-xp`, `unaward-xp`; the pool is the
//   package store's `xpPool`), then pays the pool and the members' treasure out at once
//   (`distribute-xp`). The tab previews the split.
(() => {
  const $ = (id) => document.getElementById(id);
  const SHARES = ['full', '4/5', '3/4', '2/3', '3/5', '1/2', '2/5', '1/3', '1/4', '1/5', 'none'];
  const VALUE = { none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5, '3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1 };
  const RIDE_ROLES = ['mount', 'spare'];
  const ACTOR_TYPES = ['osr.character', 'osr.creature'];
  let party = null;
  let members = [];
  let docs = new Map(); // members and companions, as the viewer sees them
  let stop = null;
  let watched = '';
  let isGm = false;
  let pool = []; // this party's awards waiting to be distributed
  /** Member groups the viewer has folded (`retainers:<id>`, `mounts:<id>`); kept across renders. */
  const folded = new Set();

  const say = (text) => { $('status').textContent = text; };
  const guard = (p) => Promise.resolve(p).catch((e) => say(String(e.message || e)));
  const cell = (text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; };
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const osrFlags = () => (party && party.flags && party.flags.osr) || {};
  const splits = () => ({ ...(osrFlags().retainers || {}) });
  const rides = () => ({ ...(osrFlags().rides || {}) });

  /** Change the party's `flags.osr`, keeping what's there. */
  const saveFlags = (patch) => tavern.documents.update(party.id, { flags: { osr: { ...osrFlags(), ...patch } } });
  /** Change one actor's entry in the party's split table. */
  function saveSplit(id, patch) {
    const next = splits();
    next[id] = { ...(next[id] || {}), ...patch };
    return saveFlags({ retainers: next });
  }

  // ---- who's who ----
  const memberIds = () => (party && party.data.members) || [];
  /**
   * Companions still in the party: the party's own, and those whose `with` chain reaches a member
   * it still has (a member's retainer; that retainer's horse, TM ADR 0129).
   */
  function companions() {
    const all = (party && party.data.companions) || [];
    const byActor = new Map(all.map((c) => [c.actorId, c]));
    const reaches = (c) => {
      if (!c.with) return true; // the party's own
      for (let at = c, hops = 0; at && at.with && hops < 9; hops++, at = byActor.get(at.with)) {
        if (memberIds().includes(at.with)) return true;
      }
      return false;
    };
    return all.filter(reaches);
  }
  const companionOf = (actorId) => companions().find((c) => c.actorId === actorId);
  const retainersOf = (memberId) => companions().filter((c) => c.role === 'retainer' && c.with === memberId);
  /** A rider's (member's or retainer's) mounts and vehicles, and the Default one, which core counts. */
  const ridesOf = (riderId) => companions().filter((c) => RIDE_ROLES.includes(c.role) && c.with === riderId);
  const defaultRide = (riderId) => companions().find((c) => c.role === 'mount' && c.with === riderId);
  /** Everyone who goes with a member, however far down (their retainers, those retainers' mounts). */
  const followersOf = (memberId) => companions().filter((c) => {
    for (let at = c, hops = 0; at && hops < 9; hops++, at = companionOf(at.with)) if (at.with === memberId) return true;
    return false;
  });
  const vehicles = () => companions().filter((c) => c.role === 'vehicle' && !c.with);
  const nameOf = (id) => docs.get(id)?.name ?? '(not visible)';
  /** Marked a retainer before retainers were companions: still a member, flagged in the split table. */
  const legacyRetainers = () => memberIds().filter((id) => splits()[id]?.retainer);
  /** A retainer's share (or a legacy one's); anyone else's is full. */
  const isRetainer = (id) => companionOf(id)?.role === 'retainer' || !!splits()[id]?.retainer;
  const xpShare = (id) => (isRetainer(id) ? VALUE[splits()[id]?.xpShare ?? 'full'] ?? 1 : 1);
  const lootShare = (id) => (isRetainer(id) ? VALUE[splits()[id]?.lootShare ?? 'full'] ?? 1 : 1);
  /** A ride's kind: as marked, else by what it is (a vehicle's a Vehicle). */
  const kindOf = (actorId) => rides()[actorId] || (docs.get(actorId)?.type === 'osr.vehicle' ? 'vehicle' : 'mount');

  function openLink(id, text = nameOf(id)) {
    const b = el('button', { type: 'button', className: 'link', textContent: text, title: 'Open their sheet' });
    b.addEventListener('click', () => tavern.sheet.open(id).catch(() => undefined));
    return b;
  }
  function removeLink(onClick, title) {
    const b = el('button', { type: 'button', className: 'link', textContent: 'Remove', title });
    b.addEventListener('click', () => guard(onClick()));
    return b;
  }
  function shareSelect(current, onChange) {
    const sel = el('select', { disabled: !party.editable });
    for (const key of SHARES) sel.append(new Option(key === 'full' ? 'Full' : key === 'none' ? 'None' : key, key));
    sel.value = current;
    sel.addEventListener('change', () => guard(onChange(sel.value)));
    return sel;
  }
  /** What to drag where, under an empty group (only to those who can change the party). */
  const dropHint = (text) => el('p', { className: 'note', textContent: party.editable ? text : 'None.' });

  /**
   * A member's collapsible group: their name as its header (a drop target), with what's theirs
   * under it. `key` keeps it folded or open across renders.
   */
  function memberGroup(key, memberId, target, summaryExtra, body, { sub = '' } = {}) {
    const d = el('details', { className: `member-group${sub ? ' sub-group' : ''}`, open: !folded.has(key) });
    d.dataset.dropTarget = target;
    d.addEventListener('toggle', () => { if (d.open) folded.delete(key); else folded.add(key); });
    const summary = el('summary', {}, el('span', { className: 'mg-name', textContent: nameOf(memberId) }));
    if (sub) summary.append(el('span', { className: 'mg-sub muted', textContent: sub }));
    if (summaryExtra) summary.append(el('span', { className: 'mg-extra muted', textContent: summaryExtra }));
    d.append(summary, el('div', { className: 'mg-body' }, ...body));
    return d;
  }

  /** Take a member out of the party, with the retainers, mounts and vehicles that are theirs. */
  async function removeMember(id) {
    const theirs = followersOf(id);
    const also = theirs.length ? ` Their ${theirs.length === 1 ? 'retainer or mount leaves' : `${theirs.length} retainers and mounts leave`} with them.` : '';
    if (!(await tavern.ui.confirm(`Remove ${nameOf(id)} from the party?${also}`, { ok: 'Remove' }))) return;
    // Their own companions; core takes those companions' companions with them.
    for (const c of theirs.filter((x) => x.with === id)) await tavern.parties.detach(party.id, c.actorId);
    await tavern.documents.update(party.id, [{ op: 'set', path: 'members', value: memberIds().filter((x) => x !== id) }]);
    say('');
  }

  function renderMembers() {
    const ids = memberIds();
    $('members-body').replaceChildren(...ids.map((id) => {
      const m = docs.get(id);
      const tr = el('tr');
      if (!m) {
        tr.append(cell('(not visible)', 'muted'), cell(''), cell(''), cell(''), cell(''), cell(''), cell(''));
      } else {
        const hp = m.data.hp || { value: 0, max: 0 };
        const character = m.type === 'osr.character';
        tr.append(el('td', {}, openLink(m.id, m.name)), cell(character ? m.derived?.classNames || '—' : 'Creature', character ? '' : 'muted'),
          cell(m.derived?.level ?? 0, 'num'), cell(`${hp.value} / ${hp.max}`, 'num'), cell(m.derived?.ac?.value ?? 10, 'num'),
          cell(character ? m.data.xp?.pending ?? 0 : '—', 'num'));
      }
      tr.append(el('td', {}, party.editable ? removeLink(() => removeMember(id), 'Take them out of the party') : ''));
      return tr;
    }));
    if (!ids.length) $('members-body').innerHTML = '<tr><td colspan="8" class="muted">No members yet. Drag a character or creature onto this sheet.</td></tr>';
  }

  // ---- Retainers: each member a header, their retainers under them ----

  /** Make an actor a member's retainer: out of the members (with their own companions), then theirs. */
  async function addRetainer(memberId, actorId) {
    if (actorId === memberId) return say("A member can't be their own retainer.");
    if (memberIds().includes(actorId)) {
      for (const c of companions().filter((x) => x.with === actorId)) await tavern.parties.detach(party.id, c.actorId);
      await tavern.documents.update(party.id, [{ op: 'set', path: 'members', value: memberIds().filter((id) => id !== actorId) }]);
    }
    await tavern.parties.attach(party.id, actorId, 'retainer', memberId);
    if (splits()[actorId]?.retainer) { const { retainer, ...rest } = splits()[actorId]; await saveFlags({ retainers: { ...splits(), [actorId]: rest } }); }
    say('');
  }

  function renderRetainers() {
    const ids = memberIds();

    // Members marked as retainers before retainers were companions: offer to move them under someone.
    const legacy = legacyRetainers();
    $('retainers-legacy').replaceChildren(...(legacy.length ? [el('div', { className: 'legacy' },
      el('p', { className: 'muted', textContent: 'Marked as retainers but still members of the party. Choose whose retainer each one is:' }),
      ...legacy.map((id) => {
        const sel = el('select', { disabled: !party.editable });
        sel.append(new Option('Retainer of…', ''), ...ids.filter((x) => x !== id && !splits()[x]?.retainer).map((x) => new Option(nameOf(x), x)));
        sel.addEventListener('change', () => { if (sel.value) guard(addRetainer(sel.value, id)); });
        return el('div', { className: 'row' }, openLink(id), sel);
      }))] : []));

    const groups = ids.filter((id) => !legacy.includes(id)).map((id) => {
      const rs = retainersOf(id);
      const summary = rs.length ? `${rs.length} retainer${rs.length === 1 ? '' : 's'}` : 'No retainers';
      if (!rs.length) return memberGroup(`retainers:${id}`, id, `retainer:${id}`, summary, [dropHint('Drag a character or creature here to make them a retainer.')]);
      const table = el('table');
      table.append(el('thead', { innerHTML: '<tr><th>Name</th><th>XP share</th><th>Loot share</th><th></th></tr>' }));
      const body = el('tbody');
      for (const r of rs) {
        const sp = splits()[r.actorId] || {};
        const character = docs.get(r.actorId)?.type === 'osr.character';
        const tr = el('tr');
        tr.append(el('td', {}, openLink(r.actorId)),
          character ? el('td', {}, shareSelect(sp.xpShare ?? 'full', (v) => saveSplit(r.actorId, { xpShare: v }))) : cell('—', 'muted'),
          el('td', {}, shareSelect(sp.lootShare ?? 'full', (v) => saveSplit(r.actorId, { lootShare: v }))),
          el('td', {}, party.editable ? removeLink(() => tavern.parties.detach(party.id, r.actorId), 'Take them out of the party, with their mounts') : ''));
        if (!character) tr.title = 'Only characters earn experience.';
        body.append(tr);
      }
      table.append(body);
      return memberGroup(`retainers:${id}`, id, `retainer:${id}`, summary, [table]);
    });
    $('retainers-groups').replaceChildren(...groups);
    if (!groups.length && !legacy.length) $('retainers-groups').innerHTML = '<p class="muted">No members yet.</p>';
  }

  function renderPool() {
    const awarded = pool.reduce((n, e) => n + e.xp, 0);
    $('pool-body').replaceChildren(...pool.map((e) => {
      const remove = el('button', { type: 'button', className: 'link', textContent: 'Remove', title: 'Take this award back' });
      remove.addEventListener('click', async () => {
        if (!(await tavern.ui.confirm(`Take back ${e.xp} XP${e.label ? ` for ${e.label}` : ''}?`, { ok: 'Remove' }))) return;
        guard(tavern.actions.run('unaward-xp', { id: e.id }).then((r) => say(r && r.error ? r.error : '')));
      });
      return el('tr', {}, cell(new Date(e.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })), cell(e.label || '—', e.label ? '' : 'muted'),
        cell(e.xp, 'num'), el('td', {}, isGm ? remove : ''));
    }));
    if (!pool.length) $('pool-body').innerHTML = '<tr><td colspan="4" class="muted">Nothing awarded since the last distribution.</td></tr>';
    $('t-pool').textContent = awarded;
    return awarded;
  }

  function renderXp() {
    const awardedXp = renderPool();
    // Members and their character retainers share it.
    const earners = [...members, ...companions().filter((c) => c.role === 'retainer').map((c) => docs.get(c.actorId)).filter((d) => d && d.type === 'osr.character')];
    const treasure = earners.reduce((n, m) => n + (m.derived?.treasure?.unawardedXp ?? 0), 0);
    const total = treasure + awardedXp;
    const perHead = Math.floor(total / Math.max(1, earners.length));
    let awarded = 0;
    $('xp-body').replaceChildren(...earners.map((m) => {
      const share = xpShare(m.id);
      const award = Math.floor(perHead * share);
      awarded += award;
      const boss = companionOf(m.id)?.with;
      const tr = el('tr');
      tr.append(cell(boss ? `${m.name} (${nameOf(boss)}'s retainer)` : m.name), cell(m.derived?.treasure?.unawardedXp ?? 0, 'num'), cell(`${Math.round(share * 100)}%`, 'num'),
        cell(award, 'num'), cell(`${Math.round(lootShare(m.id) * 100)}%`, 'num'));
      return tr;
    }));
    $('t-treasure').textContent = treasure;
    $('t-award').textContent = awarded;
    $('t-sum').textContent = total > 0 ? `${total} XP: ${awardedXp} awarded, ${treasure} from treasure.` : 'Nothing to distribute.';
    $('award-row').hidden = !isGm;
    $('award').disabled = !isGm || !(Math.floor(Number($('award-xp').value)) > 0);
    $('distribute').disabled = !isGm || earners.length === 0 || total <= 0;
  }

  async function renderLedger() {
    const list = $('ledger');
    let ledger = [];
    try { ledger = ((await tavern.store.get('ledger')) || {})[party.id] || []; } catch (e) { /* not readable: show none */ }
    list.replaceChildren(...ledger.slice().reverse().slice(0, 10).map((e) => {
      const li = document.createElement('li');
      const why = e.awards ? `${e.treasure} treasure, ${e.monster} awarded${e.awards.length ? `: ${e.awards.map((a) => `${a.xp}${a.label ? ` ${a.label}` : ''}`).join(', ')}` : ''}`
        : e.label || `${e.treasure} treasure, ${e.monster} creatures`;
      li.textContent = `${new Date(e.at).toLocaleDateString()}: ${e.total} XP (${why})`;
      return li;
    }));
    if (!ledger.length) list.innerHTML = '<li class="muted">None yet.</li>';
  }

  // ---- Travel: each member's mounts and vehicles, and the party's vehicles ----

  /** An actor's overland pace a day: miles (B/X) or Travel Points (Dolmenwood). */
  function overland(doc) {
    const s = doc && doc.derived && doc.derived.speeds;
    if (!s) return '—';
    return s.rules === 'dolmenwood' ? `${s.travelPoints} TP` : `${s.miles} mi`;
  }

  /** A party mode's speed, in its scale's terms. */
  function modeSpeed(scale, m) {
    if (scale === 'exploration') return `${m.speed}' a turn`;
    return /(^|-)(tp|travel-points)$/.test(m.id) ? `${m.speed} TP a day` : `${m.speed} miles a day`;
  }

  /** Who holds a mode back: an actor, or a ride (and whose). */
  function limitingText(m) {
    if (!m.limiting) return '—';
    const src = (m.sources || []).find((s) => s.actorId === m.limiting);
    return src && src.for ? `${nameOf(m.limiting)} (${nameOf(src.for)}'s ${kindOf(m.limiting)})` : nameOf(m.limiting);
  }

  /** Add a mount or vehicle under a rider (a member or a retainer): their Default if they ride nothing yet. */
  async function addRide(riderId, actorId) {
    if (actorId === riderId) return say('No one can ride themselves.');
    if (memberIds().includes(actorId)) return say("A member can't be someone's mount.");
    if (companionOf(actorId)?.role === 'retainer') return say("A retainer can't be someone's mount.");
    await tavern.parties.attach(party.id, actorId, defaultRide(riderId) ? 'spare' : 'mount', riderId);
    say('');
  }

  /** Make one of a rider's mounts their Default (null: they go on foot). Core counts the `mount` role. */
  async function setDefault(riderId, actorId) {
    const old = defaultRide(riderId);
    if (old && old.actorId !== actorId) await tavern.parties.attach(party.id, old.actorId, 'spare', riderId);
    if (actorId) await tavern.parties.attach(party.id, actorId, 'mount', riderId);
  }

  /** Take a ride out; if it was the Default, the next one becomes it. */
  async function removeRide(riderId, actorId) {
    const wasDefault = defaultRide(riderId)?.actorId === actorId;
    await tavern.parties.detach(party.id, actorId);
    const next = wasDefault ? ridesOf(riderId).find((c) => c.actorId !== actorId) : null;
    if (next) await tavern.parties.attach(party.id, next.actorId, 'mount', riderId);
  }

  /** A rider's group on the Travel tab: their mounts and vehicles, one of them the Default. */
  function riderGroup(id, sub) {
    const ed = !!party.editable;
    const list = ridesOf(id);
    const def = defaultRide(id);
    const table = el('table');
    table.append(el('thead', { innerHTML: '<tr><th>Default</th><th>Name</th><th>Kind</th><th class="num">Pace</th><th></th></tr>' }));
    const body = el('tbody');
    const radio = (actorId) => {
      const r = el('input', { type: 'radio', name: `default-${id}`, checked: (def?.actorId ?? '') === actorId, disabled: !ed });
      r.addEventListener('change', () => { if (r.checked) guard(setDefault(id, actorId || null)); });
      return r;
    };
    body.append(el('tr', {}, el('td', {}, radio('')), cell('On foot'), cell('—', 'muted'), cell(overland(docs.get(id)), 'num'), cell('')));
    for (const c of list) {
      const kind = el('select', { disabled: !ed });
      kind.append(new Option('Mount', 'mount'), new Option('Vehicle', 'vehicle'));
      kind.value = kindOf(c.actorId);
      kind.addEventListener('change', () => guard(saveFlags({ rides: { ...rides(), [c.actorId]: kind.value } })));
      body.append(el('tr', {}, el('td', {}, radio(c.actorId)), el('td', {}, openLink(c.actorId)), el('td', {}, kind),
        cell(overland(docs.get(c.actorId)), 'num'), el('td', {}, ed ? removeLink(() => removeRide(id, c.actorId), 'Take it out of the party') : '')));
    }
    table.append(body);
    const extra = def ? `${kindOf(def.actorId) === 'vehicle' ? 'Drives' : 'Rides'} ${nameOf(def.actorId)} (${overland(docs.get(def.actorId))})` : `On foot (${overland(docs.get(id))})`;
    return memberGroup(`mounts:${id}`, id, `mount:${id}`, `${extra}${list.length > 1 ? ` · ${list.length} in all` : ''}`,
      list.length ? [table] : [dropHint('Drag a creature or vehicle here to add a mount.')], { sub });
  }

  let travelTick = 0;
  async function renderTravel() {
    if (!party) return;
    const tick = ++travelTick;
    const movement = {};
    for (const scale of ['overland', 'exploration']) {
      try { movement[scale] = await tavern.parties.movement(party.id, { scale }); } catch (e) { movement[scale] = null; }
    }
    if (tick !== travelTick) return; // a newer render started meanwhile
    const ed = !!party.editable;
    const ids = memberIds();

    // Each member, then each of their retainers, who ride too (tavern.json `who`, TM ADR 0129).
    $('mounts-groups').replaceChildren(...ids.flatMap((id) => [riderGroup(id),
      ...retainersOf(id).map((r) => riderGroup(r.actorId, `${nameOf(id)}'s retainer`))]));
    if (!ids.length) $('mounts-groups').innerHTML = '<p class="muted">No members yet.</p>';

    const vs = vehicles();
    $('vehicles-body').replaceChildren(...vs.map((v) => el('tr', {}, el('td', {}, openLink(v.actorId)), cell(overland(docs.get(v.actorId)), 'num'),
      el('td', {}, ed ? removeLink(() => tavern.parties.detach(party.id, v.actorId), 'Take it out of the party') : ''))));
    if (!vs.length) $('vehicles-body').innerHTML = '<tr><td colspan="3" class="muted">None: the party walks or rides. Drag a vehicle here to add one.</td></tr>';

    const rows = [];
    for (const [scale, label] of [['overland', 'Overland'], ['exploration', 'Exploration']]) {
      const modes = (movement[scale] && movement[scale].modes) || [];
      if (!modes.length) rows.push([label, 'Not counted', '—', 'No one in the party has a speed here']);
      modes.forEach((m, i) => rows.push([i ? '' : label, `${m.label}${i ? '' : ' (default)'}`, modeSpeed(scale, m), limitingText(m)]));
    }
    rows.push(['Encounter', 'Members move one by one', '—', '—']);
    $('modes-body').replaceChildren(...rows.map(([a, b, c, d]) => el('tr', {}, cell(a), cell(b), cell(c, 'num'), cell(d))));
  }

  /** Add an actor to the party's members, as core's party view does (no repeats; at most 100). */
  async function addMember(actorId) {
    const ids = memberIds();
    if (ids.includes(actorId)) return say(`${nameOf(actorId) === '(not visible)' ? 'They are' : `${nameOf(actorId)} is`} already a member.`);
    if (ids.length >= 100) return say('A party has at most 100 members.');
    if (companionOf(actorId)) await tavern.parties.detach(party.id, actorId); // a mount or retainer becoming a member
    await tavern.documents.update(party.id, [{ op: 'set', path: 'members', value: [...ids, actorId] }]);
    say('');
  }

  tavern.sheet.onDrop((dropped) => {
    if (!party || !party.editable) return say("You can't change this party.");
    // From an archive (TM F42): a party holds campaign actors, not copies of its own.
    if (dropped.archived) return say(`${dropped.name} is in an archive. Bring them into the campaign first (drag them to the Actors directory), then onto the party.`);
    const target = String(dropped.target || '');
    const [where, memberId] = target.split(':'); // for mounts, the rider: a member or a retainer
    if (where === 'retainer' && memberId && ACTOR_TYPES.includes(dropped.type)) return guard(addRetainer(memberId, dropped.id));
    if (where === 'mount' && memberId && (dropped.type === 'osr.creature' || dropped.type === 'osr.vehicle')) return guard(addRide(memberId, dropped.id));
    if (dropped.type === 'osr.vehicle') return guard(tavern.parties.attach(party.id, dropped.id, 'vehicle'));
    if (ACTOR_TYPES.includes(dropped.type)) return guard(addMember(dropped.id));
    return say("Drop a character or creature to add them to the party, onto a member's header (Retainers) to make them a retainer, a creature or vehicle onto a member's header (Travel) as their mount, or a vehicle to add it to the party.");
  });

  function renderAll() {
    $('title').textContent = party.name;
    renderMembers(); renderRetainers(); renderXp(); renderLedger();
    renderTravel().catch((e) => say(String(e.message || e)));
    // The Activities tab (activities.js) draws from the same party and actors.
    window.osrParty = { party, docs };
    window.dispatchEvent(new CustomEvent('osr-party'));
  }

  /** Watch the members, and the retainers, mounts and vehicles travelling with them. */
  function watchMembers(ids) {
    const key = ids.join(',');
    if (key === watched) return;
    watched = key;
    if (stop) stop();
    stop = tavern.documents.subscribe(ids, (list) => {
      docs = new Map(list.filter(Boolean).map((d) => [d.id, d]));
      const memberSet = new Set(memberIds());
      members = list.filter((d) => d && d.type === 'osr.character' && memberSet.has(d.id));
      renderAll();
    });
  }

  tavern.sheet.subscribe((doc) => {
    if (party?.id !== doc.id) tavern.store.get('xpPool').then((v) => { pool = (v && Array.isArray(v[doc.id]) ? v[doc.id] : []); renderXp(); }).catch(() => undefined);
    party = doc;
    watchMembers([...new Set([...(doc.data.members || []), ...((doc.data.companions || []).map((c) => c.actorId))])]);
    renderAll();
  });
  tavern.viewer?.get?.().then((v) => { isGm = v && v.role === 'gm'; renderXp(); }).catch(() => undefined);
  // The pool and the ledger change without the party changing: follow them.
  tavern.store.subscribe('xpPool', (v) => { pool = (party && v && Array.isArray(v[party.id]) ? v[party.id] : []); if (party) renderXp(); });
  tavern.store.subscribe('ledger', () => { if (party) renderLedger(); });

  document.querySelectorAll('nav.tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('nav.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      for (const id of ['members', 'retainers', 'travel', 'xp', 'activities']) $(id).hidden = id !== b.dataset.tab;
    }));
  $('award-xp').addEventListener('input', renderXp);
  async function award() {
    const amount = Math.floor(Number($('award-xp').value));
    if (!(amount > 0)) return;
    $('award').disabled = true;
    try {
      const r = await tavern.actions.run('award-xp', { amount, label: $('award-label').value.trim() });
      if (r && r.error) say(r.error);
      else { say(`Awarded ${r.xp} XP to the party: ${r.pending} XP waiting.`); $('award-xp').value = ''; $('award-label').value = ''; }
    } catch (e) { say(String(e.message || e)); }
    renderXp();
  }
  $('award').addEventListener('click', award);
  for (const id of ['award-xp', 'award-label']) $(id).addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); award(); } });
  $('distribute').addEventListener('click', async () => {
    if (!(await tavern.ui.confirm(`Distribute ${$('t-sum').textContent} Treasure still earning XP is marked XP Awarded.`, { ok: 'Distribute' }))) return;
    $('distribute').disabled = true;
    try {
      const r = await tavern.actions.run('distribute-xp', {});
      say(r && r.error ? r.error : `Distributed ${r.total} XP.`);
    } catch (e) { say(String(e.message || e)); }
    renderXp();
  });
})();
