// Weather effects (plan 013, roadmap G7): today's weather tags (core's weather, F87) put effects on
// everyone on the active map, when it has OSR's Weather effects layer. Home Brew ▸ Weather links
// each tag to an ability; its effects go on each actor as one effect of their own ("Weather: Wet"),
// and come off when they no longer apply.
//
// The rules (`syncWeather`) read the map, the weather and the abilities; this file holds the
// settings and the pure parts: what each actor should have, and what to change.
import { itemRefOf } from './activities.js';

export const WEATHER_LAYER = 'osr.weather';
export const WEATHER_EFFECT_PREFIX = 'osr-weather-';
export const WEATHER_TAGS_MAX = 30;

export const WEATHER_DEFAULTS = {
  enabled: true,
  effects: [
    { tag: 'wet', ability: null },
    { tag: 'impeded', ability: null },
    { tag: 'poor-visibility', ability: null },
  ],
};

const tagOf = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 40);

/** Weather's settings, cleaned: one row a tag (the first kept). */
export function weatherOf(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const rows = Array.isArray(s.effects) ? s.effects : WEATHER_DEFAULTS.effects;
  const seen = new Set();
  const effects = [];
  for (const r of rows) {
    const tag = tagOf(r?.tag);
    if (!tag || seen.has(tag) || effects.length >= WEATHER_TAGS_MAX) continue;
    seen.add(tag);
    effects.push({ tag, ability: itemRefOf(r?.ability) });
  }
  return { enabled: s.enabled === undefined ? WEATHER_DEFAULTS.enabled : !!s.enabled, effects };
}

/** Whether a map (as `maps.get`/`maps.active` give it) has the Weather effects layer. */
export const hasWeatherLayer = (map) => !!map?.data?.layers?.some?.((l) => l?.type === WEATHER_LAYER);

/** The effect id for a tag. */
export const weatherEffectId = (tag) => `${WEATHER_EFFECT_PREFIX}${tagOf(tag)}`;

/**
 * The effect a row puts on an actor, from its ability (a document with its own `effects`): all of
 * the ability's effects' changes as one effect. Null when the ability changes nothing.
 */
export function weatherEffect(tag, ability, weatherText = '') {
  const changes = (Array.isArray(ability?.effects) ? ability.effects : [])
    .filter((e) => e && !e.disabled)
    .flatMap((e) => (Array.isArray(e.changes) ? e.changes : []));
  if (!changes.length) return null;
  const icon = ability.effects.find((e) => e?.icon)?.icon;
  return {
    id: weatherEffectId(tag),
    name: `Weather: ${ability.name || tag}`,
    ...(icon ? { icon } : {}),
    description: weatherText ? `Today's weather: ${weatherText}.` : 'Today\'s weather.',
    changes,
  };
}

/** A short signature of an effect, to tell whether one already on an actor is the same. */
export const effectSignature = (e) => JSON.stringify([e.name, e.icon ?? '', e.description ?? '', e.changes]);

/**
 * What to change, from what was put on whom (`applied`: `{ [actorId]: { [effectId]: signature } }`)
 * and what should be now (`actorIds`, each to have every effect in `effects`).
 * `{ add: [[actorId, effect]], remove: [[actorId, effectId]], applied }`: `applied` as it will be.
 */
export function weatherDiff(applied, actorIds, effects) {
  const want = new Map(effects.map((e) => [e.id, { e, sig: effectSignature(e) }]));
  const add = [];
  const remove = [];
  const next = {};
  const ids = new Set(actorIds);
  for (const [actor, had] of Object.entries(applied ?? {})) {
    for (const effectId of Object.keys(had ?? {})) if (!ids.has(actor) || !want.has(effectId)) remove.push([actor, effectId]);
  }
  for (const actor of ids) {
    const had = applied?.[actor] ?? {};
    const mine = {};
    for (const [effectId, { e, sig }] of want) {
      if (had[effectId] !== sig) add.push([actor, e]);
      mine[effectId] = sig;
    }
    if (Object.keys(mine).length) next[actor] = mine;
  }
  return { add, remove, applied: next };
}
