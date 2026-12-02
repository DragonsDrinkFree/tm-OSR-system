// The Skill System's item sheet (an `osr.skills` document): how its skills roll (Details), the
// skills themselves (Skills), and how they grow (Progression: ranks, caps, values by level). The
// skills are the system's own list, not documents. The item sheet (item.js) draws these tabs and
// passes their changes and buttons here.
import { ABILITY_ABBR, slugify } from '../shared/config.js';
import {
  SKILL_COMPARE, SKILL_APPLY, SKILL_TARGET, SKILL_ATTRIBUTES, SKILL_LEVEL_FROM, SKILL_BANKING, SKILL_ADVANCEMENT,
  skillSystemOf, skillStateOf, skillCheck, systemSummary,
} from '../shared/skills.js';
import { esc, icon, chk, dis, options } from './lib.js';

/** What a sample character looks like in the previews: every score 13 (+1), so attributes show. */
const SAMPLE = Object.fromEntries(Object.keys(ABILITY_ABBR).map((k) => [k, { effective: 13, mod: 1 }]));

const sel = (path, src, value, ed) => `<select data-field="${path}"${dis(ed)}>${options(src, value)}</select>`;
const numIn = (path, value, ed, extra = '') => `<input type="number" data-field="${path}" value="${esc(value ?? 0)}" data-dtype="Number"${extra}${dis(ed)} />`;
/** A field with what it does written under it. */
const explained = (label, control, hint) => `<div class="sidebar-field"><label>${esc(label)}</label>${control}<small class="sk-field-hint">${esc(hint)}</small></div>`;
const field = (label, control, title = '') => `<div class="sidebar-field"><label${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</label>${control}</div>`;

/** Details: how its skills roll, with a preview; the description beside. */
export function skillDetails({ doc, ed, markdown }) {
  const s = doc.data ?? {};
  const sys = skillSystemOf(s);
  const copy = !!s.grantedFrom;
  const sample = sys.skills[0] ?? { key: 'sample', name: 'A skill', attribute: Object.keys(ABILITY_ABBR)[0], locked: false, base: null };
  // Automatic: the skill at the table's first few levels. Skill points: untrained, then ranks 1-3.
  const at = (label, opts) => `<span class="sk-sample"><small>${esc(label)}</small><b>${esc(skillCheck(sys, sample, { level: 1, abilities: SAMPLE, ...opts }).display)}</b></span>`;
  const ranks = sys.advancement === 'auto'
    ? (sys.table.length ? sys.table.slice(0, 4).map((r) => at(`Level ${r.level}`, { level: r.level })) : [at('Untrained', {})]).join('')
    : [0, 1, 2, 3].map((r) => at(r ? `Rank ${r}` : 'Untrained', { rank: r })).join('');
  const targetShown = sys.applyTo === 'target' ? sys.attributes !== 'score' : sys.target === 'fixed';
  return `<div class="item-layout skill-system"><div class="item-sidebar">
      ${field('Dice', `<input type="text" data-field="dice" value="${esc(sys.dice)}" placeholder="1d20"${dis(ed)} />`, 'What every skill in it rolls: 1d6, 2d6, 1d20, 1d100')}
      ${field('Success', sel('compare', SKILL_COMPARE, sys.compare, ed))}
      ${field('Skill value', sel('applyTo', SKILL_APPLY, sys.applyTo, ed), 'Added to the roll (2d6 + skill, d20 + rank), or moving its target (a d6 target that drops from 6, a % chance that rises)')}
      ${sys.applyTo === 'roll' ? field('Against', sel('target', SKILL_TARGET, sys.target, ed)) : ''}
      ${targetShown ? field(sys.applyTo === 'target' ? 'Untrained target' : 'Target', numIn('targetValue', sys.targetValue, ed), sys.applyTo === 'target' ? 'Where a skill starts before its ranks move it (a skill may set its own base)' : 'What every roll must make') : ''}
      ${field('Attributes', sel('attributes', SKILL_ATTRIBUTES, sys.attributes, ed), 'Each skill names its attribute (Skills tab): fixed, or a suggestion the roller can change')}
      ${field('Identifier', `<input type="text" data-field="identifier" value="${esc(s.identifier ?? '')}" placeholder="Blank: from the name"${dis(ed)} /><span class="derived">${esc(slugify(s.identifier || doc.name))}</span>`, 'How a class names this system when it gives skill points')}
    </div><div class="item-main">
      ${copy ? '<p class="hint sk-copy-note">A copy its class or ancestry gave: change the system there, and this follows (keeping the ranks).</p>' : ''}
      <fieldset class="resolution-block sk-preview"><legend>How it rolls</legend><p class="sk-summary">${esc(systemSummary(sys))}</p>
        <div class="sk-samples" title="${esc(sample.name)}, for a character with 13 in every attribute${sys.advancement === 'auto' ? '' : ', at level 1'}">${ranks}</div></fieldset>
      ${markdown('description', s.description, 'Description')}</div></div>`;
}

