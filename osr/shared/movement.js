// Movement rates on Tavern Moot's three movement scales (combat, exploration, overland), by the
// campaign's movement rules (Home Brew ▸ General). An actor keeps one number, `movement.base`: its
// B/X base movement, feet per exploration turn (120 unencumbered). Dolmenwood's Speed is a third of
// it (Speed 40 = 120'), so Speed 40 is stored as base 120.
//
// A rate of 0 means the actor has no such mode under these rules, so Tavern Moot doesn't offer it
// (a mode needs a speed above 0): B/X tokens get Miles per day, Dolmenwood tokens Travel Points; both
// get Forced march, in miles or Travel Points.
//
// Overland pace of its own: a creature or vehicle may keep `movement.travelPoints` (Dolmenwood) or
// `movement.miles` (B/X), its pace a day when it can't keep its top speed all day (a Dolmenwood riding
// horse: Speed 80 in a fight, 8 Travel Points a day). Each is read only under its own rules, and 0 (the
// default) works the pace from its speed, so it changes nothing unless set.
//
// Previously explored: a second exploration mode for ground already explored, at the exploring
// speed times Home Brew's multiplier (Dolmenwood 3×). Nothing detects explored ground: the player
// switches the token to it. A multiplier of 1 or less turns the mode off.

export const MOVEMENT_RULES = { bx: 'B/X', dolmenwood: 'Dolmenwood' };

/** Home Brew's Previously explored multiplier, cleaned: 0–10 in steps of 0.5; blank or nonsense is 3. */
export function exploredMultiplierOf(v) {
  const n = v === '' || v == null ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n * 2) / 2)) : 3;
}

/**
 * B/X: encounter base/3 per round, running base per round, exploring base per turn, overland base/5
 * miles a day (or the actor's own miles a day, when it has them), forced march half as far again.
 * Dolmenwood: Speed (base/3) per round, running 3x Speed, exploring 3x Speed per turn, overland Speed/5
 * Travel Points a day (or the actor's own Travel Points, when it has them), forced march half as many again
 * (Speed 40: 8 TP, forced 12; 30: 6/9; 20: 4/6; 10: 2/3).
 * Both: `explored`, exploring times `exploredX` (Home Brew's Previously explored multiplier), or 0
 * (no such mode) when that is 1 or less.
 */
export function speedsOf(movement, rules, exploredX = 3) {
  const base = Math.max(0, Number(movement?.base) || 0);
  const x = exploredMultiplierOf(exploredX);
  const explored = (exploring) => (x > 1 ? Math.floor(exploring * x) : 0);
  if (rules === 'dolmenwood') {
    const speed = Math.floor(base / 3);
    const own = Math.max(0, Number(movement?.travelPoints) || 0);
    const travelPoints = own || Math.floor(speed / 5);
    return { rules: 'dolmenwood', speed, encounter: speed, running: speed * 3, exploration: speed * 3, explored: explored(speed * 3), miles: 0, forcedMarch: Math.floor(travelPoints * 1.5), travelPoints };
  }
  const miles = Math.max(0, Number(movement?.miles) || 0) || Math.floor(base / 5);
  return { rules: 'bx', speed: base, encounter: Math.floor(base / 3), running: base, exploration: base, explored: explored(base), miles, forcedMarch: Math.floor(miles * 1.5), travelPoints: 0 };
}

/** The speeds effects may change (`data.bonuses.speeds.<key>`, "Movement" in the effect editor). */
export const SPEED_BONUS_KEYS = ['encounter', 'running', 'exploration', 'explored', 'miles', 'travelPoints', 'forcedMarch'];

/**
 * Speeds with effects' bonuses added (`bonus`: `{ travelPoints: -2 }`), none below 0. Core applies
 * an effect to a whole derived value only (`derived.speeds`, not `derived.speeds.travelPoints`), so
 * prepare adds these itself. A Travel Points (or miles) bonus is added to the forced march too, after
 * its half again: 2 TP, forced 3, Impeded (−2) gives 0 and 1, not 0 and 0. Then its own bonus.
 */
export function withSpeedBonuses(speeds, bonus = {}) {
  const n = (k) => Number(bonus?.[k]) || 0;
  if (!SPEED_BONUS_KEYS.some((k) => n(k))) return speeds;
  const out = { ...speeds };
  for (const k of SPEED_BONUS_KEYS) if (k !== 'forcedMarch' && n(k)) out[k] = Math.max(0, (Number(out[k]) || 0) + n(k));
  const pace = out.rules === 'dolmenwood' ? 'travelPoints' : 'miles';
  if (n(pace)) out.forcedMarch = Math.max(0, (Number(speeds.forcedMarch) || 0) + n(pace));
  if (n('forcedMarch')) out.forcedMarch = Math.max(0, (Number(out.forcedMarch) || 0) + n('forcedMarch'));
  return out;
}

