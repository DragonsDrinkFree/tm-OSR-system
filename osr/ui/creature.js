// The OSR creature sheet: a stat block in the character sheet's look. Everything is the creature's
// own data (attacks, saves and special abilities are lists on it); what it carries is held items,
// readied or carried (readied ones' effects apply, readied weapons attack), and the spells it holds
// it casts by each spell's own Casts count, whatever the campaign's casting systems.
// Rolls go through the rules (creature-attack, creature-save, creature-hp, embed-morale), so the
// cards are the same as the combat toolbar's: at your targets, with Apply buttons.
import { PHYSICAL_TYPES, SAVES, WEAPON_MODES, WEAPON_QUALITIES, ITEM_STATE_ICONS } from '../shared/config.js';
import { homebrewOf, creatureSaveRow, saveLabel } from '../shared/magic.js';
import { saveKey } from '../shared/embeds.js';
import { childrenIndex, contentsWeight, effectiveWeight, unitWeight, coinWeightOf, roundWeight, wouldCycle, canHold } from '../shared/containers.js';
import { speedsLine } from '../shared/movement.js';
import { USE_PERIODS, SPELL_PERIODS, groupOf, groupNames, routinesOf, usesOf, usesLabel, spellCasts, spellPeriodOf, attacksLeft, weaponSettings } from '../shared/creature-attacks.js';
import { activeSection, inactiveSection, switchOwnEffect } from './effects.js';
import { esc, icon, signed, chk, dis, picture, loadPictures, wirePopovers, toast, guard, setPath, runAction, inputValue } from './lib.js';

const S = { doc: null, hb: homebrewOf(null), tab: 'combat', editing: new Set(), collapsed: new Set() };
const $root = () => document.getElementById('sheet');
const D = () => S.doc.derived ?? {};
const d = () => S.doc.data ?? {};
const ed = () => !!S.doc.editable;
const isGM = () => S.doc.viewer?.role === 'gm';
const list = (key) => (Array.isArray(d()[key]) ? d()[key].map((r) => ({ ...r })) : []);
const writeList = (key, rows) => guard(tavern.documents.update(S.doc.id, { data: { [key]: rows } }));
const editing = (key) => ed() && S.editing.has(key);

const TABS = [['combat', 'Combat'], ['details', 'Details'], ['carried', 'Carried'], ['notes', 'Notes'], ['effects', 'Effects']];
const SIZES = { small: 'Small', medium: 'Medium', large: 'Large' };
const ATTACK_TYPES = { attack: 'Attack', breath: 'Breath', spell: 'Spell', other: 'Other' };
const NEW_ATTACK = { attackName: 'Attack', numAttacks: 1, attackBonus: 0, attackDamage: '1d6', attackEffect: '', attackType: 'attack', rangeShort: 0, rangeMedium: 0, rangeLong: 0, attackGroup: '' };

// ---------------------------------------------------------------- header
function header() {
  const hp = d().hp ?? { value: 0, max: 0 };
  const lvl = Number(d().level) || 0;
  const stat = (label, value, extra = '') => `<div class="stat cr-stat"${extra}><span class="stat-label">${label}</span><span class="stat-value">${value}</span></div>`;
  return `<header class="sheet-header creature-header">
    ${picture(d().portrait || S.doc.picture, 'osr.creature', 'profile-img', 100, S.doc.name).replace('<img ', `<img${ed() ? ' data-action="editImage" title="Change portrait"' : ''} `)}
    <div class="header-fields">
      <div class="cr-identity">${[SIZES[d().size] ?? '', d().monsterType, d().alignment].filter(Boolean).map(esc).join(' · ') || '<span class="empty-hint">Creature</span>'}</div>
      <div class="cr-vitals">
        <div class="stat hp-box cr-hp"><span class="hp-legend stat-label">HP</span>
          <div class="hp-panel"><input type="number" data-field="hp.value" value="${hp.value ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <div class="hp-panel"><input type="number" data-field="hp.max" value="${hp.max ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <span class="hp-sublabel hp-sublabel-current">Current</span><span class="hp-sublabel hp-sublabel-max">Max</span></div>
        <div class="cr-stats">
          ${editing('stats')
            ? `<label class="stat cr-stat"><span class="stat-label">Level / HD</span><input type="number" data-field="level" value="${lvl}" data-dtype="Number" /></label>
               <label class="stat cr-stat"><span class="stat-label">HP dice</span><input type="text" data-field="hpDice" value="${esc(d().hpDice ?? '')}" /></label>
               <label class="stat cr-stat"><span class="stat-label">AC</span><input type="number" data-field="ac" value="${d().ac ?? 10}" data-dtype="Number" /></label>
               <label class="stat cr-stat"><span class="stat-label">Morale</span><input type="number" data-field="morale" value="${d().morale ?? 7}" min="2" max="12" data-dtype="Number" /></label>
               <label class="stat cr-stat"><span class="stat-label">XP</span><input type="number" data-field="xpAward" value="${d().xpAward ?? 0}" data-dtype="Number" /></label>`
            : `${stat('Level', lvl, ` title="Hit Dice ${esc(d().hpDice || '')}"`)}
               ${stat('AC', D().ac?.value ?? d().ac ?? 10)}
               <a class="stat cr-stat cr-roll" data-action="rollMorale" title="Roll morale (2d6)"><span class="stat-label">Morale</span><span class="stat-value">${d().morale ?? '—'}</span></a>
               ${stat('XP', d().xpAward ?? 0)}
               ${typeof S.doc.flags?.osr?.loyalty === 'number' ? stat('Loyalty', S.doc.flags.osr.loyalty, ' title="A retainer\'s Loyalty: 2d6 at or under it to pass a Loyalty check"') : ''}`}
          ${ed() ? `<span class="cr-stat-controls"><a data-action="toggleEdit" data-edit="stats" title="${editing('stats') ? 'Done' : 'Edit level, hit dice, AC, morale and XP'}">${icon(editing('stats') ? 'check' : 'edit')}</a>
            <a data-action="rollHp" title="Roll hit points from ${esc(d().hpDice || '1d8')}">${icon('dice-d20')}</a></span>` : ''}
        </div>
      </div>
      ${D().speeds ? `<p class="hint cr-speeds">${esc(speedsLine(D().speeds))}</p>` : ''}
    </div></header>`;
}

