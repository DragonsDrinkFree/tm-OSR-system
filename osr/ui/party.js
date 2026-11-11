// The party sheet: Members, Retainers (per-retainer XP/loot split, kept in the party's own flags),
// and XP & Treasure (preview; the award itself is the `award-xp` rules action).
(() => {
  const $ = (id) => document.getElementById(id);
  const SHARES = ['full', '4/5', '3/4', '2/3', '3/5', '1/2', '2/5', '1/3', '1/4', '1/5', 'none'];
  const VALUE = { none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5, '3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1 };
  let party = null;
  let members = [];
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

  function renderAll() {
    $('title').textContent = party.name;
    renderMembers(); renderRetainers(); renderXp(); renderLedger();
  }

  function watchMembers(ids) {
    const key = ids.join(',');
    if (key === watched) return;
    watched = key;
    if (stop) stop();
    stop = tavern.documents.subscribe(ids, (docs) => {
      members = docs.filter((d) => d && d.type === 'osr.character');
      renderAll();
    });
  }

  tavern.sheet.subscribe((doc) => {
    party = doc;
    watchMembers(doc.data.members || []);
    renderAll();
  });
  tavern.viewer?.get?.().then((v) => { isGm = v && v.role === 'gm'; renderXp(); }).catch(() => undefined);

  document.querySelectorAll('nav.tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('nav.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      for (const id of ['members', 'retainers', 'xp']) $(id).hidden = id !== b.dataset.tab;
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
