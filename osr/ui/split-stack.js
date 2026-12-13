// The Split popover (a page dialog, TM ADR 0070/0125), drawn as the sheet's item card, opened from an inventory item's card when it holds
// more than one. Two stacks that always add up to the whole: either number, or the slider between
// them, sets both. It answers `{ amount }`, the new stack's size (the rules' `split-stack` makes it);
// closing it splits nothing.
import { esc, guard, icon } from './lib.js';

const root = document.getElementById('ss');

async function main() {
  const args = (await tavern.ui.args()) ?? {};
  const total = Math.trunc(Number(args.quantity) || 0);
  if (total < 2) {
    root.textContent = 'There is only one: nothing to split.';
    root.removeAttribute('aria-busy');
    return;
  }
  const max = total - 1;
  let amount = Math.floor(total / 2);

  root.innerHTML = `<div class="item-card">
    <div class="item-card-info">
      <div class="item-card-line"><span class="ss-name">${esc(args.name || 'Stack')}</span><span class="card-stat"><span class="card-label">Total</span>${total}</span></div>
      <div class="ss-split">
        <input id="ss-keep" type="number" min="1" max="${max}" step="1" aria-label="This stack" />
        <input id="ss-range" type="range" min="1" max="${max}" step="1" aria-label="Split point" />
        <input id="ss-new" type="number" min="1" max="${max}" step="1" aria-label="New stack" />
      </div>
      <div class="ss-labels"><span class="card-label">This stack</span><span class="card-label">New stack</span></div>
    </div>
    <div class="item-card-actions"><a id="ss-ok">${icon('split')} Split</a><a id="ss-cancel">${icon('times')} Cancel</a></div>
  </div>`;
  root.removeAttribute('aria-busy');

  const keep = document.getElementById('ss-keep');
  const made = document.getElementById('ss-new');
  const range = document.getElementById('ss-range');
  // The slider runs from "keep 1" (left) to "keep all but 1" (right): its value is what stays.
  const show = (except) => {
    if (except !== keep) keep.value = String(total - amount);
    if (except !== made) made.value = String(amount);
    if (except !== range) range.value = String(total - amount);
  };
  const clamp = (n) => Math.min(max, Math.max(1, Math.trunc(n)));
  const set = (n, from) => {
    if (!Number.isFinite(n)) return;
    amount = clamp(n);
    show(from);
  };
  keep.addEventListener('input', () => { if (keep.value !== '') set(total - Number(keep.value), keep); });
  made.addEventListener('input', () => { if (made.value !== '') set(Number(made.value), made); });
  range.addEventListener('input', () => set(total - Number(range.value), range));
  // A number typed out of bounds (or cleared) settles when the box is left.
  for (const el of [keep, made]) el.addEventListener('change', () => show());

  const answer = () => guard(tavern.ui.close({ amount }));
  document.getElementById('ss-ok').addEventListener('click', answer);
  document.getElementById('ss-cancel').addEventListener('click', () => guard(tavern.ui.close(null)));
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { show(); answer(); } });
  show();
  made.focus();
  made.select();
}

main().catch((e) => { root.textContent = String(e?.message || e); });
