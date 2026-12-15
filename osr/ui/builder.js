// The Character Builder widget (tavern.json `widgets`): players make new characters with an
// allowance from the GM. They roll ability scores by a method the GM has switched on (Home Brew ▸
// Characters lists them), use their rerolls, place the scores, pick an ancestry and a class the GM
// offers, and roll hit points. Every roll and pick goes through the rules' builder-* actions, which
// keep the draft in the store's `drafts` area; this page only shows it and asks.
//
// The GM's Settings tab: which methods are on now, the archives classes and ancestries come from
// (and which of those are offered), hit points, the rerolls a new allowance comes with, and each
// player's allowance and draft. It writes the store's `builder` area.
import { ABILITIES, ABILITY_ABBR, getModifier } from '../shared/config.js';
import { homebrewOf } from '../shared/magic.js';
import {
  ABILITY_KEYS, REROLL_KINDS, HP_RULES, builderConfigOf, methodsOnOffer, allowanceLeft, optionsOnOffer, optionKey, scoresOf,
  draftStep, hitDieFormula, EQUIPMENT_MODES, recipeOf, equipmentOf, modifierText, stepKindTitle, isGiveStep, partialOf, isNoneLine, hasPrimeStep, PRIME_MIN, PRIME_MAX,
  draftSpent, skillsOwed,
} from '../shared/builder.js';
import { esc, icon, signed, options, toast, guard, runAction } from './lib.js';
import { stepsEditor as stepsEditorHtml, pickTable, pickStepItem, onTableNames, stepAt, changeStep, withField, withStep, withoutStep, withCopy, withMoved, withSorted } from './steps-editor.js';
import { readTableInfo } from './table-info.js';

const S = {
  viewer: null, isGM: false, tab: 'build', hb: homebrewOf(null), stored: {}, config: builderConfigOf(null), drafts: {},
  archives: [], archivesLoaded: false, members: [], loadingLists: false, shut: {},
  method: null, pick: null, assignment: null, name: '', prime: null, // prime: the % being typed, not yet set
  // Starting choices: tables read for the page (by ref), the player's picks before keeping them,
  // and (GM) the tables to choose from, the recipe being edited and options' own recipes.
  tables: {}, picks: {}, bonus: {}, editing: null, own: {},
};
const root = () => document.getElementById('sheet');
const myDraft = () => (S.viewer ? S.drafts[S.viewer.id] ?? null : null);
const mod = (score) => signed(getModifier(score));

// ---------------------------------------------------------------- the player's builder
function scoreChip(total, { i, selectable, selected } = {}) {
  return `<button type="button" class="bld-roll${selected ? ' is-picked' : ''}"${selectable ? ` data-action="pickScore" data-index="${i}"` : ' disabled'} title="${selectable ? 'Pick this score to roll again' : ''}"><span class="bld-roll-total">${total}</span><span class="bld-roll-mod">${mod(total)}</span></button>`;
}

function setView(set, draft, selectable) {
  if (draft.assign) {
    return `<div class="bld-rolls">${set.map((r, i) => `<div class="bld-roll-slot"><span class="bld-roll-label">Roll ${i + 1}</span>${scoreChip(r.total, { i, selectable, selected: S.pick === i })}</div>`).join('')}</div>`;
  }
  return `<div class="bld-rolls">${set.map((r, i) => `<div class="bld-roll-slot"><span class="bld-roll-label">${ABILITY_ABBR[ABILITY_KEYS[i]]}</span>${scoreChip(r.total, { i, selectable, selected: S.pick === i })}</div>`).join('')}</div>`;
}

/**
 * A roll to place: dragged from the pool to an ability's box, between boxes (they swap), or back to
 * the pool. With a single reroll left, clicking it picks it to roll again.
 */
function rollTile(set, i, draft, from) {
  const locked = !!draft.hp;
  const pickable = !locked && draft.rerolls?.single > 0;
  const tip = locked ? '' : `Drag onto an ability${from ? ', onto another to swap, or back to the rolls' : ''}${pickable ? '; click to pick it to roll again' : ''}`;
  return `<div class="bld-roll${locked ? '' : ' bld-drag'}${S.pick === i ? ' is-picked' : ''}"${locked ? '' : ' draggable="true"'} data-roll="${i}" data-from="${from ?? 'pool'}"${pickable ? ` data-action="pickScore" data-index="${i}" role="button" tabindex="0"` : ''} title="${tip}"><span class="bld-roll-total">${set[i].total}</span><span class="bld-roll-mod">${mod(set[i].total)}</span></div>`;
}

/** Placing assigned rolls: the rolls not yet placed wait in a pool above six boxes, one per ability. */
function assignView(draft) {
  const set = draft.sets[draft.kept];
  const a = S.assignment ?? { ...draft.assignment };
  S.assignment = a;
  const placed = new Set(ABILITY_KEYS.map((k) => a[k]).filter(Number.isInteger));
  const waiting = set.map((_, i) => (placed.has(i) ? '' : rollTile(set, i, draft))).join('');
  const boxes = ABILITY_KEYS.map((k) => `<div class="bld-box${Number.isInteger(a[k]) ? ' is-filled' : ''}" data-drop="${k}"><span class="bld-roll-label" title="${esc(ABILITIES[k])}">${ABILITY_ABBR[k]}</span>${Number.isInteger(a[k]) ? rollTile(set, a[k], draft, k) : '<span class="bld-empty"></span>'}</div>`).join('');
  const hint = draft.hp ? '' : `<p class="hint">Drag each roll onto an ability. Drag one onto another ability to swap them, or back up to the rolls to take it off.</p>`;
  return `<div class="bld-pool" data-drop="pool">${waiting || '<span class="hint">All placed.</span>'}</div><div class="bld-boxes">${boxes}</div>${hint}`;
}

/** A roll dropped: on an ability (taking its place; one it had goes where the dragged one came from), or back in the pool. */
function placeRoll(drag, target) {
  const a = { ...S.assignment };
  const { roll, from } = drag;
  if (target === from) return;
  if (target === 'pool') delete a[from];
  else {
    const had = a[target];
    a[target] = roll;
    if (from !== 'pool') { if (Number.isInteger(had)) a[from] = had; else delete a[from]; }
  }
  S.assignment = a;
  render();
  return runAction('builder-assign', { assignment: a });
}

function rerollBar(draft) {
  if (draft.hp) return '';
  const r = draft.rerolls ?? {};
  const any = Object.values(r).some((n) => n > 0);
  if (!any) return '<p class="hint">No rerolls left.</p>';
  const btn = (kind) => (r[kind] > 0 ? `<button type="button" data-action="reroll" data-kind="${kind}" title="${esc(REROLL_KINDS[kind].hint)}"${kind === 'single' && S.pick === null ? ' disabled' : ''}>${esc(REROLL_KINDS[kind].label)} <span class="bld-count">${r[kind]}</span></button>` : '');
  return `<div class="bld-rerolls">${btn('full')}${btn('choose')}${btn('single')}</div>${r.single > 0 ? '<p class="hint">To roll one score again, click it first.</p>' : ''}`;
}

