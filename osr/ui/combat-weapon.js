// The combat toolbar's weapon dialog (TM ADR 0122), opened as a weapon's Shoot or Attack is
// pressed. It is the sheet's item card (itemCard in character.js), class for class:
// - Attack rolls at once, as the sheet's quick Attack;
// - M opens a modifier, then Roll;
// - the qualities choose the mode, among those this phase allows;
// - Compatible Ammo picks the ammunition.
// It answers with them (`ui.close(inputs)`), and the rules' `combat-weapon` action rolls. Closing it
// uses nothing.
import { WEAPON_QUALITIES, WEAPON_MODES, normalizeSlug } from '../shared/config.js';
import { esc, signed, guard, icon, picture, loadPictures } from './lib.js';

const root = document.getElementById('cw');
/** The modes a phase allows, as the rules' combatWeaponMode does. */
const PHASE_MODES = { missile: ['missile', 'thrown'], melee: ['melee'] };

const stat = (label, value) => `<span class="card-stat"><span class="card-label">${esc(label)}</span>${esc(value)}</span>`;
const line = (...stats) => `<div class="item-card-line">${stats.join('')}</div>`;
const ranges = (m) => `${m?.rangeShort ?? 0}/${m?.rangeMedium ?? 0}/${m?.rangeLong ?? 0}`;

/** Ammunition the actor holds (anywhere, a quiver included) that fits the weapon and isn't spent. */
async function ammoFor(weapon, actorId) {
  const all = await tavern.documents.list();
  const parents = new Map(all.map((d) => [d.id, d.parentId]));
  const held = (id) => { for (let p = parents.get(id); p; p = parents.get(p)) if (p === actorId) return true; return false; };
  const slug = normalizeSlug(weapon.data.missile?.weaponId || weapon.name);
  const docs = await Promise.all(all.filter((d) => d.type === 'osr.ammunition' && held(d.id)).map((d) => tavern.documents.get(d.id)));
  return docs.filter((a) => a && (Number(a.data.quantity) || 0) > 0).map((a) => ({
    id: a.id, name: a.name, quantity: Number(a.data.quantity) || 0,
    damage: (a.data.weaponDamages ?? []).find((r) => normalizeSlug(r.weaponId) === slug)?.damage,
  })).filter((a) => a.damage !== undefined);
}

