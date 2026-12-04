// The progression-choices step editor (shared/builder.js recipes), for the pages that edit one: a
// class's or ancestry's sheet (its own steps, `data.creation`) and the Character Builder's settings
// (the campaign's steps, and this campaign's versions of a class's). Each row is a step: what it
// does, its label, its table, how many, no repeats, kit, and the level it's for. The page owns where
// the recipe is kept; this draws it and works out the changed recipe.
//
// A step's table is picked in a search window (`pickTable`), not a list: a built-up world can have
// far too many tables to scroll through. It asks core for tables by part of their name, in the
// campaign and in every archive the viewer may browse.
import { STEP_KINDS, recipeOf, stepOf, blankStep, archiveLink, isGiveStep } from '../shared/builder.js';
import { PHYSICAL_TYPES } from '../shared/config.js';

/** A step's number box: how many rolls (roll), how many picks at most (choose), how many results (either). */
const STEP_NUM = {
  roll: { title: 'How many times to roll', label: '×', field: 'times' },
  choose: { title: 'How many may be chosen, at most', label: 'Up to', field: 'count' },
  either: { title: 'How many results: each one rolled or chosen, as the player likes', label: '×', field: 'times' },
  give: { title: 'How many of it (its quantity)', label: 'Qty', field: 'quantity', max: 9999 },
};
import { esc, icon, options, modal } from './lib.js';

const SHOWN = 50;

// ---- the names of the tables steps use (looked up once each, then kept)
const names = new Map();
const looking = new Set();
let named = () => {};
/** What to call when table names have been looked up (the page's render). */
export const onTableNames = (fn) => { named = fn; };

async function lookUp(refs) {
  const todo = refs.filter((r) => r && !names.has(r) && !looking.has(r));
  if (!todo.length) return;
  todo.forEach((r) => looking.add(r));
  await loadArchiveNames();
  await Promise.all(todo.map(async (ref) => {
    try {
      const a = archiveLink(ref);
      const doc = a ? await tavern.archives.get({ archive: a.archive, entry: a.entry }) : await tavern.documents.get(ref);
      names.set(ref, doc?.name ? { name: doc.name, where: a ? archiveName(a.archive) : null } : { missing: true });
    } catch { names.set(ref, { missing: true }); }
    looking.delete(ref);
  }));
  named();
}

let archiveNames = null;
async function loadArchiveNames() {
  if (archiveNames) return archiveNames;
  archiveNames = new Map();
  try { for (const a of await tavern.archives.list()) archiveNames.set(a.id, a.name); } catch { /* none */ }
  return archiveNames;
}
const archiveName = (id) => archiveNames?.get(id) ?? 'an archive';

function tableButton(ref, editable) {
  const n = ref ? names.get(ref) : null;
  const label = !ref ? 'Choose a table…' : n?.missing ? `Missing: ${ref}` : n ? n.name : 'Reading…';
  const title = !ref ? 'Choose the table it uses' : n?.missing ? "This table can't be found or read" : n?.where ? `In ${n.where}` : 'In this campaign';
  return `<button type="button" class="step-table${ref ? '' : ' is-empty'}${n?.missing ? ' is-missing' : ''}" data-action="pickTable" title="${esc(title)}"${editable ? '' : ' disabled'}>${icon('search')}<span>${esc(label)}</span>${n?.where ? `<small>${esc(n.where)}</small>` : ''}</button>`;
}

function itemButton(ref, editable) {
  const n = ref ? names.get(ref) : null;
  const label = !ref ? 'Choose an item…' : n?.missing ? `Missing: ${ref}` : n ? n.name : 'Reading…';
  const title = !ref ? 'Choose the item it gives' : n?.missing ? "This item can't be found or read" : n?.where ? `In ${n.where}` : 'In this campaign';
  return `<button type="button" class="step-table${ref ? '' : ' is-empty'}${n?.missing ? ' is-missing' : ''}" data-action="pickStepItem" title="${esc(title)}"${editable ? '' : ' disabled'}>${icon('search')}<span>${esc(label)}</span>${n?.where ? `<small>${esc(n.where)}</small>` : ''}</button>`;
}

/**
 * The editor for one recipe. `scope` names it for the page's handlers (rows carry `data-scope` and
 * `data-index`, fields `data-sf`, buttons `data-action="addStep"` / `"copyStep"` / `"moveStep"` (`data-delta`) /
 * `"sortSteps"` / `"removeStep"` / `"pickTable"` / `"pickStepItem"` (a give step's item).
 */
