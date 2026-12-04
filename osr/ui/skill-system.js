// The Skill System's item sheet (an `osr.skills` document): how its skills roll and advance
// (Details), and the skills themselves (Skills). The skills are the system's own list, not
// documents. Values by level are a class's, set per system on the class's Grants tab: this module
// draws that table too (`classSkillTable`). The item sheet (item.js) draws these and passes their
// changes and buttons here.
import { ABILITY_ABBR, slugify } from '../shared/config.js';
import {
  SKILL_COMPARE, SKILL_APPLY, SKILL_TARGET, SKILL_ATTRIBUTES, SKILL_BANKING,
  skillSystemOf, skillStateOf, skillCheck, systemSummary, tableRows, SKILL_DESCRIPTION_MAX,
} from '../shared/skills.js';
import { esc, icon, chk, dis, options } from './lib.js';

/** What a sample character looks like in the previews: every score 13 (+1), so attributes show. */
const SAMPLE = Object.fromEntries(Object.keys(ABILITY_ABBR).map((k) => [k, { effective: 13, mod: 1 }]));

const sel = (path, src, value, ed) => `<select data-field="${path}"${dis(ed)}>${options(src, value)}</select>`;
const numIn = (path, value, ed, extra = '') => `<input type="number" data-field="${path}" value="${esc(value ?? 0)}" data-dtype="Number"${extra}${dis(ed)} />`;
/** A field with what it does written under it. */
const explained = (label, control, hint) => `<div class="sidebar-field"><label>${esc(label)}</label>${control}<small class="sk-field-hint">${esc(hint)}</small></div>`;
const field = (label, control, title = '') => `<div class="sidebar-field"><label${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</label>${control}</div>`;