/**
 * Skills: the list, each with its attribute (fixed, or suggested), base and notes. `onActor`: the
 * system is a character's, so (bought with points) each skill's ranks show, to put mistakes right.
 */
export function skillList({ doc, ed, onActor = false }) {
  const sys = skillSystemOf(doc.data);
  const st = skillStateOf(doc.data);
  const attrs = sys.attributes !== 'none';
  const ranked = onActor && sys.advancement === 'points';
  const baseHint = sys.applyTo === 'target' ? `Blank: ${sys.attributes === 'score' ? 'the score alone' : `the system's (${sys.targetValue})`}` : 'Blank: 0';
  const row = (sk, i) => `<div class="sk-row" data-skill-row="${i}">
    <input type="text" class="sk-name" data-skill-field="name" value="${esc(sk.name)}" placeholder="Skill"${dis(ed)} />
    ${attrs ? `<select class="sk-attr" data-skill-field="attribute"${dis(ed)}>${options(ABILITY_ABBR, sk.attribute, { blank: '—' })}</select>
      <label class="sk-lock" title="Always this attribute. Unticked, it's a suggestion: the roller can pick another"><input type="checkbox" data-skill-field="locked"${chk(sk.locked)}${dis(ed)} />${icon('lock')}</label>` : ''}
    <input type="number" class="sk-base" data-skill-field="base" value="${sk.base ?? ''}" placeholder="—" title="Its starting value. ${esc(baseHint)}"${dis(ed)} />
    ${ranked ? `<input type="number" class="sk-ranks" min="0" data-skill-rank="${esc(sk.key)}" value="${st.ranks[sk.key] ?? 0}" title="This character's ranks: lower one and its point comes back"${dis(ed)} />` : ''}
    <input type="text" class="sk-desc" data-skill-field="description" value="${esc(sk.description)}" placeholder="Notes for its roll card"${dis(ed)} />
    ${ed ? `<span class="sk-controls"><a data-action="skillMove" data-delta="-1" class="${i ? '' : 'is-off'}" title="Move up">↑</a><a data-action="skillMove" data-delta="1" class="${i < sys.skills.length - 1 ? '' : 'is-off'}" title="Move down">↓</a><a class="row-remove" data-action="skillRemove" title="Delete">${icon('trash')}</a></span>` : ''}</div>`;
  const head = `<div class="sk-row sk-head"><span class="sk-name">Skill</span>${attrs ? `<span class="sk-attr">Attribute</span><span class="sk-lock" title="Fixed">${icon('lock')}</span>` : ''}<span class="sk-base">Base</span>${ranked ? '<span class="sk-ranks">Ranks</span>' : ''}<span class="sk-desc">Notes</span>${ed ? '<span class="sk-controls"></span>' : ''}</div>`;
  return `<fieldset class="resolution-block sk-list${ranked ? ' has-ranks' : ''}"><legend>Skills</legend>
    ${ranked ? `<p class="hint sk-ranks-note">Ranks are this character's (${st.points} point${st.points === 1 ? '' : 's'} to spend). Lowering one gives its points back; raising one spends them.</p>` : ''}
    ${sys.skills.length ? head + sys.skills.map(row).join('') : '<p class="empty-hint">No skills yet.</p>'}
    ${ed ? `<button type="button" class="add-level" data-action="skillAdd">${icon('plus')} Add skill</button>` : ''}
    <p class="hint">${attrs ? `${icon('lock')} ticked: always that attribute. Unticked: a suggestion the roller can change. ` : ''}Base: where a skill starts (${esc(baseHint.toLowerCase())})${sys.advancement === 'auto' ? "; the Progression tab's level table, where it sets one, replaces it" : ''}.</p></fieldset>`;
}

/** Progression: what ranks are worth, how many, untrained, points, and values by level. */
export function skillProgression({ doc, ed, gm }) {
  const s = doc.data ?? {};
  const sys = skillSystemOf(s);
  const st = skillStateOf(s);
  const onCharacter = !!doc.parentId && (s.grantedFrom || s.points || Object.keys(st.ranks).length);
  const caps = sys.caps.map((c, i) => `<div class="sk-cap" data-cap-row="${i}"><span>From level</span><input type="number" min="1" max="99" data-cap-field="level" value="${c.level}"${dis(ed)} /><span>at most</span><input type="number" min="0" max="100" data-cap-field="max" value="${c.max}"${dis(ed)} /><span>ranks</span>${ed ? `<a class="row-remove" data-action="capRemove" title="Delete">${icon('trash')}</a>` : ''}</div>`).join('');
  const cols = sys.skills;
  const table = sys.table.length && cols.length
    ? `<div class="sk-table-wrap"><table class="levels sk-table"><thead><tr><th>Level</th>${cols.map((c) => `<th title="${esc(c.name)}">${esc(c.name)}</th>`).join('')}${ed ? '<th></th>' : ''}</tr></thead>
      <tbody>${sys.table.map((r, i) => `<tr class="level-row" data-table-row="${i}"><td><input type="number" min="1" max="99" data-table-level value="${r.level}"${dis(ed)} /></td>${cols.map((c) => `<td><input type="number" data-table-col="${esc(c.key)}" value="${r.values[c.key] ?? ''}" placeholder="—"${dis(ed)} /></td>`).join('')}
        ${ed ? `<td><a class="row-remove" data-action="tableRemove" title="Remove">${icon('trash')}</a></td>` : ''}</tr>`).join('')}</tbody></table></div>`
    : `<p class="empty-hint">${cols.length ? 'No levels yet: every skill stays at its base (or untrained).' : 'Add skills first.'}</p>`;
  const auto = sys.advancement === 'auto';
  // A rank's worth reads as what it does: adds to the roll, or moves the target.
  const moves = sys.applyTo === 'target' ? (sys.compare === 'gte' ? 'takes off the target' : 'adds to the target') : 'adds to the roll';
  const untrainedWhen = auto ? 'a skill the level table gives no value' : 'a skill with no ranks';
  return `<div class="skill-progression">
    <fieldset class="resolution-block"><legend>Advancement</legend><div class="sk-grid">
      ${explained('Advancement', sel('advancement', SKILL_ADVANCEMENT, sys.advancement, ed), auto
        ? 'Skills change by themselves as the level rises, from the Values by level table below.'
        : 'Characters get points (from their class, on its Grants tab) and spend them on ranks.')}
      ${explained('Level from', sel('levelFrom', SKILL_LEVEL_FROM, sys.levelFrom, ed), auto ? 'The level the table is read at.' : 'The level the rank caps go by.')}
      ${explained('Untrained modifier', numIn('untrainedPenalty', sys.untrainedPenalty, ed), `Added to ${untrainedWhen}. 0 for none; SWN −1, WWN −2.`)}
      <div class="sidebar-field"><label>Untrained skills</label><span class="sk-fold"><input type="checkbox" id="sk-fold" data-field="compressUntrained"${chk(sys.compressUntrained)}${dis(ed)} /><label for="sk-fold">Show as one row</label></span>
        <small class="sk-field-hint">Untrained skills show on the sheet as a single "Untrained skill" roll, to keep long lists short.</small></div>
    </div></fieldset>
    ${auto ? `<fieldset class="resolution-block"><legend>Values by level</legend>${table}
      ${ed && cols.length ? `<button type="button" class="add-level" data-action="tableAdd">${icon('plus')} Add level</button>` : ''}
      <p class="hint">Each skill's value at each level (B/X thief %s, a class's Dolmenwood targets). A skill takes the last row at or below the level that sets it; blank cells leave it to the row above, or to the skill's base.</p></fieldset>`
    : `<fieldset class="resolution-block"><legend>Ranks</legend><div class="sk-grid">
      ${explained('Rank 1 is worth', numIn('firstRank', sys.firstRank, ed), `What a skill's first rank ${moves}. Usually 1; SWN's level-0 skill is 0.`)}
      ${explained('Each rank after', numIn('perRank', sys.perRank, ed), `What each further rank ${moves}. Usually 1; 5 for % skills.`)}
      ${explained('Rank limit', numIn('maxRank', sys.maxRank, ed, ' min="0"'), 'The most ranks any skill can have. 0 for no limit.')}
      ${explained('Unspent points', sel('banking', SKILL_BANKING, sys.banking, ed), 'Kept: spend them any time. Spent at the level-up: the level-up panel stays open until they are.')}
    </div></fieldset>
    <fieldset class="resolution-block"><legend>Rank caps by level</legend>${caps || '<p class="empty-hint">No caps by level.</p>'}
      ${ed ? `<button type="button" class="add-level" data-action="capAdd">${icon('plus')} Add cap</button>` : ''}
      <p class="hint">At its level, no skill may go above the cap. "From level 1 at most 1, from level 3 at most 2" lets a skill rise as the character does.</p></fieldset>`}
    ${onCharacter && !auto ? `<fieldset class="resolution-block"><legend>This character's</legend><div class="sk-grid">
      ${field('Points to spend', numIn('points', st.points, ed && gm, ' min="0"'), 'Spent on the character sheet\'s Skills tab. Classes add theirs as levels are reached')}
      <div class="sidebar-field"><label>Ranks</label><span class="derived">${esc(sys.skills.filter((k) => st.ranks[k.key]).map((k) => `${k.name} ${st.ranks[k.key]}`).join(', ') || 'None')}</span></div></div></fieldset>` : ''}
  </div>`;
}

// ---- writes ----
const listOf = (s, key) => (Array.isArray(s[key]) ? s[key].map((r) => ({ ...r })) : []);
const skillsData = (s) => skillSystemOf(s).skills.map((k) => ({ ...k }));

/**
 * A change in these tabs: the data patch to write, or null when it isn't one of theirs. Plain
 * fields (`data-field`) are the item sheet's own.
 */
export function skillChange(el, s) {
  if (el.dataset.skillRank !== undefined) {
    // A rank put right: the difference goes back into (or comes out of) the points.
    const st = skillStateOf(s);
    const key = el.dataset.skillRank;
    const was = st.ranks[key] ?? 0;
    const now = Math.max(0, Math.trunc(Number(el.value)) || 0);
    const ranks = { ...st.ranks, [key]: now };
    if (!now) delete ranks[key];
    return { ranks, points: Math.max(0, st.points + was - now) };
  }
  if (el.dataset.skillField) {
    const rows = skillsData(s);
    const i = Number(el.closest('[data-skill-row]').dataset.skillRow);
    const key = el.dataset.skillField;
    const v = el.type === 'checkbox' ? el.checked : key === 'base' ? (el.value === '' ? null : Math.trunc(Number(el.value)) || 0) : el.value;
    if (!rows[i]) return null;
    rows[i] = { ...rows[i], [key]: v };
    return { skills: rows };
  }
  if (el.dataset.capField) {
    const rows = listOf(s, 'caps');
    const i = Number(el.closest('[data-cap-row]').dataset.capRow);
    rows[i] = { ...rows[i], [el.dataset.capField]: Math.trunc(Number(el.value)) || 0 };
    return { caps: rows };
  }
  if (el.dataset.tableCol !== undefined || el.dataset.tableLevel !== undefined) {
    const rows = skillSystemOf(s).table;
    const i = Number(el.closest('[data-table-row]').dataset.tableRow);
    if (!rows[i]) return null;
    if (el.dataset.tableLevel !== undefined) rows[i].level = Math.max(1, Math.trunc(Number(el.value)) || 1);
    else if (el.value === '') delete rows[i].values[el.dataset.tableCol];
    else rows[i].values[el.dataset.tableCol] = Math.trunc(Number(el.value)) || 0;
    return { table: rows.sort((a, b) => a.level - b.level) };
  }
  return null;
}

/** These tabs' buttons: each gives the data patch to write (or null). */
export const SKILL_ACTIONS = {
  skillAdd: (el, s) => ({ skills: [...skillsData(s), { name: `Skill ${skillsData(s).length + 1}`, attribute: '', locked: false, base: null, description: '' }] }),
  skillRemove: (el, s) => { const rows = skillsData(s); rows.splice(Number(el.closest('[data-skill-row]').dataset.skillRow), 1); return { skills: rows }; },
  skillMove: (el, s) => {
    if (el.classList.contains('is-off')) return null;
    const rows = skillsData(s);
    const i = Number(el.closest('[data-skill-row]').dataset.skillRow);
    const j = i + Number(el.dataset.delta);
    if (j < 0 || j >= rows.length) return null;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    return { skills: rows };
  },
  capAdd: (el, s) => { const rows = listOf(s, 'caps'); const last = rows.at(-1); rows.push({ level: last ? last.level + 1 : 1, max: last ? last.max + 1 : 1 }); return { caps: rows }; },
  capRemove: (el, s) => { const rows = listOf(s, 'caps'); rows.splice(Number(el.closest('[data-cap-row]').dataset.capRow), 1); return { caps: rows }; },
  tableAdd: (el, s) => { const rows = skillSystemOf(s).table; const last = rows.at(-1); rows.push({ level: last ? last.level + 1 : 1, values: { ...(last?.values ?? {}) } }); return { table: rows }; },
  tableRemove: (el, s) => { const rows = skillSystemOf(s).table; rows.splice(Number(el.closest('[data-table-row]').dataset.tableRow), 1); return { table: rows }; },
};