/** One line for a sheet: "40' a round (running 120') · 120' a turn · 24 miles a day". */
export function speedsLine(s) {
  const overland = s.rules === 'dolmenwood' ? `${s.travelPoints} Travel Points a day (forced march ${s.forcedMarch})` : `${s.miles} miles a day (forced march ${s.forcedMarch})`;
  return `${s.encounter}' a round (running ${s.running}') · ${s.exploration}' a turn${s.explored ? ` (explored ${s.explored}')` : ''} · ${overland}`;
}

// ---- movement in combat (Home Brew ▸ Combat ▸ Combat movement) ----
// Free: every combatant moves its full encounter speed (or runs) each round. Dolmenwood: one in
// melee as the round starts (an opponent's token within a cell of its own) moves half its Speed;
// one that declared Retreat flees melee: up to its Speed, giving up its attack, and opponents in
// melee get +2 to hit it and ignore its shield. Out of melee: Speed, or running (3 × Speed) to flee
// the encounter.
//
// Who's in melee is a marker effect on the combatant's actor (`meleeEffect`), put on by the rules
// script as rounds start and declarations change. Its one change sets `derived.melee`; `prepare`
// finds it among the actor's effects and caps the speeds (`meleeSpeeds`), so the ruler, the toolbar,
// the drag preview and the server all count the same allowance (TM F84).

export const COMBAT_MOVEMENT = { free: 'Free: full Speed every round', dolmenwood: 'Dolmenwood: half Speed in melee' };

/** Which sides fight which: hostile (and the GM's secret side) against friendly; neutral stands apart. */
const FOES = { hostile: 'friendly', secret: 'friendly', friendly: 'hostile' };
const foeSide = (side) => (side === 'secret' ? 'hostile' : side);
/** Whether two combatants are on opposing sides. */
export const opposed = (a, b) => !!FOES[a?.side] && FOES[a.side] === foeSide(b?.side);

/**
 * The pairs of combatants that could be in melee with each other: opposed, not defeated, with
 * tokens on one map. Each is `[a, b]`, combatants as the combat holds them.
 */
export function meleePairs(combatants) {
  const live = (combatants ?? []).filter((c) => c?.tokenId && c.mapId && !c.defeated && FOES[c.side]);
  const out = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      if (live[i].mapId === live[j].mapId && opposed(live[i], live[j])) out.push([live[i], live[j]]);
    }
  }
  return out;
}

/** The ids of combatants in melee, from `meleePairs` and whether each pair stands within a cell (`near[i]`). */
export function engagedIds(pairs, near) {
  const ids = new Set();
  pairs.forEach(([a, b], i) => { if (near[i]) { ids.add(a.id); ids.add(b.id); } });
  return [...ids];
}

/**
 * How far a combatant may move this round under Dolmenwood combat movement, from its encounter
 * Speed: null when it isn't in melee (its own Speed, or running); else half its Speed, or all of
 * it when fleeing melee.
 */
export function meleeAllowance(speed, { engaged, fleeing }) {
  if (!engaged) return null;
  const s = Math.max(0, Number(speed) || 0);
  return fleeing ? s : Math.floor(s / 2);
}

/** The marker effect's id on an actor: one at a time, replaced as it changes. */
export const MELEE_EFFECT_ID = 'osr-melee';
const MELEE_MARKS = {
  held: { name: 'In melee', icon: '⚔', description: 'In melee as the round started: moves up to half its Speed this round. Declaring Flee melee lets it move up to its Speed, with no attack.' },
  flee: { name: 'Fleeing melee', icon: '🏃', description: 'Fleeing melee this round: moves up to its Speed, with no attack. Opponents in melee get +2 to hit it and ignore its shield.' },
};

/** The marker effect for `held` (in melee) or `flee` (fleeing melee). It comes off when the combat ends. */
export function meleeEffect(mark) {
  const m = MELEE_MARKS[mark];
  if (!m) return null;
  return { id: MELEE_EFFECT_ID, ...m, changes: [{ key: 'derived.melee', mode: 'override', value: mark }], timing: { kind: 'combat' } };
}

/** `held`, `flee` or null: the melee marker among the effects that apply to an actor. */
export function meleeMarkOf(effects) {
  for (const e of effects ?? []) {
    for (const c of e?.changes ?? []) {
      if (c?.key === 'derived.melee' && (c.value === 'held' || c.value === 'flee')) return c.value;
    }
  }
  return null;
}

/**
 * Speeds (`speedsOf`'s) held to a melee marker: Encounter and Running at most half the encounter
 * Speed in melee, or all of it fleeing. Adds `melee` (the marker) and `free` (the speed without it).
 */
export function meleeSpeeds(speeds, mark) {
  if (mark !== 'held' && mark !== 'flee') return speeds;
  const cap = meleeAllowance(speeds.encounter, { engaged: true, fleeing: mark === 'flee' });
  return { ...speeds, melee: mark, free: speeds.encounter, encounter: Math.min(speeds.encounter, cap), running: Math.min(speeds.running, cap) };
}

