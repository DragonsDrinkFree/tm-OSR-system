// The party sheet: Members, Retainers, Travel and XP & Treasure.
// - Retainers and mounts are core companions (TM ADR 0115), each with the member they belong to:
//   role `retainer`, `mount` (the member's Default ride, which the party's Mounted travel counts)
//   or `spare` (their other mounts and vehicles). They aren't members, so the main party is the
//   members alone. Roles are declared in tavern.json `party.roles`; travel in `movement.party`.
// - What the party's companions mean to the game is kept in the party's own flags (`flags.osr`):
//   `retainers` (each retainer's XP and loot share; their Loyalty is the actor's own, plan 011: the GM's
//   `retainer` add-on data, and for players `flags.osr.loyalty` when Home Brew shows it), `mounted` (On foot or Mounted), `aboard`
//   (rider → the vehicle they're seated in) and `teams` (draft animal → the vehicle it pulls).
// - XP & Treasure: the GM awards XP to the party's pool (`award-xp`, `unaward-xp`; the pool is the
//   package store's `xpPool`), then pays the pool and the members' treasure out at once
//   (`distribute-xp`, with the coins still earning XP shared by loot share if asked). The tab previews
//   the split. Share coins (`share-coins`): anyone shares money from a purse they may spend, by loot share.
// - The same page is the GM console's Party tab (party-tab.html, `<body data-console>`; TM ADR 0174):
//   there it has no document of its own, so it follows the campaign's active party, and its actions
//   name the party (`partyId`), which the rules take from a GM.
import * as T from '../shared/travel.js'; // who rides what when Mounted
import { shareCoins, coinTransfers, valueText } from '../shared/currency.js'; // loot shares, as the rules work them
import { PARTY_BODY } from './party-body.js';
import { RETAINER_ADDON, retainerDataOf, reachedEmployer, LOYALTY_MIN, LOYALTY_MAX, retainersOf as retainerRulesOf } from '../shared/retainers.js';