async function main() {
  const args = (await tavern.ui.args()) ?? {};
  const [weapon, combat] = await Promise.all([tavern.documents.get(args.itemId), tavern.combat.get(args.combatId)]);
  const data = combat?.data;
  const phase = data?.rules?.phases?.[data.phase];
  const child = phase?.children ? phase.children[data.part] : null;
  const beat = child?.id ?? phase?.id;
  const actorId = data?.combatants?.find((c) => c.id === args.combatantId)?.actorId;
  if (!weapon || !actorId) {
    root.textContent = 'That weapon or combatant is gone.';
    return;
  }
  const w = weapon.data;
  const allowed = PHASE_MODES[beat] ?? [];
  const ammo = w.qualities?.missile && allowed.includes('missile') ? await ammoFor(weapon, actorId) : [];
  // Missile needs ammunition; with none, a weapon that can also be thrown is thrown.
  const usable = allowed.filter((m) => w.qualities?.[m] && (m !== 'missile' || ammo.length));
  const state = {
    mode: usable.includes(w.selectedMode) ? w.selectedMode : usable[0],
    ammoId: ammo.some((a) => a.id === w.selectedAmmo) ? w.selectedAmmo : ammo[0]?.id ?? '',
    asking: false,
  };

  const render = () => {
    // Qualities as the sheet shows them: modes are chips (here: the usable ones choose), the rest plain.
    const qualities = Object.keys(WEAPON_QUALITIES).filter((q) => w.qualities?.[q]);
    const chips = qualities.map((q) => {
      const label = `${WEAPON_QUALITIES[q]}${q === 'thrown' ? ` (${Number(w.quantity) || 0})` : ''}`;
      if (!WEAPON_MODES.includes(q)) return `<span class="item-card-quality-static">${esc(label)}</span>`;
      const on = q === state.mode;
      return usable.includes(q)
        ? `<a class="item-card-quality${on ? ' active' : ''}" data-mode="${q}" title="Attack as ${esc(WEAPON_QUALITIES[q])}">${esc(label)}</a>`
        : `<span class="item-card-quality-static" title="Not in this phase">${esc(label)}</span>`;
    }).join('<span class="quality-sep">, </span>');

    let info = '';
    if (usable.length) {
      info += `<div class="item-card-attack-row"><a class="item-card-attack" id="cw-attack">${icon('dice-d20')} Attack</a><a class="item-card-attack item-card-attack-modifier${state.asking ? ' active' : ''}" id="cw-m" title="Attack with a modifier">M</a></div>`;
      info += `<div class="cw-mod" id="cw-mod-row"${state.asking ? '' : ' hidden'}><label for="cw-mod">Modifier</label><input id="cw-mod" type="number" step="1" value="0" /><a class="item-card-attack" id="cw-roll">${icon('dice-d20')} Roll</a></div>`;
    } else {
      info += `<p class="cw-note">${esc(weapon.name)} can't attack in this phase${w.qualities?.missile && allowed.includes('missile') ? ': no ammunition fits it' : ''}.</p>`;
    }
    info += line(`<span class="card-stat"><span class="card-label">Qualities</span>${chips || '—'}</span>`);
    info += line(stat('Attack Bonus', signed(w.attackBonus)), stat('Damage Bonus', signed(w.damageBonus)));
    if (state.mode === 'melee') info += line(stat('Speed', w.melee?.speed ?? 0), stat('Length', w.melee?.length ?? 0), stat('Damage', w.melee?.damage || '—'));
    if (state.mode === 'thrown') info += line(stat('Ranges', ranges(w.thrown)), stat('Damage', w.thrown?.damage || '—'));
    if (state.mode === 'missile') {
      info += `${line(stat('Ranges', ranges(w.missile)))}<div class="item-card-ammo-title">Compatible Ammo</div>`;
      info += ammo.map((a) => `<a class="item-card-line item-card-ammo${a.id === state.ammoId ? ' selected' : ''}" data-ammo-id="${esc(a.id)}"><span class="card-stat">${esc(a.name)} <span class="ammo-qty">(${a.quantity})</span></span>${stat('Damage', a.damage || '—')}</a>`).join('');
    }

    root.innerHTML = `
      <div class="cw-head">${picture(w.img, 'osr.weapon', '', 28)}<div><div class="cw-name">${esc(weapon.name)}</div><div class="cw-phase">${esc(child?.label ?? phase?.label ?? '')}</div></div></div>
      <div class="item-card"><div class="item-card-info">${info}</div></div>`;
    root.removeAttribute('aria-busy');
    loadPictures(root);
    if (state.asking) document.getElementById('cw-mod')?.focus();
  };

  // Pages have no forms: answer from the buttons (and Enter in the modifier).
  const answer = (modifier) => {
    if (!usable.length) return;
    const inputs = { mode: state.mode, modifier };
    if (state.mode === 'missile' && state.ammoId) inputs.ammoId = state.ammoId;
    guard(tavern.ui.close(inputs));
  };
  const modifier = () => Math.trunc(Number(document.getElementById('cw-mod')?.value) || 0);
  root.addEventListener('click', (e) => {
    const el = e.target.closest('a');
    if (!el) return;
    if (el.id === 'cw-attack') return answer(0);
    if (el.id === 'cw-roll') return answer(modifier());
    if (el.id === 'cw-m') { state.asking = !state.asking; return render(); }
    if (el.dataset.mode) { state.mode = el.dataset.mode; return render(); }
    if (el.dataset.ammoId) { state.ammoId = el.dataset.ammoId; return render(); }
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'cw-mod') answer(modifier()); });
  render();
}

main().catch((e) => { root.textContent = String(e?.message || e); });