function scoresSection(draft) {
  let body;
  if (draft.pending) {
    body = `<p class="hint">Keep one of the two sets; the other is gone.</p><div class="bld-choose">${draft.sets.map((set, i) => `<div class="bld-set"><h4>${i === 0 ? 'First set' : 'New set'}</h4>${setView(set, draft, false)}<button type="button" class="bld-primary" data-action="keep" data-set="${i}">Keep this set</button></div>`).join('')}</div>`;
  } else {
    const set = draft.sets[draft.kept];
    body = draft.assign ? assignView(draft) + rerollBar(draft) : setView(set, draft, !draft.hp && draft.rerolls?.single > 0) + rerollBar(draft);
  }
  const scores = scoresOf(draft);
  return section(1, 'Ability scores', esc(draft.methodLabel), body, !!scores && !draft.pending);
}

function optionList(type, chosen, locked) {
  const list = optionsOnOffer(S.config, type);
  if (!list.length) return `<p class="hint">The GM hasn't offered any ${type === 'osr.class' ? 'classes' : 'ancestries'} yet.</p>`;
  // Each with a link to read it: its archived sheet (the player can browse the archive, or couldn't pick it).
  return `<div class="bld-options">${list.map((o) => `<div class="bld-option-wrap"><button type="button" class="bld-option${o.key === chosen ? ' is-chosen' : ''}" data-action="pick" data-kind="${type === 'osr.class' ? 'class' : 'ancestry'}" data-key="${esc(o.key)}"${locked ? ' disabled' : ''}><span class="bld-option-name">${esc(o.name)}</span>${type === 'osr.class' ? `<span class="bld-option-meta">Hit Die ${esc(hitDieFormula(o.hitDice).replace(/^1/, ''))}${o.raceAsClass ? ' · race as class' : ''}</span>` : ''}</button><a class="bld-about" data-action="about" data-key="${esc(o.key)}" title="Read about ${esc(o.name)}">About ${esc(o.name)}</a></div>`).join('')}</div>`;
}

function section(n, title, meta, body, done, disabled = false) {
  return `<section class="bld-step${done ? ' is-done' : ''}${disabled ? ' is-waiting' : ''}"><header class="bld-step-head"><span class="bld-step-n">${done ? '✓' : n}</span><h3>${esc(title)}</h3>${meta ? `<span class="bld-step-meta">${meta}</span>` : ''}</header><div class="bld-step-body">${body}</div></section>`;
}

function buildView() {
  const me = S.viewer?.id;
  if (!me) return '<p class="hint">Loading…</p>';
  const draft = myDraft();
  const left = allowanceLeft(S.config, me);
  const allowance = S.isGM ? '<p class="hint">As GM you can build without an allowance.</p>'
    : `<p class="bld-allowance">${left ? `You may make <strong>${left}</strong> new character${left === 1 ? '' : 's'}.` : 'You have no character allowance. Ask the GM for one.'}</p>`;
  if (!draft) {
    if (!S.isGM && !left) return allowance;
    const methods = methodsOnOffer(S.hb.abilityMethods, S.config);
    if (!methods.length) return `${allowance}<p class="hint">The GM hasn't opened a way of rolling ability scores yet.</p>`;
    if (!methods.some((m) => m.key === S.method)) S.method = methods[0].key;
    const rerolls = S.isGM ? S.config.rerolls : (S.config.allowances[me]?.rerolls ?? S.config.rerolls);
    const offered = Object.entries(rerolls).filter(([, n]) => n > 0).map(([k, n]) => `${n} × ${REROLL_KINDS[k].label.toLowerCase()}`);
    return `${allowance}${section(1, 'Ability scores', '', `<div class="bld-methods">${methods.map((m) => `<label class="bld-method"><input type="radio" name="method" value="${esc(m.key)}"${m.key === S.method ? ' checked' : ''} /><span><b>${esc(m.label)}</b><span class="hint">${esc(m.formula)} · ${m.assign ? 'place them as you like' : 'STR, DEX, CON, INT, WIS, CHA in order'}</span></span></label>`).join('')}</div>
      <p class="hint">Rerolls: ${offered.length ? esc(offered.join(', ')) : 'none'}. The rolls are made in chat, for everyone to see, and stay with this character until it's made.</p>
      <p class="bld-actions"><button type="button" class="bld-primary" data-action="start">${icon('dice-d20')} Roll ability scores</button></p>`, false)}`;
  }
  const step = draftStep(draft, S.config);
  const scoresDone = !['choose', 'assign', 'scores'].includes(step);
  const cls = draft.class ? S.config.options[draft.class] : null;
  const hp = draft.hp;
  const hpBody = hp ? `<p class="bld-hp"><strong>${hp.total}</strong> <span class="hint">${hp.rule === 'max' ? `the most a ${esc(hp.die.replace(/^1/, ''))} rolls (${hp.rolled})` : `${esc(hp.die.replace(/^1/, ''))} rolled ${hp.rolled}`}, CON ${signed(hp.mod)}${hp.total > hp.rolled + hp.mod ? ', raised to the minimum' : ''}</span></p>`
    : `<p class="hint">${esc(HP_RULES[S.config.hp.rule])}${S.config.hp.minimum > 1 ? `, at least ${S.config.hp.minimum}` : ''}. Rolling settles the scores, ancestry and class.</p><p class="bld-actions"><button type="button" class="bld-primary" data-action="hp"${scoresDone && cls && step !== 'prime' ? '' : ' disabled'}>${S.config.hp.rule === 'max' ? 'Take hit points' : `${icon('dice-d20')} Roll hit points`}</button></p>`;
  const nameBody = `<div class="bld-name"><input type="text" data-name value="${esc(S.name)}" placeholder="The character's name" maxlength="200" /><button type="button" class="bld-primary" data-action="finish"${step === 'name' ? '' : ' disabled'}>Create character</button></div>
    <p class="hint">${S.isGM ? '' : 'Uses one of your allowance. '}The character is yours, with the ancestry and class brought in from the archive and their level 1 abilities.</p>`;
  // The prime requisite step is there only when the class marks any, so the numbers after it shift.
  const prime = hasPrimeStep(draft);
  const n = (k) => k + (prime && k >= 4 ? 1 : 0);
  return `${allowance}<div class="bld-steps">
    ${scoresSection(draft)}
    ${draft.raceAsClass
    ? section(2, 'Ancestry', esc(cls?.name ?? ''), `<p class="hint">${esc(cls?.name ?? 'The class')} is a race as well as a class: it's the character's ancestry. Pick another class to choose an ancestry.</p>`, true, false)
    : section(2, 'Ancestry', draft.ancestry ? esc(S.config.options[draft.ancestry]?.name ?? '') : '', optionList('osr.ancestry', draft.ancestry, !scoresDone || !!hp), !!draft.ancestry, !scoresDone)}
    ${section(3, 'Class', cls ? esc(cls.name) : '', optionList('osr.class', draft.class, !scoresDone || !!hp), !!draft.class, !scoresDone)}
    ${prime ? primeSection(draft, 4) : ''}
    ${section(n(4), 'Hit points', '', hpBody, !!hp, !(scoresDone && cls) || step === 'prime')}
    ${choicesSection(draft, n(5))}
    ${grantsSection(draft, n(6))}
    ${section(n(7), 'Name', '', nameBody, false, step !== 'name')}</div>
    <p class="bld-discard"><a data-action="discardMine" title="Throw this character away${S.isGM ? '' : ': it uses up one of your allowance'}">${icon('trash')} Throw this character away</a></p>`;
}

