// Home Brew ▸ Weather (plan 013): an effect for each weather tag, kept here, that goes on everyone
// on the active map when it has a Weather effects layer and today's weather has the tag
// (shared/weather.js). The effect is made in core's effect editor on data (F98 / ADR 0194), which
// saves nothing itself. The Home Brew page owns saving; this draws the tab and changes `hb.weather`.
//
// Fields carry `data-wp` (`enabled`, or `<row>.tag`); buttons `data-action` `wxAdd`, `wxRemove`
// (`data-row`), `wxEdit` (`data-row`: make or change the row's effect) and `wxClear` (`data-row`).
import { esc, icon } from './lib.js';
import { tagLabel } from '../shared/weather.js';

const ACTOR_TYPES = ['osr.character', 'osr.creature'];

const changesText = (n) => `${n} change${n === 1 ? '' : 's'}`;

export function weatherTab(hb) {
  const w = hb.weather;
  const rows = w.effects.map((r, i) => {
    const e = r.effect;
    const slot = e
      ? `<span class="hb-slot"><button type="button" class="hb-add" data-action="wxEdit" data-row="${i}" title="Change the effect">${e.icon ? `${esc(e.icon)} ` : ''}${esc(e.name || `Weather: ${tagLabel(r.tag)}`)}</button><span class="hint">${changesText(e.changes.length)}${e.disabled ? ', off' : ''}</span><a class="row-remove" data-action="wxClear" data-row="${i}" title="Clear the effect">${icon('times')}</a></span>`
      : `<button type="button" class="hb-add" data-action="wxEdit" data-row="${i}">${icon('plus')} Make an effect</button>`;
    return `<div class="hb-act-row hb-wx-row">
      <input type="text" data-wp="${i}.tag" value="${esc(r.tag)}" placeholder="tag" />
      ${slot}
      <a class="row-remove" data-action="wxRemove" data-row="${i}" title="Delete">${icon('trash')}</a></div>`;
  }).join('');
  return `<div class="homebrew-settings-body">
    <p class="hint">Today's weather (rolled on the calendar's season tables) carries tags. On a map with a <b>Weather effects</b> layer (the map's Add a layer list), everyone with a token on it gets the effect made for each of today's tags, as an effect of their own ("Weather: Wet"), and loses it when the weather changes or they leave. Only the active map counts. A party's token counts for its members and retainers.</p>
    <label class="hb-tick"><input type="checkbox" data-wp="enabled"${w.enabled ? ' checked' : ''} /> Weather effects on</label>
    <h4>Tags and their effects</h4>
    <p class="hint">Each effect is made in core's effect editor and kept here, not on any document (Dolmenwood: wet weather might be −1 to ranged attacks). A tag with no effect, or one with no changes, does nothing. Tags match the weather tables' (Dolmenwood's: wet, impeded, poor-visibility).</p>
    <div class="hb-act-head hb-wx-head"><span>Tag</span><span>Effect</span><span></span></div>
    ${rows || '<p class="empty-hint">No tags.</p>'}
    <button type="button" class="hb-add" data-action="wxAdd">${icon('plus')} Add a tag</button></div>`;
}

/** A field changed. True when the tab should be drawn again. */
export function changeWeather(hb, el) {
  const path = el.dataset.wp;
  if (path === 'enabled') { hb.weather = { ...hb.weather, enabled: el.checked }; return true; }
  const [i, key] = path.split('.');
  const row = hb.weather.effects[Number(i)];
  if (row && key === 'tag') row.tag = el.value;
  return true;
}

/** A button (`e`: the click, for where the editor opens): true when something changed (save it). */
export async function weatherAction(hb, action, el, e) {
  const list = hb.weather.effects;
  const i = Number(el.dataset.row);
  if (action === 'wxAdd') { list.push({ tag: `tag-${list.length + 1}`, effect: null }); return true; }
  if (action === 'wxRemove') { list.splice(i, 1); return true; }
  if (action === 'wxClear') {
    if (!list[i]?.effect) return false;
    if (!(await tavern.ui.confirm(`Clear the effect for **${list[i].tag}**?`, { ok: 'Clear' }))) return false;
    list[i].effect = null;
    return true;
  }
  if (action === 'wxEdit') {
    const row = list[i];
    if (!row) return false;
    const start = row.effect ?? { name: `Weather: ${tagLabel(row.tag)}` };
    const at = e && Number.isFinite(e.clientX) ? { x: e.clientX, y: e.clientY } : undefined;
    const edited = await tavern.ui.editEffect(start, { types: ACTOR_TYPES, timing: false, aura: false, ...(at ? { at } : {}) });
    if (!edited || !list[i]) return false;
    list[i].effect = edited;
    return true;
  }
  return false;
}
