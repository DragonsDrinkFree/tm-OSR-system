// The character sheet's level-up panel: a small floating panel, in the sheet's look, that opens on
// Level Up. It shows what the level brought (the hit points rolled, in chat too, as before → after;
// the attack bonus and saves that changed) and the class's Progression Choices for that level, made
// here as the Character Builder makes level 1's. The record is the rules' (the package store's
// `levelUps`, written by the levelup actions); this draws it. A level-up whose choices aren't all
// made stays open to come back to: the class's row says so.
import { SAVES } from '../shared/config.js';
import { saveLabel } from '../shared/magic.js';
import { stepKindTitle, isNoneLine, partialOf, modifierText, isGiveStep } from '../shared/builder.js';
import { readTableInfo } from './table-info.js';
import { esc, icon, signed } from './lib.js';

/**
 * The panel's own state: every character's level-ups (the store's), which class's is open, tables
 * read and picks. `recs`: this character's, by class (worked out when read, as the sheet's
 * character may arrive after the store does).
 */
let currentActor = () => null;
export const LV = {
  all: {}, open: null, tables: {}, picks: {}, bonus: {},
  get recs() { return this.all?.[currentActor()] ?? {}; },
};
let redraw = () => {};
const reading = new Set();
function tableInfo(ref) {
  if (!ref) return null;
  if (!LV.tables[ref] && !reading.has(ref)) {
    reading.add(ref);
    readTableInfo(ref).then((t) => { LV.tables[ref] = t; redraw(); });
  }
  return LV.tables[ref] ?? null;
}

/** Follow this character's level-ups (the store's `levelUps`); `render` redraws the sheet. */
export function watchLevelUps(actorId, render) {
  redraw = render;
  currentActor = actorId;
  tavern.store.subscribe('levelUps', (v) => {
    LV.all = v && typeof v === 'object' ? v : {};
    if (LV.open && !LV.recs[LV.open]) LV.open = null; // closed for good (here or elsewhere)
    render();
  });
}
/** A class's level-up still has choices to make (or skill points that must be spent; `skills`: the sheet's systems). */
export const choicesWaiting = (classId, skills = []) => {
  const r = LV.recs[classId];
  return !!r && ((r.steps ?? []).some((s) => !r.results?.[s.key]) || (r.skills ?? []).some((g) => { const v = skills.find((s) => s.id === g.systemId); return v && mustSpend(v); }));
};

const gotList = (lines) => (lines.length ? lines.map((l) => (isNoneLine(l)
  ? `<span class="bld-item is-none">${esc(String(l.text ?? '').trim() || 'None')}</span>`
  : `<span class="bld-item${l.link ? '' : ' is-text'}" title="${l.link ? '' : 'Text: the GM adds it'}">${l.count !== undefined ? `${l.count} × ` : ''}${esc(l.name || l.text)}</span>`)).join('') : '<span class="hint">Nothing.</span>');

/** Before → after, the after picked out when it changed. */
const change = (a, b, fmt = String) => (a === b ? `<span class="lvl-same">${esc(fmt(b))}</span>` : `${esc(fmt(a))} → <b class="lvl-up">${esc(fmt(b))}</b>`);

function gains(rec, hb) {
  const hp = rec.hp ?? {};
  const how = [`rolled ${hp.roll}`, hp.conMod ? `CON ${signed(hp.conMod)}` : '', hp.divisor > 1 ? `÷${hp.divisor} classes` : ''].filter(Boolean).join(', ');
  const saves = Object.keys(SAVES).map((k) => {
    const a = rec.saves?.before?.[k] ?? null;
    const b = rec.saves?.after?.[k] ?? null;
    return `<div class="lvl-save${a !== b ? ' is-changed' : ''}" title="${esc(hb.saves?.names?.[k] ?? saveLabel(hb, k))}"><span>${esc(saveLabel(hb, k))}</span><span>${change(a ?? '—', b ?? '—')}</span></div>`;
  }).join('');
  return `<div class="lvl-gains">
    <div class="lvl-row"><span>Hit points</span><span>${change(hp.before, hp.after)} <small>(+${hp.gained}: ${esc(how)})</small></span></div>
    <div class="lvl-row"><span>Attack bonus</span><span>${change(rec.attack?.before ?? 0, rec.attack?.after ?? 0, signed)}</span></div>
    <div class="lvl-saves">${saves}</div></div>`;
}