// ---- Prime requisite: the class's, with the scores rolled. Nothing is worked out (games differ):
// the player types the XP % their rules give. It can be changed until the character is made.
function primeSection(draft, n) {
  const { abilities, value, notes } = draft.prime;
  const scores = scoresOf(draft) ?? {};
  const set = Number.isInteger(value);
  const typed = S.prime ?? (set ? String(value) : '');
  const chips = abilities.map((k) => `<div class="bld-roll-slot"><span class="bld-roll-label" title="${esc(ABILITIES[k])}">${ABILITY_ABBR[k]}</span><span class="bld-roll is-static"><span class="bld-roll-total">${scores[k] ?? '—'}</span><span class="bld-roll-mod">${scores[k] !== undefined ? mod(scores[k]) : ''}</span></span></div>`).join('');
  const body = `<p class="hint">Your class's prime requisite${abilities.length > 1 ? 's' : ''}, with your rolled score${abilities.length > 1 ? 's' : ''}:</p>
    <div class="bld-rolls">${chips}</div>
    ${notes ? `<p class="bld-prime-notes">${esc(notes)}</p>` : ''}
    <div class="bld-prime"><label class="bld-num"><span>XP adjustment (%)</span><input type="number" step="1" min="${PRIME_MIN}" max="${PRIME_MAX}" value="${esc(typed)}" placeholder="0" data-prime /></label>
      <button type="button" class="bld-primary" data-action="prime">${set ? 'Change' : 'Set'}</button>${set ? `<span class="hint">Set: ${signed(value)}%</span>` : ''}</div>
    <p class="hint">${notes ? "Use the notes above, or your game's rules," : "Look up your game's rules"} for how the prime requisite adjusts experience (B/X: −20, −10, 0, +5 or +10% by the score; some classes look at two scores, or have their own table). Type 0 for none. It adjusts the XP each class gains as Awarded XP is distributed, and can be changed later on the character's Details tab.</p>`;
  return section(n, 'Prime requisite', set ? `${signed(value)}% XP` : '', body, set, false);
}

// ---- Starting choices: the steps the campaign, ancestry and class have a new character do.
const SOURCE_LABEL = { campaign: 'Everyone', ancestry: 'Ancestry', class: 'Class' };
const loadingTables = new Set();
/** Read a table for the page (its name, formula and document lines, named), once. */
async function loadTable(ref) {
  if (!ref || loadingTables.has(ref)) return;
  loadingTables.add(ref);
  try { S.tables[ref] = await readTableInfo(ref); } finally { render(); }
}
const tableInfo = (ref) => { if (!S.tables[ref]) loadTable(ref); return S.tables[ref] ?? null; };

/** The player's own bonus to a step's roll, where the step asks for one. */
const bonusBox = (st, waiting) => (st.askBonus ? `<label class="bld-bonus" title="Your own bonus to this roll">Bonus <input type="number" step="1" min="-50" max="50" data-bonus-for="${esc(st.key)}" value="${esc(S.bonus[st.key] ?? 0)}"${waiting ? ' disabled' : ''} /></label>` : '');

function stepRow(draft, st, mode) {
  const res = draft.results?.[st.key];
  const give = isGiveStep(st);
  const t = st.table && !give ? tableInfo(st.table) : null;
  const tName = t?.name ?? (t?.error ? 'a table you can\'t read' : 'a table');
  const formula = t?.formula ? ` (${esc(t.formula)}${modifierText(st) ? ` ${esc(modifierText(st))}` : ''})` : '';
  const what = give ? `given${st.quantity > 1 ? ` × ${st.quantity}` : ''}`
    : st.kind === 'roll'
    ? `${esc(tName)}${formula}${st.times > 1 ? ` × ${st.times}` : ''}${st.unique ? ', no repeats' : ''}`
    : st.kind === 'either'
      ? `roll or choose ${st.times} from ${esc(tName)}${formula}${st.unique ? ', no repeats' : ''}`
      : `choose up to ${st.count} from ${esc(tName)}`;
  const head = `<div class="bld-choice-head"><span class="bld-src">${SOURCE_LABEL[st.source] ?? ''}</span><b>${esc(st.label || t?.name || (give ? res?.lines?.[0]?.name : '') || stepKindTitle(st.kind))}</b><span class="hint">${what}${st.kit ? ' · kit' : ''}</span></div>`;
  // A line with no document is text for the GM to add, or (blank, "None"…) nothing at all.
  const gotList = (lines) => (lines.length ? lines.map((l) => (isNoneLine(l)
    ? `<span class="bld-item is-none" title="Nothing came of this">${esc(String(l.text ?? '').trim() || 'None')}</span>`
    : `<span class="bld-item${l.link ? '' : ' is-text'}" title="${l.link ? '' : 'Text: the GM adds it'}">${l.count !== undefined ? `${l.count} × ` : ''}${esc(l.name || l.text)}</span>`)).join('') : '<span class="hint">Nothing.</span>');
  if (res) return `<div class="bld-choice is-done">${head}<div class="bld-got">${gotList(res.lines)}</div></div>`;
  if (give) return `<div class="bld-choice">${head}</div>`;
  if (!draft.hp) return `<div class="bld-choice">${head}</div>`;
  const waiting = st.kit && !mode;
  if (st.kind === 'either') return eitherRow(draft, st, t, head, gotList, waiting);
  if (st.kind === 'roll') return `<div class="bld-choice">${head}<p class="bld-actions">${bonusBox(st, waiting)}<button type="button" class="bld-primary" data-action="runStep" data-key="${esc(st.key)}"${waiting ? ' disabled' : ''}>${icon('dice-d20')} Roll</button>${waiting ? '<span class="hint">Choose a kit or buying first.</span>' : ''}</p></div>`;
  if (!t) return `<div class="bld-choice">${head}<p class="hint">Reading the table…</p></div>`;
  if (t.error) return `<div class="bld-choice">${head}<p class="bld-warn">The table ${t.error}. Ask the GM to let players see its lines.</p></div>`;
  const picked = S.picks[st.key] ?? [];
  const chips = t.choices.map((ch) => `<button type="button" class="bld-item bld-pickable${picked.includes(ch.link) ? ' is-chosen' : ''}" data-action="togglePick" data-key="${esc(st.key)}" data-link="${esc(ch.link)}"${waiting ? ' disabled' : ''}>${ch.count !== null && ch.count !== undefined && ch.count !== '' ? `${esc(ch.count)} × ` : ''}${esc(ch.name)}</button>`).join('');
  return `<div class="bld-choice">${head}<div class="bld-got">${chips || '<span class="hint">The table has no document lines.</span>'}</div>
    <p class="bld-actions"><button type="button" class="bld-primary" data-action="keepPicks" data-key="${esc(st.key)}"${waiting ? ' disabled' : ''}>Keep ${picked.length ? 'these' : 'none'} (${picked.length}/${st.count})</button></p></div>`;
}

