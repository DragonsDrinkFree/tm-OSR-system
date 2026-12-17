// Page helpers shared by the OSR sheets: escaping, icons, popover dropdowns, pictures,
// an in-page modal, and document writes. Pages render HTML strings mirroring the Foundry original's templates
// (same class names, so the ported stylesheet applies) and dispatch clicks by `data-action`.

/** HTML-escape a value for text or attribute positions. */
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** FontAwesome names used by the sheet templates, as glyphs (pages have no network for an icon font). */
const ICONS = {
  'caret-down': '▾', 'caret-right': '▸', 'dice-d20': '⬢', 'toggle-on': '◉', 'toggle-off': '○', star: '★', 'star-o': '☆',
  edit: '✎', pen: '✎', split: '⇹', times: '✕', xmark: '✕', trash: '🗑', plus: '+', 'wand-sparkles': '✦', 'book-open': '📖',
  'book-open-reader': '📗', book: '📕', check: '✓', 'treasure-chest': '▣', sparkles: '✧', question: '?', 'weight-hanging': '⚖',
  'angles-up': '⇈', 'share-nodes': '⇶', 'circle-dot': '◉', 'wand-magic-sparkles': '✨', 'circle-info': 'ⓘ', 'box-open': '☐',
  coins: '◎', crosshairs: '⌖', 'arrow-down': '↓', search: '⌕', copy: '⧉', lock: '🔒', bullseye: '◎',
};
export const icon = (name, cls = '') => `<i class="ic ic-${name} ${cls}" aria-hidden="true">${ICONS[name] ?? '•'}</i>`;

export const signed = (v) => { const n = Number(v) || 0; return n >= 0 ? `+${n}` : `${n}`; };
export const sel = (a, b) => (a === b ? ' selected' : '');
export const chk = (v) => (v ? ' checked' : '');
export const dis = (editable) => (editable ? '' : ' disabled');

/** <option>s from a { value: label } map or [{ key, label }] list. */
export function options(src, selected, { blank } = {}) {
  const list = Array.isArray(src) ? src.map((o) => [o.key ?? o.value, o.label]) : Object.entries(src);
  return (blank != null ? `<option value=""${sel('', selected ?? '')}>${esc(blank)}</option>` : '')
    + list.map(([v, l]) => `<option value="${esc(v)}"${sel(String(v), String(selected ?? ''))}>${esc(l)}</option>`).join('');
}

// ---- pictures (campaign files arrive as data: URLs) ----
const pictures = new Map();
const TYPE_GLYPH = {
  'osr.class': '📜', 'osr.ancestry': '🌳', 'osr.ability': '✨', 'osr.skills': '🎯', 'osr.resource': '◈', 'osr.item': '🎒', 'osr.armor': '🛡', 'osr.weapon': '🗡',
  'osr.ammunition': '➶', 'osr.container': '👝', 'osr.treasure': '💰', 'osr.coins': '🪙', 'osr.spell': '🔮', 'osr.character': '⚔', 'osr.vehicle': '🛒',
};
const svgFor = (glyph) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="#242428"/><text x="16" y="22" font-size="17" text-anchor="middle">${glyph}</text></svg>`)}`;
/** An <img> for a document picture: a type glyph now, its file once loaded. */
export function picture(path, type, cls = '', size = 24, alt = '') {
  return `<img class="${cls}" src="${svgFor(TYPE_GLYPH[type] ?? '•')}" ${path ? `data-asset="${esc(path)}"` : ''} alt="${esc(alt)}" width="${size}" height="${size}" />`;
}
/** Swap in loaded pictures (call after each render). */
export function loadPictures(root) {
  for (const img of root.querySelectorAll('img[data-asset]')) {
    const path = img.dataset.asset;
    if (pictures.has(path)) { if (pictures.get(path)) img.src = pictures.get(path); continue; }
    pictures.set(path, null);
    tavern.assets.image(path).then((src) => {
      pictures.set(path, src);
      for (const el of document.querySelectorAll(`img[data-asset="${CSS.escape(path)}"]`)) el.src = src;
    }).catch(() => undefined);
  }
}

