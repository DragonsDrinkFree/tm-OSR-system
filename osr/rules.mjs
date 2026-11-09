/// <reference path="./sdk/tavern-rules.d.ts" />
// OSR rules script. Declarative fields/rolls live in tavern.json; this holds what formulas can't:
// ability modifiers, class progression, load and AC, refresh of uses/slots, and the XP award.

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
/** Value of one unit of each denomination, in gp. */
const GP_PER = { cp: 0.01, sp: 0.1, gp: 1, pp: 5 };
const WEIGHTED = new Set(['osr.item', 'osr.weapon', 'osr.armor', 'osr.container', 'osr.treasure']);
/** Loot/XP share keys, as Dolmenwood writes them. */
export const SHARES = {
  none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5,
  '3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1,
};
/** Which refresh periods an event covers: a rest refreshes rounds, turns and rests, and so on. */
const COVERS = {
  round: ['round'],
  turn: ['round', 'turn'],
  rest: ['round', 'turn', 'rest'],
  day: ['round', 'turn', 'rest', 'day'],
  week: ['round', 'turn', 'rest', 'day', 'week'],
  month: ['round', 'turn', 'rest', 'day', 'week', 'month'],
};

/** BX ability score modifier table (3-18). */
export function abilityMod(score) {
  if (score <= 3) return -3;
  if (score <= 5) return -2;
  if (score <= 8) return -1;
  if (score <= 12) return 0;
  if (score <= 15) return 1;
  if (score <= 17) return 2;
  return 3;
}

/** BX / Dolmenwood prime requisite XP modifier from the lowest prime ability score. */
export function xpModifierFor(lowest) {
  if (lowest <= 5) return -20;
  if (lowest <= 8) return -10;
  if (lowest <= 12) return 0;
  if (lowest <= 15) return 5;
  return 10;
}

/** BX speed by load (coin weight): the exploration-turn speed in feet, scaled to the base speed. */
export function speedForLoad(base, load) {
  const step = load <= 400 ? 120 : load <= 800 ? 90 : load <= 1200 ? 60 : load <= 1600 ? 30 : 0;
  return Math.round((step * base) / 120);
}

/** The level an XP total reaches, given a class's thresholds (level 1 first). */
export function levelForXp(xp, thresholds) {
  let level = 1;
  for (let i = 0; i < thresholds.length; i++) if (xp >= thresholds[i]) level = i + 1;
  return level;
}

/** Held documents not inside a container that ignores encumbrance. */
function carried(held) {
  const byId = new Map(held.map((h) => [h.id, h]));
  const ignored = (h) => {
    for (let p = byId.get(h.parentId); p; p = byId.get(p.parentId)) {
      if (p.type === 'osr.container' && p.data.ignoreEncumbrance) return true;
    }
    return false;
  };
  return held.filter((h) => !ignored(h));
}