/**
 * A roll-or-choose step: what's had so far, how many are left, a Roll button (one result), the
 * table's lines to pick from (up to what's left), and Finish to keep what's had.
 */
function eitherRow(draft, st, t, head, gotList, waiting) {
  const p = partialOf(draft, st.key);
  const left = Math.max(0, st.times - p.used);
  const off = waiting ? ' disabled' : '';
  const picked = S.picks[st.key] ?? [];
  const had = new Set(p.sigs);
  let pickBlock;
  if (!t) pickBlock = '<p class="hint">Reading the table…</p>';
  else if (t.error) pickBlock = `<p class="hint">You can't see the table's lines (${esc(t.error)}), so you can only roll. Ask the GM to let players see them to choose.</p>`;
  else {
    const chips = t.choices.map((ch) => {
      const gone = st.unique && had.has(ch.link);
      return `<button type="button" class="bld-item bld-pickable${picked.includes(ch.link) ? ' is-chosen' : ''}" data-action="togglePick" data-key="${esc(st.key)}" data-link="${esc(ch.link)}"${waiting || gone ? ' disabled' : ''}${gone ? ' title="Already had"' : ''}>${ch.count !== null && ch.count !== undefined && ch.count !== '' ? `${esc(ch.count)} × ` : ''}${esc(ch.name)}</button>`;
    }).join('');
    pickBlock = `<div class="bld-got">${chips || '<span class="hint">The table has no document lines to choose.</span>'}</div>`;
  }
  return `<div class="bld-choice bld-either">${head}
    ${p.used ? `<div class="bld-either-had"><span class="hint">So far:</span><div class="bld-got">${gotList(p.lines)}</div></div>` : ''}
    <p class="bld-either-left"><b>${left}</b> of ${st.times} left: roll for any of them, or choose.</p>
    ${pickBlock}
    <p class="bld-actions">
      ${bonusBox(st, waiting)}<button type="button" class="bld-primary" data-action="eitherRoll" data-key="${esc(st.key)}"${off}>${icon('dice-d20')} Roll one</button>
      ${t && !t.error ? `<button type="button" class="bld-primary" data-action="eitherPick" data-key="${esc(st.key)}"${off || !picked.length ? ' disabled' : ''}>Keep ${picked.length ? `these (${picked.length})` : 'chosen'}</button>` : ''}
      <button type="button" data-action="eitherFinish" data-key="${esc(st.key)}"${off} title="Keep what you have and give up the rest">Finish${left < st.times ? ` with ${p.lines.length ? 'these' : 'nothing'}` : ' without any'}</button>
      ${waiting ? '<span class="hint">Choose a kit or buying first.</span>' : ''}</p></div>`;
}

function choicesSection(draft, n) {
  const c = S.config;
  if (!draft.hp) return section(n, 'Starting choices', '', '<p class="hint">Anything your ancestry and class have you roll or choose (kit, spells…) comes up once hit points are rolled.</p>', false, true);
  const steps = draft.steps ?? [];
  const mode = equipmentOf(c, draft);
  let body = '';
  if (c.equipment === 'choice' && steps.some((st) => st.kit)) {
    const kitDone = steps.some((st) => st.kit && draft.results?.[st.key]);
    body += `<div class="bld-equip"><span class="hint">Equipment:</span>${['kit', 'buy'].map((m) => `<label class="bld-check"><input type="radio" name="equipment" value="${m}"${draft.equipment === m ? ' checked' : ''}${kitDone ? ' disabled' : ''} /><b>${m === 'kit' ? 'Starting kit' : 'Buy with starting gold'}</b></label>`).join('')}</div>`;
  }
  if (mode === 'buy') body += '<p class="hint">Buying equipment isn\'t in the builder yet: the GM adds what you buy. The kit steps are skipped.</p>';
  const shown = steps.filter((st) => !(st.kit && mode === 'buy'));
  body += shown.map((st) => stepRow(draft, st, mode)).join('') || (body ? '' : '<p class="hint">Nothing to roll or choose.</p>');
  return section(n, 'Starting choices', '', body, ['skills', 'name'].includes(draftStep(draft, c)), false);
}

// ---- Abilities and skills: what level 1 gives, and its skill points to spend.
function grantsSection(draft, n) {
  if (!draft.hp) return section(n, 'Abilities and skills', '', '<p class="hint">What your ancestry and class give you at level 1 (abilities, skill systems, skill points to spend) comes up once hit points are rolled.</p>', false, true);
  const grants = draft.grants ?? [];
  const kind = (g) => (g.type === 'osr.skills' ? 'Skill system' : g.category || 'Ability');
  const list = grants.length
    ? `<div class="bld-got bld-grants">${grants.map((g) => `<span class="bld-item" title="${esc(`${kind(g)}, from ${g.from}`)}">${g.type === 'osr.skills' ? '🎯 ' : ''}${esc(g.name)} <small>${esc(kind(g))}</small></span>`).join('')}</div>`
    : '<p class="hint">Nothing at level 1.</p>';
  const offers = (draft.skills ?? []).map((o) => {
    const left = o.points - draftSpent(o);
    const must = o.banking === 'spend';
    const rows = o.skills.map((k) => {
      const r = o.ranks?.[k.key] ?? 0;
      return `<div class="bld-skill"><span>${esc(k.name)}</span><span class="bld-skill-rank">
        <a class="res-step${r ? '' : ' is-off'}" data-action="draftSkill" data-slug="${esc(o.slug)}" data-key="${esc(k.key)}" data-delta="-1" title="Take a rank back">&minus;</a><b>${r}</b>
        <a class="res-step${left > 0 && r < o.cap ? '' : ' is-off'}" data-action="draftSkill" data-slug="${esc(o.slug)}" data-key="${esc(k.key)}" data-delta="1" title="${left > 0 ? (r < o.cap ? 'Spend a point on a rank' : `At most ${o.cap} at level 1`) : 'No points left'}">+</a></span></div>`;
    }).join('');
    return `<div class="bld-choice${left ? '' : ' is-done'}"><div class="bld-choice-head"><b>${esc(o.name)}</b><span class="hint"><b>${left}</b> of ${o.points} point${o.points === 1 ? '' : 's'} left${left ? (must ? ': spend them now' : ', or keep them for later') : ''} · at most ${o.cap} rank${o.cap === 1 ? '' : 's'} a skill</span></div>
      <div class="bld-skills">${rows}</div></div>`;
  }).join('');
  const owed = skillsOwed(draft);
  const done = !owed.length;
  return section(n, 'Abilities and skills', '', `${list}${offers ? `<h4 class="bld-sub">Skill points</h4>${offers}` : ''}`, done, false);
}