export function stepsEditor(scope, recipe, { editable = true } = {}) {
  const off = editable ? '' : ' disabled';
  const steps = recipeOf(recipe).steps;
  lookUp(steps.map((st) => (isGiveStep(st) ? st.item : st.table)));
  const rows = steps.map((st, i) => `<div class="step-edit" data-scope="${esc(scope)}" data-index="${i}">
    <select data-sf="kind" title="What the step does"${off}>${options(STEP_KINDS, st.kind)}</select>
    <input type="text" data-sf="label" value="${esc(st.label)}" placeholder="Label (Armour, Starting spell…)"${off} />
    ${isGiveStep(st) ? itemButton(st.item, editable) : tableButton(st.table, editable)}
    <label class="step-num" title="${STEP_NUM[st.kind].title}"><span>${STEP_NUM[st.kind].label}</span><input type="number" min="1" max="${STEP_NUM[st.kind].max ?? 20}" step="1" data-sf="${STEP_NUM[st.kind].field}" value="${st[STEP_NUM[st.kind].field]}"${off} /></label>
    ${st.kind === 'roll' || st.kind === 'either' ? `<label class="step-tick" title="${st.kind === 'either' ? 'Nothing twice: a roll goes again on something already had, and a pick can\'t be one' : 'Roll again when the same thing comes up'}"><input type="checkbox" data-sf="unique"${st.unique ? ' checked' : ''}${off} />No repeats</label>` : '<span></span>'}
    <label class="step-tick" title="Part of the starting kit: skipped when the character buys equipment instead"><input type="checkbox" data-sf="kit"${st.kit ? ' checked' : ''}${off} />Kit</label>
    <label class="step-num" title="The level it's for: 1 is when the character is made (later levels are for levelling up)"><span>Lvl</span><input type="number" min="1" max="20" step="1" data-sf="level" value="${st.level}"${off} /></label>
    ${editable ? `<span class="step-controls"><a class="step-move${i === 0 ? ' is-off' : ''}" data-action="moveStep" data-delta="-1" title="Move up">↑</a><a class="step-move${i === steps.length - 1 ? ' is-off' : ''}" data-action="moveStep" data-delta="1" title="Move down">↓</a><a class="step-copy" data-action="copyStep" title="Copy it, for the next level (change its Lvl for another)">${icon('copy')}</a><a class="step-remove" data-action="removeStep" title="Delete">${icon('trash')}</a></span>` : '<span></span>'}
    ${st.kind === 'roll' || st.kind === 'either' ? `<div class="step-mod" title="Added to the table's roll (Dolmenwood's Rune Granted: 2d6 + @classlevel, asking the player)"><span>Roll +</span>
      <label class="step-bonus" title="A number or a formula: @classlevel (this class's level), @charlevel (the character's), an ability's modifier (@str, @dex…). 1d6 tables etc. add it to their roll."><span>Bonus</span><input type="text" maxlength="80" data-sf="bonus" value="${esc(st.bonus)}" placeholder="@classlevel + 1"${off} /></label>
      <label class="step-tick" title="The player types a bonus of their own as they roll"><input type="checkbox" data-sf="askBonus"${st.askBonus ? ' checked' : ''}${off} />Ask the player</label></div>` : ''}</div>`).join('');
  const sorted = steps.every((st, i) => i === 0 || steps[i - 1].level <= st.level);
  return `<div class="step-edits">${rows || '<p class="hint">No steps.</p>'}</div>${editable ? `<p class="step-actions"><button type="button" data-action="addStep" data-scope="${esc(scope)}">${icon('plus')} Add step</button>${steps.length > 1 ? `<button type="button" data-action="sortSteps" data-scope="${esc(scope)}"${sorted ? ' disabled title="Already in level order"' : ' title="Put the steps in level order (steps of the same level keep their order)"'}>Sort by level</button>` : ''}</p>` : ''}`;
}

/**
 * The table search window. Typing asks core for tables with that in their name, in the campaign
 * and every archive the viewer may browse; clicking one calls `onPick(ref)` with its reference
 * (its id, or `archive:<archive>/<entry>`) and closes.
 */
export const pickTable = (onPick, { current = '' } = {}) => pickDocument(onPick, { current, types: ['core.table'], title: 'Choose a table', noun: 'tables' });
/** The same window for a give step's item: any physical item (gear, a weapon, armour, a container…). */
export const pickStepItem = (onPick, { current = '' } = {}) => pickDocument(onPick, { current, types: [...PHYSICAL_TYPES], title: 'Choose an item', noun: 'items' });

/**
 * A search window for documents of some types (`types`), in the campaign and every archive the
 * viewer may browse. `onPick(ref, found)`: its reference, and `{ name, type, origin }`, where
 * `origin` is how a copy of it is known (core's `flags.core.origin`, else the original's id).
 */