function tabsNav() {
  return `<nav class="sheet-tabs tabs" data-group="primary">${TABS.map(([id, label]) => `<a class="item ${id === S.tab ? 'active' : ''}" data-action="tab" data-tab="${id}">${label}</a>`).join('')}</nav>`;
}
const tab = (id, inner) => `<section class="tab ${id === S.tab ? 'active' : ''}" data-group="primary" data-tab="${id}">${inner}</section>`;

/** A framed group (the character sheet's category look), with an Add link. */
const group = (title, body, add = '') => `<details class="ability-group" open><summary class="block-title"><span>${title}</span>${add}${icon('caret-down', 'caret')}</summary>${body}</details>`;
const addLink = (action, label) => (ed() ? `<a class="add-inline" data-action="${action}" title="${label}">${icon('plus')}</a>` : '');

// ---------------------------------------------------------------- combat
/**
 * Every save: the Creatures table's (Home Brew) for its Hit Dice, unless it has its own. Its own are
 * the `saves` list (by label: Death, Doom, Wands… all read), so older creatures keep theirs.
 */
function saves() {
  const table = creatureSaveRow(S.hb.creatureSaves, d().level);
  const own = {};
  for (const r of d().saves ?? []) { const k = saveKey(r.label, S.hb.saves?.labels); const n = Number(r.target); if (k && n > 0) own[k] = n; }
  return Object.keys(SAVES).map((key) => ({ key, label: saveLabel(S.hb, key), table: table?.[key] ?? null, own: own[key] ?? null, value: D().saves?.[key] ?? own[key] ?? table?.[key] ?? null }));
}

function savesBar() {
  const list = saves();
  if (editing('saves')) {
    return `<div class="cr-saves-edit">${list.map((s) => `<label class="cr-save-edit"><span>${esc(s.label)}</span>
      <input type="number" data-save-key="${s.key}" value="${s.own ?? ''}" placeholder="${s.table ?? ''}" min="1" max="30" title="Blank: ${s.table ?? '—'} from Home Brew ▸ Creatures for ${Number(d().level) || 0} HD" /></label>`).join('')}
      <a class="add-inline" data-action="toggleEdit" data-edit="saves">${icon('check')} Done</a>
      <p class="hint cr-wide">Blank saves follow Home Brew ▸ Creatures for its Hit Dice. Type a number to give it its own.</p></div>`;
  }
  return `<div class="saves-bar">${list.map((s) => `<a class="save${s.own != null ? ' is-own' : ''}" data-action="rollSave" data-save="${s.key}" title="Roll this save${s.own != null ? ` (its own; ${s.table ?? '—'} by its HD)` : ' (by its Hit Dice)'}"><span class="save-label">${esc(s.label)}</span><span class="save-value">${s.value ?? '—'}</span></a>`).join('')}
    ${ed() ? `<a class="save cr-save-edit-link" data-action="toggleEdit" data-edit="saves" title="Edit saves">${icon('edit')}</a>` : ''}</div>`;
}

function attackLine(a) {
  const type = a.attackType ?? 'attack';
  const range = (Number(a.rangeShort) || 0) > 0 ? `${a.rangeShort}/${a.rangeMedium || '—'}/${a.rangeLong || '—'}` : '';
  // Older creatures' Breath / Spell / Other rows (now special abilities) roll only their damage.
  return [type === 'attack' ? `${signed(a.attackBonus)} to hit` : ATTACK_TYPES[type], a.attackDamage, range && `range ${range}`].filter(Boolean).join(' · ');
}

/** Its uses, when limited: "2/3 a day", red when spent, with a reset for an editor. */
function usesBadge(a) {
  const u = usesOf(a);
  if (!u) return '';
  return `<span class="cr-uses${u.left < 1 ? ' is-spent' : ''}" title="Uses left">${esc(usesLabel(a))}${ed() && u.used ? `<a class="cr-uses-reset" data-action="resetUses" title="Get its uses back">↺</a>` : ''}</span>`;
}

/** Attacks left this round of its Per round ("1/2"): counted while it fights, cleared each round. */
function leftBadge(entry) {
  const { max, left } = attacksLeft(entry, d());
  return `<span class="cr-left${left < 1 ? ' is-spent' : ''}" title="Attacks left this round, of ${max} a round (counted in combat; back as each round starts)">${left}/${max}</span>`;
}

/** Drag handle attributes for a row of the Attacks section (into or out of a group). */
const dragAttack = (attr, value) => (ed() ? ` draggable="true" ${attr}="${esc(value)}" title="Drag into or out of a group"` : '');

function attackRow(a, i) {
  const key = `attack:${i}`;
  if (editing(key)) {
    const f = (k, label, type = 'text', extra = '') => `<label class="cr-field"><span>${label}</span><input type="${type}" data-list="attacks" data-key="${k}" value="${esc(a[k] ?? '')}"${type === 'number' ? ' data-dtype="Number"' : ''}${extra} /></label>`;
    return `<li class="ability-item cr-edit-row" data-row="${i}"><div class="cr-edit-grid">
      ${f('attackName', 'Name')}${f('numAttacks', 'Per round', 'number', ' min="1" max="10" title="Attacks with it each round (2: claw, claw)"')}${f('attackBonus', 'Bonus', 'number')}${f('attackDamage', 'Damage')}
      ${f('rangeShort', 'Short', 'number', ' min="0"')}${f('rangeMedium', 'Medium', 'number', ' min="0"')}${f('rangeLong', 'Long', 'number', ' min="0"')}
      <label class="cr-field cr-wide"><span>Effect</span><input type="text" data-list="attacks" data-key="attackEffect" value="${esc(a.attackEffect ?? '')}" /></label>
    </div><span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Done">${icon('check')}</a><a data-action="removeRow" data-list="attacks" title="Delete">${icon('trash')}</a></span></li>`;
  }
  const spent = attacksLeft({ ...a, i }, d()).left < 1;
  const type = a.attackType ?? 'attack';
  // As a weapon's row: its name, then the roll button on the right.
  const button = `<a class="cr-weapon-mode${spent ? ' is-spent' : ''}" data-action="rollAttack" title="${spent ? 'No attacks left this round' : 'One attack at your targets'}">${icon('dice-d20')} ${esc(type === 'attack' ? 'Attack' : ATTACK_TYPES[type])}${a.attackDamage ? `<small>${esc(a.attackDamage)}</small>` : ''}</a>`;
  return `<li class="ability-item cr-attack" data-row="${i}"${dragAttack('data-drag-attack', i)}>${ed() ? '<span class="cr-grip" aria-hidden="true">⋮⋮</span>' : ''}${leftBadge({ ...a, i })}${picture(d().portrait || S.doc.picture, 'osr.creature', 'ability-icon', 24)}<span class="ability-title">${esc(a.attackName || 'Attack')}</span>
    <span class="cr-attack-line">${esc(attackLine(a))}</span>
    ${a.attackEffect ? `<span class="ability-target" title="Effect">${esc(a.attackEffect)}</span>` : ''}
    <span class="cr-weapon-modes">${button}</span>
    ${ed() ? `<span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Edit">${icon('edit')}</a></span>` : ''}</li>`;
}