// ---- GM: editing steps (the campaign's, and a class's or ancestry's for this campaign)
/** The recipe a scope edits: the campaign's steps, or an option's (this campaign's, else its own). */
const recipeFor = (scope) => (scope === 'campaign' ? S.config.steps : S.config.recipes[scope] ?? recipeOf(S.own[scope]));
const writeRecipe = (scope, recipe) => (scope === 'campaign' ? write('steps', recipeOf(recipe)) : write('recipes', { ...S.config.recipes, [scope]: recipeOf(recipe) }));

const stepsEditor = (scope) => stepsEditorHtml(scope, recipeFor(scope));

/** The progression choices of the class or ancestry being edited, under the offered lists. */
function recipePanel() {
  const key = S.editing;
  const o = key ? S.config.options[key] : null;
  if (!o) return '';
  const kind = o.type === 'osr.class' ? 'class' : 'ancestry';
  const own = S.own[key];
  const ownSteps = recipeOf(own).steps.length;
  const override = S.config.recipes[key];
  const source = own === undefined ? 'Reading it from its archive…'
    : override ? `This campaign's version.${ownSteps ? ` The ${kind} has its own too (${ownSteps} step${ownSteps === 1 ? '' : 's'}).` : ''}`
      : ownSteps ? `The ${kind}'s own, which came with it. Changing it here makes this campaign's version; the ${kind} itself isn't changed.` : `None yet. Add steps for this campaign here.`;
  return `<section class="bld-panel bld-recipe"><header class="bld-recipe-head"><h3>Progression choices: ${esc(o.name)}</h3>${override ? `<button type="button" data-action="useOwn" title="Throw away this campaign's version">Use the ${kind}'s own</button>` : ''}<a data-action="closeRecipe" title="Close">✕</a></header>
    <p class="hint">${source} A ${kind}'s own steps are edited on its sheet (<b>Progression choices</b> tab), and travel with it. The builder takes level 1's; a class's later levels come up as characters level up.</p>${own === undefined ? '' : stepsEditor(key)}</section>`;
}
async function loadOwn(key) {
  const o = S.config.options[key];
  if (!o || key in S.own) return;
  try { S.own[key] = (await tavern.archives.get({ archive: o.archive, entry: o.entry }))?.data?.creation ?? null; } catch { S.own[key] = null; }
  render();
}
const stepCount = (key) => (S.config.recipes[key] ?? (S.own[key] !== undefined ? recipeOf(S.own[key]) : null))?.steps.length;