export function pickDocument(onPick, { current = '', types = [], title = 'Choose', noun = 'documents' } = {}) {
  let found = { campaign: [], archived: [], more: false };
  let asked = 0;
  let state = 'reading';
  const ok = (d) => !types.length || types.includes(d.type);
  const row = (ref, name, where) => `<a class="lookup-row${ref === current ? ' is-current' : ''}" data-action="pick" data-ref="${esc(ref)}"><span class="lookup-info"><span class="lookup-name">${esc(name)}</span><span class="lookup-tags">${esc(where)}</span></span>${ref === current ? icon('check') : ''}</a>`;
  const list = () => {
    if (state === 'reading' && !found.campaign.length && !found.archived.length) return '<p class="hint">Searching…</p>';
    const rows = [...found.campaign.map((t) => row(t.id, t.name, 'This campaign')), ...found.archived.map((e) => row(`archive:${e.archive}/${e.id}`, e.name, archiveName(e.archive)))];
    if (!rows.length) return `<p class="hint">No ${esc(noun)} match.</p>`;
    return rows.join('') + (found.more ? '<p class="hint">More match than are shown: type more of the name.</p>' : '');
  };
  const m = modal({
    title,
    body: () => `<div class="lookup-body table-pick"><div class="lookup-head"><input type="search" class="lookup-search" autocomplete="off" placeholder="Search ${esc(noun)} by name" /></div><div class="lookup-list"></div></div>`,
    onRender: (box) => {
      const input = box.querySelector('.lookup-search');
      const out = box.querySelector('.lookup-list');
      const draw = () => { out.innerHTML = list(); };
      let timer = 0;
      const search = async () => {
        const name = input.value.trim();
        const n = ++asked;
        state = 'reading'; draw();
        await loadArchiveNames();
        // One type: asked by type. Several: by name only, kept to those types here.
        const filters = types.length === 1 ? [{ type: types[0] }] : types.map((type) => ({ type }));
        const named = (f) => ({ ...f, ...(name ? { name } : {}) });
        const results = await Promise.all(filters.map((f) => Promise.all([
          tavern.documents.list(named(f)).then((l) => l ?? []).catch(() => []),
          tavern.archives.search({ ...named(f), limit: SHOWN }).catch(() => ({ entries: [], total: 0 })),
        ])));
        if (n !== asked) return; // a newer search is on its way
        const byName = (a, b) => a.name.localeCompare(b.name);
        const campaign = results.flatMap(([c]) => c).filter(ok);
        const archived = results.flatMap(([, a]) => a.entries ?? []).filter(ok);
        found = {
          campaign: campaign.sort(byName).slice(0, SHOWN),
          archived: archived.sort(byName).slice(0, SHOWN),
          more: campaign.length > SHOWN || archived.length > SHOWN || results.some(([, a]) => (a.total ?? 0) > (a.entries ?? []).length),
        };
        state = 'done'; draw();
      };
      input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 200); });
      input.focus();
      search();
    },
    onAction: async (action, el, { close }) => {
      if (action !== 'pick') return;
      close();
      const ref = el.dataset.ref;
      const a = archiveLink(ref);
      let doc = null;
      try { doc = a ? await tavern.archives.get({ archive: a.archive, entry: a.entry }) : await tavern.documents.get(ref); } catch { doc = null; }
      const id = a ? a.entry : ref;
      onPick(ref, { name: doc?.name ?? el.querySelector('.lookup-name')?.textContent ?? '', type: doc?.type ?? '', origin: doc?.flags?.core?.origin || id });
    },
  });
  return m;
}

/** Where a field's step is: its scope and index, read before the page draws again. */
export const stepAt = (el) => { const row = el.closest('[data-scope]'); return { scope: row.dataset.scope, index: Number(row.dataset.index) }; };

/** The recipe with one of its steps' fields changed, from the field's element. */
export function changeStep(recipe, el) {
  const { index } = stepAt(el);
  const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  return withField(recipe, index, el.dataset.sf, v);
}
/** The recipe with step `index`'s `field` set to `value`. */
export const withField = (recipe, index, field, value) => ({ steps: recipeOf(recipe).steps.map((st, j) => (j === index ? stepOf({ ...st, [field]: value }) : st)) });
export const withStep = (recipe) => ({ steps: [...recipeOf(recipe).steps, blankStep('roll')] });
/**
 * The recipe with a step copied in just after it, for the next level (a step every level, or every
 * few, is made once and copied). The copy is a step of its own (a new id).
 */
export const withCopy = (recipe, el) => {
  const { index } = stepAt(el);
  const steps = recipeOf(recipe).steps;
  const src = steps[index];
  if (!src) return { steps };
  const { id, ...rest } = src;
  const copy = stepOf({ ...rest, level: Math.min(20, src.level + 1) });
  return { steps: [...steps.slice(0, index + 1), copy, ...steps.slice(index + 1)] };
};
/** The recipe with a step moved up (`delta` -1) or down (1) one place. */
export const withMoved = (recipe, el, delta) => {
  const { index } = stepAt(el);
  const steps = [...recipeOf(recipe).steps];
  const to = index + delta;
  if (to < 0 || to >= steps.length) return { steps };
  [steps[index], steps[to]] = [steps[to], steps[index]];
  return { steps };
};
/** The recipe in level order; steps of the same level keep their order (a stable sort). */
export const withSorted = (recipe) => ({ steps: [...recipeOf(recipe).steps].sort((a, b) => a.level - b.level) });
export const withoutStep = (recipe, el) => {
  const { index } = stepAt(el);
  return { steps: recipeOf(recipe).steps.filter((_, j) => j !== index) };
};