tavern.documents.prepare('osr.character', (doc) => {
  const a = doc.data.abilities ?? {};
  const out = {};
  for (const k of ABILITIES) out[`${k}Mod`] = abilityMod(a[k] ?? 10);

  // Class progression: level from XP, attack bonus, prime requisite modifier, spell slots.
  const klass = doc.held.find((h) => h.type === 'osr.class');
  const xp = doc.data.xp ?? 0;
  let level = doc.data.level ?? 1;
  let attack = doc.data.attack ?? 0;
  let xpMod = 0;
  const slots = [0, 0, 0, 0, 0, 0];
  if (klass) {
    const kd = klass.data;
    const thresholds = kd.xpThresholds?.length ? kd.xpThresholds : [0];
    level = levelForXp(xp, thresholds);
    attack = (doc.data.attack ?? 0) + (kd.attackProgression?.[Math.min(level, kd.attackProgression.length) - 1] ?? 0);
    const primes = kd.primeAbilities ?? [];
    if (primes.length) xpMod = xpModifierFor(Math.min(...primes.map((p) => a[p] ?? 10)));
    const row = kd.spellSlots?.[Math.min(level, kd.spellSlots.length) - 1];
    if (row) for (let i = 0; i < 6; i++) slots[i] = row[`r${i + 1}`] ?? 0;
    out.xpToNext = level < thresholds.length ? Math.max(0, thresholds[level] - xp) : 0;
  } else {
    out.xpToNext = 0;
  }
  // Saves: from the class's progression at this level, else the character's own list.
  const fromClass = klass?.data?.saves?.length
    ? klass.data.saves.map((sv) => ({ label: sv.label, target: sv.progression?.[Math.min(level, sv.progression.length) - 1] ?? 0 })).filter((sv) => sv.target > 0)
    : null;
  out.savesFinal = fromClass && fromClass.length ? fromClass : (doc.data.saves ?? []).map((sv) => ({ label: sv.label, target: sv.target }));
  xpMod += doc.data.xpAdjust ?? 0;
  out.classLevel = level;
  out.attackFinal = attack;
  out.xpModifier = xpMod;
  slots.forEach((n, i) => (out[`slots${i + 1}`] = n));

  // Armour: the best worn body armour sets AC; a worn shield adds its bonus.
  const worn = doc.held.filter((h) => h.type === 'osr.armor' && h.data.equipped);
  const body = worn.filter((h) => h.data.armorType !== 'shield').map((h) => h.data.ac);
  const shield = worn
    .filter((h) => h.data.armorType === 'shield')
    .reduce((n, h) => n + (h.data.ac ?? 0), 0);
  out.acFinal = (body.length ? Math.max(...body) : (doc.data.ac ?? 10)) + shield;

  // Load in coin weight (coins weigh what their treasure document says).
  let load = 0;
  for (const h of carried(doc.held)) {
    if (WEIGHTED.has(h.type)) load += (h.data.weight ?? 0) * (h.data.quantity ?? 1);
  }
  out.load = load;

  // Treasure XP: treasure marked as giving XP and not yet banked, valued in gp.
  let treasureXp = 0;
  for (const h of doc.held) {
    if (h.type === 'osr.treasure' && h.data.givesXp !== false && !h.data.banked) {
      treasureXp += (h.data.value ?? 0) * (GP_PER[h.data.denomination] ?? 1) * (h.data.quantity ?? 1);
    }
  }
  out.treasureXp = Math.floor(treasureXp);

  const base = doc.data.movement?.base ?? 120;
  out.speedBase = tavern.settings.get('encumbrance') === 'coins' ? speedForLoad(base, load) : base;
  return out;
});

tavern.documents.prepare('osr.vehicle', (doc) => {
  let cargo = 0;
  for (const h of doc.held) if (WEIGHTED.has(h.type)) cargo += (h.data.weight ?? 0) * (h.data.quantity ?? 1);
  return { cargoLoad: cargo };
});

// ---- Rolls ----
tavern.rolls.register('damage', (doc, ctx) => {
  // A weapon rolls its damage text. A creature rolls the damage of the attack row it was asked for.
  if (doc.type === 'osr.creature') {
    const row = doc.data.attacks?.[ctx.row ?? 0];
    return { formula: row?.attackDamage || '1d6', label: `${row?.attackName || 'Attack'} damage` };
  }
  return { formula: doc.data.damage || '1d6', label: `${doc.name} damage` };
});
tavern.rolls.register('use', (doc) => ({ formula: doc.data.formula || '1d20', label: doc.name }));
tavern.rolls.register('hitdice', (doc) => ({ formula: doc.data.hpDice || '1d8', label: `${doc.name} hit points` }));

// ---- Refresh: rests and the passing of days, weeks and months ----
function membersOf(doc) {
  if (!doc) return [];
  if (doc.type === 'core.party') return doc.data.members ?? [];
  return [doc.id];
}

/** Everything an actor holds, found by walking parents (items can sit inside containers). */
function heldBy(actorId, type) {
  const all = tavern.documents.list({ type });
  const parents = new Map(tavern.documents.list({}).map((d) => [d.id, d.parentId]));
  const root = (id) => {
    for (let p = parents.get(id); p; p = parents.get(p)) if (p === actorId) return true;
    return false;
  };
  return all.filter((d) => root(d.id));
}

function refreshActor(actorId, period) {
  const covered = new Set(COVERS[period] ?? []);
  const actor = tavern.documents.get(actorId);
  if (!actor || actor.type !== 'osr.character') return 0;
  let changed = 0;
  if (covered.has('rest')) {
    tavern.documents.update(actorId, { data: { slotsUsed: { r1: 0, r2: 0, r3: 0, r4: 0, r5: 0, r6: 0 } } });
    for (const s of heldBy(actorId, 'osr.spell')) {
      tavern.documents.update(s.id, [{ op: 'set', path: 'cast', value: false }]);
      changed++;
    }
  }
  for (const type of ['osr.ability', 'osr.rune']) {
    for (const h of heldBy(actorId, type)) {
      const doc = tavern.documents.get(h.id);
      if (doc && doc.data.period && covered.has(doc.data.period) && (doc.data.usesMax ?? 0) > 0) {
        tavern.documents.update(h.id, [{ op: 'set', path: 'usesValue', value: doc.data.usesMax }]);
        changed++;
      }
    }
  }
  return changed;
}