// ---------------------------------------------------------------- the GM's settings
function settingsView() {
  const c = S.config;
  const methods = S.hb.abilityMethods;
  const methodRows = methods.length ? methods.map((m) => `<label class="bld-check"><input type="checkbox" data-method="${esc(m.key)}"${c.methods[m.key] ? ' checked' : ''} /><b>${esc(m.label)}</b><span class="hint">${esc(m.formula)}${m.assign ? ', assign' : ', down the line'}</span></label>`).join('')
    : '<p class="hint">Home Brew ▸ Characters has none.</p>';
  const archiveRows = S.archives.length ? S.archives.map((a) => `<label class="bld-check"><input type="checkbox" data-archive="${esc(a.id)}"${c.archives.includes(a.id) ? ' checked' : ''} /><b>${esc(a.name)}</b><span class="hint">${a.source === 'campaign' ? 'campaign' : esc(a.source.replace(/^package:/, ''))} · ${a.count} entries</span></label>${shutWarning(a.id)}`).join('')
    : '<p class="hint">No archives.</p>';
  // Linked ids the campaign no longer has (deleted, or replaced by a new import): shown so they can be unlinked.
  const missingRows = missingArchives().map((id) => `<label class="bld-check"><input type="checkbox" data-archive="${esc(id)}" checked /><b>Missing archive</b><span class="hint">${esc(id)} · deleted or replaced; uncheck to unlink</span></label>`).join('');
  const optionRows = (type) => {
    const list = Object.entries(c.options).filter(([, o]) => o.type === type && c.archives.includes(o.archive)).sort(([, a], [, b]) => a.name.localeCompare(b.name));
    if (!list.length) return `<p class="hint">None in the linked archives.</p>`;
    return list.map(([k, o]) => `<label class="bld-check"><input type="checkbox" data-option="${esc(k)}"${o.enabled ? ' checked' : ''} /><b>${esc(o.name)}</b>${type === 'osr.class' ? `<span class="hint">Hit Die ${esc(hitDieFormula(o.hitDice).replace(/^1/, ''))}</span>` : ''}<span class="hint">${esc(archiveName(o.archive))}</span><a class="bld-gear${S.editing === k ? ' is-open' : ''}" data-action="editRecipe" data-key="${esc(k)}" title="Progression choices: what a new character rolls or chooses for this">⚙${stepCount(k) ? ` ${stepCount(k)}` : ''}</a></label>`).join('');
  };
  const SHORT = { full: 'All', choose: 'Set', single: 'One' };
  const rr = (prefix, r, short = false) => Object.keys(REROLL_KINDS).map((k) => `<label class="bld-num" title="${esc(`${REROLL_KINDS[k].label}: ${REROLL_KINDS[k].hint}`)}"><span>${esc(short ? SHORT[k] : REROLL_KINDS[k].label)}</span><input type="number" min="0" max="99" step="1" value="${r[k]}" data-${prefix}="${k}" /></label>`).join('');
  const players = S.members.filter((m) => m.role !== 'gm');
  const playerRows = players.length ? players.map((m) => {
    const a = c.allowances[m.id] ?? { count: 0, used: 0, rerolls: c.rerolls };
    const d = S.drafts[m.id];
    const status = d ? draftLabel(d) : '';
    return `<tr data-member="${esc(m.id)}" data-name="${esc(m.name)}"><td class="bld-player">${esc(m.name)}</td>
      <td><input type="number" min="0" max="99" step="1" value="${a.count}" data-allow="count" title="Characters they may make in all" /></td><td class="num" title="${a.used - a.discarded} made, ${a.discarded} thrown away">${a.used}${a.discarded ? `<span class="hint"> (${a.discarded} thrown away)</span>` : ''}</td><td class="num"><b>${Math.max(0, a.count - a.used)}</b></td>
      <td><div class="bld-rr">${rr('allow-reroll', a.rerolls, true)}</div></td>
      <td class="bld-draft">${status ? `${esc(status)} <a data-action="discard" title="Throw away their character in the making: rolls, rerolls and picks. It uses up the allowance; +1 gives them another.">${icon('trash')}</a>` : '<span class="hint">—</span>'}</td>
      <td><button type="button" data-action="grant" title="Let them make one more">+1</button></td></tr>`;
  }).join('') : '<tr><td colspan="7"><p class="hint">No players.</p></td></tr>';
  return `<div class="bld-settings">
    <section class="bld-panel"><h3>Ways to roll</h3><p class="hint">Switch on the ways players may roll ability scores now. Home Brew ▸ Characters lists them.</p>${methodRows}</section>
    <section class="bld-panel"><h3>Archives</h3><p class="hint">Where classes and ancestries come from. The builder offers players only the ones you tick below. Players need to be able to browse a linked archive (its <b>Permissions…</b> in the Archives list) for the chosen class and ancestry to come onto their new character.</p>${archiveRows}${missingRows}
      <p class="bld-actions"><button type="button" data-action="refreshLists"${S.loadingLists ? ' disabled' : ''}>${S.loadingLists ? 'Reading the archives…' : '↻ Read the archives and permissions again'}</button></p></section>
    <section class="bld-panel bld-two"><div><h3>Ancestries offered</h3>${optionRows('osr.ancestry')}</div><div><h3>Classes offered</h3>${optionRows('osr.class')}</div></section>
    ${recipePanel()}
    <section class="bld-panel"><h3>Starting equipment</h3><div class="bld-row"><select data-equipment>${options(EQUIPMENT_MODES, c.equipment)}</select></div><p class="hint">A starting kit is the steps marked <b>Kit</b> (a class's armour and weapon rolls, say). Buying skips them; the shop isn't in the builder yet, so the GM adds what's bought. <b>Player's choice</b> lets each player pick.</p></section>
    <section class="bld-panel"><h3>Everyone's starting choices</h3><p class="hint">Steps every new character does, before their ancestry's and class's: Dolmenwood's adventuring items or trinket, say. Each class's and ancestry's own are behind its ⚙ above. Steps use the campaign's tables or archived ones (an archived table travels with the class it's in). A step's table must let players roll it, and a <b>Choose</b> step's must let them see its lines.</p>${stepsEditor('campaign')}</section>
    <section class="bld-panel"><h3>Hit points</h3><div class="bld-row"><select data-hp="rule">${options(HP_RULES, c.hp.rule)}</select><label class="bld-num"><span>At least</span><input type="number" min="1" max="99" step="1" value="${c.hp.minimum}" data-hp="minimum" /></label></div></section>
    <section class="bld-panel"><h3>Rerolls</h3><p class="hint">What a new allowance comes with; change each player's below. A draft keeps what its allowance had when its scores were rolled.</p><div class="bld-rr">${rr('reroll', c.rerolls)}</div></section>
    <section class="bld-panel"><h3>Players</h3><p class="hint">An allowance is how many new characters a player may make with the builder; each one made uses one. It doesn't cap how many characters they have.</p>
      <div class="bld-table-wrap"><table class="bld-players"><thead><tr><th>Player</th><th>Allowance</th><th class="num">Used</th><th class="num">Left</th><th title="Reroll all · Roll a second set · Reroll one score">Rerolls</th><th>Draft</th><th></th></tr></thead><tbody>${playerRows}</tbody></table></div></section>
  </div>`;
}
const archiveName = (id) => S.archives.find((a) => a.id === id)?.name ?? id;
const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
/** Under a linked archive: the players who can't browse it, so can't have its classes and ancestries. */
function shutWarning(archive) {
  const shut = S.config.archives.includes(archive) ? S.shut[archive] : null;
  if (!shut?.length) return '';
  return `<p class="bld-warn">⚠ ${esc(names(shut))} can't browse this archive, so can't take its classes or ancestries. Open it to them with <b>Permissions…</b> in the Archives list (Observer or more).</p>`;
}
/** Linked archive ids the campaign no longer has (known only once the archive list has loaded). */
function missingArchives() {
  if (!S.archivesLoaded) return [];
  return S.config.archives.filter((id) => !S.archives.some((a) => a.id === id));
}
/** A line for the top of the GM's view when any linked archive is shut to a player, or gone. */
function shutBanner() {
  if (!S.isGM) return '';
  const missing = missingArchives();
  const archives = S.config.archives.filter((a) => S.shut[a]?.length && !missing.includes(a));
  const see = S.tab === 'settings' ? '' : ' See <a data-action="tab" data-tab="settings">Settings</a>.';
  const gone = missing.length ? `<p class="bld-warn">⚠ ${missing.length > 1 ? `${missing.length} linked archives no longer exist` : 'A linked archive no longer exists'} (deleted, or replaced by a new import). Unlink ${missing.length > 1 ? 'them' : 'it'} and link the current one.${see}</p>` : '';
  const shut = archives.length ? `<p class="bld-warn">⚠ Some players can't browse ${esc(names(archives.map(archiveName)))}, so can't take ${archives.length > 1 ? 'their' : 'its'} classes and ancestries.${see}</p>` : '';
  return gone + shut;
}
function draftLabel(d) {
  const step = draftStep(d, S.config);
  const scores = scoresOf(d);
  const s = scores ? ABILITY_KEYS.map((k) => scores[k]).join('/') : 'rolling';
  return `${s}${d.ancestry ? ` · ${S.config.options[d.ancestry]?.name ?? '?'}` : ''}${d.class ? ` ${S.config.options[d.class]?.name ?? '?'}` : ''}${d.hp ? ` · ${d.hp.total} hp` : ''}${step === 'name' ? ' · ready' : ''}`;
}

// ---------------------------------------------------------------- page
onTableNames(() => render());
function render() {
  const tabs = S.isGM ? `<nav class="bld-tabs">${[['build', 'Build'], ['settings', 'Settings']].map(([id, l]) => `<a class="item${S.tab === id ? ' active' : ''}" data-action="tab" data-tab="${id}">${l}</a>`).join('')}</nav>` : '';
  root().innerHTML = `<header class="bld-head"><h2>Character Builder</h2>${tabs}</header>${shutBanner()}${S.isGM && S.tab === 'settings' ? settingsView() : buildView()}`;
  root().removeAttribute('aria-busy');
}

// GM writes, a part of the `builder` area at a time (the rules write `builder.allowances` too).
const write = (part, value) => guard(tavern.store.set(`builder.${part}`, JSON.parse(JSON.stringify(value))));

async function loadArchives() {
  if (!S.isGM) return;
  try { S.archives = await tavern.archives.list(); S.archivesLoaded = true; } catch { S.archives = []; }
  render();
}
async function loadMembers() {
  if (!S.isGM) return;
  try { S.members = (await tavern.members.list({ limit: 100 })).members ?? []; } catch { S.members = []; }
  render();
}

/**
 * Which players can't browse each linked archive (TM archives.accessOf). The chosen class and
 * ancestry come in as the player, so a shut archive keeps them from making the character.
 */
