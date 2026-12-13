// The Retainer add-on's panel (plan 011; TM ADR 0162), opened from the view bar of a retainer's
// sheet. GMs only (`who: "gm"`): core sends players neither the button nor its data. It shows who
// employs them, their Loyalty (the party sheet's Loyalty column is the same score), a Loyalty check
// and the GM's notes. Every change goes through the rules (`retainer-set`, `loyalty-check`), which
// also keep what players may see of the score in line with Home Brew.
import { homebrewOf } from '../shared/magic.js';
import { RETAINER_ADDON, retainerDataOf, startingLoyalty, reachedEmployer, LOYALTY_MIN, LOYALTY_MAX, LOYALTY_STARTS } from '../shared/retainers.js';
import { esc, guard, toast } from './lib.js';

const root = document.getElementById('rt');
const S = { doc: null, hb: homebrewOf(null), employer: null, employerId: '' };

const data = () => retainerDataOf(S.doc?.flags?.osr?.addons?.[RETAINER_ADDON]);
const levelOf = (d) => Number(d?.derived?.level ?? d?.data?.level) || 0;
const run = (id, args) => guard(tavern.actions.run(id, args)).then((r) => { if (r?.error) toast(r.error); return r; });

/** The employer's document, fetched again only when the employer changes. */
async function loadEmployer(id) {
  if (id === S.employerId) return;
  S.employerId = id;
  S.employer = id ? await Promise.resolve(tavern.documents.get(id)).catch(() => null) : null;
}

function render() {
  if (!S.doc) return;
  const d = data();
  const emp = S.employer;
  const cha = emp?.derived?.abilities?.cha;
  const start = startingLoyalty(cha ? { score: cha.effective, mod: cha.mod } : null, S.hb.retainers.start);
  const leaving = S.hb.retainers.leaves && S.doc.type === 'osr.character' && emp?.type === 'osr.character' && reachedEmployer(levelOf(S.doc), levelOf(emp));
  const notes = root.querySelector('.rt-notes');
  // Typing in the notes: leave them be while the rest redraws.
  const typing = notes && document.activeElement === notes ? { value: notes.value, start: notes.selectionStart, end: notes.selectionEnd } : null;
  root.removeAttribute('aria-busy');
  root.innerHTML = `
    <div><h2>Retainer</h2>
      <div class="rt-sub">${emp ? `Of <button type="button" class="link" data-open="${esc(emp.id)}">${esc(emp.name)}</button>` : d.employerId ? 'Their employer isn\'t visible.' : 'No employer recorded.'}</div></div>
    <div class="rt-section"><span class="rt-title">Loyalty</span>
      <div class="rt-row"><input class="rt-score" type="number" min="${LOYALTY_MIN}" max="${LOYALTY_MAX}" step="1" value="${d.loyalty}" data-loyalty />
        <span class="rt-hint">${cha ? `Starting score from ${esc(emp.name)}'s CHA ${esc(cha.effective)}: ${start}` : 'Starting score: 7'}<br />${esc(LOYALTY_STARTS[S.hb.retainers.start])}</span></div>
      <p class="rt-hint">${S.hb.retainers.visible ? 'Players see this score, read-only.' : 'Only GMs see this score.'} The party sheet's Loyalty column is the same score.</p></div>
    <div class="rt-section"><span class="rt-title">Loyalty check</span>
      <div class="rt-row"><label>Adjust <input class="rt-adjust" type="number" step="1" value="0" data-adjust /></label>
        <button type="button" class="wr-button" data-check>Roll 2d6</button></div>
      <p class="rt-hint">Passed on Loyalty (plus the adjustment) or less: when they face great danger, are given an order they don't like, or are treated badly. ${S.hb.retainers.visible ? 'Posted to chat.' : 'Rolled privately.'}</p></div>
    ${leaving ? `<p class="rt-notice">${esc(S.doc.name)} has reached ${esc(emp.name)}'s level (${levelOf(S.doc)}). In Dolmenwood, they leave to make their own way.</p>` : ''}
    <div class="rt-section"><span class="rt-title">GM notes</span>
      <textarea class="rt-notes" data-notes placeholder="Wage, terms, temperament, grudges… Only GMs see these.">${esc(d.notes)}</textarea></div>`;
  if (typing) {
    const n = root.querySelector('.rt-notes');
    n.value = typing.value;
    n.focus();
    n.setSelectionRange(typing.start, typing.end);
  }
}

root.addEventListener('change', (e) => {
  const t = e.target;
  if (!S.doc) return;
  if ('loyalty' in t.dataset) run('retainer-set', { actorId: S.doc.id, loyalty: Number(t.value) });
  else if ('notes' in t.dataset) run('retainer-set', { actorId: S.doc.id, notes: t.value });
});
root.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t || !S.doc) return;
  if (t.dataset.open) tavern.sheet.open(t.dataset.open).catch(() => undefined);
  else if ('check' in t.dataset) run('loyalty-check', { actorId: S.doc.id, adjust: Number(root.querySelector('[data-adjust]')?.value) || 0 });
});

tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); render(); });
tavern.sheet.subscribe(async (doc) => {
  S.doc = doc;
  await loadEmployer(data().employerId);
  render();
});