// Rest, or a day/week/month passes. On a party it refreshes every member.
tavern.actions.register('refresh', (ctx) => {
  const period = String(ctx.args.period ?? 'rest');
  if (!COVERS[period]) return { error: `Unknown period: ${period}` };
  let changed = 0;
  // From a party sheet: that party. From the Widgets menu (no document): the active party.
  const target = ctx.doc ?? tavern.parties.active();
  for (const id of membersOf(target)) changed += refreshActor(id, period);
  tavern.chat.card({
    title: period === 'rest' ? 'Rest' : `A ${period} passes`,
    subtitle: `Uses and slots refreshed (${changed} items).`,
  });
  return { changed };
});

// ---- XP award ----
function shareOf(value, fallback = 1) {
  return typeof value === 'string' && value in SHARES ? SHARES[value] : fallback;
}

/**
 * Work out each member's cut, Dolmenwood's way: perHead = floor(total / headcount),
 * then floor(perHead * xpShare), then floor(that * (100 + modifier) / 100).
 */
export function splitXp(total, members) {
  const perHead = Math.floor(total / Math.max(1, members.length));
  return members.map((m) => {
    const base = Math.floor(perHead * m.xpShare);
    return { id: m.id, name: m.name, xp: Math.floor((base * (100 + m.modifier)) / 100) };
  });
}

/** A retainer by the party's own say-so (its Retainers tab), else by the character's flag. */
function retainer(a, splits) {
  return splits[a.id]?.retainer ?? !!a.data.retainer;
}

function partyMembers(party) {
  const splits = party.flags?.osr?.retainers ?? {};
  return (party.data.members ?? [])
    .map((id) => tavern.documents.get(id))
    .filter((a) => a && a.type === 'osr.character')
    .map((a) => ({
      id: a.id,
      name: a.name,
      retainer: retainer(a, splits),
      xpShare: retainer(a, splits) ? shareOf(splits[a.id]?.xpShare, 1) : 1,
      lootShare: retainer(a, splits) ? shareOf(splits[a.id]?.lootShare, 1) : 1,
      modifier: a.derived?.xpModifier ?? 0,
      treasureXp: a.derived?.treasureXp ?? 0,
    }));
}

tavern.actions.register('preview-xp', (ctx) => {
  if (!ctx.doc || ctx.doc.type !== 'core.party') return { error: 'Open this from a party.' };
  const members = partyMembers(ctx.doc);
  const treasure = members.reduce((n, m) => n + m.treasureXp, 0);
  const monster = Number(ctx.args.monsterXp ?? 0);
  const total = treasure + monster;
  return { treasure, monster, total, split: splitXp(total, members), members };
});

tavern.actions.register('award-xp', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM awards XP.' };
  if (!ctx.doc || ctx.doc.type !== 'core.party') return { error: 'Open this from a party.' };
  const members = partyMembers(ctx.doc);
  if (!members.length) return { error: 'The party has no characters.' };
  const treasure = members.reduce((n, m) => n + m.treasureXp, 0);
  const monster = Number(ctx.args.monsterXp ?? 0);
  const total = treasure + monster;
  const split = splitXp(total, members);
  for (const s of split) {
    tavern.documents.update(s.id, [{ op: 'inc', path: 'xp', by: s.xp }]);
  }
  // The treasure is spent as XP: bank it so it isn't counted again.
  let banked = 0;
  for (const m of members) {
    for (const t of heldBy(m.id, 'osr.treasure')) {
      const doc = tavern.documents.get(t.id);
      if (doc && doc.data.givesXp !== false && !doc.data.banked) {
        tavern.documents.update(t.id, [{ op: 'set', path: 'banked', value: true }]);
        banked++;
      }
    }
  }
  const entry = {
    at: Date.now(),
    session: tavern.sessions?.active?.()?.id ?? null,
    treasure, monster, total, split, banked,
  };
  const key = `ledger.${ctx.doc.id}`;
  const ledger = tavern.store.get(key) ?? [];
  tavern.store.set(key, [...ledger, entry].slice(-100));
  tavern.chat.card({
    title: 'Experience awarded',
    subtitle: `${total} XP: ${treasure} from treasure, ${monster} from creatures.`,
    rows: split.map((s) => ({ label: s.name, value: `${s.xp} XP` })),
  });
  return entry;
});