let checking = 0;
async function checkAccess() {
  if (!S.isGM || !tavern.archives.accessOf) return;
  const run = ++checking;
  if (!S.members.length) await loadMembers();
  const players = S.members.filter((m) => m.role !== 'gm');
  const shut = {};
  for (const archive of S.config.archives) {
    if (!players.length) break;
    // Every player's access in one call (F52): { [memberId]: 'none' | 'view' | 'edit' | 'owner' }.
    let access = null;
    try { access = await tavern.archives.accessOf(archive, players.map((m) => m.id)); } catch { access = null; }
    const out = players.filter((m) => !access?.[m.id] || access[m.id] === 'none').map((m) => m.name);
    if (out.length) shut[archive] = out;
  }
  if (run !== checking) return; // a newer check is under way
  S.shut = shut;
  render();
}

/** Every entry an archive search finds, a page at a time (with `data`, a page holds what fits, up to 100). */
async function searchAll(filter) {
  const all = [];
  for (let offset = 0; ;) {
    const { entries, total } = await tavern.archives.search({ ...filter, offset });
    all.push(...entries);
    offset += entries.length;
    if (!entries.length || offset >= total) return all;
  }
}

/** Read the classes and ancestries in the linked archives into the offer, keeping what was switched off. */
async function refreshLists() {
  S.loadingLists = true; render();
  checkAccess();
  const next = {};
  try {
    for (const archive of S.config.archives) {
      for (const type of ['osr.ancestry', 'osr.class']) {
        for (const e of await searchAll({ archive, type, data: type === 'osr.class' })) {
          const key = optionKey(archive, e.id);
          const before = S.config.options[key];
          const hitDice = type === 'osr.class' ? String(e.data?.hitDice ?? before?.hitDice ?? '') : before?.hitDice ?? '';
          const raceAsClass = type === 'osr.class' ? !!(e.data ? e.data.raceAsClass : before?.raceAsClass) : false;
          next[key] = { archive, entry: e.id, type, name: e.name, hitDice, raceAsClass, enabled: before ? before.enabled : true };
        }
      }
    }
    await write('options', next);
  } catch (e) { toast(`Couldn't read the archives: ${e?.message ?? e}`); }
  S.loadingLists = false; render();
}