/** Details: how its skills roll and advance, with a preview; the description below. */
export function skillDetails({ doc, ed, markdown }) {
  const s = doc.data ?? {};
  const sys = skillSystemOf(s);
  const copy = !!s.grantedFrom;
  const sample = sys.skills[0] ?? { key: 'sample', name: 'A skill', attribute: Object.keys(ABILITY_ABBR)[0], locked: false, base: null };
  const at = (label, opts) => `<span class="sk-sample"><small>${esc(label)}</small><b>${esc(skillCheck(sys, sample, { level: 1, abilities: SAMPLE, ...opts }).display)}</b></span>`;
  const samples = [0, 1, 2, 3].map((r) => at(r ? `Rank ${r}` : 'Untrained', { rank: r })).join('');
  const targetShown = sys.applyTo === 'target' ? sys.attributes !== 'score' : sys.target === 'fixed';
  // A rank's worth reads as what it does: adds to the roll, or moves the target.
  const moves = sys.applyTo === 'target' ? (sys.compare === 'gte' ? 'takes off the target' : 'adds to the target') : 'adds to the roll';
  const caps = sys.caps.map((c, i) => `<div class="sk-cap" data-cap-row="${i}"><span>From level</span><input type="number" min="1" max="99" data-cap-field="level" value="${c.level}"${dis(ed)} /><span>at most</span><input type="number" min="0" max="100" data-cap-field="max" value="${c.max}"${dis(ed)} /><span>ranks</span>${ed ? `<a class="row-remove" data-action="capRemove" title="Delete">${icon('trash')}</a>` : ''}</div>`).join('');
  // How it advances is each class's (its Grants tab): these are for the classes that give points.
  const advancement = `<fieldset class="resolution-block"><legend>Skill points</legend>
      <p class="hint sk-adv-note">Each class chooses how it advances this system, on its <b>Grants</b> tab under <b>Skill systems</b>: <b>Automatic</b> (its values by level set the skills) or <b>Skill points</b> (spent on ranks, as below).</p><div class="sk-grid">
      ${explained('Rank 1 is worth', numIn('firstRank', sys.firstRank, ed), `What a skill's first rank ${moves}. Usually 1; SWN's level-0 skill is 0.`)}
      ${explained('Each rank after', numIn('perRank', sys.perRank, ed), `What each further rank ${moves}. Usually 1; 5 for % skills.`)}
      ${explained('Rank limit', numIn('maxRank', sys.maxRank, ed, ' min="0"'), 'The most ranks any skill can have. 0 for no limit.')}
      ${explained('Unspent points', sel('banking', SKILL_BANKING, sys.banking, ed), 'Kept: spend them any time. Spent at the level-up: the level-up panel stays open until they are.')}
      </div>
      <div class="sk-caps"><label class="sk-caps-title">Rank caps by class level</label>${caps || '<p class="empty-hint">No caps by level.</p>'}
      ${ed ? `<button type="button" class="add-level" data-action="capAdd">${icon('plus')} Add cap</button>` : ''}
      <p class="hint">At its level, no skill may go above the cap: "from level 1 at most 1, from level 3 at most 2". Classes give the points on their <b>Grants</b> tab, and can set values by level there as a recommendation.</p></div></fieldset>`;
  return `<div class="item-layout skill-system"><div class="item-sidebar">
      ${field('Dice', `<input type="text" data-field="dice" value="${esc(sys.dice)}" placeholder="1d20"${dis(ed)} />`, 'What every skill in it rolls: 1d6, 2d6, 1d20, 1d100')}
      ${field('Success', sel('compare', SKILL_COMPARE, sys.compare, ed))}
      ${field('Skill value', sel('applyTo', SKILL_APPLY, sys.applyTo, ed), 'Added to the roll (2d6 + skill, d20 + rank), or moving its target (a d6 target that drops from 6, a % chance that rises)')}
      ${sys.applyTo === 'roll' ? field('Against', sel('target', SKILL_TARGET, sys.target, ed)) : ''}
      ${targetShown ? field(sys.applyTo === 'target' ? 'Untrained target' : 'Target', numIn('targetValue', sys.targetValue, ed), sys.applyTo === 'target' ? 'Where a skill starts before its ranks move it (a skill may set its own base)' : 'What every roll must make') : ''}
      ${field('Attributes', sel('attributes', SKILL_ATTRIBUTES, sys.attributes, ed), 'Each skill names its attribute (Skills tab): fixed, or a suggestion the roller can change')}
      ${field('Untrained modifier', numIn('untrainedPenalty', sys.untrainedPenalty, ed), 'Added to an untrained skill (no ranks, or no value from its class table). 0 for none; SWN −1, WWN −2')}
      ${field('Identifier', `<input type="text" data-field="identifier" value="${esc(s.identifier ?? '')}" placeholder="Blank: from the name"${dis(ed)} /><span class="derived">${esc(slugify(s.identifier || doc.name))}</span>`, 'How a class names this system for its points and values by level')}
    </div><div class="item-main">
      ${copy ? '<p class="hint sk-copy-note">A copy its class or ancestry gave: change the system there, and this follows (keeping the ranks).</p>' : ''}
      <fieldset class="resolution-block sk-preview"><legend>How it rolls</legend><p class="sk-summary">${esc(systemSummary(sys))}</p>
        <div class="sk-samples" title="${esc(sample.name)}, for a character with 13 in every attribute">${samples}</div></fieldset>
      ${advancement}
      ${markdown('description', s.description, 'Description')}</div></div>`;
}

/**
 * A skill's description, opened below its row: a large box to write it in (Markdown: **bold**,
 * lists, and embeds such as @save[doom] or @roll[1d6]) beside how it reads on the card.
 */
function descPanel(sk, i, ed) {
  const view = `<div class="markdown-view sk-desc-view" data-md-view="${esc(sk.description)}"></div>`;
  if (!ed) return `<div class="sk-desc-panel" data-skill-row="${i}">${view}</div>`;
  return `<div class="sk-desc-panel is-editing" data-skill-row="${i}">
    <label class="sk-desc-edit"><span>Description <small>Markdown: **bold**, *italic*, lists; embeds like @save[doom] or @roll[1d6] work on the card.</small></span>
      <textarea data-skill-field="description" maxlength="${SKILL_DESCRIPTION_MAX}" rows="8" placeholder="What the skill does, when it can be tried, retries, what a natural 1 means…">${esc(sk.description)}</textarea></label>
    <div class="sk-desc-preview"><span>On the card</span>${view}</div></div>`;
}

