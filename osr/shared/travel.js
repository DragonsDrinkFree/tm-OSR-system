// Who rides what when the party travels Mounted, and how fast that makes it. Each member and
// retainer (a "rider") goes one of three ways:
//   1. aboard a vehicle (the party sheet's Travel tab seats them; a rider whose Default is a
//      vehicle is aboard it), if the vehicle is ready: its crew aboard, no more than it seats, and
//      its draft animals in harness;
//   2. else on their Default mount (their companion in the `mount` role);
//   3. else on foot, at their own pace.
// The party goes at the slowest of them. Seats and teams are the party's own (`flags.osr.aboard`:
// rider → vehicle; `flags.osr.teams`: animal → vehicle). Pure, so it's tested: the rules' party.modes
// hook and the party sheet both use it.

export const VEHICLE_TYPE = 'osr.vehicle';
export const CREATURE_TYPE = 'osr.creature';

/** The party's mounted ways, and the speed each reads (`derived.speeds`). */
export const MOUNTED_MODES = { mounted: 'miles', 'mounted-tp': 'travelPoints', 'mounted-forced': 'forcedMarch' };

/** A count from a sheet's field: a number, or text that starts with one ("2 mules"). */
export const countOf = (v) => Math.max(0, parseInt(v, 10) || 0);

/**
 * Kinds of vehicle, each with rules of its own. `draftAnimals`: it's pulled by them (a ship isn't).
 * `blurb`: what it is, for the sheet. Missing or unknown: a wagon. Add a kind here (and to the
 * `kind` field's options in tavern.json) to give it rules.
 */
export const VEHICLE_KINDS = {
  wagon: { label: 'Wagon', draftAnimals: true, blurb: 'A cart, wagon or carriage, drawn by draft animals on roads and open ground.' },
  ship: { label: 'Ship', draftAnimals: false, blurb: 'A boat or ship, worked by its crew. No draft animals. (Sailing rules to come.)' },
};
export const DEFAULT_VEHICLE_KIND = 'wagon';
/** A vehicle's kind (`data.kind`), as one of VEHICLE_KINDS. */
export const vehicleKindOf = (doc) => (Object.hasOwn(VEHICLE_KINDS, doc?.data?.kind ?? '') ? doc.data.kind : DEFAULT_VEHICLE_KIND);

/** What a vehicle needs: crew (aboard at least), passengers (besides the crew), draft animals (if its kind uses them). */
export function vehicleNeeds(doc) {
  const d = doc?.data ?? {};
  const pulled = VEHICLE_KINDS[vehicleKindOf(doc)].draftAnimals;
  return { crew: countOf(d.crew), passengers: countOf(d.passengers), animals: pulled ? countOf(d.draftAnimals ?? d.animals) : 0 };
}

/** Members, then the retainers travelling with a member still in the party. */
export function ridersOf(party) {
  const members = party?.data?.members ?? [];
  const retainers = (party?.data?.companions ?? []).filter((c) => c.role === 'retainer' && members.includes(c.with)).map((c) => c.actorId);
  return [...new Set([...members, ...retainers])];
}

/**
 * The party's travel plan. `getDoc(id)`: an actor (with `derived`), or null when not visible.
 * Returns `{ riders: [{ id, ride: 'vehicle' | 'mount' | 'foot', actorId, vehicle?, problem? }],
 * vehicles: [{ id, needs, aboard, team, seats, ready, problems }] }`; `actorId` is whose speed counts.
 */
export function travelPlan(party, getDoc) {
  const companions = party?.data?.companions ?? [];
  const flags = party?.flags?.osr ?? {};
  const riders = ridersOf(party);
  const riderSet = new Set(riders);
  const typeOf = (id) => getDoc(id)?.type;
  const defaultOf = (id) => companions.find((c) => c.role === 'mount' && c.with === id)?.actorId ?? null;
  const defaults = new Set(riders.map(defaultOf).filter(Boolean));

  // Every vehicle travelling with the party: the party's own, and members' and retainers'.
  const vehicleIds = companions.filter((c) => typeOf(c.actorId) === VEHICLE_TYPE).map((c) => c.actorId);
  const isVehicle = new Set(vehicleIds);

  // Who's aboard what: as seated, else on their Default vehicle.
  const aboardOf = new Map();
  for (const id of riders) {
    const seat = flags.aboard?.[id];
    const def = defaultOf(id);
    const v = seat && isVehicle.has(seat) ? seat : def && isVehicle.has(def) ? def : null;
    if (v) aboardOf.set(id, v);
  }
  // Teams: creatures travelling with the party, not a rider and not someone's Default mount.
  const teamOf = new Map();
  for (const [animal, v] of Object.entries(flags.teams ?? {})) {
    if (!isVehicle.has(v) || riderSet.has(animal) || defaults.has(animal)) continue;
    if (!companions.some((c) => c.actorId === animal) || typeOf(animal) !== CREATURE_TYPE) continue;
    teamOf.set(animal, v);
  }

  const vehicles = vehicleIds.map((id) => {
    const needs = vehicleNeeds(getDoc(id));
    const aboard = riders.filter((r) => aboardOf.get(r) === id);
    const team = [...teamOf].filter(([, v]) => v === id).map(([a]) => a);
    const seats = needs.crew + needs.passengers; // 0: not set, so no limit
    const problems = [];
    if (team.length < needs.animals) problems.push(`needs ${needs.animals} draft animal${needs.animals === 1 ? '' : 's'} (has ${team.length})`);
    if (aboard.length && aboard.length < needs.crew) problems.push(`needs a crew of ${needs.crew} (${aboard.length} aboard)`);
    if (seats && aboard.length > seats) problems.push(`seats ${seats} (${aboard.length} aboard)`);
    return { id, needs, aboard, team, seats, ready: !problems.length, problems };
  });
  const byId = new Map(vehicles.map((v) => [v.id, v]));

  const plan = riders.map((id) => {
    const v = aboardOf.get(id);
    if (v) {
      return byId.get(v).ready ? { id, ride: 'vehicle', actorId: v, vehicle: v } : { id, ride: 'foot', actorId: id, vehicle: v, problem: 'vehicle not ready' };
    }
    const def = defaultOf(id);
    if (def && typeOf(def) !== VEHICLE_TYPE) return { id, ride: 'mount', actorId: def };
    return { id, ride: 'foot', actorId: id };
  });
  return { riders: plan, vehicles };
}

/**
 * The party's speed for a mounted way (`key`: miles, travelPoints, forcedMarch): the slowest rider's,
 * by what they ride. A vehicle can't force-march, so its passengers go at its usual pace. Null if
 * anyone has no speed for it (so the way isn't offered), or nobody is counted. Shaped as core's
 * party modes: `{ speed, sources: [{ actorId, speed, for? }], limiting }`.
 */
export function mountedSpeed(plan, key, getDoc) {
  const sources = [];
  for (const r of plan.riders) {
    const s = getDoc(r.actorId)?.derived?.speeds;
    const k = r.ride === 'vehicle' && key === 'forcedMarch' ? (s?.rules === 'dolmenwood' ? 'travelPoints' : 'miles') : key;
    const speed = Number(s?.[k]) || 0;
    if (speed <= 0) return null;
    sources.push({ actorId: r.actorId, speed, ...(r.actorId !== r.id ? { for: r.id } : {}) });
  }
  if (!sources.length) return null;
  let best = sources[0];
  for (const s of sources) if (s.speed < best.speed) best = s;
  return { speed: best.speed, sources, limiting: best.actorId };
}