const ACTIONS = {
  tab: (el) => { S.tab = el.dataset.tab; render(); if (S.tab === 'settings') { loadArchives(); loadMembers().then(checkAccess); } },
  start: () => runAction('builder-start', { method: S.method }),
  reroll: (el) => { const args = { kind: el.dataset.kind }; if (el.dataset.kind === 'single') args.index = S.pick; S.pick = null; S.assignment = null; return runAction('builder-reroll', args); },
  pickScore: (el) => { const i = Number(el.dataset.index); S.pick = S.pick === i ? null : i; render(); },
  keep: (el) => { S.assignment = null; return runAction('builder-keep', { set: Number(el.dataset.set) }); },
  about: (el) => {
    const o = S.config.options[el.dataset.key];
    if (o) Promise.resolve(tavern.sheet.openLink(`archive:${o.archive}/${o.entry}`)).catch(() => tavern.ui?.notify?.(`Couldn't open ${o.name}.`));
  },
  pick: (el) => { if (el.dataset.kind === 'class') S.prime = null; return runAction('builder-pick', { kind: el.dataset.kind, key: el.dataset.key }); },
  prime: async () => {
    const typed = document.querySelector('[data-prime]')?.value ?? S.prime ?? '';
    const r = await runAction('builder-prime', { value: String(typed).trim() === '' ? 0 : typed });
    if (r?.ok) S.prime = null;
  },
  hp: () => runAction('builder-hp', {}),
  draftSkill: (el) => { if (!el.classList.contains('is-off')) return runAction('builder-skill', { slug: el.dataset.slug, key: el.dataset.key, delta: Number(el.dataset.delta) }); return undefined; },
  finish: async () => { const r = await runAction('builder-finish', { name: S.name }); if (r?.ok) { S.name = ''; S.prime = null; toast('Character made.'); } },
  refreshLists,
  runStep: (el) => runAction('builder-step', { key: el.dataset.key, bonus: Number(S.bonus[el.dataset.key]) || 0 }),
  togglePick: (el) => {
    const key = el.dataset.key;
    const st = (myDraft()?.steps ?? []).find((x) => x.key === key);
    const list = new Set(S.picks[key] ?? []);
    // A roll-or-choose step: up to what's left of it.
    const most = st?.kind === 'either' ? Math.max(0, st.times - partialOf(myDraft(), key).used) : (st?.count ?? 1);
    if (list.has(el.dataset.link)) list.delete(el.dataset.link);
    else if (list.size < most) list.add(el.dataset.link);
    else return toast(st?.kind === 'either' ? `Only ${most} left.` : `Choose up to ${most}.`);
    S.picks[key] = [...list];
    render();
  },
  eitherRoll: (el) => runAction('builder-step', { key: el.dataset.key, how: 'roll', bonus: Number(S.bonus[el.dataset.key]) || 0 }),
  eitherPick: async (el) => {
    const r = await runAction('builder-step', { key: el.dataset.key, how: 'pick', picks: S.picks[el.dataset.key] ?? [] });
    if (r?.ok) delete S.picks[el.dataset.key];
  },
  eitherFinish: async (el) => {
    const st = (myDraft()?.steps ?? []).find((x) => x.key === el.dataset.key);
    const left = st ? st.times - partialOf(myDraft(), st.key).used : 0;
    if (left > 0 && !(await tavern.ui.confirm(`Finish with ${left} left unused? They can't be had later.`, { ok: 'Finish' }))) return;
    const r = await runAction('builder-step', { key: el.dataset.key, how: 'finish' });
    if (r?.ok) delete S.picks[el.dataset.key];
  },
  keepPicks: async (el) => {
    const r = await runAction('builder-step', { key: el.dataset.key, picks: S.picks[el.dataset.key] ?? [] });
    if (r?.ok) delete S.picks[el.dataset.key];
  },
  editRecipe: (el) => { S.editing = S.editing === el.dataset.key ? null : el.dataset.key; if (S.editing) loadOwn(S.editing); render(); },
  closeRecipe: () => { S.editing = null; render(); },
  useOwn: async () => {
    const o = S.config.options[S.editing];
    if (!(await tavern.ui.confirm(`Throw away this campaign's progression choices for ${o?.name ?? 'it'}, and use its own?`, { ok: 'Use its own' }))) return;
    const { [S.editing]: _gone, ...rest } = S.config.recipes;
    return write('recipes', rest);
  },
  addStep: (el) => writeRecipe(el.dataset.scope, withStep(recipeFor(el.dataset.scope))),
  pickTable: (el) => {
    const { scope, index } = stepAt(el);
    pickTable((ref) => writeRecipe(scope, withField(recipeFor(scope), index, 'table', ref)), { current: recipeFor(scope).steps[index]?.table });
  },
  pickStepItem: (el) => {
    const { scope, index } = stepAt(el);
    pickStepItem((ref) => writeRecipe(scope, withField(recipeFor(scope), index, 'item', ref)), { current: recipeFor(scope).steps[index]?.item });
  },
  removeStep: (el) => { const scope = el.closest('[data-scope]').dataset.scope; return writeRecipe(scope, withoutStep(recipeFor(scope), el)); },
  copyStep: (el) => { const scope = el.closest('[data-scope]').dataset.scope; return writeRecipe(scope, withCopy(recipeFor(scope), el)); },
  moveStep: (el) => { if (el.classList.contains('is-off')) return undefined; const scope = el.closest('[data-scope]').dataset.scope; return writeRecipe(scope, withMoved(recipeFor(scope), el, Number(el.dataset.delta))); },
  sortSteps: (el) => { const scope = el.dataset.scope; return writeRecipe(scope, withSorted(recipeFor(scope))); },
  grant: (el) => {
    const tr = el.closest('[data-member]');
    const all = S.config.allowances;
    const a = all[tr.dataset.member] ?? { name: tr.dataset.name, count: 0, used: 0, rerolls: S.config.rerolls };
    return write('allowances', { ...all, [tr.dataset.member]: { ...a, name: tr.dataset.name, count: a.count + 1 } });
  },
  discard: async (el) => {
    const tr = el.closest('[data-member]');
    if (!(await tavern.ui.confirm(`Throw away ${tr.dataset.name}'s character in the making? Its rolls and rerolls are gone, and it uses up the allowance it was rolled on. Give them another with **+1** if they should start again.`, { ok: 'Throw away' }))) return;
    return runAction('builder-discard', { user: tr.dataset.member });
  },
  discardMine: async () => {
    const text = S.isGM ? 'Throw this character away? Its rolls are gone.'
      : `Throw this character away? Its rolls are gone, and it uses up one of your allowance${allowanceLeft(S.config, S.viewer.id) > 1 ? '' : ": you'll need the GM for another"}.`;
    if (!(await tavern.ui.confirm(text, { ok: 'Throw away' }))) return;
    S.name = ''; S.assignment = null; S.pick = null;
    return runAction('builder-discard', {});
  },
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-action]');
  if (!t || !ACTIONS[t.dataset.action] || t.disabled) return;
  e.preventDefault();
  ACTIONS[t.dataset.action](t);
});
// Dragging rolls onto abilities (HTML5 drag and drop, within the page).
let drag = null;
document.addEventListener('dragstart', (e) => {
  const t = e.target.closest?.('[data-roll][draggable="true"]');
  if (!t) return;
  drag = { roll: Number(t.dataset.roll), from: t.dataset.from };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', t.dataset.roll);
  requestAnimationFrame(() => t.classList.add('is-dragging'));
});
document.addEventListener('dragover', (e) => {
  const zone = drag && e.target.closest?.('[data-drop]');
  if (!zone) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  for (const z of document.querySelectorAll('[data-drop].is-over')) if (z !== zone) z.classList.remove('is-over');
  zone.classList.add('is-over');
});
document.addEventListener('dragleave', (e) => {
  const zone = e.target.closest?.('[data-drop]');
  if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('is-over');
});
document.addEventListener('drop', (e) => {
  const zone = drag && e.target.closest?.('[data-drop]');
  if (!zone) return;
  e.preventDefault();
  const d = drag;
  drag = null;
  placeRoll(d, zone.dataset.drop);
});
document.addEventListener('dragend', () => {
  drag = null;
  for (const z of document.querySelectorAll('.is-over, .is-dragging')) z.classList.remove('is-over', 'is-dragging');
});
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-name]')) S.name = e.target.value;
  if (e.target.matches('[data-prime]')) S.prime = e.target.value;
  if (e.target.matches('[data-bonus-for]')) S.bonus[e.target.dataset.bonusFor] = e.target.value;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('[data-name]')) ACTIONS.finish();
  if (e.key === 'Enter' && e.target.matches('[data-prime]')) ACTIONS.prime();
});
document.addEventListener('change', (e) => {
  const el = e.target;
  const c = S.config;
  if (el.name === 'method') { S.method = el.value; return; }
  if (el.name === 'equipment') return runAction('builder-equipment', { mode: el.value });
  if (!S.isGM) return;
  if (el.matches('[data-equipment]')) return write('equipment', el.value);
  if (el.dataset.sf) { const scope = el.closest('[data-scope]').dataset.scope; return writeRecipe(scope, changeStep(recipeFor(scope), el)); }
  if (el.dataset.method) return write('methods', { ...c.methods, [el.dataset.method]: el.checked });
  if (el.dataset.archive) {
    const archives = el.checked ? [...new Set([...c.archives, el.dataset.archive])] : c.archives.filter((a) => a !== el.dataset.archive);
    // Unlinked: its offers go; linked: read it.
    const opts = Object.fromEntries(Object.entries(c.options).filter(([, o]) => archives.includes(o.archive)));
    return Promise.all([write('archives', archives), write('options', opts)]).then(() => { S.config = builderConfigOf({ ...S.stored, archives, options: opts }); checkAccess(); if (el.checked) refreshLists(); });
  }
  if (el.dataset.option) return write('options', { ...c.options, [el.dataset.option]: { ...c.options[el.dataset.option], enabled: el.checked } });
  if (el.dataset.hp) return write('hp', { ...c.hp, [el.dataset.hp]: el.dataset.hp === 'rule' ? el.value : Number(el.value) });
  if (el.dataset.reroll) return write('rerolls', { ...c.rerolls, [el.dataset.reroll]: Number(el.value) });
  const tr = el.closest('[data-member]');
  if (tr && (el.dataset.allow || el.dataset.allowReroll)) {
    const all = c.allowances;
    const a = { name: tr.dataset.name, count: 0, used: 0, rerolls: { ...c.rerolls }, ...all[tr.dataset.member] };
    if (el.dataset.allow) a.count = Math.max(0, Math.trunc(Number(el.value)) || 0);
    else a.rerolls = { ...a.rerolls, [el.dataset.allowReroll]: Math.max(0, Math.trunc(Number(el.value)) || 0) };
    return write('allowances', { ...all, [tr.dataset.member]: { ...a, name: tr.dataset.name } });
  }
});

tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); render(); });
tavern.store.subscribe('builder', (v) => {
  const before = S.config.archives.join('|');
  S.stored = v && typeof v === 'object' ? v : {};
  S.config = builderConfigOf(S.stored);
  render();
  // Linked archives changed (here or in another GM's window): check who can browse them.
  if (S.config.archives.join('|') !== before) checkAccess();
});
tavern.store.subscribe('drafts', (v) => {
  const before = JSON.stringify(myDraft()?.assignment ?? null);
  S.drafts = v && typeof v === 'object' ? v : {};
  // A new set (or a new draft) starts the placing afresh.
  if (JSON.stringify(myDraft()?.assignment ?? null) !== before || !myDraft()) S.assignment = null;
  render();
});
tavern.viewer.get().then((v) => {
  S.viewer = v;
  S.isGM = v?.role === 'gm';
  render();
  loadArchives(); // names for the warning
  checkAccess();
}).catch(() => render());
render();