document.querySelector('main').innerHTML = PARTY_BODY;
/** The GM console's Party tab, rather than a party's sheet. */
const CONSOLE = document.body.hasAttribute('data-console');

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
  let denoms = []; // core's coins: [{ id, rate }], smallest first
  const mine = new Map(); // actor id → whether the viewer may spend their coins
  /** Member groups the viewer has folded (`retainers:<id>`, `mounts:<id>`); kept across renders. */
  const folded = new Set();
  let retainerRules = retainerRulesOf(null); // Home Brew ▸ Characters ▸ Retainers
  let synced = ''; // the party whose retainers a GM's visit has set up
  let loyaltyAdjust = 0; // the GM's adjustment for the next Loyalty checks (Retainers tab), kept across renders

  const say = (text) => { $('status').textContent = text; };
  /** One of the party's actions; on the console it names the party, having no document of its own. */
  const run = (id, args = {}) => tavern.actions.run(id, CONSOLE && party ? { ...args, partyId: party.id } : args);
  const guard = (p) => Promise.resolve(p).catch((e) => say(String(e.message || e)));
  const cell = (text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; };
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const osrFlags = () => (party && party.flags && party.flags.osr) || {};
  const splits = () => ({ ...(osrFlags().retainers || {}) });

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
  const nameOf = (id) => docs.get(id)?.name ?? '(not visible)';
  /** Marked a retainer before retainers were companions: still a member, flagged in the split table. */
  const legacyRetainers = () => memberIds().filter((id) => splits()[id]?.retainer);
  /** A retainer's share (or a legacy one's); anyone else's is full. */
  const isRetainer = (id) => companionOf(id)?.role === 'retainer' || !!splits()[id]?.retainer;
  const xpShare = (id) => (isRetainer(id) ? VALUE[splits()[id]?.xpShare ?? 'full'] ?? 1 : 1);
  const lootShare = (id) => (isRetainer(id) ? VALUE[splits()[id]?.lootShare ?? 'full'] ?? 1 : 1);
  /** Who shares the loot: members and their retainers, characters or creatures (as the rules count them). */
  const lootPeople = () => [...new Set([...memberIds(), ...companions().filter((c) => c.role === 'retainer' && memberIds().includes(c.with)).map((c) => c.actorId)])]
    .map((id) => docs.get(id)).filter((d) => d && ACTOR_TYPES.includes(d.type));
  const rateOf = (den) => denoms.find((d) => d.id === den)?.rate ?? 0;
  const coinsValue = (byDen) => Object.entries(byDen || {}).reduce((n, [den, q]) => n + rateOf(den) * (Number(q) || 0), 0);
  const money = (v) => valueText(v, denoms);
  /** A coin picker: core's denominations, `chosen` picked; `upTo` leaves out anything bigger. */
  function fillDenoms(sel, chosen, upTo = Infinity) {
    const keep = sel.value;
    sel.replaceChildren(...denoms.filter((d) => d.rate <= upTo).slice().reverse().map((d) => new Option(d.id, d.id)));
    sel.value = [keep, chosen].find((v) => denoms.some((d) => d.id === v && d.rate <= upTo)) ?? sel.options[0]?.value ?? '';
  }
  /** A ride's kind, by what it is: a vehicle's a Vehicle, anything else a Mount. */
  const kindOf = (actorId) => (docs.get(actorId)?.type === 'osr.vehicle' ? 'vehicle' : 'mount');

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
      // Loyalty: the GM's to change; players see it only when Home Brew shows it (the rules copy it then).
      const loyaltyShown = isGm || rs.some((r) => typeof docs.get(r.actorId)?.flags?.osr?.loyalty === 'number');
      table.append(el('thead', { innerHTML: `<tr><th>Name</th><th>XP share</th><th>Loot share</th>${loyaltyShown ? '<th title="2d6 at or under it to pass a Loyalty check">Loyalty</th>' : ''}<th></th></tr>` }));
      const body = el('tbody');
      for (const r of rs) {
        const sp = splits()[r.actorId] || {};
        const character = docs.get(r.actorId)?.type === 'osr.character';
        const tr = el('tr');
        tr.append(el('td', {}, openLink(r.actorId)),
          character ? el('td', {}, shareSelect(sp.xpShare ?? 'full', (v) => saveSplit(r.actorId, { xpShare: v }))) : cell('—', 'muted'),
          el('td', {}, shareSelect(sp.lootShare ?? 'full', (v) => saveSplit(r.actorId, { lootShare: v }))),
          ...(loyaltyShown ? [loyaltyCell(r.actorId, id)] : []),
          el('td', {}, party.editable ? removeLink(() => tavern.parties.detach(party.id, r.actorId), 'Take them out of the party, with their mounts') : ''));
        if (!character) tr.title = 'Only characters earn experience.';
        body.append(tr);
      }
      table.append(body);
      return memberGroup(`retainers:${id}`, id, `retainer:${id}`, summary, [table]);
    });
    $('retainers-groups').replaceChildren(...groups);
    if (!groups.length && !legacy.length) $('retainers-groups').innerHTML = '<p class="muted">No members yet.</p>';
    renderLoyaltyBar();
  }

  /** Every retainer of the party's members, as the Retainers tab lists them. */
  const allRetainerIds = () => memberIds().flatMap((id) => retainersOf(id).map((r) => r.actorId));

  /** Loyalty checks, the GM's: one or several retainers, the bar's adjustment for all of them. */
  function loyaltyCheck(actorIds) {
    if (!actorIds.length) return Promise.resolve();
    say('');
    return guard(run('loyalty-check', { actorIds, adjust: loyaltyAdjust }).then((r) => {
      if (r && r.error) return say(r.error);
      const rs = (r && r.results) || [];
      const failed = rs.filter((x) => x.passed === false).map((x) => x.name);
      if (rs.length > 1) say(failed.length ? `Loyalty: ${failed.join(', ')} failed.` : `Loyalty: all ${rs.length} stayed loyal.`);
    }));
  }

  /** The Retainers tab's Loyalty check bar (GM only): an adjustment, and a roll for every retainer. */
  function renderLoyaltyBar() {
    const bar = $('retainers-check');
    const ids = isGm ? allRetainerIds() : [];
    bar.hidden = !ids.length;
    if (!ids.length) return bar.replaceChildren();
    const adjust = el('input', { type: 'number', step: 1, value: loyaltyAdjust, className: 'loyalty-input', title: 'Added to each retainer\'s Loyalty for these checks' });
    adjust.addEventListener('input', () => { loyaltyAdjust = Math.trunc(Number(adjust.value)) || 0; });
    const all = el('button', { type: 'button', textContent: `Roll for all ${ids.length}`, title: 'A Loyalty check for every retainer in the party' });
    all.addEventListener('click', () => loyaltyCheck(allRetainerIds()));
    bar.replaceChildren(el('div', { className: 'row' },
      el('strong', { textContent: 'Loyalty check' }),
      el('label', {}, 'Adjust ', adjust),
      all,
      el('span', { className: 'muted', textContent: `2d6 at or under Loyalty (plus the adjustment). 🎲 by a score rolls for that retainer alone. ${retainerRules.visible ? 'Posted to chat.' : 'Rolled privately.'}` })));
  }

  /**
   * A retainer's Loyalty: the GM's number (the same score as the Retainer panel on their sheet), or
   * the players' read-only copy. Marked when Home Brew has retainers leave on reaching their
   * employer's level and they have.
   */
  function loyaltyCell(actorId, employerId) {
    const doc = docs.get(actorId);
    const td = el('td');
    if (isGm) {
      const score = retainerDataOf(doc?.flags?.osr?.addons?.[RETAINER_ADDON]).loyalty;
      const input = el('input', { type: 'number', min: LOYALTY_MIN, max: LOYALTY_MAX, step: 1, value: score, className: 'loyalty-input', title: 'Their Loyalty (also on the Retainer panel of their sheet)' });
      input.addEventListener('change', () => guard(run('retainer-set', { actorId, loyalty: Number(input.value) }).then((r) => say(r && r.error ? r.error : ''))));
      const roll = el('button', { type: 'button', className: 'link', textContent: ' 🎲', title: 'Roll a Loyalty check for them (with the adjustment above)' });
      roll.addEventListener('click', () => loyaltyCheck([actorId]));
      td.append(input, roll);
    } else {
      const v = doc?.flags?.osr?.loyalty;
      td.textContent = typeof v === 'number' ? String(v) : '—';
    }
    const employer = docs.get(employerId);
    if (retainerRules.leaves && doc?.type === 'osr.character' && employer?.type === 'osr.character' && reachedEmployer(doc.derived?.level, employer.derived?.level)) {
      td.append(el('span', { className: 'muted', textContent: ' ⚠', title: `Has reached ${employer.name}'s level: they leave to make their own way` }));
    }
    return td;
  }

  /** A GM's first look at a party: retainers made before the Retainer button get it (rules: `retainer-sync`). */
  function syncRetainers() {
    if (!isGm || !party || synced === party.id) return;
    synced = party.id;
    if ((party.data.companions || []).some((c) => c.role === 'retainer')) guard(run('retainer-sync'));
  }

  function renderPool() {
    const awarded = pool.reduce((n, e) => n + e.xp, 0);
    $('pool-body').replaceChildren(...pool.map((e) => {
      const remove = el('button', { type: 'button', className: 'link', textContent: 'Remove', title: 'Take this award back' });
      remove.addEventListener('click', async () => {
        if (!(await tavern.ui.confirm(`Take back ${e.xp} XP${e.label ? ` for ${e.label}` : ''}?`, { ok: 'Remove' }))) return;
        guard(run('unaward-xp', { id: e.id }).then((r) => say(r && r.error ? r.error : '')));
      });
      return el('tr', {}, cell(new Date(e.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })), cell(e.label || '—', e.label ? '' : 'muted'),
        cell(e.xp, 'num'), el('td', {}, isGm ? remove : ''));
    }));
    if (!pool.length) $('pool-body').innerHTML = '<tr><td colspan="4" class="muted">Nothing awarded since the last distribution.</td></tr>';
    $('t-pool').textContent = awarded;
    return awarded;
  }

  /** Distribute coins, previewed: the coins still earning XP on the characters, by loot share. */
  function coinPlan() {
    if (!$('dist-coins').checked || !denoms.length) return null;
    const people = lootPeople();
    const held = Object.fromEntries(people.map((p) => [p.id, p.type === 'osr.character' ? coinsValue(p.derived?.treasure?.owedCoins) : 0]));
    const found = Object.values(held).reduce((n, v) => n + v, 0);
    const { amounts, left } = shareCoins(found, people.map((p) => ({ id: p.id, share: lootShare(p.id) })), rateOf($('dist-split').value) || 1);
    return { people, held, found, amounts, left, moves: coinTransfers(held, amounts).length };
  }

  function renderXp() {
    const awardedXp = renderPool();
    // Members and their character retainers share it.
    const earners = [...members, ...companions().filter((c) => c.role === 'retainer').map((c) => docs.get(c.actorId)).filter((d) => d && d.type === 'osr.character')];
    const treasure = earners.reduce((n, m) => n + (m.derived?.treasure?.unawardedXp ?? 0), 0);
    const total = treasure + awardedXp;
    const perHead = Math.floor(total / Math.max(1, earners.length));
    const plan = isGm ? coinPlan() : null;
    let awarded = 0;
    const row = (m, xpCells) => {
      const boss = companionOf(m.id)?.with;
      const tr = el('tr');
      tr.append(cell(boss ? `${m.name} (${nameOf(boss)}'s retainer)` : m.name), ...xpCells, cell(`${Math.round(lootShare(m.id) * 100)}%`, 'num'));
      if (plan) {
        const c = cell(plan.amounts[m.id] ? money(plan.amounts[m.id]) : '—', 'num');
        if (plan.held[m.id]) c.title = `Holds ${money(plan.held[m.id])} still earning XP`;
        tr.append(c);
      }
      return tr;
    };
    const rows = earners.map((m) => {
      const share = xpShare(m.id);
      const award = Math.floor(perHead * share);
      awarded += award;
      return row(m, [cell(m.derived?.treasure?.unawardedXp ?? 0, 'num'), cell(`${Math.round(share * 100)}%`, 'num'), cell(award, 'num')]);
    });
    // Creatures (members, retainers) take a loot share of the coins, not XP.
    if (plan) rows.push(...plan.people.filter((p) => p.type !== 'osr.character').map((p) => row(p, [cell('—', 'muted num'), cell('—', 'muted num'), cell('—', 'muted num')])));
    $('xp-body').replaceChildren(...rows);
    $('th-coins').hidden = $('t-coins').hidden = !plan;
    $('t-coins').textContent = plan ? money(plan.found) : '';
    $('t-treasure').textContent = treasure;
    $('t-award').textContent = awarded;
    $('t-sum').textContent = total > 0 ? `${total} XP: ${awardedXp} awarded, ${treasure} from treasure.` : 'Nothing to distribute.';
    $('coins-row').hidden = !isGm || !denoms.length;
    $('coins-sum').textContent = !plan ? '' : plan.found ? `${money(plan.found)} still earning XP: ${plan.moves ? `${plan.moves} payment${plan.moves === 1 ? '' : 's'}` : 'nothing to move'}${plan.left ? `, ${money(plan.left)} doesn't split evenly and stays put` : ''}.` : 'No coins still earning XP.';
    $('award-row').hidden = !isGm;
    $('award').disabled = !isGm || !(Math.floor(Number($('award-xp').value)) > 0);
    $('distribute').disabled = !isGm || earners.length === 0 || total <= 0;
    renderShare();
  }

  // ---- Share coins: money from selling treasure, shared out from one purse ----
  function renderShare() {
    const people = lootPeople();
    const from = $('share-from');
    const can = people.filter((p) => isGm || mine.get(p.id));
    const keep = from.value;
    from.replaceChildren(...can.map((p) => new Option(p.name, p.id)));
    if (can.some((p) => p.id === keep)) from.value = keep;
    $('share-row').hidden = !denoms.length;
    if (!denoms.length) { $('share-preview').textContent = ''; return; }
    if (!$('share-den').options.length) fillDenoms($('share-den'), 'gp');
    fillDenoms($('share-split'), $('share-den').value, rateOf($('share-den').value));
    const giver = docs.get(from.value);
    const n = Math.floor(Number($('share-amount').value));
    const value = n > 0 ? n * rateOf($('share-den').value) : 0;
    let note = '';
    let ok = false;
    if (!can.length) note = "None of the party's people are yours to share from.";
    else if (!giver) note = '';
    else {
      const has = giver.type === 'osr.character' ? coinsValue(giver.derived?.treasure?.coins) : null;
      const holds = has === null ? '' : `${giver.name} holds ${money(has)}.`;
      if (!value) note = holds;
      else if (has !== null && has < value) note = `${holds} Not enough to share ${n} ${$('share-den').value}.`;
      else {
        const { amounts, left } = shareCoins(value, people.map((p) => ({ id: p.id, share: lootShare(p.id) })), rateOf($('share-split').value) || 1);
        const others = people.filter((p) => p.id !== giver.id && amounts[p.id] > 0);
        ok = others.length > 0;
        note = ok ? `${others.map((p) => `${p.name} ${money(amounts[p.id])}`).join(' · ')}; ${giver.name} keeps ${money((amounts[giver.id] ?? 0) + left)}.`
          : `That doesn't make a whole ${$('share-split').value} each: split it into smaller coins.`;
      }
    }
    $('share-preview').textContent = note;
    $('share').disabled = !ok;
  }

  /** Whose coins the viewer may share: theirs (edit or owner), a GM's anyone's. */
  async function refreshMine(ids) {
    if (isGm) return;
    const levels = await Promise.all(ids.map((id) => Promise.resolve(tavern.documents.accessOf?.(id)).catch(() => null)));
    ids.forEach((id, i) => { const a = levels[i]; mine.set(id, ['edit', 'owner'].includes(typeof a === 'string' ? a : a?.level)); });
    renderShare();
  }

  async function renderLedger() {
    const list = $('ledger');
    let ledger = [];
    try { ledger = ((await tavern.store.get('ledger')) || {})[party.id] || []; } catch (e) { /* not readable: show none */ }
    list.replaceChildren(...ledger.slice().reverse().slice(0, 10).map((e) => {
      const li = document.createElement('li');
      const why = e.awards ? `${e.treasure} treasure, ${e.monster} awarded${e.awards.length ? `: ${e.awards.map((a) => `${a.xp}${a.label ? ` ${a.label}` : ''}`).join(', ')}` : ''}`
        : e.label || `${e.treasure} treasure, ${e.monster} creatures`;
      const coins = e.coins?.found ? `; ${e.coins.text} in coins shared` : '';
      li.textContent = `${new Date(e.at).toLocaleDateString()}: ${e.total} XP (${why})${coins}`;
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

  /** A member's own pace on a scale (exploring, or overland miles / Travel Points); null if unknown. */
  function paceOf(scale, doc) {
    const s = doc && doc.derived && doc.derived.speeds;
    if (!s) return null;
    const n = scale === 'exploration' ? s.exploration : s.rules === 'dolmenwood' ? s.travelPoints : s.miles;
    return typeof n === 'number' ? n : null;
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
    if (actorId && (osrFlags().teams || {})[actorId]) await harness(actorId, null); // back from the vehicle it pulled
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

  const isMounted = () => !!osrFlags().mounted;
  /** Who rides what when Mounted (shared/travel.js), as this viewer sees the actors. */
  const plan = () => T.travelPlan(party, (id) => docs.get(id) ?? null);
  const listOf = (names) => (names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and '));

  /** The party's On foot / Mounted switch, and who'd hold a Mounted party to walking pace. */
  function renderMounted(p) {
    const mounted = isMounted();
    for (const r of document.querySelectorAll('input[name="party-mounted"]')) { r.checked = r.value === (mounted ? 'mounted' : 'foot'); r.disabled = !party.editable; }
    const walk = p.riders.filter((r) => r.ride === 'foot');
    const stuck = walk.filter((r) => r.vehicle).map((r) => nameOf(r.id));
    const bare = walk.filter((r) => !r.vehicle).map((r) => nameOf(r.id));
    const why = [bare.length ? `${listOf(bare)} ${bare.length === 1 ? 'has' : 'have'} no mount or seat` : '', stuck.length ? `${listOf(stuck)} ${stuck.length === 1 ? 'is' : 'are'} aboard a vehicle that isn't ready` : ''].filter(Boolean);
    $('mounted-note').textContent = mounted
      ? (walk.length ? `${why.join('; ')}: walking, so the party goes at their pace.` : 'Everyone rides: on their Default mount, or aboard a vehicle.')
      : `Everyone walks.${memberIds().length && !walk.length ? ' Everyone has a mount or a seat for when the party goes Mounted.' : ''}`;
  }

  // ---- vehicles: who's aboard, and the draft animals that pull them ----

  /** Seat a rider in a vehicle (null: unseat them). */
  const seat = (riderId, vehicleId) => {
    const next = { ...(osrFlags().aboard || {}) };
    if (vehicleId) next[riderId] = vehicleId; else delete next[riderId];
    return saveFlags({ aboard: next });
  };
  /** Harness an animal to a vehicle (null: unharness it). */
  const harness = (animalId, vehicleId) => {
    const next = { ...(osrFlags().teams || {}) };
    if (vehicleId) next[animalId] = vehicleId; else delete next[animalId];
    return saveFlags({ teams: next });
  };
  /**
   * Lend one of a rider's mounts to a vehicle as a draft animal: it stays theirs (their spare), so
   * they can reclaim it. If it was their Default, their next mount becomes it.
   */
  async function lendAsDraft(riderId, animalId, vehicleId) {
    if (defaultRide(riderId)?.actorId === animalId) {
      const next = ridesOf(riderId).find((c) => c.actorId !== animalId && !(osrFlags().teams || {})[c.actorId] && docs.get(c.actorId)?.type !== 'osr.vehicle');
      await tavern.parties.attach(party.id, animalId, 'spare', riderId);
      if (next) await tavern.parties.attach(party.id, next.actorId, 'mount', riderId);
    }
    await harness(animalId, vehicleId);
    say('');
  }
  /** Take a lent mount back from its vehicle: their Default again if they're left with none. */
  async function reclaim(riderId, animalId) {
    await harness(animalId, null);
    if (!defaultRide(riderId)) await tavern.parties.attach(party.id, animalId, 'mount', riderId);
    say('');
  }

  /** A creature dropped on a vehicle: into the party as its draft animal if it isn't with it already, then harnessed. */
  async function addDraft(vehicleId, actorId) {
    if (memberIds().includes(actorId)) return say("A member can't pull a vehicle.");
    const c = companionOf(actorId);
    if (c && (c.role === 'retainer' || (c.role === 'mount' && c.with))) return say(`${nameOf(actorId)} is someone's Default mount or a retainer: make another their Default first.`);
    if (!c) await tavern.parties.attach(party.id, actorId, 'draft');
    await harness(actorId, vehicleId);
    say('');
  }

  /** A pick list that acts on choosing, then goes back to its prompt. */
  function picker(prompt, options, onPick) {
    const sel = el('select', { disabled: !party.editable || !options.length });
    sel.append(new Option(options.length ? prompt : `${prompt} (none)`, ''), ...options.map(([value, text]) => new Option(text, value)));
    sel.addEventListener('change', () => { const v = sel.value; sel.value = ''; if (v) guard(onPick(v)); });
    return sel;
  }

  /** One vehicle: what it needs, who's aboard, its team, and whether it's ready to go. */
  function vehicleGroup(v, p) {
    const ed = !!party.editable;
    const owner = companionOf(v.id)?.with;
    const flagsAboard = osrFlags().aboard || {};
    const needs = [v.needs.crew ? `crew ${v.needs.crew}` : '', v.seats ? `seats ${v.seats}` : 'seats any number', v.needs.animals ? `${v.needs.animals} draft animal${v.needs.animals === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
    const status = v.ready ? 'Ready' : `Not ready: ${v.problems.join('; ')}`;

    /** A list row: the name (and a note), with its action at the end. */
    const vrow = (id, note, action) => el('li', {}, el('span', { className: 'vrow-name' }, openLink(id), note ? el('span', { className: 'muted', textContent: ` ${note}` }) : ''), action || '');
    /** A section: its heading (with its picker at the end), then its list a row each. */
    const vsection = (label, list, pick) => el('div', { className: 'vsection' }, el('div', { className: 'vsection-head' }, el('strong', { textContent: label }), pick || ''), list);

    const aboard = el('ul', { className: 'vrows' }, ...v.aboard.map((id) => {
      const own = flagsAboard[id] !== v.id; // aboard as their Default, not seated
      return vrow(id, own ? '(their Default)' : '', ed && !own ? removeLink(() => seat(id, null), 'Take them off this vehicle') : '');
    }));
    if (!v.aboard.length) aboard.append(el('li', { className: 'muted', textContent: 'No one.' }));
    const seatable = p.riders.filter((r) => !v.aboard.includes(r.id)).map((r) => [r.id, nameOf(r.id)]);

    const team = el('ul', { className: 'vrows' }, ...v.team.map((id) => {
      const lender = companionOf(id)?.with; // a rider's mount on loan: reclaimable by them
      const lent = lender && p.riders.some((r) => r.id === lender);
      const back = lent ? removeLink(() => reclaim(lender, id), `Give it back to ${nameOf(lender)}`) : removeLink(() => harness(id, null), 'Unharness it (it stays with the party)');
      if (lent) back.textContent = `Return to ${nameOf(lender)}`;
      return vrow(id, lent ? `(${nameOf(lender)}'s)` : '', ed ? back : '');
    }));
    if (!v.team.length) team.append(el('li', { className: 'muted', textContent: v.needs.animals ? 'None yet: drag a creature here.' : 'None needed.' }));
    const riders = new Set(p.riders.map((r) => r.id));
    const busy = new Set([...p.riders.map((r) => defaultRide(r.id)?.actorId).filter(Boolean), ...v.team]);
    const animals = companions().filter((c) => !riders.has(c.actorId) && !busy.has(c.actorId) && docs.get(c.actorId)?.type === 'osr.creature').map((c) => [c.actorId, nameOf(c.actorId)]);

    const body = [
      el('p', { className: `note${v.ready ? '' : ' warn'}`, textContent: `${needs}. ${status}.` }),
      vsection('Aboard', aboard, ed ? picker('Seat…', seatable, (id) => seat(id, v.id)) : ''),
    ];
    // A kind that isn't pulled (a ship) has no team to show.
    if (T.VEHICLE_KINDS[T.vehicleKindOf(docs.get(v.id))].draftAnimals) {
      body.push(vsection('Draft animals', team, ed ? picker('Harness…', animals, (id) => harness(id, v.id)) : ''));
    }
    if (!owner && ed) body.push(el('p', {}, removeLink(() => tavern.parties.detach(party.id, v.id), 'Take it out of the party')));
    const kindLabel = T.VEHICLE_KINDS[T.vehicleKindOf(docs.get(v.id))].label;
    const d = memberGroup(`vehicle:${v.id}`, v.id, `team:${v.id}`, `${overland(docs.get(v.id))} · ${v.ready ? 'ready' : 'not ready'}`, body, { sub: `${kindLabel}, ${owner ? `${nameOf(owner)}'s` : "the party's"}` });
    return d;
  }

  /** A rider's group on the Travel tab: their mounts and vehicles, one of them the Default. */
  function riderGroup(id, sub, p) {
    const ed = !!party.editable;
    const list = ridesOf(id);
    const def = defaultRide(id);
    const table = el('table');
    // Vehicles their creatures can pull (a kind that's pulled), for the Draft column.
    const pulled = p.vehicles.filter((v) => T.VEHICLE_KINDS[T.vehicleKindOf(docs.get(v.id))].draftAnimals && v.id !== id);
    const teams = osrFlags().teams || {};
    const draftCell = (c) => {
      if (docs.get(c.actorId)?.type !== 'osr.creature' || !pulled.length) return cell('—', 'muted');
      const sel = el('select', { disabled: !ed, title: 'Lend it to a vehicle as a draft animal; Their own takes it back' });
      sel.append(new Option('Their own', ''), ...pulled.map((v) => new Option(`Pulls ${nameOf(v.id)}`, v.id)));
      sel.value = teams[c.actorId] && pulled.some((v) => v.id === teams[c.actorId]) ? teams[c.actorId] : '';
      sel.addEventListener('change', () => guard(sel.value ? lendAsDraft(id, c.actorId, sel.value) : reclaim(id, c.actorId)));
      return el('td', {}, sel);
    };
    table.append(el('thead', { innerHTML: '<tr><th>Default</th><th>Name</th><th>Kind</th><th class="num">Pace</th><th>Draft</th><th></th></tr>' }));
    const body = el('tbody');
    const radio = (actorId) => {
      const r = el('input', { type: 'radio', name: `default-${id}`, checked: def?.actorId === actorId, disabled: !ed, title: 'Ridden when the party travels Mounted' });
      r.addEventListener('change', () => { if (r.checked) guard(setDefault(id, actorId)); });
      return r;
    };
    for (const c of list) {
      body.append(el('tr', {}, el('td', {}, radio(c.actorId)), el('td', {}, openLink(c.actorId)), cell(kindOf(c.actorId) === 'vehicle' ? 'Vehicle' : 'Mount'),
        cell(overland(docs.get(c.actorId)), 'num'), draftCell(c), el('td', {}, ed ? removeLink(() => removeRide(id, c.actorId), 'Take it out of the party') : '')));
    }
    table.append(body);
    const foot = `on foot ${overland(docs.get(id))}`;
    const mine = p.riders.find((r) => r.id === id);
    const extra = mine?.vehicle
      ? `Aboard ${nameOf(mine.vehicle)}${mine.ride === 'foot' ? " (not ready: walks)" : ` (${overland(docs.get(mine.vehicle))})`} · ${foot}`
      : def ? `Default: ${nameOf(def.actorId)} (${overland(docs.get(def.actorId))}) · ${foot}` : `No mount · ${foot}`;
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
    const ids = memberIds();
    const p = plan();

    // Each member, then each of their retainers, who ride too (tavern.json `who`, TM ADR 0129).
    renderMounted(p);
    $('mounts-groups').replaceChildren(...ids.flatMap((id) => [riderGroup(id, '', p),
      ...retainersOf(id).map((r) => riderGroup(r.actorId, `${nameOf(id)}'s retainer`, p))]));
    if (!ids.length) $('mounts-groups').innerHTML = '<p class="muted">No members yet.</p>';

    $('vehicles-groups').replaceChildren(...p.vehicles.map((v) => vehicleGroup(v, p)));
    if (!p.vehicles.length) $('vehicles-groups').innerHTML = '<p class="muted">None: drag a vehicle here to add one to the party (or onto a member\'s header, above, as theirs).</p>';

    const rows = [];
    for (const [scale, label] of [['overland', 'Overland'], ['exploration', 'Exploration']]) {
      // As the server works them out, the rules' party.modes hook included (TM F61).
      const modes = (movement[scale] && movement[scale].modes) || [];
      // A member at 0 holds the party at 0, so core doesn't offer the way on foot (TM F102): say who.
      // (Its forced march may still be offered: the penalty comes off after the half again.)
      const paces = scale === 'exploration' ? ['walk'] : ['miles', 'travel-points'];
      const stuck = modes.some((m) => paces.includes(m.id)) ? [] : ids.filter((id) => paceOf(scale, docs.get(id)) === 0);
      if (stuck.length) rows.push([label, modes.length ? 'On foot (forced march only)' : 'On foot (can\'t go)', modeSpeed(scale, { speed: 0, id: docs.get(stuck[0])?.derived?.speeds?.rules === 'dolmenwood' ? 'travel-points' : 'miles' }), stuck.map(nameOf).join(', ')]);
      else if (!modes.length) rows.push([label, 'Not counted', '—', 'No one in the party has a speed here']);
      // The way the party goes: overland, the first mounted way if it's Mounted; else the first offered.
      const goes = scale === 'overland' && isMounted() ? modes.find((m) => m.id.startsWith('mounted')) ?? modes[0] : modes[0];
      modes.forEach((m, i) => rows.push([i || stuck.length ? '' : label, `${m.label}${m === goes ? ' (the party\'s)' : ''}`, modeSpeed(scale, m), limitingText(m)]));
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

  const onDrop = (dropped) => {
    if (!party || !party.editable) return say("You can't change this party.");
    // From an archive (TM F42): a party holds campaign actors, not copies of its own.
    if (dropped.archived) return say(`${dropped.name} is in an archive. Bring them into the campaign first (drag them to the Actors directory), then onto the party.`);
    const target = String(dropped.target || '');
    const [where, memberId] = target.split(':'); // for mounts, the rider: a member or a retainer
    if (where === 'retainer' && memberId && ACTOR_TYPES.includes(dropped.type)) return guard(addRetainer(memberId, dropped.id));
    if (where === 'mount' && memberId && (dropped.type === 'osr.creature' || dropped.type === 'osr.vehicle')) return guard(addRide(memberId, dropped.id));
    if (where === 'team' && memberId) {
      if (!T.VEHICLE_KINDS[T.vehicleKindOf(docs.get(memberId))].draftAnimals) return say(`${nameOf(memberId)} isn't pulled by draft animals.`);
      if (dropped.type === 'osr.creature') return guard(addDraft(memberId, dropped.id));
      return say('Drop a creature on a vehicle to harness it as a draft animal.');
    }
    if (dropped.type === 'osr.vehicle') return guard(tavern.parties.attach(party.id, dropped.id, 'vehicle'));
    if (ACTOR_TYPES.includes(dropped.type)) return guard(addMember(dropped.id));
    return say("Drop a character or creature to add them to the party, onto a member's header (Retainers) to make them a retainer, a creature or vehicle onto a member's header (Travel) as their mount, a creature onto a vehicle as its draft animal, or a vehicle to add it to the party.");
  };
  // A console tab takes drops only if core sends them to it; the party's sheet always does.
  try { (CONSOLE ? tavern.ui?.onDrop : tavern.sheet.onDrop)?.(onDrop); } catch { /* not on this page */ }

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
    refreshMine(ids).catch(() => undefined);
  }

  function showParty(doc) {
    if (party?.id !== doc.id) tavern.store.get('xpPool').then((v) => { pool = (v && Array.isArray(v[doc.id]) ? v[doc.id] : []); renderXp(); }).catch(() => undefined);
    party = doc;
    watchMembers([...new Set([...(doc.data.members || []), ...((doc.data.companions || []).map((c) => c.actorId))])]);
    renderAll();
    syncRetainers();
  }

  if (!CONSOLE) tavern.sheet.subscribe(showParty);
  else {
    // The console: the active party, as the window's header picks it. A page with no document
    // learns whether the viewer may change it by asking (a sheet is told: `editable`).
    const main = document.querySelector('main');
    let seq = 0;
    tavern.parties.subscribe(async (doc) => {
      const mine = ++seq;
      $('no-party').hidden = !!doc;
      main.hidden = !doc;
      if (!doc) { party = null; return; }
      let editable = false;
      try { editable = ['edit', 'owner'].includes(await tavern.documents.accessOf(doc.id)); } catch { editable = false; }
      if (mine !== seq) return;
      showParty({ ...doc, editable });
    });
    const open = el('button', { type: 'button', className: 'console-open', textContent: 'Open the party sheet', title: 'Its own window, where members, retainers and mounts are dragged in' });
    open.addEventListener('click', () => party && tavern.sheet.open(party.id).catch(() => undefined));
    $('title').after(open);
  }
  tavern.viewer?.get?.().then((v) => { isGm = v && v.role === 'gm'; renderXp(); if (party) { renderRetainers(); syncRetainers(); } }).catch(() => undefined);
  tavern.store.subscribe('homebrew', (v) => { retainerRules = retainerRulesOf(v && v.retainers); if (party) renderRetainers(); });
  // Core's coins (the GM's denominations), for the coin pickers and the previews.
  Promise.resolve(tavern.currency?.kinds?.()).then((kinds) => {
    const kind = (kinds || []).find((k) => k.id === 'coin');
    denoms = (kind?.denominations || []).map((d) => ({ id: d.id, rate: Number(d.rate) || 0 })).filter((d) => d.rate > 0);
    fillDenoms($('dist-split'), 'gp');
    fillDenoms($('share-den'), 'gp');
    if (party) renderXp();
  }).catch(() => undefined);
  // The pool and the ledger change without the party changing: follow them.
  tavern.store.subscribe('xpPool', (v) => { pool = (party && v && Array.isArray(v[party.id]) ? v[party.id] : []); if (party) renderXp(); });
  tavern.store.subscribe('ledger', () => { if (party) renderLedger(); });

  document.querySelectorAll('nav.tabs button').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('nav.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      for (const id of ['members', 'retainers', 'travel', 'xp', 'activities']) $(id).hidden = id !== b.dataset.tab;
    }));
  for (const r of document.querySelectorAll('input[name="party-mounted"]')) {
    r.addEventListener('change', () => { if (r.checked && party) guard(saveFlags({ mounted: r.value === 'mounted' }).then(() => say(''))); });
  }
  $('award-xp').addEventListener('input', renderXp);
  async function award() {
    const amount = Math.floor(Number($('award-xp').value));
    if (!(amount > 0)) return;
    $('award').disabled = true;
    try {
      const r = await run('award-xp', { amount, label: $('award-label').value.trim() });
      if (r && r.error) say(r.error);
      else { say(`Awarded ${r.xp} XP to the party: ${r.pending} XP waiting.`); $('award-xp').value = ''; $('award-label').value = ''; }
    } catch (e) { say(String(e.message || e)); }
    renderXp();
  }
  $('award').addEventListener('click', award);
  for (const id of ['award-xp', 'award-label']) $(id).addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); award(); } });
  $('distribute').addEventListener('click', async () => {
    const coins = $('dist-coins').checked;
    const plan = coins ? coinPlan() : null;
    const also = plan?.found ? ` ${money(plan.found)} in coins is shared out by loot share, in whole ${$('dist-split').value}.` : '';
    if (!(await tavern.ui.confirm(`Distribute ${$('t-sum').textContent} Treasure still earning XP is marked XP Awarded.${also}`, { ok: 'Distribute' }))) return;
    $('distribute').disabled = true;
    try {
      const r = await run('distribute-xp', { coins, splitIn: $('dist-split').value });
      say(r && r.error ? r.error : `Distributed ${r.total} XP.${r.coins?.found ? ` Shared ${r.coins.text} in coins.` : ''}${r.failed?.length ? ` Couldn't move: ${r.failed.join('; ')}` : ''}`);
    } catch (e) { say(String(e.message || e)); }
    renderXp();
  });
  for (const id of ['dist-coins', 'dist-split']) $(id).addEventListener('change', renderXp);
  for (const id of ['share-from', 'share-den', 'share-split']) $(id).addEventListener('change', renderShare);
  $('share-amount').addEventListener('input', renderShare);
  $('share').addEventListener('click', async () => {
    const from = $('share-from').value;
    const amount = Math.floor(Number($('share-amount').value));
    const den = $('share-den').value;
    if (!from || !(amount > 0)) return;
    if (!(await tavern.ui.confirm(`${nameOf(from)} shares ${amount} ${den} by loot share: ${$('share-preview').textContent}`, { ok: 'Share' }))) return;
    $('share').disabled = true;
    try {
      const r = await run('share-coins', { from, amount, denomination: den, splitIn: $('share-split').value });
      if (r && r.error) say(r.error);
      else { say(`Shared ${amount} ${den}: ${nameOf(from)} keeps ${r.text?.kept ?? ''}.${r.failed?.length ? ` Couldn't move: ${r.failed.join('; ')}` : ''}`); $('share-amount').value = ''; }
    } catch (e) { say(String(e.message || e)); }
    renderShare();
  });
})();