/** What a readied weapon's mode deals: its own damage, or (missile) its ammunition's. */
function modeDamage(w, mode) {
  if (mode === 'melee') return w.melee?.damage || '';
  if (mode === 'thrown') return w.thrown?.damage || '';
  return 'by ammunition';
}

/**
 * A readied weapon as an attack: a roll button per mode (Melee, Thrown, Missile). Its edit shows
 * what a native attack's does, with the weapon in place of a name: Per round, Attack bonus (the
 * creature's with it; the weapon's own adds) and Effect, kept on the creature (`weaponAttacks`).
 */
function weaponRow(k) {
  const w = k.data ?? {};
  const key = `weapon:${k.id}`;
  const own = weaponSettings(d().weaponAttacks, k.id);
  const fallback = Number(d().weaponAttack) || 0;
  if (editing(key)) {
    const f = (field, label, type, value, extra = '') => `<label class="cr-field${type === 'text' ? ' cr-wide' : ''}"><span>${label}</span><input type="${type}" data-weapon-field="${field}" value="${esc(value)}"${type === 'number' ? ' data-dtype="Number"' : ''}${extra} /></label>`;
    return `<li class="ability-item cr-edit-row cr-weapon" data-item-id="${esc(k.id)}"><div class="cr-edit-grid">
      <label class="cr-field"><span>Weapon</span><a class="cr-weapon-name contained-name" data-action="openItem" title="Open the weapon">${picture(w.img, k.type, 'item-icon', 20)} ${esc(k.name)}</a></label>
      ${f('perRound', 'Per round', 'number', own.perRound, ' min="1" max="10" title="Attacks with it each round"')}
      ${f('bonus', 'Attack bonus', 'number', own.bonus ?? '', ` placeholder="${fallback}" title="Its attack bonus with this weapon; the weapon's own bonus (${signed(w.attackBonus)}) adds to it"`)}
      ${f('effect', 'Effect', 'text', own.effect, ' maxlength="80"')}
    </div><span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Done">${icon('check')}</a></span></li>`;
  }
  const modes = WEAPON_MODES.filter((m) => w.qualities?.[m]);
  const hit = (own.bonus ?? fallback) + (Number(w.attackBonus) || 0);
  const entry = { weaponId: k.id };
  const spent = attacksLeft(entry, d()).left < 1;
  const buttons = modes.map((m) => `<a class="cr-weapon-mode${spent ? ' is-spent' : ''}" data-action="rollWeapon" data-mode="${m}" title="${spent ? 'No attacks left this round' : `${esc(WEAPON_QUALITIES[m])} attack at your targets`}">${icon('dice-d20')} ${esc(WEAPON_QUALITIES[m])}<small>${esc(modeDamage(w, m))}</small></a>`).join('');
  return `<li class="ability-item cr-attack cr-weapon" data-item-id="${esc(k.id)}"${dragAttack('data-drag-weapon', k.id)}>${ed() ? '<span class="cr-grip" aria-hidden="true">⋮⋮</span>' : ''}${leftBadge(entry)}${picture(w.img, k.type, 'ability-icon', 24)}<a class="ability-title contained-name" data-action="openItem" title="A readied weapon: open it">${esc(k.name)}</a>
    <span class="cr-attack-line">${signed(hit)} to hit${w.damageBonus ? ` · ${signed(w.damageBonus)} damage` : ''}${w.qualities?.thrown ? ` · ×${Number(w.quantity) || 0}` : ''}</span>
    ${own.effect ? `<span class="ability-target" title="Effect">${esc(own.effect)}</span>` : ''}
    <span class="cr-weapon-modes">${buttons || '<span class="empty-hint">No attack mode</span>'}</span>
    ${ed() ? `<span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Edit its attack">${icon('edit')}</a></span>` : ''}</li>`;
}

const readiedWeapons = () => (S.doc.children ?? []).filter((k) => k.type === 'osr.weapon' && k.data?.state === 'readied');
const weaponGroups = () => ({ ...(d().weaponGroups ?? {}) });

function attacksBlock() {
  const weapons = readiedWeapons();
  const wg = weaponGroups();
  const entries = [
    ...list('attacks').map((r, i) => ({ ...r, i })),
    ...weapons.map((w) => ({ weaponId: w.id, doc: w, attackGroup: wg[w.id] ?? '' })),
  ];
  const row = (e) => (e.weaponId ? weaponRow(e.doc) : attackRow(e, e.i));
  // Named groups are routines (all made each round, the combat toolbar's one button); then the
  // standalone attacks, each its own. Rows drag between them.
  const routines = routinesOf(entries);
  const named = routines.filter((r) => r.name);
  const alone = routines.filter((r) => !r.name).flatMap((r) => r.rows);
  const body = named.map((r) => `<div class="cr-routine-zone is-group" data-zone="${esc(r.name)}"><div class="cr-routine" data-group="${esc(r.name)}"><span title="A routine: every attack in it is made each round">${esc(r.name)}</span><span class="cr-routine-controls">
      ${ed() ? `<a class="add-inline" data-action="addToGroup" title="Add an attack to this group">${icon('plus')}</a><a class="add-inline" data-action="renameGroup" title="Rename the group (blank: make its attacks standalone)">${icon('edit')}</a>` : ''}</span></div>
    <ul class="ability-list">${r.rows.map(row).join('')}</ul></div>`).join('')
    + (alone.length || (ed() && named.length) ? `<div class="cr-routine-zone" data-zone="">${named.length ? '<div class="cr-routine"><span title="Each made on its own">Standalone</span></div>' : ''}<ul class="ability-list">${alone.map(row).join('') || (ed() ? '<li class="empty-hint">Drag an attack here to make it standalone.</li>' : '')}</ul></div>` : '');
  const anyUsed = Object.values(d().attacksUsed ?? {}).some((n) => Number(n) > 0);
  const add = ed() ? `<span class="cr-add-links">${anyUsed ? `<a class="add-inline" data-action="newRound" title="Every attack can be made again (done by itself as each round starts)">↺ New round</a>` : ''}<a class="add-inline" data-action="addAttack" title="Add a standalone attack">${icon('plus')} Attack</a><a class="add-inline" data-action="addGroup" title="Add an attack group: a routine of attacks made together each round">${icon('plus')} Group</a></span>` : '';
  return group('Attacks', `${body || '<p class="empty-hint">No attacks. Readied weapons are listed here too.</p>'}`, add);
}

