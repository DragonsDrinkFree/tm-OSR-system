// The actor sheets' Effects tab (character, creature, vehicle): what applies (Active) and what
// doesn't (Inactive, TM F82: core's `inactiveEffects`, with why). An actor's own effect has an
// on/off switch, edit and delete; an item's is edited on the item; a status's in Campaign settings.
// Each sheet wires the actions: effectSwitch, effectEdit, effectDelete (the row carries
// data-effect-id and data-parent-id, the document the effect is kept on).
import { esc, icon, signed, guard } from './lib.js';

/** A change as the list shows it: "ac +1", "movement.base = 90". */
export const changesText = (e) => (e.changes ?? []).map((c) => `${String(c.key).replace(/^data\./, '')} ${c.mode === 'add' ? signed(c.value) : `= ${c.value}`}`).join(', ');

const isOwn = (doc, e) => e.source?.kind === 'actor' || e.source?.id === doc.id;

/**
 * Why an item's effect doesn't apply, in OSR's words. Core goes by the manifest's equipped field:
 * gear's `state` (Readied) and `effectsOn` on classes, ancestries, abilities, skill systems and
 * resources, which OSR switches (an inactive class, a set-aside ancestry, a toggle ability that's
 * off). "Suppressed" is OSR's `effects.apply` hook, which leaves out Dropped gear.
 */
function osrWhy(e, item) {
  const why = e.why ?? 'Inactive';
  if (!item) return why;
  if (why === 'Suppressed' && item.data?.state === 'dropped') return 'Dropped';
  if (why !== 'Not equipped') return why;
  switch (item.type) {
    case 'osr.class': return 'Class inactive';
    case 'osr.ancestry': return item.flags?.osr?.setAside || item.data?.effectsOn === false ? 'Set aside' : 'Off';
    case 'osr.ability': case 'osr.skills': case 'osr.resource': return 'Off';
    default: return item.data?.state === 'dropped' ? 'Dropped' : 'Not readied';
  }
}

/** An actor's own effect's switch: on unless switched off (one on can still not apply: Expired). */
const ownSwitch = (on, editable) => `<a class="ability-switch${on ? ' is-on' : ''}${editable ? '' : ' is-static'}"${editable ? ` data-action="effectSwitch" data-on="${on}"` : ''} role="switch" aria-checked="${on}" title="${on ? 'On: switch it off' : 'Off: switch it on'}"><span class="sw-knob"></span></a>`;

/**
 * One effect's row. `opts.item(id)`: an item the sheet holds (to edit an item's effect on it, and
 * for OSR's reasons); `opts.itemName(item)`: its name as the viewer may see it (unidentified).
 */
function effectRow(doc, e, { editable, item, itemName }, inactive) {
  const own = isOwn(doc, e);
  const held = e.source?.kind === 'item' ? item?.(e.source.id) : null;
  const source = own ? '' : held && itemName ? itemName(held) : e.source?.kind === 'status' ? `Status: ${e.source.name}` : e.source?.name ?? '';
  const editOn = held || (e.source?.kind === 'item' && !item);
  const controls = own
    ? `${ownSwitch(!e.disabled, editable)}${editable ? `<a class="effect-control" data-action="effectEdit" title="Edit">${icon('edit')}</a><a class="effect-control" data-action="effectDelete" title="Delete">${icon('trash')}</a>` : ''}`
    : editable && editOn ? `<a class="effect-control" data-action="effectEdit" title="Edit it on ${esc(source)}">${icon('edit')}</a>` : '';
  const why = inactive ? `<span class="effect-why">${esc(osrWhy(e, held))}</span>` : '';
  return `<li class="effect-row${inactive ? ' is-inactive' : ''}" data-effect-id="${esc(e.id)}" data-parent-id="${esc(own ? doc.id : e.source?.id ?? doc.id)}"><span class="effect-img">${icon('sparkles')}</span><span class="effect-name">${esc(e.name)}</span>
    <span class="effect-source">${esc(source)}</span>${why}<span class="effect-duration">${esc(changesText(e))}</span>
    ${controls ? `<span class="effect-controls">${controls}</span>` : ''}</li>`;
}

/** The Active section: the effects that apply now, and + Add. */
export function activeSection(doc, opts, hint = '') {
  const list = doc.effects ?? [];
  return `<div class="effects-section"><div class="effects-section-header"><h3 class="block-title">Active</h3>${opts.editable ? `<a class="effect-control add" data-action="effectCreate">${icon('plus')} Add</a>` : ''}</div>
    <ul class="effects-list">${list.map((e) => effectRow(doc, e, opts, false)).join('') || '<li class="effect-empty empty-hint">No effects apply.</li>'}</ul>${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
}

/**
 * The Inactive section (TM F82), or nothing when every effect applies. `opts.skipToggleable`: a
 * sheet that lists `effects.toggles` on their own leaves those out here.
 */
export function inactiveSection(doc, opts) {
  // A class's or ancestry's ability templates aren't the holder's: the copies it was granted are
  // (the rules leave the templates' effects out, so core would list them here as not applying).
  const granters = new Set((doc.children ?? []).filter((c) => c.type === 'osr.class' || c.type === 'osr.ancestry').map((c) => c.id));
  const list = (doc.inactiveEffects ?? []).filter((e) => !(opts.skipToggleable && e.toggleable) && !(e.source?.via ?? []).some((h) => granters.has(h.id)));
  if (!list.length) return '';
  return `<div class="effects-section effects-inactive"><div class="effects-section-header"><h3 class="block-title">Inactive</h3></div>
    <ul class="effects-list">${list.map((e) => effectRow(doc, e, opts, true)).join('')}</ul></div>`;
}

/** Switch one of the actor's own effects on or off: stored again with the same id (TM F82). */
export function switchOwnEffect(doc, el) {
  const id = el.closest('[data-effect-id]')?.dataset.effectId;
  const own = (doc.ownEffects ?? []).find((o) => o.id === id);
  if (!own) return undefined;
  return guard(tavern.effects.add(doc.id, { ...own, disabled: el.dataset.on === 'true' }));
}
