// The party sheet: Members, Retainers (per-retainer XP/loot split, kept in the party's own flags),
// Travel (mounts and vehicles: the party's companions, which set how its token moves; tavern.json
// `party.roles` and `movement.party`), and XP & Treasure (preview; the award itself is the
// `award-xp` rules action).
(() => {
  const $ = (id) => document.getElementById(id);
  const SHARES = ['full', '4/5', '3/4', '2/3', '3/5', '1/2', '2/5', '1/3', '1/4', '1/5', 'none'];
  const VALUE = { none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5, '3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1 };
  let party = null;
  let members = [];
  let docs = new Map(); // members and companions, as the viewer sees them
  let stop = null;
  let watched = '';
  let isGm = false;

  const say = (text) => { $('status').textContent = text; };
  const cell = (text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; };
  const splits = () => ({ ...((party && party.flags && party.flags.osr && party.flags.osr.retainers) || {}) });

  /** Write the retainer table to the party's own flags. */
  async function saveSplit(id, patch) {
    const next = splits();
    next[id] = { ...(next[id] || {}), ...patch };
    await tavern.documents.update(party.id, { flags: { osr: { retainers: next } } });
  }

  const isRetainer = (m) => !!splits()[m.id]?.retainer;
  const xpShare = (m) => (isRetainer(m) ? VALUE[splits()[m.id]?.xpShare ?? 'full'] ?? 1 : 1);
  const lootShare = (m) => (isRetainer(m) ? VALUE[splits()[m.id]?.lootShare ?? 'full'] ?? 1 : 1);

  function shareSelect(current, onChange) {
    const sel = document.createElement('select');
    for (const key of SHARES) {
      const o = document.createElement('option');
      o.value = key; o.textContent = key === 'full' ? 'Full' : key === 'none' ? 'None' : key;
      sel.append(o);
    }
    sel.value = current;
    sel.addEventListener('change', () => onChange(sel.value).catch((e) => say(String(e.message || e))));
    return sel;
  }

  function renderMembers() {
    $('members-body').replaceChildren(...members.map((m) => {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'link'; open.textContent = m.name;
      open.addEventListener('click', () => tavern.sheet.open(m.id).catch(() => undefined));
      name.append(open);
      const hp = m.data.hp || { value: 0, max: 0 };
      tr.append(name, cell(m.derived?.classNames || '—'), cell(m.derived?.level ?? 0, 'num'),
        cell(`${hp.value} / ${hp.max}`, 'num'), cell(m.derived?.ac?.value ?? 10, 'num'), cell(m.data.xp?.pending ?? 0, 'num'));
      return tr;
    }));
  }

  function renderRetainers() {
    const sp = splits();
    $('retainers-body').replaceChildren(...members.map((m) => {
      const tr = document.createElement('tr');
      const flag = document.createElement('input');
      flag.type = 'checkbox'; flag.checked = isRetainer(m); flag.disabled = !party.editable;
      flag.addEventListener('change', () => saveSplit(m.id, { retainer: flag.checked }).catch((e) => say(String(e.message || e))));
      const fc = document.createElement('td'); fc.append(flag);
      const xc = document.createElement('td'); const lc = document.createElement('td');
      if (flag.checked) {
        xc.append(shareSelect(sp[m.id]?.xpShare ?? 'full', (v) => saveSplit(m.id, { xpShare: v })));
        lc.append(shareSelect(sp[m.id]?.lootShare ?? 'full', (v) => saveSplit(m.id, { lootShare: v })));
      } else { xc.textContent = 'Full'; lc.textContent = 'Full'; }
      const mc = document.createElement('td');
      const mod = document.createElement('input');
      mod.type = 'number'; mod.step = '5'; mod.value = String(sp[m.id]?.xpModifier ?? 0); mod.disabled = !party.editable; mod.style.width = '5em';
      mod.title = 'Extra XP modifier % for this award (house rules). Prime Requisite is on the character sheet and applies when they distribute.';
      mod.addEventListener('change', () => saveSplit(m.id, { xpModifier: Number(mod.value) || 0 }).catch((e) => say(String(e.message || e))));
      mc.append(mod);
      tr.append(cell(m.name), fc, xc, lc, mc);
      return tr;
    }));
  }

  function renderXp() {
    const monster = Math.max(0, Number($('monster-xp').value) || 0);
    const treasure = members.reduce((n, m) => n + (m.derived?.treasure?.unawardedXp ?? 0), 0);
    const total = treasure + monster;
    const perHead = Math.floor(total / Math.max(1, members.length));
    let awarded = 0;
    $('xp-body').replaceChildren(...members.map((m) => {
      const mod = Number(splits()[m.id]?.xpModifier) || 0;
      const share = xpShare(m);
      const award = Math.floor((Math.floor(perHead * share) * (100 + mod)) / 100);
      awarded += award;
      const tr = document.createElement('tr');
      tr.append(cell(m.name), cell(m.derived?.treasure?.unawardedXp ?? 0, 'num'), cell(`${Math.round(share * 100)}%`, 'num'),
        cell(`${mod > 0 ? '+' : ''}${mod}%`, 'num'), cell(award, 'num'), cell(`${Math.round(lootShare(m) * 100)}%`, 'num'));
      return tr;
    }));
    $('t-treasure').textContent = treasure;
    $('t-award').textContent = awarded;
    $('award').disabled = !isGm || members.length === 0 || total <= 0;
  }

  async function renderLedger() {
    const list = $('ledger');
    let ledger = [];
    try { ledger = (await tavern.store.get(`ledger.${party.id}`)) || []; } catch (e) { /* not readable: show none */ }
    list.replaceChildren(...ledger.slice().reverse().slice(0, 10).map((e) => {
      const li = document.createElement('li');
      li.textContent = `${new Date(e.at).toLocaleDateString()}: ${e.total} XP (${e.label ? `${e.label}` : `${e.treasure} treasure, ${e.monster} creatures`})`;
      return li;
    }));
    if (!ledger.length) list.innerHTML = '<li class="muted">None yet.</li>';
  }

  // ---- Travel: mounts (a member's companions) and vehicles (the party's) ----
  const guard = (p) => Promise.resolve(p).catch((e) => say(String(e.message || e)));
  const memberIds = () => (party && party.data.members) || [];
  const companions = () => (party && party.data.companions) || [];
  const mountOf = (memberId) => companions().find((c) => c.role === 'mount' && c.with === memberId);
  const vehicles = () => companions().filter((c) => c.role === 'vehicle' && !c.with);
  const nameOf = (id) => docs.get(id)?.name ?? '(not visible)';
  const listOf = async (type) => { try { return (await tavern.documents.list({ type })) || []; } catch (e) { return []; } };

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

  /** Who holds a mode back: an actor, or a mount (and whose). */
  function limitingText(m) {
    if (!m.limiting) return '—';
    const src = (m.sources || []).find((s) => s.actorId === m.limiting);
    return src && src.for ? `${nameOf(m.limiting)} (${nameOf(src.for)}'s mount)` : nameOf(m.limiting);
  }

  async function setMount(memberId, actorId) {
    const old = mountOf(memberId);
    if (old && old.actorId !== actorId) await tavern.parties.detach(party.id, old.actorId);
    if (actorId) await tavern.parties.attach(party.id, actorId, 'mount', memberId);
  }

  let travelTick = 0;
  async function renderTravel() {
    if (!party) return;
    const tick = ++travelTick;
    const [creatures, wagons] = await Promise.all([listOf('osr.creature'), listOf('osr.vehicle')]);
    const movement = {};
    for (const scale of ['overland', 'exploration']) {
      try { movement[scale] = await tavern.parties.movement(party.id, { scale }); } catch (e) { movement[scale] = null; }
    }
    if (tick !== travelTick) return; // a newer render started meanwhile
    const ed = !!party.editable;
    const ids = memberIds();
    const taken = new Set(companions().map((c) => c.actorId));
    const byName = (a, b) => a.name.localeCompare(b.name);

    $('mounts-body').replaceChildren(...ids.map((id) => {
      const tr = document.createElement('tr');
      tr.dataset.dropTarget = `mount:${id}`;
      const mount = mountOf(id);
      const sel = document.createElement('select');
      sel.disabled = !ed;
      sel.append(new Option('On foot', ''));
      for (const c of creatures.slice().sort(byName)) {
        if (ids.includes(c.id) || (taken.has(c.id) && c.id !== mount?.actorId)) continue;
        sel.append(new Option(c.name, c.id));
      }
      if (mount && ![...sel.options].some((o) => o.value === mount.actorId)) sel.append(new Option(nameOf(mount.actorId), mount.actorId));
      sel.value = mount ? mount.actorId : '';
      sel.addEventListener('change', () => guard(setMount(id, sel.value)));
      const mc = document.createElement('td');
      mc.append(sel);
      if (mount && docs.get(mount.actorId)) {
        const open = document.createElement('button');
        open.type = 'button'; open.className = 'link'; open.textContent = ' Open'; open.title = "Open the mount's sheet";
        open.addEventListener('click', () => tavern.sheet.open(mount.actorId).catch(() => undefined));
        mc.append(open);
      }
      tr.append(cell(nameOf(id)), cell(overland(docs.get(id)), 'num'), mc, cell(mount ? overland(docs.get(mount.actorId)) : '—', 'num'));
      return tr;
    }));
    if (!ids.length) $('mounts-body').innerHTML = '<tr><td colspan="4" class="muted">No members yet.</td></tr>';

    const vs = vehicles();
    $('vehicles-body').replaceChildren(...vs.map((v) => {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'link'; open.textContent = nameOf(v.actorId);
      open.addEventListener('click', () => tavern.sheet.open(v.actorId).catch(() => undefined));
      name.append(open);
      const rc = document.createElement('td');
      if (ed) {
        const rm = document.createElement('button');
        rm.type = 'button'; rm.className = 'link'; rm.textContent = 'Remove';
        rm.addEventListener('click', () => guard(tavern.parties.detach(party.id, v.actorId)));
        rc.append(rm);
      }
      tr.append(name, cell(overland(docs.get(v.actorId)), 'num'), rc);
      return tr;
    }));
    if (!vs.length) $('vehicles-body').innerHTML = '<tr><td colspan="3" class="muted">None: the party walks or rides.</td></tr>';
    const add = $('vehicle-add');
    add.replaceChildren(new Option(wagons.length ? 'Add a vehicle…' : 'No vehicles to add', ''),
      ...wagons.filter((w) => !taken.has(w.id)).sort(byName).map((w) => new Option(w.name, w.id)));
    add.disabled = !ed;
    add.hidden = !ed;

    const rows = [];
    for (const [scale, label] of [['overland', 'Overland'], ['exploration', 'Exploration']]) {
      const modes = (movement[scale] && movement[scale].modes) || [];
      if (!modes.length) rows.push([label, 'Not counted', '—', 'No one in the party has a speed here']);
      modes.forEach((m, i) => rows.push([i ? '' : label, `${m.label}${i ? '' : ' (default)'}`, modeSpeed(scale, m), limitingText(m)]));
    }
    rows.push(['Encounter', 'Members move one by one', '—', '—']);
    $('modes-body').replaceChildren(...rows.map(([a, b, c, d]) => {
      const tr = document.createElement('tr');
      tr.append(cell(a), cell(b), cell(c, 'num'), cell(d));
      return tr;
    }));
  }

  $('vehicle-add').addEventListener('change', () => {
    const id = $('vehicle-add').value;
    if (id) guard(tavern.parties.attach(party.id, id, 'vehicle'));
  });

  /** Add an actor to the party's members, as core's party view does (no repeats; at most 100). */
  async function addMember(actorId) {
    const ids = memberIds();
    if (ids.includes(actorId)) return say(`${nameOf(actorId) === '(not visible)' ? 'They are' : `${nameOf(actorId)} is`} already a member.`);
    if (ids.length >= 100) return say('A party has at most 100 members.');
    const companion = companions().find((c) => c.actorId === actorId);
    if (companion) await tavern.parties.detach(party.id, actorId); // a mount becoming a member
    await tavern.documents.update(party.id, [{ op: 'set', path: 'members', value: [...ids, actorId] }]);
    say('');
  }

  tavern.sheet.onDrop((dropped) => {
    if (!party || !party.editable) return say("You can't change this party.");
    const target = String(dropped.target || '');
    if (dropped.type === 'osr.vehicle') return guard(tavern.parties.attach(party.id, dropped.id, 'vehicle'));
    if (target.startsWith('mount:') && dropped.type === 'osr.creature') {
      if (memberIds().includes(dropped.id)) return say("A member can't be someone's mount.");
      return guard(setMount(target.slice('mount:'.length), dropped.id));
    }
    if (dropped.type === 'osr.character' || dropped.type === 'osr.creature') return guard(addMember(dropped.id));
    return say('Drop a character or creature to add them to the party, a creature on a member\'s row (Travel) to mount them, or a vehicle to add it.');
  });

  function renderAll() {
    $('title').textContent = party.name;
    renderMembers(); renderRetainers(); renderXp(); renderLedger();
    renderTravel().catch((e) => say(String(e.message || e)));
  }

  /** Watch the members, and the mounts and vehicles travelling with them (their speeds). */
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
    party = doc;
    watchMembers([...new Set([...(doc.data.members || []), ...((doc.data.companions || []).map((c) => c.actorId))])]);
    renderAll();
  });
  tavern.viewer?.get?.().then((v) => { isGm = v && v.role === 'gm'; renderXp(); }).catch(() => undefined);

  document.querySelectorAll('nav.tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('nav.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      for (const id of ['members', 'retainers', 'travel', 'xp']) $(id).hidden = id !== b.dataset.tab;
    }));
  $('monster-xp').addEventListener('input', renderXp);
  $('award').addEventListener('click', async () => {
    const monster = Math.max(0, Number($('monster-xp').value) || 0);
    if (!(await tavern.ui.confirm('Award this experience to the party? Treasure will be banked.', { ok: 'Award' }))) return;
    $('award').disabled = true;
    try {
      const r = await tavern.actions.run('award-xp', { monsterXp: monster });
      say(r && r.error ? r.error : `Awarded ${r.total} XP.`);
      $('monster-xp').value = 0;
    } catch (e) { say(String(e.message || e)); }
    renderXp();
  });
})();