function choiceRow(rec, st, ed) {
  const res = rec.results?.[st.key];
  const give = isGiveStep(st);
  const t = give ? null : tableInfo(st.table);
  const tName = t?.name ?? (t?.error ? "a table you can't read" : 'a table');
  const formula = t?.formula ? ` (${esc(t.formula)}${modifierText(st) ? ` ${esc(modifierText(st))}` : ''})` : '';
  const what = give ? `given${st.quantity > 1 ? ` × ${st.quantity}` : ''}` : st.kind === 'roll' ? `${esc(tName)}${formula}${st.times > 1 ? ` × ${st.times}` : ''}`
    : st.kind === 'either' ? `roll or choose ${st.times} from ${esc(tName)}${formula}` : `choose up to ${st.count} from ${esc(tName)}`;
  const head = `<div class="bld-choice-head"><b>${esc(st.label || t?.name || (give ? res?.lines?.[0]?.name : '') || stepKindTitle(st.kind))}</b><span class="hint">${what}</span></div>`;
  if (res) return `<div class="bld-choice is-done">${head}<div class="bld-got">${res.skipped ? '<span class="hint">Skipped.</span>' : gotList(res.lines ?? [])}</div></div>`;
  const off = ed ? '' : ' disabled';
  const key = esc(st.key);
  const skip = `<button type="button" data-action="lvlSkip" data-key="${key}"${off} title="Give this choice up: nothing comes of it">Skip</button>`;
  // The player's own bonus, where the step asks for one (added to the roll with the rest).
  const bonus = st.askBonus ? `<label class="bld-bonus" title="Your own bonus to this roll">Bonus <input type="number" step="1" min="-50" max="50" data-bonus-for="${key}" value="${esc(LV.bonus[st.key] ?? 0)}"${off} /></label>` : '';
  if (st.kind === 'roll') {
    return `<div class="bld-choice">${head}<p class="bld-actions">${bonus}<button type="button" class="bld-primary" data-action="lvlRoll" data-key="${key}"${off}>${icon('dice-d20')} Roll</button>${skip}</p></div>`;
  }
  const picked = LV.picks[st.key] ?? [];
  const p = st.kind === 'either' ? partialOf(rec, st.key) : null;
  const had = new Set(p?.sigs ?? []);
  let chips;
  if (!t) chips = '<p class="hint">Reading the table…</p>';
  else if (t.error) chips = `<p class="hint">You can't see the table's lines${st.kind === 'either' ? ', so you can only roll' : ''}. Ask the GM to let players see them.</p>`;
  else chips = `<div class="bld-got">${t.choices.map((ch) => {
    const gone = st.unique && had.has(ch.link);
    return `<button type="button" class="bld-item bld-pickable${picked.includes(ch.link) ? ' is-chosen' : ''}" data-action="lvlPick" data-key="${key}" data-link="${esc(ch.link)}"${off || (gone ? ' disabled' : '')}>${ch.count !== null && ch.count !== undefined && ch.count !== '' ? `${esc(ch.count)} × ` : ''}${esc(ch.name)}</button>`;
  }).join('') || '<span class="hint">The table has no document lines.</span>'}</div>`;
  if (st.kind === 'choose') {
    return `<div class="bld-choice">${head}${chips}<p class="bld-actions"><button type="button" class="bld-primary" data-action="lvlKeep" data-key="${key}"${off}>Keep ${picked.length ? 'these' : 'none'} (${picked.length}/${st.count})</button>${skip}</p></div>`;
  }
  const left = Math.max(0, st.times - p.used);
  return `<div class="bld-choice bld-either">${head}
    ${p.used ? `<div class="bld-either-had"><span class="hint">So far:</span><div class="bld-got">${gotList(p.lines)}</div></div>` : ''}
    <p class="bld-either-left"><b>${left}</b> of ${st.times} left: roll for any of them, or choose.</p>${chips}
    <p class="bld-actions">${bonus}<button type="button" class="bld-primary" data-action="lvlEither" data-how="roll" data-key="${key}"${off}>${icon('dice-d20')} Roll one</button>
      ${t && !t.error ? `<button type="button" class="bld-primary" data-action="lvlEither" data-how="pick" data-key="${key}"${off || (!picked.length ? ' disabled' : '')}>Keep ${picked.length ? `these (${picked.length})` : 'chosen'}</button>` : ''}
      <button type="button" data-action="lvlEither" data-how="finish" data-key="${key}"${off}>Finish</button></p></div>`;
}

