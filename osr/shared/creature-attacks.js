// A creature's attacks, special abilities and spells: routines and limited uses. Pure functions
// over plain rows, shared by the rules (rolling, refreshing) and the creature sheet (showing them).
//
// - Routines: attacks with the same Group are one routine, made together in a round (AD&D's "claw,
//   claw, bite"); one with no Group is a standalone attack, a routine of its own. Each attack row
//   attacks Per round times (`numAttacks`). Its readied weapons join in as entries with `weaponId`
//   (their group kept on the creature: `weaponGroups`).
// - Uses (special abilities): a row with Uses (`usesMax` > 0) can be used that many times
//   (`usesUsed` counts them) until its period passes: a Round, an Encounter, a Day, a Week, a Month,
//   or Recharge (back `rechargeRounds` rounds after it was last used, in that combat: `usedCombat`,
//   `usedRound`).
// - Spells: each spell's Casts (`casts`) a period, the creature's one Spell refresh for them all;
//   the casts spent are kept on the creature (`spellsUsed`, by spell id).

export const USE_PERIODS = { round: 'Round', encounter: 'Encounter', day: 'Day', week: 'Week', month: 'Month', recharge: 'Recharge' };
export const SPELL_PERIODS = { encounter: 'Encounter', day: 'Day', week: 'Week', month: 'Month' };

const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);

/** A row's group name ('' for a standalone attack). */
export const groupOf = (row) => String(row?.attackGroup ?? '').trim();

/** The key a routine goes by: its group's name, or `@<row index>` (`@w:<id>`, a weapon) for a standalone attack. */
export const routineKey = (row, i) => groupOf(row) || (row?.weaponId ? `@w:${row.weaponId}` : `@${i}`);

/**
 * Rows (each `{ ...row, i }`) as routines, in the order they first appear: `{ group, name, rows }`,
 * `group` the routine's key, `name` its group's name ('' when standalone).
 */
export function routinesOf(rows) {
  const out = new Map();
  for (const r of rows) {
    const key = routineKey(r, r.i);
    if (!out.has(key)) out.set(key, { group: key, name: groupOf(r), rows: [] });
    out.get(key).rows.push(r);
  }
  return [...out.values()];
}

/** The group names in use, in order. */
export const groupNames = (rows) => [...new Set((rows ?? []).map(groupOf).filter(Boolean))];

/** A row's limited uses, or null when unlimited: `{ max, used, left, period, recharge }`. */
export function usesOf(row) {
  const max = Math.max(0, int(row?.usesMax));
  if (!max) return null;
  const used = Math.min(max, Math.max(0, int(row?.usesUsed)));
  const period = row?.usesPeriod in USE_PERIODS ? row.usesPeriod : 'day';
  return { max, used, left: max - used, period, recharge: Math.max(1, int(row?.rechargeRounds, 2)) };
}

/** "2/3 a day", "1/1 · recharge 3 rounds", for the sheet and the toolbar. */
export function usesLabel(row) {
  const u = usesOf(row);
  if (!u) return '';
  const per = u.period === 'recharge' ? ` · recharge ${u.recharge} round${u.recharge === 1 ? '' : 's'}` : ` a ${USE_PERIODS[u.period].toLowerCase()}`;
  return `${u.left}/${u.max}${per}`;
}

/**
 * The rows after a use of each row in `indexes` (one use each): `{ rows, spent }`, `spent` the
 * indexes that had none left (left unchanged). `combat`: `{ id, round }` of a running combat, kept
 * for Recharge.
 */
export function useRows(rows, indexes, combat = null) {
  const spent = [];
  const out = rows.map((r) => ({ ...r }));
  for (const i of indexes) {
    const u = usesOf(out[i]);
    if (!u) continue;
    if (u.left < 1) { spent.push(i); continue; }
    out[i].usesUsed = u.used + 1;
    if (combat) { out[i].usedCombat = combat.id; out[i].usedRound = int(combat.round); } else { out[i].usedCombat = ''; out[i].usedRound = 0; }
  }
  return { rows: out, spent };
}

/**
 * Rows with uses back for what has passed, or null when nothing changed. `passed`:
 * - `{ periods: ['day', …] }`: those periods passed (the clock, a Refresh);
 * - `{ round, combatId }`: a round of that combat started (Round uses, and Recharge ones due);
 * - `{ encounter: true }`: a combat started or ended (Encounter, Round and Recharge uses).
 */
