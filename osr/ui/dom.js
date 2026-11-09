// Tiny DOM helpers for the sheet pages.

/** h('div', { class: 'x', onclick: fn, checked: true }, child, 'text', [more], false) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'checked' || k === 'disabled' || k === 'value') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c) => {
    if (c == null || c === false || c === '') return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return el;
}

/** +3 / -1 / 0 (or +0 when `zero`) for formulas and bonuses. */
export function signed(n, zero = false) {
  const v = Number(n) || 0;
  if (v === 0) return zero ? '+0' : '';
  return v > 0 ? `+${v}` : `${v}`;
}

/** A whole number from an input, never below `min` when given. */
export function clampInt(text, min) {
  const n = Math.trunc(Number(text));
  const v = Number.isFinite(n) ? n : 0;
  return min != null ? Math.max(min, v) : v;
}