// ---- dropdowns: <details> whose direct child is a [popover] menu ----
/**
 * A details' popover opens below its anchor (data-anchor: a closest() selector; data-align left /
 * center / right). Clicking outside closes them, except persistent sections listed in `keep`.
 */
export function wirePopovers(root, keep = '.ability-group, .magic-collapse, .casting-system') {
  for (const details of root.querySelectorAll('details')) {
    const menu = details.querySelector(':scope > [popover]');
    if (!menu) continue;
    const show = () => {
      try { if (!menu.matches(':popover-open')) menu.showPopover(); } catch { menu.style.display = 'block'; }
      const anchor = (menu.dataset.anchor && details.closest(menu.dataset.anchor)) || details;
      const a = anchor.getBoundingClientRect();
      const m = menu.getBoundingClientRect();
      let left = a.left;
      if (menu.dataset.align === 'right') left = a.right - m.width;
      else if (menu.dataset.align === 'center') left = a.left + (a.width - m.width) / 2;
      left = Math.max(4, Math.min(left, window.innerWidth - m.width - 4));
      // Menus always open downward; only pull one up if it would run off the page.
      const top = Math.max(4, Math.min(a.bottom + 4, window.innerHeight - m.height - 4));
      menu.style.top = `${top}px`;
      menu.style.left = `${left}px`;
    };
    details.addEventListener('toggle', () => {
      if (!details.open) { try { if (menu.matches(':popover-open')) menu.hidePopover(); } catch { menu.style.display = ''; } return; }
      show();
    });
    if (details.open) show();
  }
  if (!root.__clickAway) {
    root.__clickAway = true;
    document.addEventListener('pointerdown', (e) => {
      for (const d of document.querySelectorAll(`details[open]:not(${keep})`)) {
        const menu = d.querySelector(':scope > [popover]');
        if (menu && !d.contains(e.target) && !menu.contains(e.target)) d.open = false;
      }
    });
  }
}

/** Remember which `details[data-sync]` are open, to restore them after a re-render. */
export const openSyncs = (root) => new Set([...root.querySelectorAll('details[data-sync][open]')].map((d) => d.dataset.sync));
const FIELDS = 'input, select, textarea';
/**
 * The field that has focus before a redraw, to give it back after (`restoreFocus`): found again by
 * its data attributes when they pick it out alone, else by its place among the fields. What's been
 * typed into it since it was drawn, and the cursor, go with it, so tabbing through a table while
 * each change saves (and redraws) keeps going.
 */
export function rememberFocus(root) {
  const el = document.activeElement;
  if (!el || !root.contains(el) || !el.matches(FIELDS)) return null;
  const attrs = Object.entries(el.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('');
  const selector = attrs ? el.tagName.toLowerCase() + attrs : null;
  let caret = null;
  try { caret = [el.selectionStart, el.selectionEnd]; } catch { /* number inputs have none */ }
  return {
    selector: selector && root.querySelectorAll(selector).length === 1 ? selector : null,
    index: [...root.querySelectorAll(FIELDS)].indexOf(el),
    typed: 'defaultValue' in el && el.type !== 'checkbox' && el.value !== el.defaultValue ? el.value : null,
    caret,
  };
}
/** Give focus back to the field `rememberFocus` found, with what was typed into it. */
export function restoreFocus(root, mark) {
  if (!mark) return;
  const el = (mark.selector && root.querySelector(mark.selector)) || (mark.index >= 0 ? root.querySelectorAll(FIELDS)[mark.index] : null);
  if (!el || el.disabled) return;
  if (mark.typed !== null) el.value = mark.typed;
  el.focus({ preventScroll: true });
  if (mark.caret && mark.caret[0] !== null) { try { el.setSelectionRange(...mark.caret); } catch { /* not a text field */ } }
  else if (mark.typed === null && el.select && el.type !== 'checkbox') { try { el.select(); } catch { /* not selectable */ } }
}

export function restoreSyncs(root, open, closedByDefault = new Set()) {
  for (const d of root.querySelectorAll('details[data-sync]')) {
    if (open.has(d.dataset.sync)) d.open = true;
    else if (closedByDefault.has(d.dataset.sync)) d.open = false;
  }
}

// ---- feedback ----
export function toast(text) {
  let el = document.getElementById('wr-toast');
  if (!el) { el = document.createElement('div'); el.id = 'wr-toast'; document.body.append(el); }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 3500);
}
/** Run a promise, reporting failures (and `{ error }` answers from actions) as a toast. */
export async function guard(p) {
  try {
    const r = await p;
    if (r && typeof r === 'object' && typeof r.error === 'string') toast(r.error);
    return r;
  } catch (e) { toast(String(e?.message || e)); return null; }
}

