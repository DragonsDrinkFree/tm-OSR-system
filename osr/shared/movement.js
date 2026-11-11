// Movement rates on Tavern Moot's three movement scales (combat, exploration, overland), by the
// campaign's movement rules (Home Brew ▸ General). An actor keeps one number, `movement.base`: its
// B/X base movement, feet per exploration turn (120 unencumbered). Dolmenwood's Speed is a third of
// it (Speed 40 = 120'), which is how the importer stores a Dolmenwood Speed.
//
// A rate of 0 means the actor has no such mode under these rules, so Tavern Moot doesn't offer it
// (a mode needs a speed above 0): B/X tokens get Miles per day, Dolmenwood tokens Travel Points; both
// get Forced march, in miles or Travel Points.

export const MOVEMENT_RULES = { bx: 'B/X', dolmenwood: 'Dolmenwood' };

/**
 * B/X: encounter base/3 per round, running base per round, exploring base per turn, overland base/5
 * miles a day (forced march half as far again).
 * Dolmenwood: Speed (base/3) per round, running 3x Speed, exploring 3x Speed per turn, overland Speed/5
 * Travel Points a day (or the actor's own Travel Points, when it has them), forced march half as many again
 * (Speed 40: 8 TP, forced 12; 30: 6/9; 20: 4/6; 10: 2/3).
 */
export function speedsOf(movement, rules) {
  const base = Math.max(0, Number(movement?.base) || 0);
  if (rules === 'dolmenwood') {
    const speed = Math.floor(base / 3);
    const own = Math.max(0, Number(movement?.travelPoints) || 0);
    const travelPoints = own || Math.floor(speed / 5);
    return { rules: 'dolmenwood', speed, encounter: speed, running: speed * 3, exploration: speed * 3, miles: 0, forcedMarch: Math.floor(travelPoints * 1.5), travelPoints };
  }
  const miles = Math.floor(base / 5);
  return { rules: 'bx', speed: base, encounter: Math.floor(base / 3), running: base, exploration: base, miles, forcedMarch: Math.floor(miles * 1.5), travelPoints: 0 };
}

/** One line for a sheet: "40' a round (running 120') · 120' a turn · 24 miles a day". */
export function speedsLine(s) {
  const overland = s.rules === 'dolmenwood' ? `${s.travelPoints} Travel Points a day (forced march ${s.forcedMarch})` : `${s.miles} miles a day (forced march ${s.forcedMarch})`;
  return `${s.encounter}' a round (running ${s.running}') · ${s.exploration}' a turn · ${overland}`;
}