/**
 * The skill points this level gave (`rec.skills`), with each system's skills to spend them on (the
 * character sheet's own rows, `skillRow`). A system whose points must be spent now keeps the panel
 * from closing until they are, or no skill can take another rank.
 */
const mustSpend = (v) => v.banking === 'spend' && v.points > 0 && v.all.some((r) => v.cap === null || r.rank < v.cap);
function skillPoints(rec, skills, skillRow) {
  const gains = (rec.skills ?? []).map((g) => ({ g, v: skills.find((s) => s.id === g.systemId) })).filter((x) => x.v);
  if (!gains.length) return '';
  return `<h4 class="lvl-sub">Skill points</h4><div class="lvl-choices">${gains.map(({ g, v }) => `<div class="bld-choice lvl-skillpoints${v.points ? '' : ' is-done'}" data-item-id="${esc(v.id)}">
    <div class="bld-choice-head"><b>${esc(v.name)}</b><span class="hint">+${g.gained} this level · <b>${v.points}</b> to spend${v.points ? (v.banking === 'spend' ? ': spend them now' : ', or keep them for later') : ''}</span></div>
    ${v.all.some((r) => r.recommended) ? '<p class="hint lvl-rec-note">→ rank: what the class recommends a skill have by this level.</p>' : ''}
    <div class="sk-rows">${v.all.map((r) => skillRow(v, r, false, true)).join('')}</div></div>`).join('')}</div>`;
}

/** What the class's values by level changed in its Automatic skill systems (`rec.skillChanges`). */
function skillChanges(rec) {
  const sets = rec.skillChanges ?? [];
  if (!sets.length) return '';
  return `<h4 class="lvl-sub">Skills</h4><div class="lvl-gains lvl-skill-changes">${sets.map((x) => `<div class="lvl-skill-set"><b>${esc(x.name)}</b>
    ${x.changes.map((c) => `<div class="lvl-gain"><span>${esc(c.name)}</span><span>${esc(c.from)} → <b>${esc(c.to)}</b></span></div>`).join('')}</div>`).join('')}</div>`;
}

/** What's left, in words: "2 choices to make; skill points to spend (Expert Skills)." */
function todo(choices, owed) {
  const parts = [choices ? `${choices} choice${choices === 1 ? '' : 's'} to make` : '', owed.length ? `skill points to spend (${owed.map((v) => esc(v.name)).join(', ')})` : ''].filter(Boolean).join('; ');
  return `${parts.charAt(0).toUpperCase()}${parts.slice(1)}.`;
}

/** The panel for the open level-up, or nothing. */
export function levelUpPanel({ name, hb, ed, skills = [], skillRow = () => '' }) {
  const rec = LV.open ? LV.recs[LV.open] : null;
  if (!rec) return '';
  const steps = rec.steps ?? [];
  const owed = (rec.skills ?? []).map((g) => skills.find((s) => s.id === g.systemId)).filter((v) => v && mustSpend(v));
  const left = steps.filter((s) => !rec.results?.[s.key]).length + owed.length;
  return `<div class="lvl-panel wr-builder" role="dialog" aria-label="Level up">
    <header class="lvl-head"><span>${icon('angles-up')} <b>${esc(name)}</b>: ${esc(rec.className)} level ${rec.level}</span>
      <a data-action="lvlHide" title="${left ? 'Hide: the choices wait on the class' : 'Close'}">${icon('times')}</a></header>
    <div class="lvl-body">${gains(rec, hb)}
      ${steps.length ? `<h4 class="lvl-sub">Progression choices</h4><div class="lvl-choices">${steps.map((s) => choiceRow(rec, s, ed)).join('')}</div>` : ''}
      ${skillChanges(rec)}
      ${skillPoints(rec, skills, skillRow)}</div>
    <footer class="lvl-foot">${left ? `<span class="hint">${todo(left - owed.length, owed)}</span>` : '<span class="hint">All done.</span>'}
      <button type="button" class="bld-primary" data-action="lvlDone"${left || !ed ? ' disabled' : ''}>Done</button></footer></div>`;
}
