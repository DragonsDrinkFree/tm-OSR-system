// Weather effects (plan 013, roadmap G7): today's weather tags (core's weather, F87) put effects on
// everyone on the active map, when it has OSR's Weather effects layer. Home Brew ▸ Weather keeps an
// effect for each tag (made in core's effect editor on data, F98 / ADR 0194); it goes on each actor
// as an effect of their own ("Weather: Wet") and comes off when it no longer applies.
//
// The rules (`syncWeather`) read the map and the weather; this file holds the settings and the pure
// parts: what each actor should have, and what to change.

export const WEATHER_LAYER = 'osr.weather';
export const WEATHER_EFFECT_PREFIX = 'osr-weather-';
export const WEATHER_TAGS_MAX = 30;

export const WEATHER_DEFAULTS = {
  enabled: true,
  effects: [
    { tag: 'wet', effect: null },
    { tag: 'impeded', effect: null },
    { tag: 'poor-visibility', effect: null },
  ],
};

/** A tag as words, for a new effect's name: `poor-visibility` → `Poor visibility`. */
export const tagLabel = (tag) => { const t = String(tag ?? '').replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : 'Weather'; };

/** A kept effect (as core's editor gives it back): a plain object with a list of changes, or null. */
export function weatherEffectOf(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const changes = Array.isArray(raw.changes) ? raw.changes.filter((c) => c && typeof c === 'object') : [];
  return { ...raw, changes };
}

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
    effects.push({ tag, effect: weatherEffectOf(r?.effect) });
  }
  return { enabled: s.enabled === undefined ? WEATHER_DEFAULTS.enabled : !!s.enabled, effects };
}

/** Whether a map (as `maps.get`/`maps.active` give it) has the Weather effects layer. */
export const hasWeatherLayer = (map) => !!map?.data?.layers?.some?.((l) => l?.type === WEATHER_LAYER);

/** The effect id for a tag. */
export const weatherEffectId = (tag) => `${WEATHER_EFFECT_PREFIX}${tagOf(tag)}`;

/**
 * The effect a row puts on an actor: the kept effect under the tag's own id, with today's weather as
 * its description when the GM gave none. Null when it's switched off or changes nothing.
 */
export function weatherEffect(tag, effect, weatherText = '') {
  const e = weatherEffectOf(effect);
  if (!e || e.disabled || !e.changes.length) return null;
  const { disabled: _off, ...rest } = e;
  return {
    ...rest,
    id: weatherEffectId(tag),
    name: e.name || `Weather: ${tagLabel(tag)}`,
    description: e.description || (weatherText ? `Today's weather: ${weatherText}.` : 'Today\'s weather.'),
  };
}

/** A short signature of an effect, to tell whether one already on an actor is the same. */
export const effectSignature = (e) => JSON.stringify(e);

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
