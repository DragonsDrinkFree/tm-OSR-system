// The GM's console (TM ADR 0174): the Location and Tracker tabs of the Sessions window. What they
// work out without the host: how a place's notes are keyed, how long is left, the day's turns, and
// which plain timers have run out. Pure, so it's tested.

/** An OSR Turn, in seconds (tavern.json `time.units`). */
export const TURN = 600;
const HOUR = 3600;
const DAY = 86400;

/**
 * A place's notes are session log entries with this ref (TM `sessions.addLog`'s `ref`, found again
 * with `searchLog`). Keyed by map, layer and place, never by name, so renaming loses nothing.
 * `layerId` is a Journal link layer's id, or `cell` for a grid cell on a map without one.
 */
export const placeRef = (mapId, layerId, placeId) => `osr:place:${mapId}/${layerId}/${placeId}`;

/** A tag part: no `/` (it starts a level), no runs of spaces. */
const tagPart = (s) => String(s ?? '').replace(/\//g, '-').replace(/\s+/g, ' ').trim() || '?';
/** The tag a place's notes carry, for the Sessions tab's tag tree: `location/Aldweald/1205`. */
export const placeTag = (mapName, placeName) => `location/${tagPart(mapName)}/${tagPart(placeName)}`;

/**
 * The places a note can be about, from `maps.placeAt`'s answer: each Journal link place (top layer
 * first), else the bare cell (a grid map with no Journal link layer). `[{ key, layerId, placeId,
 * name, layerName, link, linkName, mode }]`; `key` is the ref.
 */
export function placesOf(mapId, place) {
  if (!place) return [];
  const out = (place.places ?? [])
    .filter((p) => p.mode !== 'zones')
    .map((p) => ({ key: placeRef(mapId, p.layerId, p.place.id), layerId: p.layerId, placeId: String(p.place.id), rawId: p.place.id, name: p.place.name, layerName: p.layerName, link: p.link ?? null, linkName: p.linkName ?? '', mode: p.mode, pages: p.pages }));
  if (!out.length && place.cell) {
    const id = `${place.cell.col},${place.cell.row}`;
    out.push({ key: placeRef(mapId, 'cell', id), layerId: 'cell', placeId: id, rawId: id, name: place.cell.label || `Cell ${place.cell.col}, ${place.cell.row}`, layerName: 'Grid', link: null, linkName: '', mode: 'cell' });
  }
  return out;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * A length of game time as the table counts it: turns under an hour ("3 turns", "5 min"), then
 * hours and turns ("2 h 3 turns"), then days and hours ("4 days 6 h").
 */
export function durationText(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s === 0) return 'now';
  if (s < HOUR) {
    if (s % TURN === 0) return plural(s / TURN, 'turn');
    if (s < 60) return `${s} s`;
    const turns = Math.floor(s / TURN);
    const min = Math.round((s % TURN) / 60);
    return turns ? `${plural(turns, 'turn')} ${min} min` : `${Math.max(1, min)} min`;
  }
  if (s < DAY) {
    const h = Math.floor(s / HOUR);
    const turns = Math.round((s % HOUR) / TURN);
    return turns ? `${h} h ${plural(turns, 'turn')}` : `${h} h`;
  }
  const d = Math.floor(s / DAY);
  const h = Math.round((s % DAY) / HOUR);
  return h ? `${plural(d, 'day')} ${h} h` : plural(d, 'day');
}

/** What's left of a running effect (`effects.running`): its time, rounds, turns, or the combat. */
export function remainingText(e) {
  const r = e?.remaining ?? {};
  if (r.combat) return r.rounds != null ? `until the combat ends (${plural(r.rounds, 'round')} at most)` : 'until the combat ends';
  if (r.rounds != null) return plural(r.rounds, 'round');
  if (r.turns != null) return plural(r.turns, 'combat turn');
  if (r.seconds != null) return durationText(r.seconds);
  return '';
}

/** When fuel is next used (a torch burning down), or ''. */
export function nextUseText(e) {
  const n = e?.nextUse;
  if (!n) return '';
  if (n.rounds != null) return `uses more in ${plural(n.rounds, 'round')}`;
  if (n.seconds != null) return `uses more in ${durationText(n.seconds)}`;
  return '';
}

/**
 * Where the clock is in its day, by the calendar's reading (`clock.get`): the clock at the day's
 * start, and the hour and turn now (a turn is ten minutes, six to the hour).
 */
export function dayTurns(reading) {
  const clock = Math.max(0, Number(reading?.clock) || 0);
  const d = reading?.date ?? {};
  const hour = Math.max(0, Math.trunc(Number(d.hour) || 0));
  const minute = Math.max(0, Math.trunc(Number(d.minute) || 0));
  const second = Math.max(0, Math.trunc(Number(d.second) || 0));
  const into = hour * HOUR + minute * 60 + second;
  return { dayStart: clock - into, hour, turn: Math.floor(minute / 10), into };
}

/** The clock at the end of a turn of the day (`hour`, `turn` 0–5): clicking a turn passes time to it. */
export const turnEnd = (dayStart, hour, turn) => dayStart + hour * HOUR + (turn + 1) * TURN;

/** Seconds in a timer unit the tracker offers (turn, round, minute, hour, day, week). */
export const TIMER_UNITS = { round: 10, minute: 60, turn: TURN, hour: HOUR, day: DAY, week: 7 * DAY };
export const TIMER_UNIT_LABELS = { round: 'Rounds', minute: 'Minutes', turn: 'Turns', hour: 'Hours', day: 'Days', week: 'Weeks' };

/** A timer length from what was typed: `amount` of `unit`, in seconds (0: not one). */
export function timerSeconds(amount, unit) {
  const n = Number(amount);
  if (!(n > 0) || !TIMER_UNITS[unit]) return 0;
  return Math.round(n * TIMER_UNITS[unit]);
}

/** The presets a new campaign starts with: the dungeon's routine in B/X. */
export const TIMER_PRESETS = [
  { id: 'wandering', label: 'Wandering monster check', amount: 2, unit: 'turn' },
  { id: 'rest', label: 'Rest due', amount: 5, unit: 'turn' },
  { id: 'torch', label: 'Torch', amount: 6, unit: 'turn' },
  { id: 'lantern', label: 'Lantern', amount: 24, unit: 'turn' },
];

/** The party key timers are kept under: the party's id, or `_` with none. */
export const timerKey = (partyId) => partyId || '_';

/**
 * Timers the clock has passed or come back before (`done` flips): the timers as they should be now,
 * and those that ran out this time. Moving the clock back past one starts it again.
 */
export function settleTimers(timers, clock) {
  const ended = [];
  let changed = false;
  const next = (Array.isArray(timers) ? timers : []).map((t) => {
    const due = Number(t.endsAt) <= clock;
    if (due && !t.done) { changed = true; ended.push(t); return { ...t, done: true }; }
    if (!due && t.done) { changed = true; return { ...t, done: false }; }
    return t;
  });
  return { timers: next, ended, changed };
}