function specialRow(s, i) {
  const key = `special:${i}`;
  if (editing(key)) {
    const f = (k, label, extra = '') => `<label class="cr-field"><span>${label}</span><input type="number" data-list="specialAbilities" data-key="${k}" value="${esc(s[k] ?? '')}" data-dtype="Number"${extra} /></label>`;
    const u = usesOf(s);
    return `<li class="ability-item cr-edit-row" data-row="${i}"><div class="cr-edit-stack">
      <input type="text" data-list="specialAbilities" data-key="name" value="${esc(s.name ?? '')}" placeholder="Name" />
      <div class="cr-edit-grid">${f('usesMax', 'Uses', ' min="0" max="99" title="Times it can be used each period (0: unlimited)"')}
        ${u ? `<label class="cr-field"><span>Per</span><select data-list="specialAbilities" data-key="usesPeriod">${Object.entries(USE_PERIODS).map(([v, l]) => `<option value="${v}"${u.period === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          ${u.period === 'recharge' ? f('rechargeRounds', 'Recharge (rounds)', ' min="1" max="99" title="Its uses come back this many rounds after it was last used"') : ''}${f('usesUsed', 'Spent', ` min="0" max="${u.max}"`)}` : ''}</div>
      <textarea rows="4" data-list="specialAbilities" data-key="description" placeholder="What it does (Markdown; @save, @damage, @effect… become buttons on its card)">${esc(s.description ?? '')}</textarea></div>
      <span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Done">${icon('check')}</a><a data-action="removeRow" data-list="specialAbilities" title="Delete">${icon('trash')}</a></span></li>`;
  }
  const spent = usesOf(s)?.left < 1;
  return `<li class="ability-item cr-special" data-row="${i}"><div class="cr-special-body"><div class="cr-special-head">
      <a class="ability-use-trigger${spent ? ' is-spent' : ''}" data-action="useSpecial" title="${spent ? 'No uses left' : 'Use it: its card goes to chat'}"><span class="ability-icon-wrap">${picture(d().portrait || S.doc.picture, 'osr.creature', 'ability-icon', 24)}${icon('wand-sparkles', 'ability-icon-d20')}</span><span class="ability-title">${esc(s.name || 'Ability')}</span></a>${usesBadge(s)}</div>
    <div class="cr-md" data-md-view="${esc(s.description ?? '')}"></div></div>
    ${ed() ? `<span class="cr-row-controls"><a data-action="toggleEdit" data-edit="${key}" title="Edit">${icon('edit')}</a></span>` : ''}</li>`;
}

// ---------------------------------------------------------------- spells
/** Every spell it holds: on it, or in a spellbook it carries. */
const spellsHeld = () => allItems().filter((k) => k.type === 'osr.spell')
  .sort((a, b) => (Number(a.data?.level) || 1) - (Number(b.data?.level) || 1) || a.name.localeCompare(b.name));

function spellsBlock() {
  const spells = spellsHeld();
  if (!spells.length) return '';
  const book = (k) => (k.parentId !== S.doc.id ? allItems().find((x) => x.id === k.parentId)?.name : '');
  const period = spellPeriodOf(d());
  const anyUsed = spells.some((k) => spellCasts(k, d().spellsUsed).used > 0);
  const rows = spells.map((k) => {
    const c = spellCasts(k, d().spellsUsed);
    const where = book(k);
    return `<tr data-item-id="${esc(k.id)}"${ed() ? ` data-drag-document="${esc(k.id)}"` : ''}>
      <td class="cr-spell-level">${Number(k.data?.level) || 1}</td>
      <td class="cr-spell-name">${picture(k.data?.img, k.type, 'item-icon', 20)}<a class="contained-name" data-action="openItem">${esc(k.name)}</a>${where ? `<span class="cr-spell-where" title="In ${esc(where)}">${esc(where)}</span>` : ''}</td>
      <td class="cr-spell-casts">${ed() ? `<input type="number" data-casts="${esc(k.id)}" value="${c.max}" min="0" max="99" data-dtype="Number" title="Casts each ${esc(SPELL_PERIODS[period].toLowerCase())}" />` : c.max}</td>
      <td class="cr-spell-left${c.left < 1 ? ' is-spent' : ''}" title="Casts left">${c.left}</td>
      <td class="cr-spell-cast"><a class="add-inline${c.left < 1 ? ' is-spent' : ''}" data-action="castSpell" title="${c.left < 1 ? 'No casts left' : 'Cast it (spends one)'}">${icon('wand-sparkles')} Cast</a></td>
      ${ed() ? `<td class="cr-spell-remove"><a class="row-remove" data-action="removeItem" title="Delete">${icon('times')}</a></td>` : ''}</tr>`;
  }).join('');
  const refresh = `<div class="cr-spell-refresh"><label class="cr-inline-field" title="When every spell's casts come back"><span>Casts come back each</span><select data-field="spellRefresh"${dis(ed())}>${Object.entries(SPELL_PERIODS).map(([v, l]) => `<option value="${v}"${period === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    ${ed() && anyUsed ? `<a class="add-inline" data-action="resetSpells" title="Get every spell's casts back now">↺ Refresh</a>` : ''}</div>`;
  return group('Spells', `${refresh}<table class="cr-spells"><thead><tr><th title="Level">Lvl</th><th>Spell</th><th title="Casts each period">#</th><th title="Casts left">Left</th><th></th>${ed() ? '<th></th>' : ''}</tr></thead><tbody>${rows}</tbody></table>`);
}

function combatTab() {
  const specials = list('specialAbilities');
  return tab('combat', `${savesBar()}
    <div class="cr-combat">${attacksBlock()}${spellsBlock()}
      ${group('Special abilities', `<ul class="ability-list">${specials.map(specialRow).join('') || '<li class="empty-hint">None.</li>'}</ul>`, addLink('addSpecial', 'Add a special ability'))}</div>`);
}

// ---------------------------------------------------------------- details
function detailsTab() {
  const text = (k, label, max = 200) => `<label class="cr-field"><span>${label}</span><input type="text" data-field="${k}" value="${esc(d()[k] ?? '')}" maxlength="${max}"${dis(ed())} /></label>`;
  const num = (k, label, extra = '', value = d()[k] ?? 0) => `<label class="cr-field"><span>${label}</span><input type="number" data-field="${k}" value="${esc(value)}" data-dtype="Number"${extra}${dis(ed())} /></label>`;
  return tab('details', `
    ${group('Identity', `<div class="cr-grid">
      ${text('monsterType', 'Type', 40)}
      <label class="cr-field"><span>Size</span><select data-field="size"${dis(ed())}>${Object.entries(SIZES).map(([v, l]) => `<option value="${v}"${d().size === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      ${text('alignment', 'Alignment', 40)}${text('intelligence', 'Intelligence', 40)}${text('speech', 'Speech')}</div>`)}
    ${group('Encounters', `<div class="cr-grid">
      ${text('encounters', 'Number appearing', 40)}${num('lairChance', 'Lair chance (%)', ' min="0" max="100"')}${text('treasureType', 'Treasure type', 60)}${text('possessions', 'Possessions')}</div>`)}
    ${group('Movement and riding', `<div class="cr-grid">
      ${num('movement.base', 'Base speed', ' min="0"', d().movement?.base ?? 120)}
      ${overlandField(num)}
      <label class="cr-field cr-check"><input type="checkbox" data-field="mount"${chk(d().mount)}${dis(ed())} /><span>Can be ridden / pack animal</span></label>
      ${num('carry', 'Carrying capacity (coins)', ' min="0"')}</div>
      ${D().speeds ? `<p class="hint">${esc(speedsLine(D().speeds))}</p>` : ''}
      <p class="hint">Base speed is feet per exploration turn (B/X; Dolmenwood Speed ×3). ${OVERLAND_HINT} A creature that can be ridden takes one rider on a map (Ride).</p>`)}`);
}

// Its own overland pace, under the campaign's movement rules: Travel Points (Dolmenwood) or miles
// (B/X). Each is kept apart, so switching rules never reads one as the other.
const OVERLAND_HINT = 'Its own pace a day overland, if set, replaces the one worked from its speed: for a mount that can\'t keep its top speed all day (a Dolmenwood riding horse: Speed 80, 8 Travel Points).';
function overlandField(num) {
  const tp = D().speeds?.rules === 'dolmenwood';
  const key = tp ? 'travelPoints' : 'miles';
  return num(`movement.${key}`, tp ? 'Own Travel Points a day' : 'Own miles a day', ' min="0" placeholder="0"', d().movement?.[key] ?? 0);
}

// ---------------------------------------------------------------- carried
// Weights are in the campaign's weight unit; Carrying capacity is kept in coins (pounds are 10 coins).
const inLb = () => S.hb.weightUnit === 'lb';
const unit = () => (inLb() ? 'lb' : 'coins');
const capacity = () => (Number(d().carry) || 0) / (inLb() ? 10 : 1);
const fmt = (n) => roundWeight(n).toLocaleString();
const pct = (n, max) => `${Math.max(0, Math.min(100, (n / max) * 100)).toFixed(2)}%`;

/** Carried weight against Carrying capacity, in the character sheet's encumbrance-bar look. */
function loadBar() {
  const load = Number(D().carriedWeight) || 0;
  const max = capacity();
  if (!max) return `<p class="hint">Carried Weight: ${fmt(load)} ${unit()}${ed() ? ' (set its Carrying capacity on Details for a bar)' : ''}.</p>`;
  const over = load > max;
  return `<div class="encumbrance-bars"><div class="enc-bar${over ? ' over-capacity' : ''}">
    <div class="enc-head"><span class="enc-label">Load</span><span class="enc-now">Carried Weight: ${fmt(load)} / ${fmt(max)} ${unit()}${over ? ' · <strong>overloaded</strong>' : ''}</span></div>
    <div class="enc-track" role="meter" aria-label="Load" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${Math.min(load, max)}"><div class="enc-band enc-band-0${over ? '' : ' is-current'}" style="left:0;width:100%"></div><div class="enc-fill" style="width:${pct(load, max)}"></div><span class="enc-needle" style="left:${pct(load, max)}"></span></div>
    <div class="enc-ticks"><span class="enc-tick" style="left:0"><span>0</span></span><span class="enc-tick" style="left:100%"><span>${fmt(max)}</span></span></div></div></div>`;
}

/** Everything it holds: its children plus what sits inside containers (`held`: the manifest's `sheetHolds: "all"`, TM F106). */
function allItems() {
  const direct = (S.doc.children ?? []).map((c) => ({ id: c.id, type: c.type, name: c.name, parentId: S.doc.id, data: c.data ?? {} }));
  const inside = (S.doc.held ?? []).map((h) => ({ id: h.id, type: h.type, name: h.name, parentId: h.parentId, data: h.data ?? {} }));
  return [...direct, ...inside];
}

/** One carried row and, for an open container, its contents beneath it. `column`: its top-level section. */
function heldRow(k, kids, depth, seen, column) {
  if (seen.has(k.id)) return '';
  seen.add(k.id);
  const box = k.type === 'osr.container';
  const coin = coinWeightOf(S.hb);
  const open = box && !S.collapsed.has(k.id);
  let load = '';
  if (box) {
    const contents = contentsWeight(k, kids, coin);
    const cap = Number(k.data?.capacity) || 0;
    const red = Number(k.data?.weightReduction) || 0;
    load = `<span class="container-load${cap > 0 && contents > cap ? ' cr-over' : ''}" title="Contents weight">${fmt(contents)}${cap ? `/${fmt(cap)}` : ''}${red ? `<span class="container-reduction">−${red}%</span>` : ''}</span>`;
  }
  const qty = Number(k.data?.quantity);
  const weight = box ? effectiveWeight(k, kids, coin) : unitWeight(k, coin) * (qty || 0);
  // A drop on a container (or anything in one) files the item in that container.
  const into = box ? k.id : k.parentId === S.doc.id ? column : k.parentId;
  const readied = k.data?.state === 'readied';
  const toggle = depth === 0 && ed() ? `<a class="cr-state${readied ? ' is-readied' : ''}" data-action="toggleState" title="${readied ? 'Readied: click to carry it instead' : 'Carried: click to ready it'}">${ITEM_STATE_ICONS[readied ? 'readied' : 'carried']}</a>` : '';
  const row = `<div class="contained-row${box ? ' container-row' : ''}" data-item-id="${esc(k.id)}" data-drop-target="${esc(into)}" style="--depth:${depth}"${ed() ? ` data-drag-document="${esc(k.id)}"` : ''}>
    ${box ? `<a class="container-toggle" data-action="toggleContainer" title="Show or hide contents">${icon(open ? 'caret-down' : 'caret-right')}</a>` : ''}${picture(k.data?.img, k.type, 'item-icon', 24)}<a class="contained-name" data-action="openItem">${esc(k.name)}</a>${qty > 1 ? `<span class="cr-qty">×${qty}</span>` : ''}${load}
    <span class="cr-weight" title="Weight (${unit()})">${fmt(weight)}</span>${toggle}${ed() ? `<a class="row-remove" data-action="removeItem" title="Delete">${icon('times')}</a>` : ''}</div>`;
  const inside = open ? (kids.get(k.id) ?? []).filter((c) => PHYSICAL_TYPES.has(c.type)).map((c) => heldRow(c, kids, depth + 1, seen, column)).join('') : '';
  return row + inside;
}

function carriedTab() {
  const items = allItems();
  const kids = childrenIndex(items);
  const seen = new Set();
  const top = (kids.get(S.doc.id) ?? []).filter((k) => PHYSICAL_TYPES.has(k.type));
  const section = (column, rows, empty, hint) => `<div class="cr-held" data-drop-target="${column}">${rows.map((k) => heldRow(k, kids, 0, seen, column)).join('') || `<p class="empty-hint">${empty}</p>`}
      ${ed() ? `<p class="drop-hint">${icon('arrow-down')} ${hint}</p>` : ''}</div>`;
  const readied = top.filter((k) => k.data?.state === 'readied');
  const carried = top.filter((k) => k.data?.state !== 'readied');
  return tab('carried', `${loadBar()}
    ${group('Readied', section('readied', readied, 'Nothing readied.', 'Drop items here to ready them: readied weapons attack, readied items\' effects apply.'))}
    ${group('Carried', section('carried', carried, 'Nothing.', 'Drop items here to carry them; onto a container to put them in it.'))}`);
}

// ---------------------------------------------------------------- notes
function mdBlock(key, title) {
  const k = `md:${key}`;
  const body = editing(k)
    ? `<textarea class="cr-md-edit" rows="10" data-field="${key}">${esc(d()[key] ?? '')}</textarea>`
    : `<div class="cr-md" data-md-view="${esc(d()[key] ?? '')}"></div>`;
  return group(title, body, ed() ? `<a class="add-inline" data-action="toggleEdit" data-edit="${k}" title="${editing(k) ? 'Done' : 'Edit'}">${icon(editing(k) ? 'check' : 'edit')}</a>` : '');
}
function notesTab() {
  return tab('notes', `${mdBlock('behaviour', 'Behaviour')}${mdBlock('notes', 'Notes')}${isGM() ? mdBlock('gmNotes', 'GM notes') : ''}`);
}

// ---------------------------------------------------------------- effects
function effectsTab() {
  const opts = { editable: ed(), item: (id) => (S.doc.children ?? []).find((k) => k.id === id) };
  return tab('effects', `<div class="effects-manager">${activeSection(S.doc, opts)}${inactiveSection(S.doc, opts)}</div>`);
}

// ---------------------------------------------------------------- render
async function renderMarkdown(root) {
  for (const el of root.querySelectorAll('[data-md-view]')) {
    const text = el.dataset.mdView;
    if (!text) { el.innerHTML = '<p class="empty-hint">Nothing written yet.</p>'; continue; }
    try { el.innerHTML = await tavern.markdown.render(text); } catch { el.textContent = text; }
  }
}

function render() {
  if (!S.doc) return;
  const root = $root();
  const keep = root.querySelector('section.tab.active')?.scrollTop ?? 0;
  root.innerHTML = header() + tabsNav() + combatTab() + detailsTab() + carriedTab() + notesTab() + effectsTab();
  root.removeAttribute('aria-busy');
  wirePopovers(root);
  loadPictures(root);
  renderMarkdown(root);
  const active = root.querySelector('section.tab.active');
  if (active) active.scrollTop = keep;
}

// ---------------------------------------------------------------- actions
const rowOf = (el) => Number(el.closest('[data-row]')?.dataset.row);

/** A new attack, standalone or in a group, open to edit. */
async function newAttack(groupName) {
  const rows = list('attacks');
  if (rows.length >= 20) return toast('A creature has at most 20 attacks.');
  rows.push({ ...NEW_ATTACK, attackGroup: groupName });
  S.editing.add(`attack:${rows.length - 1}`);
  await writeList('attacks', rows);
}
/** A group's name, asked for: trimmed, at most 40 characters; null if cancelled (or blank, unless `blankOk`). */
async function askGroupName(current, blankOk = false) {
  const v = await tavern.ui.prompt(blankOk ? 'Group name (blank: make its attacks standalone)' : 'Name the attack group (a routine: claw, claw, bite)', current, { title: 'Attack group' });
  if (v === null) return null;
  const name = v.trim().slice(0, 40);
  if (!name && !blankOk) return null;
  const taken = [...groupNames(list('attacks')), ...Object.values(weaponGroups()).map((g) => String(g).trim())];
  if (name && name !== current && taken.includes(name)) { toast(`There's already a group called ${name}.`); return null; }
  return name;
}
const at = (e) => (e ? { at: { x: e.clientX, y: e.clientY } } : {});

const ACTIONS = {
  tab: (el) => { S.tab = el.dataset.tab; render(); },
  toggleEdit: (el) => { const k = el.dataset.edit; if (S.editing.has(k)) S.editing.delete(k); else S.editing.add(k); render(); },
  editImage: async () => { const p = await tavern.assets.pick({ current: d().portrait || undefined }); if (p) setPath(S.doc.id, 'portrait', p); },
  rollHp: async () => { if (await tavern.ui.confirm(`Roll **${S.doc.name}**'s hit points (${d().hpDice || '1d8'})? Current and maximum are set to the roll.`, { ok: 'Roll' })) runAction('creature-hp', {}); },
  rollMorale: () => runAction('embed-morale', {}),
  rollSave: (el) => runAction('creature-save', { key: el.dataset.save }),
  rollAttack: (el) => runAction('creature-attack', { attack: `a${rowOf(el)}` }),
  newRound: () => setPath(S.doc.id, 'attacksUsed', {}),
  addAttack: () => newAttack(''),
  addToGroup: (el) => newAttack(el.closest('.cr-routine').dataset.group),
  addGroup: async () => {
    const name = await askGroupName('');
    if (name) newAttack(name);
  },
  renameGroup: async (el) => {
    const old = el.closest('.cr-routine').dataset.group;
    const name = await askGroupName(old, true);
    if (name === null || name === old) return;
    const wg = weaponGroups();
    for (const [id, g] of Object.entries(wg)) if (String(g).trim() === old) { if (name) wg[id] = name; else delete wg[id]; }
    await guard(tavern.documents.update(S.doc.id, [
      { op: 'set', path: 'attacks', value: list('attacks').map((r) => (groupOf(r) === old ? { ...r, attackGroup: name } : r)) },
      { op: 'set', path: 'weaponGroups', value: wg },
    ]));
  },
  resetUses: (el) => {
    const rows = list('specialAbilities');
    const i = rowOf(el);
    if (!rows[i]) return;
    rows[i] = { ...rows[i], usesUsed: 0, usedCombat: '', usedRound: 0 };
    writeList('specialAbilities', rows);
  },
  useSpecial: (el) => runAction('creature-special', { row: rowOf(el) }),
  resetSpells: () => setPath(S.doc.id, 'spellsUsed', {}),
  addSpecial: async () => { const rows = list('specialAbilities'); rows.push({ name: 'Ability', description: '' }); S.editing.add(`special:${rows.length - 1}`); await writeList('specialAbilities', rows); },
  removeRow: async (el) => {
    const key = el.dataset.list;
    const i = rowOf(el);
    const rows = list(key);
    const name = rows[i]?.attackName || rows[i]?.name || rows[i]?.label || 'this row';
    if (!(await tavern.ui.confirm(`Delete **${name}**?`, { ok: 'Delete' }))) return;
    rows.splice(i, 1);
    // Rows after it move up: so do their open editors.
    const prefix = key === 'attacks' ? 'attack' : key === 'specialAbilities' ? 'special' : null;
    if (prefix) S.editing = new Set([...S.editing].filter((k) => !k.startsWith(`${prefix}:`)));
    await writeList(key, rows);
  },
  openItem: (el) => tavern.sheet.open(el.closest('[data-item-id]').dataset.itemId).catch(() => undefined),
  removeItem: async (el) => {
    const id = el.closest('[data-item-id]').dataset.itemId;
    const it = allItems().find((k) => k.id === id);
    if (it && await tavern.ui.confirm(`Delete **${it.name}**?${it.type === 'osr.container' ? ' Its contents go with it.' : ''}`, { ok: 'Delete' })) guard(tavern.documents.delete(id));
  },
  toggleState: (el) => {
    const it = allItems().find((k) => k.id === el.closest('[data-item-id]')?.dataset.itemId);
    if (it) setPath(it.id, 'state', it.data?.state === 'readied' ? 'carried' : 'readied');
  },
  rollWeapon: (el) => runAction('creature-attack', { attack: `w:${el.closest('[data-item-id]').dataset.itemId}`, mode: el.dataset.mode }),
  castSpell: (el) => runAction('creature-cast', { itemId: el.closest('[data-item-id]').dataset.itemId }),
  toggleContainer: (el) => { const id = el.closest('[data-item-id]')?.dataset.itemId; if (!id) return; if (S.collapsed.has(id)) S.collapsed.delete(id); else S.collapsed.add(id); render(); },
  effectCreate: (el, e) => guard(tavern.ui.editEffect(S.doc.id, undefined, at(e))),
  // Its own effect, or one on an item it holds (passed on to it), in core's editor (TM ADR 0130).
  effectEdit: (el, e) => { const r = el.closest('[data-effect-id]'); guard(tavern.ui.editEffect(r?.dataset.parentId || S.doc.id, r?.dataset.effectId, at(e))); },
  effectDelete: async (el) => {
    const id = el.closest('[data-effect-id]')?.dataset.effectId;
    if (id && await tavern.ui.confirm('Delete this effect?', { ok: 'Delete' })) guard(tavern.effects.remove(S.doc.id, id));
  },
  effectSwitch: (el) => switchOwnEffect(S.doc, el),
};

document.addEventListener('click', (e) => {
  const t = e.target.closest('#sheet [data-action]');
  if (!t) return;
  const fn = ACTIONS[t.dataset.action];
  if (!fn) return;
  e.preventDefault();
  fn(t, e);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.closest('#sheet') || !ed()) return;
  if (el.dataset.field) return setPath(S.doc.id, el.dataset.field, inputValue(el));
  if (el.dataset.weaponField) {
    // A readied weapon's attack on this creature: Per round, Attack bonus (blank: unset), Effect.
    const id = el.closest('[data-item-id]')?.dataset.itemId;
    if (!id) return;
    const own = weaponSettings(d().weaponAttacks, id);
    const f = el.dataset.weaponField;
    if (f === 'perRound') own.perRound = Math.max(1, Math.min(10, Math.trunc(inputValue(el)) || 1));
    else if (f === 'bonus') own.bonus = el.value.trim() === '' ? null : Math.max(-20, Math.min(30, Math.trunc(Number(el.value)) || 0));
    else if (f === 'effect') own.effect = el.value.slice(0, 80);
    return setPath(S.doc.id, 'weaponAttacks', { ...(d().weaponAttacks ?? {}), [id]: own });
  }
  if (el.dataset.casts) return setPath(el.dataset.casts, 'casts', Math.max(0, Math.min(99, Math.trunc(inputValue(el)))));
  if (el.dataset.saveKey) {
    // Its own saves, as rows by label; a blank one follows the table again.
    const own = Object.fromEntries(saves().filter((x) => x.own != null).map((x) => [x.key, x.own]));
    const n = Math.trunc(Number(el.value));
    if (el.value.trim() && n > 0) own[el.dataset.saveKey] = Math.min(30, n); else delete own[el.dataset.saveKey];
    return writeList('saves', Object.entries(own).map(([k, target]) => ({ label: SAVES[k], target })));
  }
  if (el.dataset.list) {
    const rows = list(el.dataset.list);
    const i = rowOf(el);
    if (!rows[i]) return;
    rows[i] = { ...rows[i], [el.dataset.key]: inputValue(el) };
    return writeList(el.dataset.list, rows);
  }
});
// Attacks drag into and out of groups (the page's own drag, not a document's): an attack row sets
// its Group; a readied weapon its entry in `weaponGroups`. Dropped on a group's area it joins that
// routine; on Standalone it leaves it.
let draggingAttack = null;
const zoneOf = (e) => e.target.closest?.('#sheet .cr-routine-zone') ?? null;
const clearZones = () => document.querySelectorAll('.cr-routine-zone.is-drop').forEach((z) => z.classList.remove('is-drop'));
document.addEventListener('dragstart', (e) => {
  const t = e.target.closest?.('#sheet [data-drag-attack], #sheet [data-drag-weapon]');
  if (!t || !ed()) return;
  draggingAttack = t.dataset.dragWeapon ? { weapon: t.dataset.dragWeapon } : { row: Number(t.dataset.dragAttack) };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', t.dataset.dragWeapon ?? t.dataset.dragAttack);
  t.classList.add('is-dragging');
});
document.addEventListener('dragend', () => { draggingAttack = null; clearZones(); document.querySelectorAll('.cr-attack.is-dragging').forEach((x) => x.classList.remove('is-dragging')); });
document.addEventListener('dragover', (e) => {
  if (!draggingAttack) return;
  const zone = zoneOf(e);
  clearZones();
  if (!zone) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  zone.classList.add('is-drop');
});
document.addEventListener('drop', (e) => {
  if (!draggingAttack) return;
  const zone = zoneOf(e);
  const drag = draggingAttack;
  draggingAttack = null;
  clearZones();
  if (!zone) return;
  e.preventDefault();
  const name = zone.dataset.zone ?? '';
  if (drag.weapon) {
    const wg = weaponGroups();
    if (String(wg[drag.weapon] ?? '').trim() === name) return;
    if (name) wg[drag.weapon] = name; else delete wg[drag.weapon];
    return setPath(S.doc.id, 'weaponGroups', wg);
  }
  const rows = list('attacks');
  if (!rows[drag.row] || groupOf(rows[drag.row]) === name) return;
  rows[drag.row] = { ...rows[drag.row], attackGroup: name };
  return writeList('attacks', rows);
});

// Number inputs don't tick on the scroll wheel (the sheet scrolls instead).
document.addEventListener('wheel', (e) => { if (e.target instanceof HTMLInputElement && e.target.type === 'number' && document.activeElement === e.target) e.target.blur(); }, { passive: true });

// Drops: items onto the creature (what it carries): onto Readied or Carried to ready or carry it,
// onto a container row (or anything in one) into that container; its own rows move between
// containers, sections and back out. Spells go on it (it casts them) or into a spellbook it carries.
// From directories and archives as copies.
const COLUMNS = new Set(['held', 'readied', 'carried']);
tavern.sheet.onDrop(async (dropped) => {
  if (!ed()) return;
  const spell = dropped.type === 'osr.spell';
  if (!PHYSICAL_TYPES.has(dropped.type) && !spell) return toast('Drop items or spells on a creature.');
  const items = allItems();
  const column = dropped.target === 'readied' || dropped.target === 'carried' ? dropped.target : null;
  const targetKey = dropped.target && !COLUMNS.has(dropped.target) ? dropped.target : '';
  const target = targetKey ? items.find((i) => i.id === targetKey && i.type === 'osr.container') ?? null : null;
  if (target && !canHold(dropped, target)) return toast(spell ? 'Spells go only in spellbooks.' : 'That can only go in a container.');
  const into = target ? target.id : S.doc.id;
  // On the creature itself (not in a container), a section drop readies or carries it.
  const settle = async (id, state) => {
    if (target || !column || spell) return;
    if ((state ?? 'carried') !== column) await setPath(id, 'state', column);
  };
  const mine = items.find((i) => i.id === dropped.id);
  if (mine) {
    if (into === mine.id) return;
    if (target && wouldCycle(mine.id, target.id, childrenIndex(items))) return toast('A container cannot go inside itself.');
    if (mine.parentId !== into) await guard(tavern.documents.move(mine.id, into));
    return settle(mine.id, mine.data?.state);
  }
  if (dropped.archived) {
    const ids = await guard(tavern.archives.import({ archive: dropped.archived.archiveId, entry: dropped.archived.entryId }, { into }));
    if (Array.isArray(ids) && ids[0]) await settle(ids[0], dropped.data?.state);
    return;
  }
  if (dropped.embedded) {
    const ok = await guard(tavern.documents.adopt(dropped.id));
    if (ok && target) await guard(tavern.documents.move(dropped.id, target.id));
    else if (ok) await settle(dropped.id, dropped.data?.state);
    return;
  }
  // Copied whole: its effects (even those that never pass to a holder) and what it holds.
  const [id] = (await guard(tavern.documents.copy([dropped.id], { into }))) ?? [];
  if (typeof id === 'string') await settle(id, dropped.data?.state);
});

tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); if (S.doc) render(); });
tavern.sheet.subscribe((doc) => { S.doc = doc; render(); });
