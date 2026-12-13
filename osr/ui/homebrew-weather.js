// Home Brew ▸ Weather (plan 013): each weather tag linked to an ability whose effects go on everyone
// on the active map when it has a Weather effects layer and today's weather has the tag
// (shared/weather.js). The Home Brew page owns saving; this draws the tab and changes `hb.weather`.
//
// Fields carry `data-wp` (`enabled`, or `<row>.tag`); buttons `data-action` `wxAdd`, `wxRemove`
// (`data-row`), `wxPick` (`data-row`: choose the row's ability) and `wxClear` (`data-row`).
import { esc, icon } from './lib.js';
import { pickDocument } from './steps-editor.js';

export function weatherTab(hb) {
  const w = hb.weather;
  const rows = w.effects.map((r, i) => `<div class="hb-act-row hb-wx-row">
      <input type="text" data-wp="${i}.tag" value="${esc(r.tag)}" placeholder="tag" />
      ${r.ability
        ? `<span class="hb-slot"><span class="hb-item" title="${esc(r.ability.ref)}">${esc(r.ability.name)}</span><button type="button" class="hb-add" data-action="wxPick" data-row="${i}">${icon('search')} Change</button><a class="row-remove" data-action="wxClear" data-row="${i}" title="Clear">${icon('times')}</a></span>`
        : `<button type="button" class="hb-add" data-action="wxPick" data-row="${i}">${icon('search')} Choose an ability</button>`}
      <a class="row-remove" data-action="wxRemove" data-row="${i}" title="Delete">${icon('trash')}</a></div>`).join('');
  return `<div class="homebrew-settings-body">
    <p class="hint">Today's weather (rolled on the calendar's season tables) carries tags. On a map with a <b>Weather effects</b> layer (the map's Add a layer list), everyone with a token on it gets the effects of the ability linked to each of today's tags, as one effect of their own ("Weather: Soaked"), and loses them when the weather changes or they leave. Only the active map counts. A party's token counts for its members and retainers.</p>
    <label class="hb-tick"><input type="checkbox" data-wp="enabled"${w.enabled ? ' checked' : ''} /> Weather effects on</label>
    <h4>Tags and their effects</h4>
    <p class="hint">Make the abilities with core's effect editor (Dolmenwood: wet weather might be −1 to ranged attacks). Pick an ability in the campaign: one still in an archive may not pass on its effects yet. A tag with no ability does nothing. Tags match the weather tables' (Dolmenwood's: wet, impeded, poor-visibility).</p>
    <div class="hb-act-head hb-wx-head"><span>Tag</span><span>Ability</span><span></span></div>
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

/** A button: true when something changed (save it). */
export async function weatherAction(hb, action, el) {
  const list = hb.weather.effects;
  const i = Number(el.dataset.row);
  if (action === 'wxAdd') { list.push({ tag: `tag-${list.length + 1}`, ability: null }); return true; }
  if (action === 'wxRemove') { list.splice(i, 1); return true; }
  if (action === 'wxClear') { if (list[i]) list[i].ability = null; return true; }
  if (action === 'wxPick') {
    return new Promise((resolve) => {
      pickDocument((ref, found) => {
        if (!list[i]) return resolve(false);
        list[i].ability = { ref, name: found.name || 'Ability', type: found.type, origin: found.origin };
        resolve(true);
      }, { types: ['osr.ability'], title: 'Choose an ability', noun: 'abilities' });
    });
  }
  return false;
}