export function refreshRows(rows, passed) {
  let changed = false;
  const out = (rows ?? []).map((r) => {
    const u = usesOf(r);
    if (!u || !u.used) return r;
    let back = false;
    if (passed.periods) back = passed.periods.includes(u.period);
    else if (passed.encounter) back = ['encounter', 'round', 'recharge'].includes(u.period);
    else if (passed.round != null) {
      back = u.period === 'round'
        || (u.period === 'recharge' && r.usedCombat === passed.combatId && int(passed.round) - int(r.usedRound) >= u.recharge);
    }
    if (!back) return r;
    changed = true;
    return { ...r, usesUsed: 0, usedCombat: '', usedRound: 0 };
  });
  return changed ? out : null;
}

/** A spell's casts a period (its Casts; 1 when unset), spent and left, on a creature. */
export function spellCasts(spell, spellsUsed) {
  const max = Math.max(0, int(spell?.data?.casts ?? 1, 1));
  const used = Math.min(max, Math.max(0, int(spellsUsed?.[spell?.id])));
  return { max, used, left: max - used };
}

/** The creature's spell refresh period (default Day). */
export const spellPeriodOf = (data) => (data?.spellRefresh in SPELL_PERIODS ? data.spellRefresh : 'day');

/**
 * The creature's data after what passed (as refreshRows): its special abilities' uses and, when its
 * spell refresh period passed, its spells' casts. `{ specialAbilities?, spellsUsed? }` to write, or
 * null when nothing changed.
 */
export function refreshCreatureData(data, passed) {
  const out = {};
  const specials = refreshRows(data?.specialAbilities, passed);
  if (specials) out.specialAbilities = specials;
  const period = spellPeriodOf(data);
  const spellsBack = passed.periods ? passed.periods.includes(period) : !!passed.encounter && period === 'encounter';
  if (spellsBack && Object.values(data?.spellsUsed ?? {}).some((n) => Number(n) > 0)) out.spellsUsed = {};
  // A new round (or a fight starting or ending): every attack can be made again.
  if ((passed.round != null || passed.encounter) && Object.keys(data?.attacksUsed ?? {}).length) out.attacksUsed = {};
  return Object.keys(out).length ? out : null;
}

// ---- attacks a round: each attack (an attack row, a readied weapon) is made Per round times, one
// at a time; the creature's `attacksUsed` counts them by key this round (cleared as rounds start and
// combats start or end), and once it has made one, it keeps to that routine for the round.

/** An attack's key in `attacksUsed`: `a<row index>`, or `w:<weapon id>`. */
export const attackKey = (entry) => (entry?.weaponId ? `w:${entry.weaponId}` : `a${entry?.i}`);

/**
 * A readied weapon's attack on this creature (`weaponAttacks`, by weapon id), as its row edits it:
 * `{ perRound, bonus, effect }`. `bonus` is the creature's attack bonus with it (null when unset:
 * its Weapon attack bonus then); the weapon's own bonus adds to it. A bare number is a Per round.
 */
export function weaponSettings(weaponAttacks, weaponId) {
  const v = weaponAttacks?.[weaponId];
  const o = v && typeof v === 'object' ? v : { perRound: v };
  const bonus = o.bonus === undefined || o.bonus === null || o.bonus === '' ? null : int(o.bonus);
  return { perRound: Math.min(10, Math.max(1, int(o.perRound ?? 1, 1))), bonus, effect: String(o.effect ?? '').slice(0, 80) };
}

/** How many times a round an attack is made: a row's Per round, a weapon's (`weaponAttacks`; 1 when unset). */
export function perRoundOf(entry, weaponAttacks = {}) {
  if (entry?.weaponId) return weaponSettings(weaponAttacks, entry.weaponId).perRound;
  return Math.min(10, Math.max(1, int(entry?.numAttacks ?? 1, 1)));
}

/** An attack's attacks this round: `{ max, used, left }`. */
export function attacksLeft(entry, data) {
  const max = perRoundOf(entry, data?.weaponAttacks);
  const used = Math.min(max, Math.max(0, int(data?.attacksUsed?.[attackKey(entry)])));
  return { max, used, left: max - used };
}

/** The routine (its key) the creature has started this round, or null. */
export function startedRoutine(routines, data) {
  return routines.find((r) => r.rows.some((e) => attacksLeft(e, data).used > 0))?.group ?? null;
}

/** Attacks left in a routine this round, all its attacks together. */
export const routineLeft = (routine, data) => routine.rows.reduce((n, e) => n + attacksLeft(e, data).left, 0);