// ---- writes ----
export const setPath = (id, path, value) => guard(tavern.documents.update(id, [{ op: 'set', path, value }]));
// The page bridge rejects `undefined` anywhere in the arguments ("Invalid input"), so a JSON round
// trip drops undefined keys before the call.
export const runAction = (id, args) => guard(tavern.actions.run(id, JSON.parse(JSON.stringify(args ?? {}))));

/** Read an input's value per its data-dtype. */
export function inputValue(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.dataset.dtype === 'Number' || el.type === 'number') {
    const n = Number(el.value);
    return Number.isFinite(n) ? n : 0;
  }
  return el.value;
}

// ---- an in-page modal (small windows: spell lookup, learned spells) ----
// Where the last click or tap landed, in page coordinates: a settings page's frame is as tall as
// its content (ADR 0110) and the app scrolls it, so centring in the frame can put a modal far
// off screen. There the modal opens beside the click that opened it.
let lastPointerY = null;
document.addEventListener('pointerdown', (e) => { lastPointerY = e.pageY; }, true);

export function modal({ title, body, onAction, onRender, className = '' }) {
  close();
  const wrap = document.createElement('div');
  wrap.className = `wr-modal ${className}`.trim();
  wrap.innerHTML = `<div class="wr-modal-box" role="dialog" aria-label="${esc(title)}"><header class="wr-modal-head"><span>${esc(title)}</span>
    <a class="wr-modal-close" data-modal-close title="Close">${icon('times')}</a></header><div class="wr-modal-body"></div></div>`;
  document.body.append(wrap);
  const box = wrap.querySelector('.wr-modal-body');
  const render = () => { box.innerHTML = body(); loadPictures(box); onRender?.(box); };
  render();
  if (document.body.classList.contains('wr-settings')) {
    // Anchor the window just above the click, kept inside the frame.
    wrap.classList.add('is-anchored');
    const panel = wrap.querySelector('.wr-modal-box');
    const page = document.documentElement.scrollHeight;
    wrap.style.height = `${page}px`;
    const y = lastPointerY ?? window.scrollY + 16;
    // Room for the window at its largest: search results arrive after it opens and grow it.
    const tallest = Math.max(panel.offsetHeight, parseFloat(getComputedStyle(panel).maxHeight) || 0);
    const room = page - tallest - 8;
    panel.style.marginTop = `${Math.max(8, Math.min(y - 48, room))}px`;
  }
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-modal-close]')) return close();
    const t = e.target.closest('[data-action]');
    if (t) onAction?.(t.dataset.action, t, { close, render });
  });
  function close() { document.querySelector('.wr-modal')?.remove(); }
  return { close, render };
}

/** Live filter for a lookup list: rows carry data-search. */
export function wireFilter(box) {
  const input = box.querySelector('.lookup-search');
  if (!input) return;
  const apply = () => {
    const needle = input.value.trim().toLowerCase();
    let shown = 0;
    for (const row of box.querySelectorAll('[data-search]')) { const ok = !needle || row.dataset.search.includes(needle); row.hidden = !ok; if (ok) shown++; }
    // Grouped lists: hide a group with no matching rows, and open every group while searching.
    for (const g of box.querySelectorAll('.lookup-group')) {
      const any = [...g.querySelectorAll('[data-search]')].some((r) => !r.hidden);
      g.hidden = !any;
      if (needle && any) g.open = true;
    }
    const none = box.querySelector('.lookup-no-matches');
    if (none) none.hidden = shown > 0;
  };
  input.addEventListener('input', apply);
  input.focus();
}