/** A description's first words, plain, for its row's button. */
const descSnippet = (text) => String(text ?? '').replace(/[#*_`>\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);

/**
 * Skills: the list, each with its attribute (fixed, or suggested), base and description (its roll
 * card's text, Markdown with embeds), opened below its row (`open`: the keys of those open).
 * `onActor`: the system is a character's, so (bought with points) each skill's ranks show, to put
 * mistakes right.
 */
export function skillList({ doc, ed, onActor = false, open = new Set() }) {
  const sys = skillSystemOf(doc.data);
  const st = skillStateOf(doc.data);
  const attrs = sys.attributes !== 'none';
  const ranked = onActor;
  const baseHint = sys.applyTo === 'target' ? `Blank: ${sys.attributes === 'score' ? 'the score alone' : `the system's (${sys.targetValue})`}` : 'Blank: 0';
  const row = (sk, i) => `<div class="sk-row" data-skill-row="${i}">
    <input type="text" class="sk-name" data-skill-field="name" value="${esc(sk.name)}" placeholder="Skill" title="Key: ${esc(sk.ref)}. Effects reach it in any skill system with data.bonuses.skill.${esc(sk.ref)}: Add for a bonus, At least for a floor"${dis(ed)} />
    ${attrs ? `<select class="sk-attr" data-skill-field="attribute"${dis(ed)}>${options(ABILITY_ABBR, sk.attribute, { blank: '—' })}</select>
      <label class="sk-lock" title="Always this attribute. Unticked, it's a suggestion: the roller can pick another"><input type="checkbox" data-skill-field="locked"${chk(sk.locked)}${dis(ed)} />${icon('lock')}</label>` : ''}
    <input type="number" class="sk-base" data-skill-field="base" value="${sk.base ?? ''}" placeholder="—" title="Its starting value. ${esc(baseHint)}"${dis(ed)} />
    ${ranked ? `<input type="number" class="sk-ranks" min="0" data-skill-rank="${esc(sk.key)}" value="${st.ranks[sk.key] ?? 0}" title="This character's ranks: lower one and its point comes back"${dis(ed)} />` : ''}
    <button type="button" class="sk-desc${sk.description ? ' has-text' : ''}${open.has(sk.key) ? ' is-open' : ''}" data-action="skillDesc" data-skill-key="${esc(sk.key)}" title="${open.has(sk.key) ? 'Close the description' : 'Its description: the text on its roll card'}">${icon(sk.description ? 'book-open' : 'pen')}<span>${esc(descSnippet(sk.description) || (ed ? 'Add a description' : 'No description'))}</span></button>
    ${ed ? `<span class="sk-controls"><a data-action="skillMove" data-delta="-1" class="${i ? '' : 'is-off'}" title="Move up">↑</a><a data-action="skillMove" data-delta="1" class="${i < sys.skills.length - 1 ? '' : 'is-off'}" title="Move down">↓</a><a class="row-remove" data-action="skillRemove" title="Delete">${icon('trash')}</a></span>` : ''}</div>
    ${open.has(sk.key) ? descPanel(sk, i, ed) : ''}`;
  const head = `<div class="sk-row sk-head"><span class="sk-name">Skill</span>${attrs ? `<span class="sk-attr">Attribute</span><span class="sk-lock" title="Fixed">${icon('lock')}</span>` : ''}<span class="sk-base">Base</span>${ranked ? '<span class="sk-ranks">Ranks</span>' : ''}<span class="sk-desc">Description</span>${ed ? '<span class="sk-controls"></span>' : ''}</div>`;
  return `<fieldset class="resolution-block sk-list${ranked ? ' has-ranks' : ''}"><legend>Skills</legend>
    ${ranked ? `<p class="hint sk-ranks-note">Ranks are this character's (${st.points} point${st.points === 1 ? '' : 's'} to spend). Lowering one gives its points back; raising one spends them.</p>` : ''}
    ${sys.skills.length ? head + sys.skills.map(row).join('') : '<p class="empty-hint">No skills yet.</p>'}
    <div class="sk-list-foot">${ed ? `<button type="button" class="add-level" data-action="skillAdd">${icon('plus')} Add skill</button>` : ''}
      <span class="sk-fold" title="On the character sheet, skills with no ranks (or no value from the class table) show as one Untrained skill roll, to keep long lists short"><input type="checkbox" id="sk-fold" data-field="compressUntrained"${chk(sys.compressUntrained)}${dis(ed)} /><label for="sk-fold">Show untrained skills as one row</label></span></div>
    <p class="hint">${attrs ? `${icon('lock')} ticked: always that attribute. Unticked: a suggestion the roller can change. ` : ''}Base: where a skill starts (${esc(baseHint.toLowerCase())}); where a class advances it automatically, its values by level replace it.</p>
    ${sys.skills.length ? `<p class="hint sk-keys">Each skill's <b>key</b> is how effects and other systems know it: the same key in two systems is the same skill (a character with both sees it once, where it's better). An effect (an ancestry's, say) reaches it in any system: pick <b>Skill: Listen</b> (and so on) in the effect editor, under Skills, or type <code>data.bonuses.skill.&lt;key&gt;</code>. In mode <b>Add</b> it adds (always stacks); in <b>At least</b> it sets the skill to at least that value (the better one counts). Keys here: ${sys.skills.map((k) => `${esc(k.name)} <code>${esc(k.ref)}</code>`).join(', ')}.</p>` : ''}</fieldset>`;
}

/**
 * A class's values by level for one skill system (a line of its Skill systems, `index`): a row
 * per class level, a column per skill. Blank cells keep the value above (shown faintly). `sys`:
 * the system (cleaned), or null when the class can't see it.
 */
export function classSkillTable({ line, index, sys, levels, ed }) {
  if (!sys) return '<p class="hint">No skill system with that identifier here: drop it on this tab (or give it to the character) to set its values by level.</p>';
  if (!sys.skills.length) return '<p class="hint">That skill system has no skills yet.</p>';
  const rows = tableRows(line?.table);
  const set = (lvl, key) => rows.find((r) => r.level === lvl)?.values[key];
  const above = (lvl, key) => { let v = null; for (const r of rows) { if (r.level >= lvl) break; if (key in r.values) v = r.values[key]; } return v; };
  const count = Math.max(1, levels);
  const body = Array.from({ length: count }, (_, i) => i + 1).map((lvl) => `<tr><td class="sk-tlevel">${lvl}</td>${sys.skills.map((k) => {
    const v = set(lvl, k.key);
    const inherited = above(lvl, k.key);
    return `<td><input type="number" data-skt-line="${index}" data-skt-level="${lvl}" data-skt-key="${esc(k.key)}" value="${v ?? ''}" placeholder="${inherited ?? '—'}"${dis(ed)} /></td>`;
  }).join('')}</tr>`).join('');
  return `<div class="sk-table-wrap"><table class="levels sk-table"><thead><tr><th>Level</th>${sys.skills.map((k) => `<th title="${esc(k.name)}">${esc(k.name)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/**
 * A cell of a class's values by level changed: the class's new Skill systems lines. `smart`: the
 * rows below that showed the old value (set or kept from above) are set to the new one, up to
 * `levels` (as the class's level chart fills down).
 */
export function classTableChange(el, lines, { smart = false, levels = 1 } = {}) {
  const out = (Array.isArray(lines) ? lines : []).map((l) => ({ ...l }));
  const i = Number(el.dataset.sktLine);
  if (!out[i]) return null;
  const table = Object.fromEntries(Object.entries(out[i].table && typeof out[i].table === 'object' ? out[i].table : {}).map(([k, v]) => [k, { ...v }]));
  const lvl = String(Math.max(1, Math.trunc(Number(el.dataset.sktLevel)) || 1));
  const key = el.dataset.sktKey;
  // What each level shows now: its own value, or the one above.
  const shown = (n) => { let v = null; for (let l = 1; l <= n; l++) if (table[l] && key in table[l]) v = table[l][key]; return v; };
  const old = shown(Number(lvl));
  const value = el.value === '' ? null : Math.trunc(Number(el.value)) || 0;
  const put = (l, v) => {
    const row = { ...(table[l] ?? {}) };
    if (v === null) delete row[key]; else row[key] = v;
    if (Object.keys(row).length) table[l] = row; else delete table[l];
  };
  if (smart && old !== value) {
    const below = [];
    for (let l = Number(lvl) + 1; l <= Math.max(levels, Number(lvl)); l++) { if (shown(l) !== old) break; below.push(l); }
    put(lvl, value);
    // Cleared: those below go back to keeping the value above. Else they get it, written in.
    for (const l of below) put(String(l), value);
  } else put(lvl, value);
  out[i].table = table;
  return out;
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
    // A new skill's placeholder key (skill-3) follows its first name; a real rename keeps the key,
    // so characters' ranks and effects on it stay with it.
    const placeholder = key === 'name' && /^skill-\d+(-\d+)?$/.test(rows[i].key) && slugify(v);
    rows[i] = { ...rows[i], [key]: v, ...(placeholder ? { key: slugify(v) } : {}) };
    return { skills: rows };
  }
  if (el.dataset.capField) {
    const rows = listOf(s, 'caps');
    const i = Number(el.closest('[data-cap-row]').dataset.capRow);
    rows[i] = { ...rows[i], [el.dataset.capField]: Math.trunc(Number(el.value)) || 0 };
    return { caps: rows };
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
};
