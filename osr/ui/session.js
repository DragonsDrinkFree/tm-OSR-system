// A section of the Sessions window: the experience the session's party was awarded while it ran (to
// its pool, still waiting or since distributed) and what was distributed. Reads the package store's
// `xpPool` and `ledger` (written by the `award-xp` and `distribute-xp` actions). `#` is the session id.
(async () => {
  const $ = (id) => document.getElementById(id);
  const sessionId = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  try {
    const session = sessionId ? await tavern.sessions.get(sessionId) : await tavern.sessions.active();
    if (!session || !session.data.partyId) { $('summary').textContent = 'This session has no party.'; return; }
    const partyId = session.data.partyId;
    const ledger = ((await tavern.store.get('ledger')) || {})[partyId] || [];
    const pool = ((await tavern.store.get('xpPool')) || {})[partyId] || [];
    const li = (text) => { const n = document.createElement('li'); n.textContent = text; return n; };
    // Awards made in this session: waiting in the pool, or inside a distribution since.
    const awards = [...ledger.flatMap((e) => (e.awards || []).map((a) => ({ ...a, done: true }))), ...pool].filter((a) => a.session === session.id);
    const dealt = ledger.filter((e) => e.session === session.id);
    const awarded = awards.reduce((n, a) => n + a.xp, 0) + dealt.filter((e) => !e.awards).reduce((n, e) => n + e.total, 0);
    const parts = [];
    if (awarded) parts.push(`${awarded} XP awarded`);
    if (dealt.some((e) => e.awards)) parts.push(`${dealt.filter((e) => e.awards).reduce((n, e) => n + e.total, 0)} XP distributed`);
    $('summary').textContent = parts.length ? `${parts.join(', ')} in this session.` : 'No experience awarded in this session yet.';
    $('entries').replaceChildren(
      ...awards.map((a) => li(`Awarded ${a.xp} XP${a.label ? ` for ${a.label}` : ''}${a.done ? '' : ' (waiting)'}`)),
      ...dealt.map((e) => li(e.awards
        ? `Distributed ${e.total} XP (${e.treasure} treasure, ${e.monster} awarded): ${e.split.map((s) => `${s.name} ${s.xp}`).join(', ')}`
        : `${e.total} XP${e.label ? ` for ${e.label}` : ` (${e.treasure} treasure, ${e.monster} creatures)`}: ${e.split.map((s) => `${s.name} ${s.xp}`).join(', ')}`)));
  } catch (err) { $('summary').textContent = 'Experience could not be read.'; console.error(err); }
})();
