// A section of the Sessions window: what the session's party was awarded in experience while it ran.
// Reads the package store's ledger (written by the `award-xp` action). The page's `#` is the session id.
(async () => {
  const $ = (id) => document.getElementById(id);
  const sessionId = decodeURIComponent((location.hash || '').replace(/^#/, ''));
  try {
    const session = sessionId ? await tavern.sessions.get(sessionId) : await tavern.sessions.active();
    if (!session || !session.data.partyId) { $('summary').textContent = 'This session has no party.'; return; }
    const ledger = ((await tavern.store.get('ledger')) || {})[session.data.partyId] || [];
    const mine = ledger.filter((e) => e.session === session.id);
    const total = mine.reduce((n, e) => n + e.total, 0);
    $('summary').textContent = mine.length ? `${total} XP awarded in this session.` : 'No experience awarded in this session yet.';
    $('entries').replaceChildren(...mine.map((e) => {
      const li = document.createElement('li');
      li.textContent = `${e.total} XP (${e.treasure} treasure, ${e.monster} creatures): ` + e.split.map((s) => `${s.name} ${s.xp}`).join(', ');
      return li;
    }));
  } catch (err) { $('summary').textContent = 'Experience could not be read.'; console.error(err); }
})();
