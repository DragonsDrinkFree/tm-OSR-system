// The OSR character sheet (ported from the Foundry original's module/sheets/character-sheet.mjs + templates/actor/parts/*), as a
// Tavern Moot page. Markup mirrors the Handlebars templates class for class, so the ported stylesheet
// applies; rolls go through the rules script's actions so they're trusted and post cards.
import {
  ABILITIES, ABILITY_ABBR, ABILITY_APPLICATIONS, SAVES, REFRESH_PERIODS, ITEM_STATES, ITEM_STATE_ICONS, ITEM_MATERIALS,
  ARMOR_TYPES, WEAPON_QUALITIES, WEAPON_MODES, AMMO_RECOVERABILITY, SPELL_LEVELS, PHYSICAL_TYPES, normalizeSlug,
} from '../shared/config.js';
import {
  homebrewOf, saveLabel, castingsOf, castingEntry, isPreparing, spellAvailability, heldSpellSlugs, heldBookIds, canAccess, poolCost,
  learnChance, visibleTagLabels, compactPrepared, emptySlotCount, spellSlug, STATE_LABELS, spellUseState, usesLabel,
} from '../shared/magic.js';
import { childrenIndex, contentsWeight, effectiveWeight, wouldCycle, canHold, roundWeight, coinWeightOf, unitWeight } from '../shared/containers.js';
import { speedsLine } from '../shared/movement.js';
import { itemSlots, encumbranceLine } from '../shared/encumbrance.js';
import { coinLabel } from '../shared/currency.js';
import { checkRulesHint } from '../shared/checks.js';
import { formulaVars, cardSource } from '../shared/embeds.js';
import { activeSection, inactiveSection, switchOwnEffect } from './effects.js';
import { LV, watchLevelUps, choicesWaiting, levelUpPanel } from './levelup.js';
import {
  esc, icon, signed, chk, dis, options, picture, loadPictures, wirePopovers, openSyncs, restoreSyncs, toast, guard, setPath,
  runAction, inputValue, modal, wireFilter,
} from './lib.js';

const S = { doc: null, hb: homebrewOf(null), tab: 'core', collapsedCats: new Set(), collapsedContainers: new Set(), editingNotes: false, toggles: [] };
const $root = () => document.getElementById('sheet');
const D = () => S.doc.derived ?? {};
const editable = () => !!S.doc.editable;
const isGM = () => S.doc.viewer?.role === 'gm';
const unknownItem = 'Unknown Item';
const unknownSpell = 'Unknown Spell';

/** Every document the character holds: its children plus what sits inside containers (`held`: the manifest's `sheetHolds: "all"`, TM F106). */
function allItems() {
  const direct = (S.doc.children ?? []).map((c) => ({ id: c.id, type: c.type, name: c.name, parentId: S.doc.id, data: c.data ?? {} }));
  const inside = (S.doc.held ?? []).map((h) => ({ id: h.id, type: h.type, name: h.name, parentId: h.parentId, data: h.data ?? {} }));
  return [...direct, ...inside];
}
const itemById = (id) => allItems().find((i) => i.id === id);
const revealed = (i) => isGM() || i.data.identified !== false;
const shownName = (i) => (revealed(i) ? i.name : i.data.unidentifiedName || (i.type === 'osr.spell' ? unknownSpell : unknownItem));
const periodLabel = (period, custom) => (!period ? '' : period === 'custom' ? custom || 'Custom' : REFRESH_PERIODS[period] ?? period);
const pct = (cur, req) => (req > 0 ? Math.max(0, Math.min(100, Math.round((cur / req) * 100))) : 0);

/**
 * A weapon attack as the character's combat action (TM ADR 0122): when it's acting in a running
 * combat and the toolbar offers this weapon now (Shoot in Missile, Attack in Melee) in the mode
 * chosen, use that action with the sheet's inputs, so it counts as the round's action. True if it
 * did (or was refused there, said so); false to roll it as an ordinary attack.
 */
const PHASE_ACTION = { shoot: ['missile', 'thrown'], attack: ['melee'] };
async function combatAttack(it, inputs) {
  try {
    // Ended combats stay in the campaign: read 100 a call, not one a combat, to find the running one.
    const refs = (await tavern.documents.list({ type: 'core.combat' })) ?? [];
    const combats = [];
    for (let i = 0; i < refs.length; i += 100) combats.push(...((await tavern.documents.getMany(refs.slice(i, i + 100).map((r) => r.id))) ?? []));
    for (const ref of combats) {
      const data = ref?.data;
      if (data?.state !== 'running') continue;
      const c = (data.combatants ?? []).find((x) => x.actorId === S.doc.id);
      if (!c) continue;
      const offers = (await tavern.combat.actions(ref.id, [c.id]))?.[c.id] ?? [];
      const offer = offers.find((a) => a.itemId === it.id && PHASE_ACTION[a.id]);
      // A chosen mode must fit the phase (M); a quick Attack takes the phase's own.
      const mode = inputs.mode ?? null;
      if (!offer || (mode && !PHASE_ACTION[offer.id].includes(mode))) return false;
      if (offer.disabled) { toast(`${it.name}: ${offer.disabled}`); return true; }
      const clean = Object.fromEntries(Object.entries(inputs).filter(([, v]) => v !== '' && v != null));
      await guard(tavern.combat.act(ref.id, { op: 'use', combatantId: c.id, actionId: offer.id, itemId: it.id, inputs: clean }));
      return true;
    }
  } catch { /* no combat API here: an ordinary attack */ }
  return false;
}

// ---------------------------------------------------------------- context (_prepareContext)
function context() {
  const d = S.doc.data;
  const der = D();
  const items = allItems();
  const ctx = { items };

  ctx.abilities = Object.keys(ABILITIES).map((key) => {
    const a = der.abilities?.[key] ?? { base: d.abilities?.[key]?.value ?? 10, bonus: 0, effective: d.abilities?.[key]?.value ?? 10, mod: 0, sources: [] };
    return { key, label: ABILITIES[key], abbr: ABILITY_ABBR[key], ...a, modified: a.bonus !== 0, applications: ABILITY_APPLICATIONS[key] };
  });
  ctx.saves = Object.keys(SAVES).map((key) => ({ key, label: saveLabel(S.hb, key), name: S.hb.saves?.names?.[key] ?? saveLabel(S.hb, key), value: der.saves?.[key] ?? null }));
  ctx.magicResist = der.magicResist ?? { value: 0, sources: [] };

  const classes = items.filter((i) => i.type === 'osr.class' && i.parentId === S.doc.id).map((i) => {
    const c = i.data;
    const levels = c.levels ?? [];
    const level = Number(c.level) || 0;
    const xp = Number(c.xp) || 0;
    const next = levels[level];
    const xpToNext = next ? Math.max(next.xp - xp, 0) : null;
    const required = next ? next.xp : xp;
    return { id: i.id, name: i.name, img: c.img, active: c.active !== false, xp, level, xpToNext, required, pct: pct(xp, required), canLevelUp: !!next && xp >= next.xp };
  });
  ctx.activeClasses = classes.filter((c) => c.active);
  ctx.inactiveClasses = classes.filter((c) => !c.active);
  ctx.activeClassNames = ctx.activeClasses.map((c) => `${c.name} (${c.level})`).join(', ');
  const cur = classes.reduce((n, c) => n + c.xp, 0);
  const req = classes.reduce((n, c) => n + c.required, 0);
  ctx.xpSummary = { current: cur, required: req, pct: pct(cur, req) };
  ctx.ancestry = items.find((i) => i.type === 'osr.ancestry' && i.parentId === S.doc.id) ?? null;
  // A race-as-class class (B/X Elf), while active, is the ancestry; one they have is set aside.
  ctx.raceClass = items.find((i) => i.type === 'osr.class' && i.parentId === S.doc.id && i.data.active !== false && i.data.raceAsClass) ?? null;

  ctx.resources = items.filter((i) => i.type === 'osr.resource').map((i) => {
    const slug = normalizeSlug(i.data.identifier || i.name);
    return { id: i.id, name: i.name, img: i.data.img, slug, value: Number(i.data.value) || 0, max: (Number(i.data.max) || 0) + (der.resourceBonuses?.[slug]?.value ?? 0), period: i.data.period, periodLabel: periodLabel(i.data.period, i.data.customLabel) };
  });
  const resBySlug = new Map(ctx.resources.map((r) => [r.slug, r]));
  // An ability inside a class or ancestry is a template for a level not reached yet (or the
  // source of a copy beside it): not one of theirs.
  const granterIds = new Set(items.filter((i) => i.type === 'osr.class' || i.type === 'osr.ancestry').map((i) => i.id));
  ctx.abilityRows = items.filter((i) => i.type === 'osr.ability' && !granterIds.has(i.parentId)).map((i) => {
    const a = i.data;
    const costs = (a.costs ?? []).filter((c) => c.slug).map((c) => {
      const res = resBySlug.get(normalizeSlug(c.slug));
      return { slug: c.slug, amount: c.amount, label: res ? res.name : c.slug, affordable: res ? res.value >= c.amount : false, missing: !res, remaining: res ? res.value : null };
    });
    return {
      id: i.id, kind: 'ability', name: i.name, img: a.img, category: a.category || 'Uncategorized', activation: a.activation ?? 'passive', active: !!a.active,
      favorite: !!a.favorite, resolution: a.resolution ?? 'none', formula: a.formula || null,
      targetLabel: a.resolution === 'target' ? `${a.comparison === 'lte' ? '≤' : '≥'} ${a.target ?? 0}` : null,
      modifierAbbr: a.modifier ? ABILITY_ABBR[a.modifier] : null, modifierValue: a.modifier ? der.abilities?.[a.modifier]?.mod ?? 0 : null,
      usesLimited: der.abilityUses?.[i.id] !== undefined, uses: { ...(a.uses ?? {}), max: der.abilityUses?.[i.id] ?? 0, value: Number(a.uses?.value) || 0 }, periodLabel: periodLabel(a.uses?.period, a.uses?.customLabel), costs,
    };
  });

  ctx.abilityRows.sort(byAbilityOrder());

  const order = Object.keys(REFRESH_PERIODS);
  const periods = new Set([...ctx.resources.map((r) => r.period), ...ctx.abilityRows.filter((a) => a.usesLimited).map((a) => a.uses.period),
    ...Object.values(der.casting ?? {}).filter((c) => c.method.resource !== 'unlimited').flatMap(castingPeriods)].filter(Boolean));
  ctx.activePeriods = [...periods].map((p) => ({ key: p, label: REFRESH_PERIODS[p] ?? p, i: order.indexOf(p) }))
    .sort((a, b) => (a.i === -1 ? 99 : a.i) - (b.i === -1 ? 99 : b.i) || a.label.localeCompare(b.label));

  ctx.magicSections = prepareMagic(items);
  buildInventory(ctx, items);

  const group = (list, panel) => {
    const g = new Map();
    for (const e of list) { if (!g.has(e.category)) g.set(e.category, []); g.get(e.category).push(e); }
    return [...g].map(([category, entries]) => ({ category, entries, panel, open: !S.collapsedCats.has(`${panel}:${category}`) }));
  };
  ctx.abilityGroups = group(ctx.abilityRows, 'abilities');
  const weaponFavs = ctx.inventory.filter((r) => r.type === 'osr.weapon' && r.favorite).map((r) => ({ ...r, kind: 'weapon', category: 'Weapons' }));
  ctx.favoriteGroups = group([...ctx.abilityRows.filter((a) => a.favorite), ...weaponFavs], 'favorites');
  return ctx;
}

const slotMode = () => S.hb?.encumbranceRules === 'slots';

function buildInventory(ctx, items) {
  const kids = childrenIndex(items);
  const ammoItems = items.filter((i) => i.type === 'osr.ammunition');
  ctx.inventory = items.filter((i) => PHYSICAL_TYPES.has(i.type)).map((i) => {
    const s = i.data;
    const rev = revealed(i);
    const row = {
      id: i.id, type: i.type, img: s.img, name: shownName(i), identified: s.identified !== false, magic: rev && s.magic,
      quantity: s.quantity ?? 0, weight: unitWeight(i, coinWeightOf(S.hb)), state: s.state ?? 'carried', stateIcon: ITEM_STATE_ICONS[s.state ?? 'carried'], stateLabel: ITEM_STATES[s.state ?? 'carried'],
      materialLabel: rev && s.material ? ITEM_MATERIALS[s.material] : null, cost: rev ? s.costValue : null, denomination: rev ? s.costDenomination : null,
      container: i.parentId === S.doc.id ? '' : i.parentId, slots: itemSlots(i),
    };
    if (i.type === 'osr.armor') { row.armorTypeLabel = ARMOR_TYPES[s.armorType] ?? 'Armor'; row.ac = s.ac; }
    if (i.type === 'osr.treasure') {
      row.treasure = { value: s.value ?? 0, denomination: s.denomination || 'gp', givesXp: s.givesXp !== false, xpAwarded: !!s.xpAwarded };
    }
    if (i.type === 'osr.coins') row.coins = { denomination: s.denomination || 'gp', givesXp: s.givesXp !== false, xpAwarded: !!s.xpAwarded };
    if (i.type === 'osr.weapon') {
      row.canRoll = rev && s.state === 'readied' && (s.quantity ?? 0) > 0;
      row.favorite = !!s.favorite;
      if (rev) {
        const q = s.qualities ?? {};
        const active = WEAPON_MODES.filter((k) => q[k]);
        const activeMode = active.includes(s.selectedMode) ? s.selectedMode : active[0];
        row.qualityEntries = Object.entries(WEAPON_QUALITIES).filter(([k]) => q[k]).map(([key, label]) => ({
          key, label, isMode: WEAPON_MODES.includes(key) && active.length > 1, active: key === activeMode, count: key === 'thrown' ? s.quantity : null,
        }));
        row.activeMode = activeMode;
        row.attackBonus = s.attackBonus ?? 0;
        row.damageBonus = s.damageBonus ?? 0;
        row.melee = q.melee ? s.melee ?? {} : null;
        row.thrown = q.thrown ? s.thrown ?? {} : null;
        row.missile = q.missile ? s.missile ?? {} : null;
        if (q.missile) {
          const slug = normalizeSlug(s.missile?.weaponId || i.name);
          row.compatibleAmmo = ammoItems.map((a) => ({ a, m: (a.data.weaponDamages ?? []).find((r) => normalizeSlug(r.weaponId) === slug) }))
            .filter((e) => e.m).map(({ a, m }) => ({ id: a.id, name: shownName(a), quantity: a.data.quantity ?? 0, damage: m.damage }));
          row.selectedAmmoId = row.compatibleAmmo.some((a) => a.id === s.selectedAmmo) ? s.selectedAmmo : '';
        }
      }
    }
    if (i.type === 'osr.ammunition' && rev) {
      row.recoverabilityLabel = AMMO_RECOVERABILITY[s.recoverability ?? 'half'];
      row.attackBonus = s.attackBonus ?? 0;
      row.damageBonus = s.damageBonus ?? 0;
      row.compatible = (s.weaponDamages ?? []).filter((r) => r.weaponId).map((r) => ({ weaponId: r.weaponId, damage: r.damage }));
    }
    if (i.type === 'osr.container') {
      const contents = contentsWeight(i, kids, coinWeightOf(S.hb));
      row.isContainer = true;
      row.capacity = s.capacity ?? 0;
      row.weightReduction = s.weightReduction ?? 0;
      row.contentsWeight = roundWeight(contents);
      row.effectiveWeight = roundWeight(effectiveWeight(i, kids, coinWeightOf(S.hb)));
      row.childCount = (kids.get(i.id) ?? []).length;
      row.overCapacity = row.capacity > 0 && contents > row.capacity;
      // Gear slots of everything inside, at any depth (containers themselves take none).
      const inside = (id) => (kids.get(id) ?? []).filter((k) => PHYSICAL_TYPES.has(k.type)).reduce((n, k) => n + itemSlots(k) + inside(k.id), 0);
      row.contentsSlots = inside(i.id);
      row.slotCapacity = s.slotCapacity ?? 0;
      if (slotMode()) row.overCapacity = row.slotCapacity > 0 && row.contentsSlots > row.slotCapacity;
      row.open = !S.collapsedContainers.has(i.id);
    }
    return row;
  });
  const byId = new Map(ctx.inventory.map((r) => [r.id, r]));
  const childrenOf = new Map();
  const top = [];
  for (const spell of items.filter((i) => i.type === 'osr.spell' && byId.has(i.parentId))) {
    if (!childrenOf.has(spell.parentId)) childrenOf.set(spell.parentId, []);
    childrenOf.get(spell.parentId).push({ id: spell.id, type: 'osr.spell', isSpell: true, img: spell.data.img, container: spell.parentId, name: shownName(spell), learning: learningEntries(spell, items) });
  }
  for (const row of ctx.inventory) {
    if (row.container && byId.has(row.container)) { if (!childrenOf.has(row.container)) childrenOf.set(row.container, []); childrenOf.get(row.container).push(row); }
    else top.push(row);
  }
  const flatten = (row, depth, seen = new Set()) => {
    seen.add(row.id);
    const out = [{ ...row, depth, dropContainer: row.isContainer ? row.id : row.container }];
    if (row.isContainer && row.open) for (const c of childrenOf.get(row.id) ?? []) if (!seen.has(c.id)) out.push(...flatten(c, depth + 1, seen));
    return out;
  };
  ctx.readiedItems = top.filter((r) => r.state === 'readied').flatMap((r) => flatten(r, 0));
  ctx.stowedItems = top.filter((r) => r.state !== 'readied' && r.state !== 'dropped').flatMap((r) => flatten(r, 0));
  ctx.droppedItems = top.filter((r) => r.state === 'dropped').flatMap((r) => flatten(r, 0));
  ctx.carriedWeight = D().carriedWeight ?? 0;
  ctx.encumbrance = D().encumbrance ?? null;
  ctx.treasure = D().treasure ?? { worth: 0, unawardedXp: 0, coins: {} };
}

// ---------------------------------------------------------------- magic (#prepareMagic)
const castingOf = (summary) => castingsOf(itemById(summary.holderId))[summary.id] ?? castingEntry({});
function learningEntries(spell, items) {
  const held = heldBookIds(items).has(spell.parentId);
  const slug = spellSlug(spell);
  return Object.entries(D().casting ?? {}).filter(([, s]) => s.method.acquisition === 'book').map(([id, s]) => [id, s, castingOf(s)])
    .filter(([, s, e]) => canAccess(e, spell) && (Number(spell.data.level) || 1) <= s.maxSpellLevel)
    .map(([castingId, s, e]) => {
      const learned = e.learned.includes(slug);
      const blocked = e.failedLearn.some((f) => f.slug === slug && f.level === s.baseLevel);
      return { castingId, name: s.name, chance: learnChance(D().abilities, e, S.hb), learned, retryBlocked: !learned && blocked, canLearn: !learned && revealed(spell) && held && !blocked };
    });
}

/**
 * The refresh periods a casting system uses: its method's, or (Refresh Per spell) the class's Refresh table's for the spell
 * levels it has at this casting level. Level gained and Never aren't periods to press.
 */
function castingPeriods(c) {
  if (c.method.period !== 'perSpell') return [c.method.period];
  const has = (i) => (c.method.resource === 'perSpell' ? !!c.usesMax?.[i] : c.method.resource === 'slots' ? (c.slotsMax?.[i] ?? 0) > 0 : true);
  return (c.levelPeriods ?? []).filter((p, i) => p in REFRESH_PERIODS && has(i));
}

const CAST_UNITS = { segment: 'segment', round: 'round', turn: 'turn', extended: 'extended' };
/** What a spell's detail card shows beyond its row: its description and casting time (an unidentified one's own description only). */
function spellDetail(spell, tags) {
  if (!revealed(spell)) return { description: spell.data.unidentifiedDescription ?? '', castTime: '', ...(tags === undefined ? {} : { tags: '' }) };
  const n = Number(spell.data.castingTimeValue) || 0;
  const unit = CAST_UNITS[spell.data.castingTimeUnit] ?? spell.data.castingTimeUnit ?? '';
  return {
    description: spell.data.description ?? '', castTime: n > 0 ? `${n} ${unit}${n === 1 || unit === 'extended' ? '' : 's'}` : '',
    ...(tags === undefined ? {} : { tags }),
  };
}

function prepareMagic(items) {
  const held = heldSpellSlugs(items);
  const spells = items.filter((i) => i.type === 'osr.spell');
  const tagInfo = new Map(S.hb.tags.map((t) => [t.key, t]));
  const sourceLabels = new Map(S.hb.sources.map((s) => [s.key, s.label]));
  return Object.entries(D().casting ?? {}).map(([castingId, summary]) => {
    const e = castingOf(summary);
    const method = summary.method;
    const isPool = method.resource === 'pool';
    const isUnlimited = method.resource === 'unlimited';
    const usesSlots = method.resource === 'slots';
    const isPerSpell = method.resource === 'perSpell';
    const isGranted = method.acquisition === 'granted';
    const isPrepare = isPreparing(method);
    const isKnown = method.acquisition === 'known';
    const isBook = method.acquisition === 'book';
    const preparedAt = (lvl) => e.prepared.filter((p) => p.slotLevel === lvl);
    const knownAt = (lvl) => spells.filter((s) => (Number(s.data.level) || 1) === lvl && e.knownSpells.includes(spellSlug(s))).length;
    const rows = spells.filter((s) => canAccess(e, s) && (Number(s.data.level) || 1) <= summary.maxSpellLevel).map((spell) => {
      const lvl = Number(spell.data.level) || 1;
      const rev = revealed(spell);
      const status = spellAvailability(summary, e, spell, held);
      const slug = spellSlug(spell);
      const cost = isPool ? poolCost(method, lvl) : null;
      const learned = isBook && e.learned.includes(slug);
      const blocked = e.failedLearn.some((f) => f.slug === slug && f.level === summary.baseLevel);
      let canCast = status.available && rev && !isPrepare;
      const uses = isPerSpell ? spellUseState(summary, e, spell) : null;
      if (canCast && isPool) canCast = cost <= summary.poolMax - e.pool.used;
      else if (canCast && isPerSpell) canCast = uses.left > 0;
      else if (canCast && usesSlots) canCast = (Number(e.slotsUsed[lvl - 1]) || 0) < summary.slotsMax[lvl - 1];
      return {
        id: spell.id, level: lvl, name: shownName(spell), img: spell.data.img, identified: spell.data.identified !== false, ...spellDetail(spell),
        tags: rev ? visibleTagLabels(e, spell, tagInfo).join(', ') : '', state: status.state, stateLabel: STATE_LABELS[status.state], available: status.available,
        known: isKnown && e.knownSpells.includes(slug), copies: isGranted ? e.knownSpells.filter((k) => k === slug).length : 0,
        uses: uses && uses.allowance ? { left: uses.left, max: uses.max, label: usesLabel(uses.max, uses.period) } : null, preparedCount: preparedAt(lvl).filter((p) => p.slug === slug).length, cost, canCast,
        canPrepare: isPrepare && status.available && rev && preparedAt(lvl).length < summary.slotsMax[lvl - 1], learned, retryBlocked: isBook && !learned && blocked,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const isBookList = isBook && !isPrepare;
    const availableRows = isPrepare && isBook ? rows.filter((r) => r.available) : rows;
    const groups = SPELL_LEVELS.filter((l) => l <= summary.maxSpellLevel).map((lvl) => {
      const max = summary.slotsMax[lvl - 1] ?? 0;
      const used = Math.min(Number(e.slotsUsed[lvl - 1]) || 0, max);
      const levelRows = availableRows.filter((r) => r.level === lvl);
      return {
        level: lvl, max, used, left: Math.max(0, max - used), usesLabel: isPerSpell && summary.usesMax?.[lvl - 1] ? `${usesLabel(summary.usesMax[lvl - 1].count, summary.usesMax[lvl - 1].period)} each` : '', knownCount: isKnown ? knownAt(lvl) : null, knownMax: isKnown ? summary.knownMax[lvl - 1] : null,
        pips: Array.from({ length: usesSlots ? max : 0 }, (_, i) => ({ spent: i < used })), rows: levelRows,
        learnedRows: isBookList ? levelRows.filter((r) => r.learned) : [], unlearnedRows: isBookList ? levelRows.filter((r) => !r.learned) : [],
      };
    }).filter((g) => !isPrepare || g.rows.length);
    const spellById = new Map(spells.map((s) => [s.id, s]));
    const prepared = !isPrepare ? [] : SPELL_LEVELS.map((lvl) => {
      const max = summary.slotsMax[lvl - 1] ?? 0;
      const entries = preparedAt(lvl);
      if (!max && !entries.length) return null;
      const compact = compactPrepared(entries).map((row) => {
        const spell = spellById.get(row.spellId) ?? spells.find((s) => spellSlug(s) === row.slug);
        return {
          id: spell?.id ?? '', name: !spell ? row.slug : shownName(spell), img: spell?.data.img, total: row.total, remaining: row.remaining, level: lvl,
          ...(spell ? spellDetail(spell, visibleTagLabels(e, spell, tagInfo).join(', ')) : {}),
          spent: row.remaining === 0, missing: !spell, canCast: !!spell && revealed(spell) && row.remaining > 0, canUnprepare: !!spell && row.remaining > 0,
        };
      }).sort((a, b) => a.name.localeCompare(b.name));
      return {
        level: lvl, max, left: entries.filter((p) => !p.used).length,
        pips: Array.from({ length: Math.max(max, entries.length) }, (_, i) => ({ empty: !entries[i], spent: !!entries[i]?.used })),
        entries: compact, emptySlots: Math.max(0, max - entries.length),
      };
    }).filter(Boolean);
    const poolLeft = Math.max(0, summary.poolMax - e.pool.used);
    const holder = itemById(summary.holderId);
    const isAbility = summary.holderType === 'osr.ability';
    return {
      holderId: summary.holderId, castingId, name: summary.name, holderName: summary.holderName, methodName: method.label,
      holderType: summary.holderType, holderLabel: isAbility ? 'Ability' : 'Class',
      // An ability given by a class or ancestry says which (Fairy Glamours · Elf).
      grantedBy: isAbility ? itemById(holder?.data.grantedBy)?.name ?? '' : '',
      sourceName: sourceLabels.get(e.source) ?? e.source ?? '', img: holder?.data.img, castingLevel: summary.castingLevel,
      isPool, isUnlimited, usesSlots, isPerSpell, isGranted, isPrepare, isKnown, isBook, isBookList,
      pool: isPool ? { max: summary.poolMax, used: e.pool.used, left: poolLeft, pct: summary.poolMax > 0 ? Math.round((poolLeft / summary.poolMax) * 100) : 0 } : null,
      groups, prepared,
    };
  });
}

// ---------------------------------------------------------------- templates
const ed = () => editable();
const sourceRow = (s) => `<div class="source-row ${s.conditional ? 'conditional' : ''}"><span class="source-label">${esc(s.label)}</span><span class="source-value">${s.base ? esc(s.value) : signed(s.value)}</span></div>`;

function header(ctx) {
  const c = ctx;
  const classRow = (cls) => `<div class="menu-row ${cls.active ? '' : 'inactive'}" data-item-id="${cls.id}">
    <div class="menu-row-main"><a class="menu-row-name" data-action="editItem" title="Edit">${picture(cls.img, 'osr.class', 'menu-row-img', 20)}<span class="menu-row-label">${esc(cls.name)}</span><span class="menu-row-level">Level ${cls.level}</span></a>
      ${ed() ? `<a class="menu-row-control" data-action="toggleClassActive" title="${cls.active ? 'Disable' : 'Enable'}">${icon(cls.active ? 'toggle-on' : 'toggle-off')}</a><a class="menu-row-control" data-action="deleteItemConfirm" title="Delete">${icon('trash')}</a>` : ''}</div>
    <div class="menu-row-xp"><span class="xp-text">${cls.xp} / ${cls.required}</span><div class="xp-bar mini"><div class="xp-bar-fill" style="width:${cls.pct}%"></div></div></div>
    ${choicesWaiting(cls.id, skillSystems()) ? `<button type="button" class="wr-button level-up-btn is-waiting" data-action="lvlOpen" title="This level's Progression Choices are still to make">${icon('angles-up')} Level ${LV.recs[cls.id].level} choices</button>`
      : ed() && cls.canLevelUp ? `<button type="button" class="wr-button level-up-btn" data-action="levelUpClass">${icon('angles-up')} Level Up</button>` : ''}</div>`;
  // The name is core's header's, editable there (tavern.json `header: "full"`, TM ADR 0129).
  return `<header class="sheet-header"><div class="header-fields">
    <div class="identity-line">
      <div class="slot ancestry-slot" data-drop-target="ancestry"><span class="slot-label">Ancestry:</span>
        ${c.raceClass ? `<span class="slot-box filled race-class" data-item-id="${c.raceClass.id}" title="${esc(c.raceClass.name)} is a race as well as a class"><a class="slot-item-name" data-action="editItem">${esc(c.raceClass.name)}</a><span class="slot-note">class</span></span>` : ''}
        ${c.ancestry ? `<span class="slot-box filled${c.raceClass ? ' is-aside' : ''}" data-item-id="${c.ancestry.id}"${c.raceClass ? ` title="Set aside: ${esc(c.raceClass.name)} is the ancestry. It gives no abilities or effects while that class is active."` : ''}><a class="slot-item-name" data-action="editItem">${esc(c.ancestry.name)}</a>${ed() ? `<a class="slot-item-remove" data-action="deleteItemConfirm" title="Delete">${icon('times')}</a>` : ''}</span>`
          : c.raceClass ? '' : '<span class="slot-box empty">Ancestry</span>'}</div>
      <div class="slot background-slot"><label class="slot-label">Background:</label><input class="background-input" type="text" data-field="background" value="${esc(S.doc.data.background ?? '')}"${dis(ed())} /></div>
      ${typeof S.doc.flags?.osr?.loyalty === 'number' ? `<div class="slot loyalty-slot" title="A retainer's Loyalty: 2d6 at or under it to pass a Loyalty check"><span class="slot-label">Loyalty:</span><span class="slot-active">${S.doc.flags.osr.loyalty}</span></div>` : ''}
    </div>
    <div class="identity-line class-line"><div class="class-line-top">
      <details class="slot class-slot" data-sync="class-menu"><summary><span class="slot-label">Class:</span>
        ${c.activeClassNames ? `<span class="slot-active">${esc(c.activeClassNames)}</span>` : '<span class="slot-box empty">Class</span>'}${icon('caret-down', 'caret')}</summary>
        <div class="slot-menu" popover="manual">
          <div class="slot-group"><span class="group-title">Active</span>${c.activeClasses.map(classRow).join('') || '<p class="empty-hint">No active classes.</p>'}</div>
          <div class="slot-group"><span class="group-title">Inactive</span>${c.inactiveClasses.map(classRow).join('') || '<p class="empty-hint">No inactive classes.</p>'}</div>
          <p class="menu-hint">Drop a Class on the sheet to add it.</p></div></details>
      <span class="xp-readout xp-text">${c.xpSummary.current} / ${c.xpSummary.required}</span></div>
      <div class="xp-bar"><div class="xp-bar-fill" style="width:${c.xpSummary.pct}%"></div></div></div>
  </div>${picture(S.doc.data.img || S.doc.picture, 'osr.character', 'profile-img', 100, S.doc.name).replace('<img ', '<img data-action="editImage" title="Change portrait" ')}</header>`;
}

const TABS = [['core', 'Core'], ['abilities', 'Abilities'], ['skills', 'Skills'], ['magic', 'Magic'], ['inventory', 'Inventory'], ['details', 'Details'], ['effects', 'Effects']];
const skillSystems = () => D().skills ?? [];
function tabsNav(ctx) {
  const tabs = TABS.filter(([id]) => (id !== 'magic' || ctx.magicSections.length) && (id !== 'skills' || skillSystems().length));
  // A tab that isn't there now (Magic while the worked-out values are missing, say) shows Core
  // for this render only: the tab the player chose is kept for when it's back.
  S.shown = tabs.some(([id]) => id === S.tab) ? S.tab : 'core';
  return `<nav class="sheet-tabs tabs" data-group="primary">${tabs.map(([id, label]) => `<a class="item ${id === S.shown ? 'active' : ''}" data-action="tab" data-tab="${id}">${label}</a>`).join('')}</nav>`;
}
const tab = (id, inner, extra = '') => `<section class="tab ${id === (S.shown ?? S.tab) ? 'active' : ''} ${extra}" data-group="primary" data-tab="${id}">${inner}</section>`;

function abilityRow(a, compact) {
  const icn = picture(a.img, 'osr.ability', 'ability-icon', 24, a.name);
  let head;
  if (a.activation === 'active') head = `<a class="ability-use-trigger" data-action="useAbility" title="Use"><span class="ability-icon-wrap">${icn}${icon('dice-d20', 'ability-icon-d20')}</span><span class="ability-title">${esc(a.name)}</span></a>`;
  else if (a.activation === 'toggle') head = `<a class="ability-use-trigger ability-toggle-trigger" data-action="toggleAbility" title="${a.active ? 'On: turn it off' : 'Off: turn it on'}"><span class="ability-icon-wrap">${icn}${icon(a.active ? 'toggle-on' : 'toggle-off', 'ability-icon-toggle')}</span><span class="ability-title">${esc(a.name)}</span></a>`;
  else head = `${icn}<a class="ability-title" data-action="editItem">${esc(a.name)}</a>`;
  const uses = a.usesLimited ? `<span class="ability-uses">${a.uses.value}/${a.uses.max}${a.periodLabel ? ` · ${esc(a.periodLabel)}` : ''}</span>` : '';
  // A toggle ability's switch, always showing: on or off (its effects apply only while on).
  const sw = a.activation === 'toggle'
    ? `<a class="ability-switch${a.active ? ' is-on' : ''}${ed() ? '' : ' is-static'}"${ed() ? ' data-action="toggleAbility"' : ''} role="switch" aria-checked="${a.active}" title="${a.active ? 'On (its effects apply): turn it off' : 'Off: turn it on'}"><span class="sw-knob"></span></a>` : '';
  const target = a.targetLabel ? `<span class="ability-target">${esc(a.targetLabel)}</span>` : '';
  let tail;
  if (compact) {
    tail = a.costs.map((c) => `<span class="ability-cost compact${c.affordable ? '' : ' short'}" title="${esc(c.missing ? 'No such resource' : c.label)}">${c.amount}</span>`).join('')
      + (ed() ? `<details class="ability-row-detail"><summary>${icon('caret-down', 'caret')}</summary><div class="ability-row-menu" popover="manual" data-align="right" data-anchor=".ability-item">
        ${a.resolution === 'target' ? `${a.formula ? `<div class="source-row"><span>Formula</span><span>${esc(a.formula)}</span></div>` : ''}${a.modifierAbbr ? `<div class="source-row"><span>${a.modifierAbbr}</span><span>${signed(a.modifierValue)}</span></div>` : ''}<div class="source-row"><span>Target</span><span>${esc(a.targetLabel)}</span></div>` : ''}
        ${a.costs.length ? `<div class="menu-title">Costs</div>${a.costs.map((c) => `<div class="source-row"><span>${esc(c.label)} (${c.amount})</span><span>${c.missing ? 'No such resource' : `${c.remaining} remaining`}</span></div>`).join('')}` : ''}
        <div class="ability-row-actions"><a data-action="toggleFavorite" title="${a.favorite ? 'Unfavorite' : 'Favorite'}">${icon(a.favorite ? 'star' : 'star-o')}</a><a data-action="editItem" title="Edit">${icon('edit')}</a><a data-action="deleteItemConfirm" title="Delete">${icon('times')}</a></div>
      </div></details>` : '');
  } else {
    tail = a.costs.map((c) => `<span class="ability-cost${c.affordable ? '' : ' short'}"${c.missing ? ' title="No such resource"' : ''}>${esc(c.label)} ${c.amount}</span>`).join('')
      + (ed() ? `<span class="ability-controls"><a class="ability-favorite${a.favorite ? ' on' : ''}" data-action="toggleFavorite" title="Favorite">${icon(a.favorite ? 'star' : 'star-o')}</a><a data-action="editItem" title="Edit">${icon('edit')}</a><a data-action="deleteItemConfirm" title="Delete">${icon('times')}</a></span>` : '');
  }
  return `<li class="ability-item${a.active ? ' is-on' : ''}" data-item-id="${a.id}"${dragAttr(a.id)} data-drop-target="ability:${esc(a.id)}">${head}${uses}${target}${sw}${tail}</li>`;
}

// ---- toggleable item effects (TM ADR 0175): a lantern to light, a ring to wake ----
const togglesOf = (itemId) => S.toggles.filter((t) => t.documentId === itemId);
/**
 * A toggleable effect's switch, like a toggle ability's. Core decides when it can be switched on
 * (`available`: the item equipped or carried, as the effect applies); switching off always works.
 */
function toggleSwitch(t) {
  const can = ed() && (t.available || t.on);
  const title = t.on ? 'On: switch it off' : t.available ? 'Off: switch it on' : (t.why ?? 'Can’t be switched on now');
  return `<a class="ability-switch${t.on ? ' is-on' : ''}${can ? '' : ' is-static'}"${can ? ` data-action="toggleItemEffect" data-toggle-item="${esc(t.documentId)}" data-toggle-effect="${esc(t.effectId)}" data-on="${t.on}"` : ''} role="switch" aria-checked="${t.on}" title="${esc(title)}"><span class="sw-knob"></span></a>`;
}
/** A toggleable effect's line on its item's card. */
function toggleLine(t) {
  const icn = t.icon && !/[/.]/.test(t.icon) ? `${esc(t.icon)} ` : '';
  const hidden = t.hidden ? ' <span class="hint" title="Hidden from players">(hidden)</span>' : '';
  const why = !t.available && t.why ? `<span class="card-stat hint">${esc(t.why)}</span>` : '';
  return `<div class="item-card-line item-card-toggle${t.available ? '' : ' is-waiting'}"><span class="card-stat">${icn}${esc(t.name)}${hidden}</span>${why}${toggleSwitch(t)}</div>`;
}
let togglesTimer = null;
let togglesFor = null;
/** Ask core for the character's toggleable item effects (after each change to the sheet); redraw if they differ. */
function loadToggles() {
  clearTimeout(togglesTimer);
  togglesTimer = setTimeout(async () => {
    const id = S.doc?.id;
    if (!id || !tavern.effects?.toggles) return;
    let list = [];
    try { list = (await tavern.effects.toggles(id)) ?? []; } catch { list = []; }
    if (S.doc?.id !== id) return;
    if (togglesFor === id && JSON.stringify(list) === JSON.stringify(S.toggles)) return;
    togglesFor = id;
    S.toggles = list;
    render();
  }, 60);
}

function itemCard(row, compact) {
  const q = (k) => row.qualityEntries?.find((e) => e.key === k);
  let html = '<div class="item-card-info">';
  if (row.canRoll && ed()) html += `<div class="item-card-attack-row"><a class="item-card-attack" data-action="rollWeapon" data-quick="true">${icon('dice-d20')} Attack</a><a class="item-card-attack item-card-attack-modifier" data-action="rollWeapon" title="Attack with a modifier, mode and ammunition">M</a></div>`;
  if (row.type === 'osr.armor') html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">AC</span>${esc(row.ac)}</span><span class="card-stat"><span class="card-label">Type</span>${esc(row.armorTypeLabel)}</span></div>`;
  if (row.coins) html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Coins</span>${esc(row.quantity)} ${esc(row.coins.denomination)}</span><span class="card-stat"><span class="card-label">XP</span>${row.coins.givesXp && !row.coins.xpAwarded ? 'Earns XP' : 'No XP'}</span></div>`;
  if (row.treasure) html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Value</span>${esc(row.treasure.value)} ${esc(row.treasure.denomination)}</span><span class="card-stat"><span class="card-label">XP</span>${row.treasure.givesXp ? (row.treasure.xpAwarded ? 'Awarded' : 'Owed') : 'None'}</span></div>`;
  if (row.isContainer) html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Contents</span>${row.childCount}</span><span class="card-stat"><span class="card-label">Load</span>${row.contentsWeight}${row.capacity ? ` / ${row.capacity}` : ''}</span>${row.weightReduction ? `<span class="card-stat"><span class="card-label">Reduction</span>${row.weightReduction}%</span>` : ''}</div>`;
  if (row.qualityEntries?.length) {
    html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Qualities</span>${row.qualityEntries.map((e, i) => (e.isMode
      ? `<a class="item-card-quality${e.active ? ' active' : ''}"${ed() ? ` data-action="selectWeaponMode" data-mode="${e.key}"` : ''}>${esc(e.label)}${e.key === 'thrown' ? ` (${e.count})` : ''}</a>`
      : `<span class="item-card-quality-static${e.active ? ' active' : ''}">${esc(e.label)}${e.key === 'thrown' ? ` (${e.count})` : ''}</span>`) + (i < row.qualityEntries.length - 1 ? '<span class="quality-sep">, </span>' : '')).join('')}</span></div>
      <div class="item-card-line"><span class="card-stat"><span class="card-label">Attack Bonus</span>${signed(row.attackBonus)}</span><span class="card-stat"><span class="card-label">Damage Bonus</span>${signed(row.damageBonus)}</span></div>`;
    if (row.activeMode === 'melee') html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Speed</span>${esc(row.melee.speed ?? 0)}</span><span class="card-stat"><span class="card-label">Length</span>${esc(row.melee.length ?? 0)}</span><span class="card-stat"><span class="card-label">Damage</span>${esc(row.melee.damage || '—')}</span></div>`;
    if (row.activeMode === 'thrown') html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Ranges</span>${row.thrown.rangeShort ?? 0}/${row.thrown.rangeMedium ?? 0}/${row.thrown.rangeLong ?? 0}</span><span class="card-stat"><span class="card-label">Damage</span>${esc(row.thrown.damage || '—')}</span></div>`;
    if (row.activeMode === 'missile') {
      html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Ranges</span>${row.missile.rangeShort ?? 0}/${row.missile.rangeMedium ?? 0}/${row.missile.rangeLong ?? 0}</span></div><div class="item-card-ammo-title">Compatible Ammo</div>`;
      html += (row.compatibleAmmo ?? []).map((a) => `<a class="item-card-line item-card-ammo${a.id === row.selectedAmmoId ? ' selected' : ''}"${ed() ? ` data-action="selectAmmo" data-ammo-id="${a.id}"` : ''}><span class="card-stat">${esc(a.name)} <span class="ammo-qty">(${a.quantity})</span></span><span class="card-stat"><span class="card-label">Damage</span>${esc(a.damage || '—')}</span></a>`).join('')
        || '<div class="item-card-line item-card-ammo"><span class="card-stat ammo-qty">No compatible ammunition.</span></div>';
    }
    void q;
  }
  if (row.recoverabilityLabel) {
    html += `<div class="item-card-line"><span class="card-stat"><span class="card-label">Recoverability</span>${esc(row.recoverabilityLabel)}</span><span class="card-stat"><span class="card-label">Attack Bonus</span>${signed(row.attackBonus)}</span><span class="card-stat"><span class="card-label">Damage Bonus</span>${signed(row.damageBonus)}</span></div><div class="item-card-ammo-title">Compatible Weapons</div>`;
    html += row.compatible.map((w) => `<div class="item-card-line item-card-ammo"><span class="card-stat">${esc(w.weaponId)}</span><span class="card-stat"><span class="card-label">Damage</span>${esc(w.damage || '—')}</span></div>`).join('') || '<div class="item-card-line item-card-ammo"><span class="card-stat ammo-qty">No compatible weapons.</span></div>';
  }
  if (row.materialLabel || row.cost) html += `<div class="item-card-line">${row.materialLabel ? `<span class="card-stat"><span class="card-label">Material</span>${esc(row.materialLabel)}</span>` : ''}${row.cost ? `<span class="card-stat"><span class="card-label">Cost</span>${esc(row.cost)} ${esc(row.denomination)}</span>` : ''}</div>`;
  const toggles = togglesOf(row.id);
  if (toggles.length) html += `<div class="item-card-ammo-title">Effects</div>${toggles.map(toggleLine).join('')}`;
  html += '</div>';
  if (ed()) {
    html += `<div class="item-card-actions${compact ? ' compact' : ''}">${row.type === 'osr.weapon' ? `<a data-action="toggleFavorite" title="${row.favorite ? 'Unfavorite' : 'Favorite'}">${icon(row.favorite ? 'star' : 'star-o')}${compact ? '' : ` ${row.favorite ? 'Unfavorite' : 'Favorite'}`}</a>` : ''}
      <a data-action="editItem">${icon('pen')}${compact ? '' : ' Edit'}</a>${row.quantity > 1 && !row.isContainer ? `<a data-action="splitItem" title="Split into two stacks">${icon('split')}${compact ? '' : ' Split'}</a>` : ''}<a data-action="deleteItemConfirm">${icon('trash')}${compact ? '' : ' Delete'}</a></div>`;
  }
  return html;
}

function weaponFavRow(row) {
  const icn = picture(row.img, row.type, 'ability-icon', 24, row.name);
  return `<li class="ability-item" data-item-id="${row.id}"${dragAttr(row.id)}>${row.canRoll && ed() ? `<a class="ability-use-trigger weapon-attack-trigger" data-action="rollWeapon" title="Attack"><span class="ability-icon-wrap">${icn}${icon('dice-d20', 'ability-icon-d20')}</span></a>` : icn}
    <details class="item-card-detail" data-sync="item-card-fav-${row.id}"><summary class="ability-title item-card-trigger">${esc(row.name)}${row.magic ? icon('sparkles', 'magic-flag') : ''}${row.identified ? '' : icon('question', 'unidentified-flag')}${icon('caret-down', 'caret')}</summary>
      <div class="item-card" popover="manual" data-anchor=".ability-item" data-align="right">${itemCard(row, true)}</div></details></li>`;
}

// ---- the Abilities tab's layout, kept on the character (flags.osr) so it's theirs everywhere ----
// abilityOrder: ability ids in the order they're listed (a category's in its own order);
// abilityColumns: [[category, …], [category, …]], the two columns top to bottom.
const osrFlags = () => S.doc.base?.flags?.osr ?? S.doc.flags?.osr ?? {};
const saveOsrFlags = (patch) => guard(tavern.documents.update(S.doc.id, { flags: { osr: { ...osrFlags(), ...patch } } }));

/** Abilities by the character's order (those not placed yet after, by name). */
function byAbilityOrder() {
  const at = new Map((osrFlags().abilityOrder ?? []).map((id, i) => [id, i]));
  return (a, b) => (at.get(a.id) ?? Infinity) - (at.get(b.id) ?? Infinity) || a.name.localeCompare(b.name);
}

/** The character's own abilities (not a class's templates), in order. */
function orderedAbilities() {
  const granters = new Set(allItems().filter((i) => i.type === 'osr.class' || i.type === 'osr.ancestry').map((i) => i.id));
  return allItems().filter((i) => i.type === 'osr.ability' && !granters.has(i.parentId)).sort(byAbilityOrder());
}

/** The categories in two columns: as the character arranged them, new ones on the shorter side. */
function abilityColumns(groups) {
  const cols = [[], []];
  const placed = new Set();
  (osrFlags().abilityColumns ?? []).slice(0, 2).forEach((names, i) => {
    for (const n of names ?? []) {
      const g = groups.find((x) => x.category === n);
      if (g && !placed.has(n)) { cols[i].push(g); placed.add(n); }
    }
  });
  const size = (c) => c.reduce((n, g) => n + g.entries.length + 1, 0);
  for (const g of groups) if (!placed.has(g.category)) (size(cols[0]) <= size(cols[1]) ? cols[0] : cols[1]).push(g);
  return cols;
}

const UNCATEGORIZED = 'Uncategorized';

/**
 * An ability dragged onto another (placed before it, in its category) or onto a category (at its
 * end): reordered, and recategorized if it changed category.
 */
async function placeAbility(id, target) {
  const [kind, ...rest] = String(target).split(':');
  const key = rest.join(':');
  const it = itemById(id);
  if (!it) return;
  const list = orderedAbilities().map((a) => ({ id: a.id, category: a.data.category || '' }));
  let category;
  let beforeId = null;
  if (kind === 'ability') {
    const t = list.find((a) => a.id === key);
    if (!t || t.id === id) return;
    category = t.category;
    beforeId = t.id;
  } else category = key === UNCATEGORIZED ? '' : key;
  const order = list.filter((a) => a.id !== id);
  let at = beforeId ? order.findIndex((a) => a.id === beforeId) : -1;
  if (at < 0) {
    const last = order.map((a) => a.category).lastIndexOf(category);
    at = last < 0 ? order.length : last + 1;
  }
  order.splice(at, 0, { id, category });
  await saveOsrFlags({ abilityOrder: order.map((a) => a.id) });
  if ((it.data.category || '') !== category) await setPath(id, 'category', category);
}

function categoryGroup(group, compact) {
  // On the Abilities tab a category's header drags it (to reorder, or to the other column), and
  // an ability dropped on it goes to its end.
  const movable = ed() && group.panel === 'abilities';
  return `<details class="ability-group" data-panel="${group.panel}" data-category="${esc(group.category)}"${movable ? ` data-drop-target="category:${esc(group.category)}"` : ''}${group.open ? ' open' : ''}><summary class="block-title"${movable ? ` draggable="true" data-cat-drag="${esc(group.category)}" title="Drag to move this category"` : ''}><span>${movable ? '<span class="cat-grip" aria-hidden="true">⋮⋮</span>' : ''}${esc(group.category)}</span>${icon('caret-down', 'caret')}</summary>
    <ul class="ability-list">${group.entries.map((e) => (e.kind === 'weapon' ? weaponFavRow(e) : abilityRow(e, compact))).join('')}</ul></details>`;
}

/**
 * A save in the saves bar: a dropdown with a modifier, the optional bonuses to tick, and Standard
 * Roll / vs Magic. One no class provides is just the box.
 */
function saveDrop(s) {
  const box = `<span class="save-label">${esc(s.label)}</span><span class="save-value">${s.value ?? '&mdash;'}</span>`;
  if (s.value == null) return `<span class="save unset" title="No class provides this save">${box}</span>`;
  if (!ed()) return `<span class="save" title="${esc(s.name)}">${box}</span>`;
  const b = D().saveBonuses?.[s.key] ?? { always: 0, optional: [] };
  return `<details class="save save-drop stat-drop" data-sync="save-${s.key}"><summary title="${esc(s.name)}: roll this save">${box}</summary>
    <div class="stat-menu save-menu" popover="manual" data-anchor=".save-drop" data-align="center" data-save="${s.key}">
      <span class="menu-title">${esc(s.name)}</span>
      ${b.always ? `<div class="source-row"><span class="source-label">Always applied</span><span class="source-value">${signed(b.always)}</span></div>` : ''}
      <label class="source-row save-mod-row"><span class="source-label">Modifier</span><input class="save-mod" type="number" value="0" /></label>
      ${b.optional.map((o, i) => `<label class="source-row save-opt"><span class="source-label"><input type="checkbox" class="save-opt-box" data-opt="${i}" /> ${esc(o.label)}</span><span class="source-value">${signed(o.value)}</span></label>`).join('')}
      <div class="item-card-attack-row save-roll-row"><a class="item-card-attack" data-action="rollSave" data-mode="standard">${icon('dice-d20')} Standard Roll</a><a class="item-card-attack" data-action="rollSave" data-mode="magic" title="Adds Magic Resist">vs Magic</a></div>
    </div></details>`;
}

function coreTab(ctx) {
  const mr = ctx.magicResist;
  const ac = D().ac ?? { value: 10, sources: [] };
  const atk = D().attack ?? { value: 0, sources: [] };
  const hp = S.doc.data.hp ?? { value: 0, max: 0 };
  const abil = (a) => `<li class="ability${a.modified ? ' modified' : ''}"><a class="ability-name" data-action="rollCheck" data-ability="${a.key}" title="${esc(ABILITIES[a.key])} check">${a.abbr}</a><span class="ability-score">${a.effective}</span><span class="ability-mod">${signed(a.mod)}</span>
    <details class="ability-detail" data-sync="ability-${a.key}"><summary>${icon('caret-down', 'caret')}</summary><div class="ability-menu" popover="manual" data-anchor=".ability">
      <div class="menu-block"><span class="menu-title">Bonus</span><div class="source-row"><span>Base</span><input class="base-input" type="number" data-field="abilities.${a.key}.value" value="${a.base}" data-dtype="Number"${dis(ed())} /></div>
        ${a.sources.map((s) => `<div class="source-row"><span>${esc(s.label)}</span><span>${signed(s.value)}</span></div>`).join('')}<div class="source-row total"><span>Effective</span><span>${a.effective}</span></div></div>
      <div class="menu-block"><span class="menu-title">Modifier ${signed(a.mod)}</span><ul class="applications">${a.applications.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${a.systemShock ? `<div class="source-row"><span>System Shock</span><span>${a.systemShock}%</span></div>` : ''}</div></div></details></li>`;
  return tab('core', `<div class="saves-bar">${ctx.saves.map(saveDrop).join('')}
    <details class="save magic-resist stat-drop" data-sync="magic-resist"><summary title="Magic Resist: Wisdom plus bonuses; added to saves made against magic"><span class="save-label">Magic Res</span><span class="save-value">${signed(mr.value)}</span></summary>
      <div class="stat-menu" popover="manual" data-align="right">${mr.sources.map(sourceRow).join('')}</div></details></div>
    <div class="core-layout">
      <div class="abilities-col"><ul class="abilities">${ctx.abilities.map(abil).join('')}</ul></div>
      <section class="core-box core-center"><div class="core-vitals">
        <div class="stat hp-box"><span class="hp-legend stat-label">HP</span>
          <div class="hp-panel"><input type="number" data-field="hp.value" value="${hp.value ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <div class="hp-panel"><input type="number" data-field="hp.max" value="${hp.max ?? 0}" data-dtype="Number"${dis(ed())} /></div>
          <span class="hp-sublabel hp-sublabel-current">Current</span><span class="hp-sublabel hp-sublabel-max">Max</span></div>
        <div class="core-vitals-row">
          <details class="stat stat-drop ac" data-sync="ac"><summary><span class="stat-label">AC</span><span class="stat-value">${ac.value}</span>${icon('caret-down', 'caret')}</summary><div class="stat-menu" popover="manual">${ac.sources.map(sourceRow).join('')}</div></details>
          <details class="stat stat-drop attack" data-sync="attack"><summary><span class="stat-label">Attack</span><span class="stat-value">${signed(atk.value)}</span>${icon('caret-down', 'caret')}</summary><div class="stat-menu" popover="manual">${atk.sources.map(sourceRow).join('')}</div></details>
        </div></div></section>
      <section class="core-box favorites"><h3 class="block-title">Favorites</h3>${ctx.favoriteGroups.map((g) => categoryGroup(g, true)).join('') || '<p class="empty-hint">Nothing favorited yet.</p>'}</section>
      <section class="core-box core-bottom"></section>
    </div>`);
}

function abilitiesTab(ctx) {
  const badge = (r) => `<div class="resource-badge" data-item-id="${r.id}"><span class="res-name">${esc(r.name)}</span>
    <div class="res-adjust">${ed() ? '<a class="res-step" data-action="adjustResource" data-delta="-1" title="-1">&minus;</a>' : ''}<span class="res-count">${r.value} / ${r.max}</span>${ed() ? '<a class="res-step" data-action="adjustResource" data-delta="1" title="+1">+</a>' : ''}</div>
    ${r.periodLabel ? `<span class="res-period">${esc(r.periodLabel)}</span>` : ''}
    ${ed() ? `<details class="res-detail"><summary>${icon('caret-down', 'caret')}</summary><div class="res-menu" popover="manual" data-align="center" data-anchor=".resource-badge"><a data-action="editItem">Edit</a><a data-action="deleteItemConfirm">Delete</a><a data-action="refreshResource">Refresh now</a></div></details>` : ''}</div>`;
  return tab('abilities', `<div class="resources-block"><div class="block-head"><h3 class="block-title">Resource Pools</h3>${ed() ? '<a class="add-inline" data-action="createItem" data-type="osr.resource">+ Resource</a>' : ''}</div>
    <div class="resource-badges">${ctx.resources.map(badge).join('') || '<p class="empty-hint">No resource pools. Drop or add a Resource.</p>'}</div></div>
    <div class="abilities-block">${ed() ? '<div class="block-head"><span></span><a class="add-inline" data-action="createItem" data-type="osr.ability">+ Ability</a></div>' : ''}${ctx.abilityGroups.length
      ? `<div class="ability-columns">${abilityColumns(ctx.abilityGroups).map((col, i) => `<div class="ability-column" data-column="${i}">${col.map((g) => categoryGroup(g, false)).join('')}</div>`).join('')}</div>`
      : '<p class="empty-hint">No abilities.</p>'}</div>`);
}

/**
 * A spell's detail card, as a weapon's: its picture and name open it (stats, the full description, Cast and Edit), so a
 * player can read a spell without editing or casting it. `head` is what the row shows as the trigger; `primary` its
 * main button (Cast, Prepare), if any. The description is drawn when the card first opens (renderSpellCards).
 */
function spellCard(row, sync, head, primary) {
  const stats = [['Level', row.level], ['Casting time', row.castTime], ['Schools', row.tags]].filter(([, v]) => v);
  const info = `<div class="item-card-info spell-card-info">
      ${stats.length ? `<div class="item-card-line">${stats.map(([l, v]) => `<span class="card-stat"><span class="card-label">${l}</span>${esc(v)}</span>`).join('')}</div>` : ''}
      ${row.stateLabel && !row.available ? `<div class="item-card-line spell-card-state">${esc(row.stateLabel)}${row.retryBlocked ? ' · retry at next level' : ''}</div>` : ''}
      <div class="spell-card-desc markdown-view" data-md-static="${esc(row.description ?? '')}" data-spell-id="${row.id}"></div>
      ${primary ? `<div class="item-card-attack-row">${primary}</div>` : ''}</div>`;
  const actions = `<div class="item-card-actions compact"><a data-action="editItem" title="Edit">${icon('pen')}</a>${ed() ? `<a data-action="deleteItemConfirm" title="Delete">${icon('trash')}</a>` : ''}</div>`;
  return `<details class="item-card-detail spell-card-detail" data-sync="${sync}"><summary class="item-card-trigger spell-card-trigger" title="Show details">${head}</summary>
    <div class="item-card spell-card" popover="manual" data-anchor=".spell-row, .prepared-row">${info}${actions}</div></details>`;
}
const castButton = (enabled) => `<a class="item-card-attack${enabled ? '' : ' is-disabled'}" data-action="castSpell">${icon('wand-sparkles')} Cast</a>`;

function spellRow(row, sec) {
  const head = `${picture(row.img, 'osr.spell', 'spell-img', 22)}
    <div class="spell-info"><span class="spell-name">${esc(row.name)}${row.identified ? '' : icon('question', 'unidentified-flag')}</span>${row.tags ? `<span class="spell-tags">${esc(row.tags)}</span>` : ''}</div>`;
  const primary = sec.isPrepare
    ? (ed() && row.canPrepare ? `<a class="item-card-attack" data-action="prepareSpell">${icon('plus')} Prepare</a>` : '')
    : (row.available ? castButton(row.canCast) : '');
  return `<div class="spell-row${row.available ? '' : ' is-unavailable'}" data-item-id="${row.id}">${spellCard(row, `spell-card-${sec.castingId}-${row.id}`, head, primary)}
    ${row.available ? '' : `<span class="spell-state">${esc(row.stateLabel)}${row.retryBlocked ? ' · retry at next level' : ''}</span>`}
    ${row.cost != null ? `<span class="spell-cost" title="Cost">${row.cost}</span>` : ''}${sec.isPrepare && row.preparedCount ? `<span class="spell-prepared" title="Prepared">&times;${row.preparedCount}</span>` : ''}
    ${row.uses ? `<span class="spell-uses${row.uses.left ? '' : ' is-spent'}" title="${esc(row.uses.label)}">${ed() ? '<a class="res-step" data-action="adjustSpellUse" data-delta="1" title="Spend a use">&minus;</a>' : ''}${row.uses.left} / ${row.uses.max}${ed() ? '<a class="res-step" data-action="adjustSpellUse" data-delta="-1" title="Restore a use">+</a>' : ''}</span>` : ''}
    <span class="spell-actions">${sec.isKnown && ed() ? `<a class="spell-known${row.known ? ' is-on' : ''}" data-action="toggleKnown" title="Known">${icon('star')}</a>` : ''}
      ${sec.isGranted ? `<span class="spell-granted" title="Times granted: each adds its uses">${ed() && row.copies ? '<a class="res-step" data-action="grantSpell" data-delta="-1" title="Remove a grant">&minus;</a>' : ''}${icon('star')}&times;${row.copies}${ed() ? '<a class="res-step" data-action="grantSpell" data-delta="1" title="Grant (again)">+</a>' : ''}</span>` : ''}
      ${sec.isPrepare ? (ed() && row.canPrepare ? '<a class="res-step" data-action="prepareSpell" title="Prepare">+</a>' : '') : (row.available ? `<a class="spell-cast${row.canCast ? '' : ' is-disabled'}" data-action="castSpell" title="Cast">${icon('wand-sparkles')}</a>` : '')}
      <a data-action="editItem" title="Edit">${icon('edit')}</a>${ed() ? `<a class="spell-delete" data-action="deleteItemConfirm" title="Delete">${icon('trash')}</a>` : ''}</span></div>`;
}
function spellList(group, sec) {
  if (sec.isBookList) {
    return `<div class="spell-subhead">Learned</div>${group.learnedRows.map((r) => spellRow(r, sec)).join('') || '<p class="empty-hint">None learned.</p>'}
      <div class="spell-subhead">Not learned</div>${group.unlearnedRows.map((r) => spellRow(r, sec)).join('') || '<p class="empty-hint">None.</p>'}`;
  }
  return group.rows.map((r) => spellRow(r, sec)).join('') || '<p class="empty-hint">No spells.</p>';
}
const pips = (list) => `<span class="slg-pips">${list.map((p) => `<span class="pip${p.spent ? ' is-spent' : ''}${p.empty ? ' is-empty' : ''}"></span>`).join('')}</span>`;
function magicTab(ctx) {
  const section = (sec) => {
    let body = '';
    if (sec.pool) body += `<div class="magic-pool"><span class="mp-label">Pool</span><div class="mp-bar"><div class="mp-fill" style="width:${sec.pool.pct}%"></div></div>
      <div class="res-adjust">${ed() ? '<a class="res-step" data-action="adjustPool" data-delta="1" title="Spend">&minus;</a>' : ''}<span class="res-count">${sec.pool.left} / ${sec.pool.max}</span>${ed() ? '<a class="res-step" data-action="adjustPool" data-delta="-1" title="Restore">+</a>' : ''}</div></div>`;
    if (sec.isPrepare) {
      body += `<details class="magic-collapse magic-block prepared-block" open data-sync="magic-${sec.castingId}-prepared"><summary class="mb-title">${icon('caret-down', 'caret')} Prepared</summary>
        ${sec.prepared.map((lvl) => `<div class="spell-level-group"><div class="slg-head"><span class="slg-title">Level ${lvl.level}</span>${pips(lvl.pips)}<span class="slg-count">${lvl.left} / ${lvl.max}</span></div>
          ${lvl.entries.map((e) => `<div class="prepared-row${e.spent ? ' is-spent' : ''}${e.missing ? ' is-missing' : ''}" data-item-id="${e.id}">${e.missing
            ? `${picture(e.img, 'osr.spell', 'spell-img', 22)}<span class="spell-name">${esc(e.name)}</span>`
            : spellCard({ ...e, available: true }, `spell-card-${sec.castingId}-p${lvl.level}-${e.id}`, `${picture(e.img, 'osr.spell', 'spell-img', 22)}<span class="spell-name">${esc(e.name)}</span>`, e.canCast ? castButton(true) : '')}<span class="prepared-casts" title="Casts left">${e.remaining} / ${e.total}</span>
            <span class="spell-actions">${ed() && e.canUnprepare ? '<a class="res-step" data-action="unprepareSpell" title="Unprepare">&minus;</a>' : ''}${e.canCast ? `<a class="spell-cast" data-action="castSpell" title="Cast">${icon('wand-sparkles')}</a>` : ''}${e.id ? `<a data-action="editItem" title="Edit">${icon('edit')}</a>` : ''}</span></div>`).join('')}
          ${Array.from({ length: lvl.emptySlots }, () => `<a class="prepared-slot is-empty"${ed() ? ` data-action="openPrepareLookup" data-level="${lvl.level}"` : ''} title="Prepare a spell into this slot">${icon('plus')} Empty slot</a>`).join('')}</div>`).join('') || '<p class="empty-hint">No prepared slots at this level.</p>'}</details>
        <details class="magic-collapse magic-block available-block" open data-sync="magic-${sec.castingId}-available"><summary class="mb-title">${icon('caret-down', 'caret')} Available</summary>
        ${sec.groups.map((g) => `<div class="spell-level-group"><div class="slg-head"><span class="slg-title">Level ${g.level}</span>${sec.isKnown ? `<span class="slg-known" title="Known">${icon('star')} ${g.knownCount} / ${g.knownMax}</span>` : ''}</div>${spellList(g, sec)}</div>`).join('') || '<p class="empty-hint">No spells.</p>'}</details>`;
    } else {
      body += sec.groups.map((g) => `<div class="spell-level-group"><div class="slg-head"><span class="slg-title">Level ${g.level}</span>${sec.isUnlimited ? '<span class="slg-unlimited" title="Unlimited">&infin;</span>' : ''}${g.usesLabel ? `<span class="slg-uses">${esc(g.usesLabel)}</span>` : ''}
        ${sec.usesSlots ? `${pips(g.pips)}<span class="slg-count">${g.left} / ${g.max}</span>${ed() ? `<a class="res-step" data-action="adjustSlot" data-level="${g.level}" data-delta="1" title="Spend">&minus;</a><a class="res-step" data-action="adjustSlot" data-level="${g.level}" data-delta="-1" title="Restore">+</a>` : ''}` : ''}
        ${sec.isKnown ? `<span class="slg-known" title="Known">${icon('star')} ${g.knownCount} / ${g.knownMax}</span>` : ''}</div>${spellList(g, sec)}</div>`).join('') || '<p class="empty-hint">No castable levels yet.</p>';
    }
    return `<div class="magic-class" data-holder-id="${sec.holderId}" data-casting-id="${sec.castingId}"><header class="magic-class-head">
      <details class="mc-detail"><summary title="${esc(sec.holderName)}">${picture(sec.img, sec.holderType, 'mc-img', 28)}${icon('caret-down', 'caret')}</summary>
        <div class="stat-menu" popover="manual" data-anchor=".magic-class-head" data-align="left">
          <div class="source-row"><span class="source-label">${sec.holderLabel}</span><span class="source-value">${esc(sec.holderName)}</span></div>
          ${sec.grantedBy ? `<div class="source-row"><span class="source-label">From</span><span class="source-value">${esc(sec.grantedBy)}</span></div>` : ''}
          <div class="source-row"><span class="source-label">Method</span><span class="source-value">${esc(sec.methodName)}</span></div>
          <div class="source-row"><span class="source-label">Source</span><span class="source-value">${esc(sec.sourceName || '—')}</span></div>
          ${sec.isBook ? `<a class="stat-menu-link" data-action="openLearnedSpells">${icon('book-open-reader')} Learned spells</a>` : ''}</div></details>
      <span class="mc-name">${esc(sec.name)}</span>${sec.holderType === 'osr.ability' ? `<span class="mc-from" title="The ability it comes from">${esc([sec.holderName, sec.grantedBy].filter(Boolean).join(' · '))}</span>` : ''}<span class="mc-meta">Casting Level ${sec.castingLevel}</span></header>${body}</div>`;
  };
  return tab('magic', ctx.magicSections.map(section).join('') || '<p class="empty-hint">No spellcasting class or ability.</p>');
}

// ---- Skills: each skill system the character has, its skills with their values ----
// The tab's layout is the character's (flags.osr.skillLayout): [{ id, wide, col }] in order. A
// wide system spans the tab, its skills in two columns; the others sit in column `col` (0 or 1).
/** The layout, every system in it (new ones after, column unset). */
function skillLayout(systems) {
  const ids = new Set(systems.map((v) => v.id));
  const out = [];
  for (const e of osrFlags().skillLayout ?? []) if (ids.has(e?.id) && !out.some((x) => x.id === e.id)) out.push({ id: e.id, wide: !!e.wide, col: e.col === 1 ? 1 : e.col === 0 ? 0 : null });
  for (const v of systems) if (!out.some((x) => x.id === v.id)) out.push({ id: v.id, wide: false, col: null });
  return out;
}
/** The layout in bands: a wide system on its own, or a run of the others in two columns (unset: the shorter). */
function skillBands(systems) {
  const byId = new Map(systems.map((v) => [v.id, v]));
  const size = (c) => c.reduce((n, v) => n + v.all.length + 2, 0);
  const bands = [];
  let run = null;
  for (const e of skillLayout(systems)) {
    const v = byId.get(e.id);
    if (e.wide) { run = null; bands.push({ wide: v }); continue; }
    if (!run) { run = { cols: [[], []] }; bands.push(run); }
    run.cols[e.col ?? (size(run.cols[0]) <= size(run.cols[1]) ? 0 : 1)].push(v);
  }
  return bands;
}
/** The layout as drawn now: every system's column as it shows, to save. */
function drawnSkillLayout() {
  return skillLayout(skillSystems()).map((e) => {
    const col = document.querySelector(`.sk-tab .skill-system[data-item-id="${CSS.escape(e.id)}"]`)?.closest('.sk-column')?.dataset.col;
    return { ...e, col: col === undefined ? e.col ?? 0 : Number(col) };
  });
}
/** Systems the character is spending points on (the sheet's own state: a + shows beside their skills). */
const spending = new Set();

/**
 * One skill: roll it (the die), or open it for an attribute, difficulty and modifier. `spend`: a +
 * beside it buys a rank (the Skills tab while spending, and the level-up panel).
 */
function skillRow(v, r, untrained = false, spend = false) {
  const attrPick = v.attributes !== 'none' && !r.locked;
  const dcBox = v.applyTo === 'roll' && v.target === 'dc' && v.attributes !== 'score';
  const sync = `skill-${v.id}-${r.key || 'untrained'}`;
  const tip = untrained ? `Untrained: ${r.untrainedSkills.map((k) => k.name).join(', ')}` : r.description;
  const attr = r.attribute ? `<small class="sk-attr${r.locked ? '' : ' is-suggested'}" title="${r.locked ? 'Always this attribute' : 'Suggested: choose another when rolling'}">${ABILITY_ABBR[r.attribute]}</small>` : '';
  const rank = spend && !untrained && v.usesRanks && ed()
    ? `<span class="sk-rank" title="Ranks"><b>${r.rank}</b><a class="res-step${r.canRaise ? '' : ' is-off'}" data-action="skillRank" data-delta="1" title="${r.canRaise ? 'Spend a point on a rank' : 'No points to spend, or at the most ranks for now'}">+</a></span>` : '';
  const target = v.applyTo === 'target' && !r.needsAttribute ? `<div class="source-row total"><span class="source-label">Target</span><span class="source-value">${esc(r.display)}</span></div>` : '';
  const menu = `<div class="stat-menu sk-menu" popover="manual" data-anchor=".sk-skill" data-align="left">
      <span class="menu-title">${esc(r.name)}</span>
      ${r.parts.map((p) => `<div class="source-row"><span class="source-label">${esc(p.label)}</span><span class="source-value">${p.base ? p.value : signed(p.value)}</span></div>`).join('')}${target}
      ${untrained ? `<label class="source-row"><span class="source-label">Skill</span><select class="sk-which"><option value="">Untrained skill</option>${r.untrainedSkills.map((k) => `<option value="${esc(k.key)}">${esc(k.name)}</option>`).join('')}</select></label>` : ''}
      ${attrPick ? `<label class="source-row"><span class="source-label">Attribute</span><select class="sk-attr-pick">${options(ABILITY_ABBR, r.attribute, { blank: '—' })}</select></label>` : ''}
      ${dcBox ? '<label class="source-row"><span class="source-label">Difficulty</span><input class="sk-dc" type="number" placeholder="—" /></label>' : ''}
      <label class="source-row"><span class="source-label">Modifier</span><input class="sk-mod" type="number" value="0" /></label>
      ${ed() ? `<div class="item-card-attack-row"><a class="item-card-attack" data-action="rollSkillMenu">${icon('dice-d20')} Roll</a></div>` : ''}</div>`;
  return `<div class="sk-skill${r.trained ? '' : ' is-untrained'}${untrained ? ' is-fold' : ''}${rank ? ' is-spending' : ''}" data-skill-key="${esc(r.key)}">
    ${ed() ? `<a class="sk-roll" data-action="rollSkill" title="Roll ${esc(r.name)}">${icon('dice-d20')}</a>` : '<span></span>'}
    <details class="sk-drop" data-sync="${esc(sync)}"><summary class="sk-name"${tip ? ` title="${esc(tip)}"` : ''}>${esc(r.name)}${attr}${r.elsewhere ? `<small class="sk-else" title="Shown in ${esc(r.elsewhere)}, where it's better">in ${esc(r.elsewhere)}</small>` : ''}${icon('caret-down', 'caret')}</summary>${menu}</details>
    <span class="sk-value">${esc(r.display)}${spend && r.recommended ? `<small class="sk-rec" title="The ranks the class recommends by this level">→ ${esc(r.recommended)}</small>` : ''}</span>${rank}</div>`;
}

/** A system's details, from the button at its header's right: how it rolls, its points (and spending them), its layout. */
function skillSystemDetails(v, wide, from) {
  const row = (label, value) => `<div class="source-row"><span class="source-label">${esc(label)}</span><span class="source-value">${value}</span></div>`;
  const on = spending.has(v.id);
  const points = !v.usesRanks ? '' : `<div class="source-row sk-points-row"><span class="source-label">Points to spend</span><span class="source-value">${ed() && isGM()
    ? `<input type="number" min="0" class="sk-points-in" data-skill-points="${esc(v.id)}" value="${v.points}" title="The GM's to set" />` : `<b>${v.points}</b>`}${ed() ? `<a class="sk-spend-btn${on ? ' is-on' : ''}" data-action="skillSpend" title="${on ? 'Stop spending' : 'Show a + beside each skill, to spend points on ranks'}">${on ? 'Done' : 'Spend'}</a>` : ''}</span></div>`;
  return `<details class="sk-sys-detail" data-sync="sk-sys-${esc(v.id)}"><summary title="Details">${v.points && v.usesRanks ? '<span class="sk-dot" title="Points to spend"></span>' : ''}Level ${v.level}${icon('caret-down', 'caret')}</summary>
    <div class="stat-menu sk-sys-menu" popover="manual" data-anchor=".magic-class-head" data-align="right">
      <span class="menu-title">${esc(v.name)}</span>
      ${from ? row('From', esc(from)) : ''}
      ${row('Rolls', esc(v.summary))}
      ${row('Level', `${v.level}${v.cap !== null ? ` · ranks up to ${v.cap}` : ''}`)}
      ${points}
      ${v.usesRanks ? row('Unspent points', v.banking === 'spend' ? 'Spent at the level-up' : 'Kept for later') : ''}
      ${ed() ? `<label class="source-row"><span class="source-label">Layout</span><select data-skill-layout="${esc(v.id)}"><option value="one"${wide ? '' : ' selected'}>One column</option><option value="two"${wide ? ' selected' : ''}>Full width, two columns</option></select></label>` : ''}
      <a class="stat-menu-link" data-action="editItem">${icon('edit')} Open the skill system</a>
      ${v.usesRanks ? '<p class="hint sk-fix-hint">A mistake? Open the skill system: its Skills tab sets the ranks.</p>' : ''}</div></details>`;
}

function skillsTab() {
  const section = (v, wide) => {
    const from = v.grantedBy ? itemById(v.grantedBy)?.name ?? '' : '';
    const on = spending.has(v.id) && v.usesRanks && ed();
    // Spending: every skill shown (none folded), so an untrained one can take its first rank.
    const rows = on ? v.all.map((r) => skillRow(v, r, false, true)).join('')
      : v.rows.map((r) => skillRow(v, r)).join('') + (v.untrained ? skillRow(v, v.untrained, true) : '');
    return `<div class="magic-class skill-system${wide ? ' is-wide' : ''}" data-item-id="${esc(v.id)}"><header class="magic-class-head"${ed() ? ` draggable="true" data-sys-drag="${esc(v.id)}" title="Drag to move"` : ''}>
      ${ed() ? '<span class="cat-grip" aria-hidden="true">⋮⋮</span>' : ''}${picture(v.img, 'osr.skills', 'mc-img', 28)}
      <span class="mc-name">${esc(v.name)}</span>${from ? `<span class="mc-from">${esc(from)}</span>` : ''}
      ${skillSystemDetails(v, wide, from)}</header>
      ${on ? `<div class="sk-spending"><span>Spending points: <b>${v.points}</b> left</span><a class="sk-spend-btn is-on" data-action="skillSpend">Done</a></div>` : ''}
      <div class="sk-rows">${rows || '<p class="empty-hint">No skills.</p>'}</div></div>`;
  };
  const bands = skillBands(skillSystems()).map((b) => (b.wide ? section(b.wide, true)
    : `<div class="sk-columns">${b.cols.map((c, i) => `<div class="sk-column" data-col="${i}">${c.map((v) => section(v, false)).join('')}</div>`).join('')}</div>`)).join('');
  return tab('skills', bands ? `<div class="sk-tab">${bands}</div>` : '<p class="empty-hint">No skill systems.</p>');
}

/** Draggable as its document (TM F43), for those who may change this sheet. */
const dragAttr = (id) => (ed() ? ` data-drag-document="${esc(id)}"` : '');
/** Where a drop on a row goes: into its container, else into its column (Readied, Stowed or Dropped). */
const rowDropTarget = (row) => row.dropContainer || (row.state === 'readied' ? 'readied' : row.state === 'dropped' ? 'dropped' : 'stowed');

function inventoryRow(row) {
  if (row.isSpell) {
    return `<tr class="inventory-row container-child inventory-spell-row" data-item-id="${row.id}"${dragAttr(row.id)} data-drop-target="${rowDropTarget(row)}" style="--depth:${row.depth}"><td class="col-name"><div class="name-cell">
      ${picture(row.img, 'osr.spell', 'item-icon', 24)}<a class="item-name" data-action="editItem">${esc(row.name)}</a>${icon('sparkles', 'spell-flag')}
      ${ed() ? `<span class="spell-learning">${row.learning.map((e) => `<span class="learning-entry" data-casting-id="${e.castingId}">${e.canLearn ? `<a class="spell-learn" data-action="learnSpell" title="Learn (${e.chance}%): ${esc(e.name)}">${icon('book-open')}</a>` : ''}${e.learned ? `<span class="spell-learn is-on" title="Learned: ${esc(e.name)}">${icon('book-open-reader')}</span>` : ''}</span>`).join('')}</span>` : ''}
      </div></td><td class="col-qty"></td><td class="col-weight"></td><td class="col-state"></td></tr>`;
  }
  const state = ed() ? `<details class="state-detail"><summary class="state-icon" title="${esc(row.stateLabel)}">${row.stateIcon}</summary><div class="state-menu" popover="manual" data-align="center">
    ${Object.entries(ITEM_STATES).map(([k, l]) => `<a class="state-option${k === row.state ? ' active' : ''}" data-action="setItemState" data-state="${k}">${ITEM_STATE_ICONS[k]} ${l}</a>`).join('')}</div></details>`
    : `<span class="state-icon" title="${esc(row.stateLabel)}">${row.stateIcon}</span>`;
  const icn = picture(row.img, row.type, 'item-icon', 24, row.name);
  return `<tr class="inventory-row${row.depth ? ' container-child' : ''}${row.isContainer ? ' container-row' : ''}${row.overCapacity ? ' over-capacity' : ''}" data-item-id="${row.id}"${dragAttr(row.id)} data-drop-target="${rowDropTarget(row)}" style="--depth:${row.depth}">
    <td class="col-name"><div class="name-cell">${row.isContainer ? `<a class="container-toggle" data-action="toggleContainer" title="Show or hide contents">${icon(row.open ? 'caret-down' : 'caret-right')}</a>` : ''}
      ${row.canRoll && ed() ? `<a class="ability-use-trigger weapon-attack-trigger" data-action="rollWeapon" title="Attack"><span class="ability-icon-wrap">${icn}${icon('dice-d20', 'ability-icon-d20')}</span></a>` : icn}
      <details class="item-card-detail" data-sync="item-card-${row.id}"><summary class="item-card-trigger"><span class="item-name">${esc(row.name)}</span>${row.coins?.givesXp && !row.coins.xpAwarded ? '<span class="xp-badge" title="Earns XP: owed until the party is awarded it">XP</span>' : ''}${row.magic ? icon('sparkles', 'magic-flag') : ''}${row.identified ? '' : icon('question', 'unidentified-flag')}${icon('caret-down', 'caret')}</summary>
        <div class="item-card" popover="manual" data-anchor=".col-name">${itemCard(row, false)}</div></details>
      ${row.isContainer ? (slotMode() ? `<span class="container-load" title="Gear slots inside">${row.contentsSlots}${row.slotCapacity ? `/${row.slotCapacity}` : ''} slots</span>`
        : `<span class="container-load" title="Contents weight">${row.contentsWeight}${row.capacity ? `/${row.capacity}` : ''}${row.weightReduction ? `<span class="container-reduction">−${row.weightReduction}%</span>` : ''}</span>`) : ''}
    </div></td><td class="col-qty">${row.quantity}</td><td class="col-weight">${slotMode() ? (row.isContainer ? '' : row.slots) : row.isContainer ? row.effectiveWeight : row.weight}</td><td class="col-state">${row.depth ? '' : state}</td></tr>`;
}
// ---- Encumbrance bars: the load against the most that can be moved, cut into the bands the rules
// set, each labelled with the movement it leaves (the shared encumbrance code works them out). ----
const encPct = (n, max) => `${Math.max(0, Math.min(100, (n / max) * 100)).toFixed(2)}%`;
const moveLabel = (move, long = false) => {
  const n = S.hb?.movementRules === 'dolmenwood' ? `${Math.floor(move / 3)}` : `${move}'`;
  return long ? `Speed: ${n}` : n;
};
const encFmt = (n) => Number(n).toLocaleString();
function encumbranceBar(bar) {
  if (!bar?.max || !bar.bands?.length) return '';
  const over = bar.current < 0;
  const now = over ? "can't move" : moveLabel(bar.bands[bar.current].move, true);
  const bands = bar.bands.map((b, i) => `<div class="enc-band enc-band-${Math.min(i, 4)}${i === bar.current ? ' is-current' : ''}" style="left:${encPct(b.from, bar.max)};width:${encPct(b.to - b.from, bar.max)}" title="${encFmt(b.from)}–${encFmt(b.to)} ${esc(bar.unit)}: ${esc(moveLabel(b.move, true))}"><span class="enc-speed">${esc(moveLabel(b.move))}</span></div>`).join('');
  const ticks = bar.bands.map((b) => `<span class="enc-tick" style="left:${encPct(b.to, bar.max)}"><span>${encFmt(b.to)}</span></span>`).join('');
  return `<div class="enc-bar${over ? ' over-capacity' : ''}">
    <div class="enc-head"><span class="enc-label">${esc(bar.label)}</span><span class="enc-now">${bar.id === 'load' ? 'Carried Weight: ' : ''}${encFmt(bar.value)} / ${encFmt(bar.max)} ${esc(bar.unit)} · <strong>${esc(now)}</strong></span></div>
    <div class="enc-track" role="meter" aria-label="${esc(bar.label)}" aria-valuemin="0" aria-valuemax="${bar.max}" aria-valuenow="${Math.min(bar.value, bar.max)}">${bands}<div class="enc-fill" style="width:${encPct(bar.value, bar.max)}"></div><span class="enc-needle" style="left:${encPct(bar.value, bar.max)}"></span></div>
    <div class="enc-ticks"><span class="enc-tick" style="left:0"><span>0</span></span><span class="enc-pointer" style="left:${encPct(bar.value, bar.max)}" aria-hidden="true"></span>${ticks}</div></div>`;
}
function encumbranceBars(e) {
  if (!e?.bars?.length) return '';
  const slower = e.bars.length > 1 ? `<p class="hint enc-note">Moves at the slower: <strong>${e.over ? "can't move" : esc(moveLabel(e.base, true))}</strong></p>` : '';
  return `<div class="encumbrance-bars" title="Encumbrance (Home Brew)">${e.bars.map(encumbranceBar).join('')}${slower}</div>`;
}

/** What + Add makes, in its list's order. */
const NEW_ITEM_KINDS = [['osr.item', 'Item'], ['osr.weapon', 'Weapon'], ['osr.armor', 'Armor'], ['osr.ammunition', 'Ammunition'], ['osr.container', 'Container'], ['osr.treasure', 'Treasure']];
/**
 * The + Add button: a dropdown under it, [type] [name] on one line, then Create (or Enter). The new
 * thing goes in Stowed and its sheet opens. A blank name: "New Weapon" and so on.
 */
function itemDrop() {
  return `<details class="coin-drop item-drop" data-sync="add-item"><summary class="add-inline" title="Add an item, weapon, armor, ammunition, container or treasure">${icon('plus')} Add</summary>
    <div class="stat-menu coin-menu item-menu" popover="manual" data-align="left">
      <div class="coin-line"><select class="new-type" aria-label="Type">${NEW_ITEM_KINDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        <input class="new-name" type="text" placeholder="Name" aria-label="Name (blank: New …)" /></div>
      <div class="item-card-attack-row coin-add-row"><a class="item-card-attack" data-action="newItem">${icon('plus')} Create</a></div>
    </div></details>`;
}

/**
 * The Coins button: a dropdown under it, [how many] [denomination] on one line, a No XP tick, Add.
 * Coins go in Stowed and join a stack of the same kind (core's currency).
 */
function coinDrop() {
  const dens = S.hb.currencies;
  const pick = dens.some((c) => c.key === 'gp') ? 'gp' : dens[0]?.key;
  return `<details class="coin-drop" data-sync="add-coins"><summary class="add-inline" title="Add coins: they join a stack of the same kind">${icon('coins')} Coins</summary>
    <div class="stat-menu coin-menu" popover="manual" data-align="left">
      <div class="coin-line"><input class="coin-qty" type="number" min="1" step="1" value="10" aria-label="How many" />
        <select class="coin-den" aria-label="Denomination">${dens.map((c) => `<option value="${esc(c.key)}"${c.key === pick ? ' selected' : ''}>${esc(coinLabel(c))}</option>`).join('')}</select></div>
      <label class="coin-noxp" title="Gold that has given its XP already, or never will"><input type="checkbox" class="coin-noxp-box" /> No XP</label>
      <div class="item-card-attack-row coin-add-row"><a class="item-card-attack" data-action="addCoins">${icon('plus')} Add</a></div>
    </div></details>`;
}

function inventoryTab(ctx) {
  const table = (rows) => `<table class="inventory-table"><thead><tr><th class="col-name"></th><th class="col-qty" title="Quantity">#</th>${slotMode() ? '<th class="col-weight" title="Gear slots">Slots</th>' : `<th class="col-weight" title="Weight">${icon('weight-hanging')}</th>`}<th class="col-state">State</th></tr></thead>
    <tbody>${rows.map(inventoryRow).join('') || '<tr class="inventory-empty"><td colspan="4"><p class="empty-hint">Nothing here.</p></td></tr>'}</tbody></table>`;
  const t = ctx.treasure;
  const coins = Object.entries(t.coins ?? {}).map(([k, n]) => `${n} ${esc(k)}`).join(' · ');
  const add = ed() ? `${itemDrop()}${coinDrop()}` : '';
  // With encumbrance rules, the bars lead the tab and carry the load; without, the head shows the weight.
  const bars = encumbranceBars(ctx.encumbrance);
  return tab('inventory', `<div class="inventory-block">${bars}<div class="block-head"><h3 class="block-title">Inventory${add}</h3><span class="carried-weight">${slotMode() || bars ? '' : `Carried Weight: ${ctx.carriedWeight}`}${encumbranceLine(ctx.encumbrance) && !ctx.encumbrance.bars?.length ? `<span class="encumbrance-line${ctx.encumbrance.over ? ' over-capacity' : ''}" title="Encumbrance (Home Brew)">${slotMode() ? '' : ' · '}${esc(encumbranceLine(ctx.encumbrance))}</span>` : ''}</span></div>
    <div class="treasure-line"><span>Treasure: ${t.worth} gp${coins ? ` (${coins})` : ''}</span><span title="Treasure still owed as XP">XP owed: ${t.unawardedXp}</span></div>
    <div class="inventory-columns"><div class="inventory-col" data-drop-target="readied"><h4 class="inventory-col-title">Readied</h4>${table(ctx.readiedItems)}</div>
      <div class="inventory-col" data-drop-target="stowed"><h4 class="inventory-col-title">Stowed</h4>${table(ctx.stowedItems)}</div>
      <div class="inventory-col" data-drop-target="dropped"><h4 class="inventory-col-title">Dropped</h4>${table(ctx.droppedItems)}</div></div></div>`);
}

function detailsTab(ctx) {
  const d = S.doc.data;
  return tab('details', `<div class="awarded-xp"><label class="field-label">Awarded XP</label><input class="awarded-xp-input" type="number" data-field="xp.pending" value="${d.xp?.pending ?? 0}" data-dtype="Number"${dis(ed())} />
      ${ed() ? `<button type="button" class="wr-button distribute" data-action="distributeXP">${icon('share-nodes')} Distribute</button>` : ''}</div>
    <div class="awarded-xp"><label class="field-label" title="B/X: -20, -10, 0, +5 or +10 by the prime requisite">Prime Requisite</label><input class="awarded-xp-input" type="number" step="5" data-field="xp.primeRequisite" value="${d.xp?.primeRequisite ?? 0}" data-dtype="Number"${dis(ed())} /><span class="hint">% XP, applied when Awarded XP is distributed</span></div>
    <div class="refresh-block"><div class="block-head"><h3 class="block-title">Refresh</h3></div><p class="hint">Restore everything on a refresh period: resources, limited-use abilities, and spell slots, pools and prepared spells.</p>
      ${ctx.activePeriods.length ? `<span class="period-refresh">${ctx.activePeriods.map((p) => `<a class="pr-btn" data-action="refreshPeriod" data-period="${esc(p.key)}">${esc(p.label)}</a>`).join('')}</span>` : '<p class="empty-hint">Nothing on a refresh period.</p>'}</div>
    <div class="refresh-block"><div class="block-head"><h3 class="block-title">Movement</h3></div><div class="awarded-xp"><label class="field-label" title="Unencumbered: encumbrance slows it">Base speed</label><input class="awarded-xp-input" type="number" data-field="movement.base" value="${d.movement?.base ?? 120}" data-dtype="Number"${dis(ed())} /><span class="hint">feet per exploration turn</span></div>${encumbranceLine(D().encumbrance) ? `<p class="hint movement-encumbrance${D().encumbrance.over ? ' over-capacity' : ''}">Encumbered: ${esc(encumbranceLine(D().encumbrance))}</p>` : ''}${D().speeds ? `<p class="hint movement-speeds">${D().speeds.rules === 'dolmenwood' ? `Speed ${D().speeds.speed}: ` : ''}${esc(speedsLine(D().speeds))}</p>` : ''}</div>
    <div class="refresh-block markdown-edit"><div class="block-head"><h3 class="block-title">Notes</h3></div>
      ${S.editingNotes ? `<textarea data-field="notes"${dis(ed())}>${esc(d.notes ?? '')}</textarea>` : `<div class="markdown-view" data-md-view="${esc(d.notes ?? '')}"></div>`}
      ${ed() ? `<a class="md-toggle" data-action="toggleNotes">${S.editingNotes ? 'Done' : `${icon('edit')} Edit`}</a>` : ''}</div>`);
}

function effectsTab() {
  // An item's effect is edited on the item from here (core's editor takes an item the sheet holds: TM ADR 0130);
  // a status's in Campaign settings.
  const opts = { editable: ed(), item: itemById, itemName: shownName, skipToggleable: true };
  const editOn = (name) => `<a class="effect-control" data-action="effectEdit" title="Edit it on ${esc(name)}">${icon('edit')}</a>`;
  // Toggleable item effects, on or off (one switched off isn't among those that apply, so it's listed here).
  const toggleRow = (t) => `<li class="effect-row effect-toggle-row${t.available ? '' : ' is-waiting'}" data-effect-id="${esc(t.effectId)}" data-parent-id="${esc(t.documentId)}"><span class="effect-img">${icon('sparkles')}</span><span class="effect-name">${esc(t.name)}</span>
    <span class="effect-source">${esc(t.documentName)}</span><span class="effect-duration">${esc(t.on ? 'On' : t.available ? 'Off' : (t.why ?? 'Off'))}</span>
    <span class="effect-controls">${toggleSwitch(t)}${ed() ? editOn(t.documentName) : ''}</span></li>`;
  // A class's or ancestry's ability templates aren't offered (core: `passesEffects: false`, TM F103).
  const shown = S.toggles;
  const toggles = shown.length ? `<div class="effects-section"><div class="effects-section-header"><h3 class="block-title">Switchable</h3></div>
    <ul class="effects-list">${shown.map(toggleRow).join('')}</ul></div>` : '';
  return tab('effects', `<div class="effects-manager">${activeSection(S.doc, opts, "An item's effects apply while its holder has it equipped or carried, as each says. Editing one here changes the item.")}${toggles}${inactiveSection(S.doc, opts)}</div>`);
}

// ---------------------------------------------------------------- render
/** Notes shown as the app draws Markdown, so their embeds (@save[spell], @damage[1d6] …) are buttons. */
async function renderMarkdown(root) {
  for (const el of root.querySelectorAll('[data-md-view]')) {
    const text = el.dataset.mdView;
    if (!text) { el.innerHTML = '<p class="empty-hint">Nothing written yet.</p>'; continue; }
    try { el.innerHTML = await tavern.markdown.render(text); } catch { el.textContent = text; }
  }
}

/**
 * What a spell's text reads as it's cast from this casting system: the cast card's source (rules.mjs castAction), so its
 * embeds on the sheet roll with the spell's level and the casting's level and find the spell's effects (TM F72).
 */
function spellSource(spell, castingId) {
  const vars = formulaVars(S.doc, spell);
  const summary = D().casting?.[castingId];
  return cardSource(spell.id, { ...vars, level: Number(spell.data.level) || 1, casterlevel: summary?.castingLevel || vars.casterlevel });
}

/**
 * A spell card's description, drawn when the card opens (not every spell's on every redraw; each redraw makes new
 * cards, so its numbers follow the character). An unidentified spell's text is drawn but never acts.
 */
function renderSpellCards(root) {
  const draw = async (d) => {
    const el = d.querySelector('[data-md-static]');
    if (!d.open || !el || el.dataset.drawn) return;
    el.dataset.drawn = '1';
    const text = el.dataset.mdStatic;
    if (!text) { el.innerHTML = '<p class="empty-hint">No description.</p>'; return; }
    const spell = itemById(el.dataset.spellId);
    const castingId = el.closest('[data-casting-id]')?.dataset.castingId;
    const opts = spell && revealed(spell) && castingId ? { source: spellSource(spell, castingId) } : { embeds: false };
    try { el.innerHTML = await tavern.markdown.render(text, opts); } catch { el.textContent = text; }
  };
  for (const d of root.querySelectorAll('.spell-card-detail')) {
    d.addEventListener('toggle', () => draw(d));
    draw(d);
  }
}

function render() {
  if (!S.doc) return;
  const root = $root();
  const open = openSyncs(root);
  const keep = root.querySelector('section.tab.active')?.scrollTop ?? 0;
  const favScroll = root.querySelector('.favorites')?.scrollTop ?? 0;
  const ctx = context();
  root.innerHTML = header(ctx) + tabsNav(ctx) + coreTab(ctx) + abilitiesTab(ctx) + (skillSystems().length ? skillsTab() : '') + (ctx.magicSections.length ? magicTab(ctx) : '') + inventoryTab(ctx) + detailsTab(ctx) + effectsTab()
    + levelUpPanel({ name: S.doc.name, hb: S.hb, ed: ed(), skills: skillSystems(), skillRow });
  const panelBody = S.lvlScroll; // the level-up panel keeps its scroll across redraws
  if (panelBody !== undefined) { const b = root.querySelector('.lvl-body'); if (b) b.scrollTop = panelBody; }
  restoreSyncs(root, open);
  wirePopovers(root);
  loadPictures(root);
  renderMarkdown(root);
  renderSpellCards(root);
  const active = root.querySelector('section.tab.active');
  if (active) active.scrollTop = keep;
  const fav = root.querySelector('.favorites');
  if (fav) fav.scrollTop = favScroll;
  for (const d of root.querySelectorAll('.ability-group')) {
    d.addEventListener('toggle', () => { const k = `${d.dataset.panel}:${d.dataset.category}`; if (d.open) S.collapsedCats.delete(k); else S.collapsedCats.add(k); });
  }
}

// ---------------------------------------------------------------- category drag (layout)
// Categories aren't documents, so this is the page's own drag, inside the sheet: a header dropped
// above or below another category, or into a column's empty space.
let draggingCat = null;
const clearCatMarks = () => { for (const el of document.querySelectorAll('.cat-drop-before, .cat-drop-after, .cat-drop-end')) el.classList.remove('cat-drop-before', 'cat-drop-after', 'cat-drop-end'); };
/** Where a category dropped at this point goes: its column, and the category it goes before (null: the end). */
function catDropSpot(e) {
  const col = e.target.closest?.('.ability-column');
  if (!col) return null;
  const groups = [...col.querySelectorAll(':scope > .ability-group')].filter((g) => g.dataset.category !== draggingCat);
  const next = groups.find((g) => { const r = g.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }) ?? null;
  return { col, next };
}
document.addEventListener('dragstart', (e) => {
  const h = e.target.closest?.('[data-cat-drag]');
  if (!h) return;
  draggingCat = h.dataset.catDrag;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggingCat);
  h.closest('.ability-group')?.classList.add('is-dragging');
});
document.addEventListener('dragover', (e) => {
  if (draggingCat === null) return;
  const spot = catDropSpot(e);
  clearCatMarks();
  if (!spot) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (spot.next) spot.next.classList.add('cat-drop-before'); else spot.col.classList.add('cat-drop-end');
});
document.addEventListener('drop', (e) => {
  if (draggingCat === null) return;
  const spot = catDropSpot(e);
  if (!spot) return;
  e.preventDefault();
  const cols = [...document.querySelectorAll('.ability-column')].map((c) => [...c.querySelectorAll(':scope > .ability-group')].map((g) => g.dataset.category).filter((n) => n !== draggingCat));
  const i = Number(spot.col.dataset.column) || 0;
  const at = spot.next ? cols[i].indexOf(spot.next.dataset.category) : cols[i].length;
  cols[i].splice(at < 0 ? cols[i].length : at, 0, draggingCat);
  saveOsrFlags({ abilityColumns: cols });
});
// A skill system's header drags it: before or after another, to a column's end, or to the tab's end.
let draggingSys = null;
function sysDropSpot(e) {
  const area = e.target.closest?.('.sk-tab');
  if (!area) return null;
  const box = e.target.closest('.skill-system');
  if (box && box.dataset.itemId !== draggingSys) { const r = box.getBoundingClientRect(); return { box, after: e.clientY > r.top + r.height / 2 }; }
  const col = e.target.closest('.sk-column');
  return col ? { col } : { end: true };
}
const clearSysMarks = () => { for (const el of document.querySelectorAll('.sk-drop-before, .sk-drop-after, .sk-drop-end')) el.classList.remove('sk-drop-before', 'sk-drop-after', 'sk-drop-end'); };
document.addEventListener('dragstart', (e) => {
  const h = e.target.closest?.('[data-sys-drag]');
  if (!h) return;
  draggingSys = h.dataset.sysDrag;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggingSys);
  h.closest('.skill-system')?.classList.add('is-dragging');
});
document.addEventListener('dragover', (e) => {
  if (draggingSys === null) return;
  const spot = sysDropSpot(e);
  clearSysMarks();
  if (!spot) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (spot.box) spot.box.classList.add(spot.after ? 'sk-drop-after' : 'sk-drop-before');
  else (spot.col ?? document.querySelector('.sk-tab'))?.classList.add('sk-drop-end');
});
document.addEventListener('drop', (e) => {
  if (draggingSys === null) return;
  const spot = sysDropSpot(e);
  if (!spot) return;
  e.preventDefault();
  const all = drawnSkillLayout();
  const me = all.find((x) => x.id === draggingSys);
  const list = all.filter((x) => x.id !== draggingSys);
  if (!me) return;
  let at = list.length;
  if (spot.box) {
    const i = list.findIndex((x) => x.id === spot.box.dataset.itemId);
    if (i >= 0) { at = spot.after ? i + 1 : i; if (!list[i].wide) me.col = list[i].col; }
  } else if (spot.col) {
    // The end of that column: after the last system of its band.
    const ids = [...spot.col.closest('.sk-columns').querySelectorAll('.skill-system')].map((b) => b.dataset.itemId).filter((id) => id !== draggingSys);
    const last = Math.max(-1, ...ids.map((id) => list.findIndex((x) => x.id === id)));
    if (last >= 0) at = last + 1;
    me.col = Number(spot.col.dataset.col) || 0;
  }
  list.splice(at, 0, me);
  saveOsrFlags({ skillLayout: list });
});
document.addEventListener('dragend', () => {
  draggingSys = null;
  clearSysMarks();
  for (const el of document.querySelectorAll('.skill-system.is-dragging')) el.classList.remove('is-dragging');
  draggingCat = null;
  clearCatMarks();
  for (const el of document.querySelectorAll('.ability-group.is-dragging')) el.classList.remove('is-dragging');
});

// ---------------------------------------------------------------- actions
const itemOf = (el) => itemById(el.closest('[data-item-id]')?.dataset.itemId);
/** Fold the header's Class menu (it stays open across redraws otherwise): the level-up panel takes its place. */
const closeClassMenu = () => { for (const d of document.querySelectorAll('#sheet details[data-sync="class-menu"][open]')) d.open = false; };
const summaryOf = (el) => D().casting?.[el.closest('[data-casting-id]')?.dataset.castingId] ?? null;
const closeCard = (el) => { const d = el.closest('details'); if (d && d.querySelector(':scope > [popover]')) d.open = false; };
const resourceMax = (r) => (Number(r.data.max) || 0) + (D().resourceBonuses?.[normalizeSlug(r.data.identifier || r.name)]?.value ?? 0);
const writeCastings = (holderId, castings) => guard(tavern.documents.update(holderId, { data: { castings } }));

const ACTIONS = {
  tab: (el) => { S.tab = el.dataset.tab; render(); },
  toggleNotes: () => { S.editingNotes = !S.editingNotes; render(); },
  editItem: (el) => { closeCard(el); const it = itemOf(el); if (it) tavern.sheet.open(it.id).catch(() => undefined); },
  editImage: async () => { if (!ed()) return; const p = await tavern.assets.pick({ current: S.doc.data.img || undefined }); if (p) setPath(S.doc.id, 'img', p); },
  deleteItemConfirm: async (el) => {
    closeCard(el);
    const it = itemOf(el);
    if (!it) return;
    if (await tavern.ui.confirm(`Delete **${shownName(it)}**?${it.type === 'osr.container' ? ' Its contents go with it.' : it.type === 'osr.class' || it.type === 'osr.ancestry' ? ' The abilities and skill systems it grants go with it.' : ''}`, { ok: 'Delete' })) guard(tavern.documents.delete(it.id));
  },
  // Split a stack in two (ui/split-stack.html chooses the sizes); the rules make the new stack beside it.
  splitItem: async (el, e) => {
    // Anchored where the card was (it closes first): the click, else the link's middle.
    const box = el.getBoundingClientRect();
    const at = { x: e?.clientX || box.left + box.width / 2, y: e?.clientY || box.top + box.height / 2 };
    closeCard(el);
    const it = itemOf(el);
    const quantity = Math.trunc(Number(it?.data?.quantity) || 0);
    if (!it || quantity < 2) return;
    const r = await guard(tavern.ui.dialog({ page: 'ui/split-stack.html', style: 'popover', at, data: { name: shownName(it), quantity } }));
    const amount = Math.trunc(Number(r?.amount) || 0);
    if (amount >= 1 && amount < quantity) runAction('split-stack', { itemId: it.id, amount });
  },
  createItem: async (el) => {
    const type = el.dataset.type;
    const label = { 'osr.resource': 'Resource', 'osr.ability': 'Ability', 'osr.item': 'Item', 'osr.weapon': 'Weapon', 'osr.armor': 'Armor', 'osr.ammunition': 'Ammunition', 'osr.container': 'Container', 'osr.treasure': 'Treasure' }[type] ?? 'Item';
    const data = type === 'osr.weapon' ? { qualities: { melee: true }, state: 'carried' } : {};
    const id = await guard(tavern.documents.create({ type, name: `New ${label}`, data }));
    if (typeof id === 'string') tavern.sheet.open(id).catch(() => undefined);
  },
  // "+ Add" on the Inventory tab: choose what kind of thing and name it. Coins have their own button.
  // From the + Add dropdown: stowed, named (or "New …"), and its sheet opened. The menu closes and resets.
  newItem: async (el) => {
    const menu = el.closest('.item-menu');
    if (!menu) return;
    const typeEl = menu.querySelector('.new-type');
    const nameEl = menu.querySelector('.new-name');
    const type = NEW_ITEM_KINDS.some(([k]) => k === typeEl?.value) ? typeEl.value : 'osr.item';
    const label = NEW_ITEM_KINDS.find(([k]) => k === type)?.[1] ?? 'Item';
    const name = String(nameEl?.value || '').trim() || `New ${label}`;
    if (nameEl) nameEl.value = '';
    const d = menu.closest('details');
    if (d) d.open = false;
    const data = { state: 'carried', ...(type === 'osr.weapon' ? { qualities: { melee: true } } : {}) };
    const id = await guard(tavern.documents.create({ type, name, data }));
    if (typeof id === 'string') tavern.sheet.open(id).catch(() => undefined);
  },
  // Coins come from core's currency (TM ADR 0157): they join a stack of the same kind (same XP state,
  // not dropped), named as Home Brew calls them ("Gold (gp)").
  // From the Coins dropdown: stowed, Earns XP unless No XP is ticked. The menu closes and resets.
  addCoins: (el) => {
    const menu = el.closest('.coin-menu');
    if (!menu) return;
    const qty = menu.querySelector('.coin-qty');
    const n = Math.trunc(Number(qty?.value));
    if (!(n > 0)) return toast('How many coins?');
    const den = menu.querySelector('.coin-den')?.value || 'gp';
    const noXp = menu.querySelector('.coin-noxp-box');
    const state = noXp?.checked ? 'earned' : 'found';
    if (qty) qty.value = '10';
    if (noXp) noXp.checked = false;
    const d = menu.closest('details');
    if (d) d.open = false;
    guard(tavern.currency.award(S.doc.id, n, den, { reason: 'award', state }));
  },
  toggleClassActive: (el) => { const it = itemOf(el); if (it) guard(tavern.documents.update(it.id, [{ op: 'set', path: 'active', value: it.data.active === false }, { op: 'set', path: 'effectsOn', value: it.data.active === false }])); },
  levelUpClass: async (el) => {
    const it = itemOf(el);
    if (!it) return;
    closeClassMenu();
    const r = await runAction('levelup', { itemId: it.id });
    if (r && !r.error) { LV.open = it.id; LV.picks = {}; render(); }
  },
  // ---- the level-up panel (ui/levelup.js): its choices go through the rules' levelup-step
  lvlOpen: (el) => { LV.open = el.closest('[data-item-id]')?.dataset.itemId ?? null; closeClassMenu(); render(); },
  lvlHide: () => { LV.open = null; render(); },
  lvlRoll: (el) => runAction('levelup-step', { itemId: LV.open, key: el.dataset.key, bonus: Number(LV.bonus[el.dataset.key]) || 0 }),
  lvlPick: (el) => {
    const k = el.dataset.key;
    const rec = LV.recs[LV.open];
    const st = rec?.steps?.find((s) => s.key === k);
    if (!st) return;
    const max = st.kind === 'choose' ? st.count : Math.max(0, st.times - (rec.partials?.[k]?.used ?? 0));
    const cur = LV.picks[k] ?? [];
    LV.picks[k] = cur.includes(el.dataset.link) ? cur.filter((x) => x !== el.dataset.link) : cur.length < max ? [...cur, el.dataset.link] : cur;
    render();
  },
  lvlKeep: async (el) => {
    const k = el.dataset.key;
    const r = await runAction('levelup-step', { itemId: LV.open, key: k, picks: LV.picks[k] ?? [] });
    if (r && !r.error) delete LV.picks[k];
  },
  lvlEither: async (el) => {
    const k = el.dataset.key;
    const how = el.dataset.how;
    if (how === 'finish' && !(await tavern.ui.confirm('Finish this choice with what you have? The rest is given up.', { ok: 'Finish' }))) return;
    const r = await runAction('levelup-step', { itemId: LV.open, key: k, how, picks: how === 'pick' ? LV.picks[k] ?? [] : [], bonus: Number(LV.bonus[k]) || 0 });
    if (r && !r.error && how === 'pick') delete LV.picks[k];
  },
  lvlSkip: async (el) => {
    if (!(await tavern.ui.confirm('Skip this choice? Nothing comes of it.', { ok: 'Skip' }))) return;
    runAction('levelup-step', { itemId: LV.open, key: el.dataset.key, skip: true });
  },
  lvlDone: async () => { const r = await runAction('levelup-close', { itemId: LV.open }); if (r && !r.error) { LV.open = null; render(); } },
  distributeXP: () => runAction('distribute'),
  rollCheck: async (el) => {
    const key = el.dataset.ability;
    const r = await tavern.ui.dialog({
      title: `${ABILITIES[key]} check`, body: checkRulesHint(S.hb.checkRules), fields: [{ type: 'number', key: 'modifier', label: 'Modifier (+ easier, − harder)', default: 0 }],
      buttons: [{ id: 'roll', label: 'Roll', kind: 'primary' }],
    });
    if (!r?.button) return;
    runAction('ability-check', { ability: key, modifier: Number(r.values.modifier) || 0 });
  },
  // From a save's dropdown: its modifier and ticked bonuses, then the menu closes (reset for next time).
  // A skill: the die rolls it as it stands; its menu's Roll with what's chosen there.
  rollSkill: (el) => runAction('skill-roll', { itemId: el.closest('[data-item-id]')?.dataset.itemId, key: el.closest('[data-skill-key]')?.dataset.skillKey ?? '' }),
  rollSkillMenu: (el) => {
    const menu = el.closest('.sk-menu');
    if (!menu) return;
    const which = menu.querySelector('.sk-which');
    const args = {
      itemId: el.closest('[data-item-id]')?.dataset.itemId,
      key: which ? which.value : el.closest('[data-skill-key]')?.dataset.skillKey ?? '',
      attribute: menu.querySelector('.sk-attr-pick')?.value || undefined,
      dc: menu.querySelector('.sk-dc')?.value || undefined,
      modifier: Number(menu.querySelector('.sk-mod')?.value) || 0,
    };
    const mod = menu.querySelector('.sk-mod');
    if (mod) mod.value = '0';
    const d = menu.closest('details');
    if (d) d.open = false;
    runAction('skill-roll', args);
  },
  skillSpend: (el) => {
    const id = el.closest('[data-item-id]')?.dataset.itemId;
    if (!id) return;
    if (spending.has(id)) spending.delete(id); else spending.add(id);
    for (const d of document.querySelectorAll('#sheet .sk-sys-detail[open]')) d.open = false;
    render();
  },
  skillRank: (el) => {
    if (el.classList.contains('is-off')) return;
    runAction('skill-rank', { itemId: el.closest('[data-item-id]')?.dataset.itemId, key: el.closest('[data-skill-key]')?.dataset.skillKey, delta: Number(el.dataset.delta) });
  },
  rollSave: (el) => {
    const menu = el.closest('.save-menu');
    if (!menu) return;
    const key = menu.dataset.save;
    const mod = menu.querySelector('.save-mod');
    const boxes = [...menu.querySelectorAll('.save-opt-box')];
    const args = { key, mode: el.dataset.mode === 'magic' ? 'magic' : 'standard', modifier: Number(mod?.value) || 0, optional: boxes.filter((b) => b.checked).map((b) => Number(b.dataset.opt)) };
    if (mod) mod.value = '0';
    for (const b of boxes) b.checked = false;
    const d = menu.closest('details');
    if (d) d.open = false;
    runAction('save', args);
  },
  rollWeapon: async (el) => {
    closeCard(el);
    const it = itemOf(el);
    if (!it) return;
    if (el.dataset.quick === 'true') {
      if (await combatAttack(it, { quick: true })) return;
      return runAction('weapon', { itemId: it.id, quick: true });
    }
    const w = it.data;
    const modes = WEAPON_MODES.filter((m) => w.qualities?.[m]);
    if (!modes.length) return toast(`${it.name} has no attack mode.`);
    const slug = normalizeSlug(w.missile?.weaponId || it.name);
    const ammo = allItems().filter((a) => a.type === 'osr.ammunition' && (a.data.quantity ?? 0) > 0 && (a.data.weaponDamages ?? []).some((r) => normalizeSlug(r.weaponId) === slug));
    if (modes.length === 1 && modes[0] === 'missile' && !ammo.length) return toast(`No ammunition fits ${it.name}.`);
    const fields = [];
    if (modes.length > 1) fields.push({ type: 'radio', key: 'mode', label: 'Mode', options: modes.map((m) => ({ value: m, label: WEAPON_QUALITIES[m] })), default: modes.includes(w.selectedMode) ? w.selectedMode : modes[0] });
    if (ammo.length) fields.push({ type: 'select', key: 'ammo', label: 'Ammunition', options: ammo.map((a) => ({ value: a.id, label: `${shownName(a)} (${a.data.quantity})` })), default: ammo.some((a) => a.id === w.selectedAmmo) ? w.selectedAmmo : ammo[0].id });
    fields.push({ type: 'number', key: 'modifier', label: 'Modifier', default: 0 });
    const r = await tavern.ui.dialog({ title: `${it.name}: Attack`, fields, buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'roll', label: 'Roll', kind: 'primary' }] });
    if (r?.button !== 'roll') return;
    const chosen = { mode: r.values.mode ?? modes[0], ammoId: r.values.ammo ?? '', modifier: Number(r.values.modifier) || 0 };
    if (await combatAttack(it, chosen)) return;
    runAction('weapon', { itemId: it.id, quick: false, ...chosen });
  },
  selectAmmo: (el) => { const it = itemOf(el); if (it) setPath(it.id, 'selectedAmmo', el.dataset.ammoId ?? ''); },
  selectWeaponMode: (el) => { const it = itemOf(el); if (it) setPath(it.id, 'selectedMode', el.dataset.mode); },
  useAbility: async (el) => {
    const it = itemOf(el);
    if (!it) return;
    const a = it.data;
    if (D().abilityUses?.[it.id] !== undefined && (a.uses?.value ?? 0) <= 0) return toast(`${it.name} has no uses left.`);
    const resources = allItems().filter((i) => i.type === 'osr.resource').map((r) => ({ id: r.id, slug: r.data.identifier || r.name, name: r.name }));
    const costs = (a.costs ?? []).filter((c) => c.slug);
    let resourceId = '';
    if (a.costMode === 'choice' && costs.length >= 2) {
      const opts = costs.map((c) => ({ c, r: resources.find((x) => normalizeSlug(x.slug) === normalizeSlug(c.slug)) })).filter((o) => o.r);
      if (!opts.length) return toast(`No resource "${costs[0].slug}".`);
      const r = await tavern.ui.dialog({ title: `${it.name}: pay with`, body: 'Choose which resource to spend.', buttons: opts.map((o) => ({ id: o.r.id, label: `${o.r.name} (${o.c.amount})` })) });
      if (!r?.button) return;
      resourceId = r.button;
    }
    runAction('ability', { itemId: it.id, resources, resourceId });
  },
  toggleAbility: (el) => { const it = itemOf(el); if (it) guard(tavern.documents.update(it.id, [{ op: 'set', path: 'active', value: !it.data.active }, { op: 'set', path: 'effectsOn', value: !it.data.active }])); },
  toggleFavorite: (el) => { const it = itemOf(el); if (it) setPath(it.id, 'favorite', !it.data.favorite); },
  setItemState: (el) => {
    const it = itemOf(el);
    const state = el.dataset.state;
    closeCard(el);
    if (it && state) setItemState(it, state);
  },
  toggleContainer: (el) => { const id = el.closest('[data-item-id]')?.dataset.itemId; if (!id) return; if (S.collapsedContainers.has(id)) S.collapsedContainers.delete(id); else S.collapsedContainers.add(id); render(); },
  adjustResource: (el) => { const it = itemOf(el); if (it) setPath(it.id, 'value', Math.max(0, Math.min(resourceMax(it), (Number(it.data.value) || 0) + (Number(el.dataset.delta) || 0)))); },
  refreshResource: (el) => { closeCard(el); const it = itemOf(el); if (it) setPath(it.id, 'value', resourceMax(it)); },
  refreshPeriod: (el) => runAction('refresh', { period: el.dataset.period }),
  castSpell: (el) => { const it = itemOf(el); const s = summaryOf(el); if (it && s) runAction('cast', { itemId: it.id, castingId: s.key }); },
  learnSpell: (el) => { const it = itemOf(el); const castingId = el.closest('[data-casting-id]')?.dataset.castingId; if (it && castingId) runAction('learn', { itemId: it.id, castingId }); },
  prepareSpell: (el) => { const it = itemOf(el); const s = summaryOf(el); if (it && s) prepareInto(s, it); },
  unprepareSpell: (el) => {
    const it = itemOf(el);
    const s = summaryOf(el);
    if (!it || !s) return;
    const castings = castingsOf(itemById(s.holderId));
    const e = castings[s.id];
    const slug = spellSlug(it);
    const lvl = Number(it.data.level) || 1;
    for (let i = e.prepared.length - 1; i >= 0; i--) { const p = e.prepared[i]; if (p.slug === slug && p.slotLevel === lvl && !p.used) { e.prepared.splice(i, 1); break; } }
    writeCastings(s.holderId, castings);
  },
  toggleKnown: (el) => {
    const it = itemOf(el);
    const s = summaryOf(el);
    if (!it || !s || s.method.acquisition !== 'known') return;
    const castings = castingsOf(itemById(s.holderId));
    const e = castings[s.id];
    const slug = spellSlug(it);
    const lvl = Number(it.data.level) || 1;
    const at = e.knownSpells.indexOf(slug);
    if (at >= 0) e.knownSpells.splice(at, 1);
    else {
      const count = allItems().filter((i) => i.type === 'osr.spell' && (Number(i.data.level) || 1) === lvl && e.knownSpells.includes(spellSlug(i))).length;
      if (count >= (s.knownMax[lvl - 1] ?? 0)) return toast(`No more level ${lvl} spells can be known.`);
      e.knownSpells.push(slug);
    }
    writeCastings(s.holderId, castings);
  },
  // Granted systems: each grant of a spell adds a copy (and its uses).
  grantSpell: (el) => {
    const it = itemOf(el);
    const s = summaryOf(el);
    if (!it || !s || s.method.acquisition !== 'granted') return;
    const castings = castingsOf(itemById(s.holderId));
    const e = castings[s.id];
    const slug = spellSlug(it);
    if (Number(el.dataset.delta) > 0) e.knownSpells.push(slug);
    else { const at = e.knownSpells.lastIndexOf(slug); if (at >= 0) e.knownSpells.splice(at, 1); }
    writeCastings(s.holderId, castings);
  },
  // Per-spell systems: spend or restore one use by hand (a fairy noble's regrant, a GM's ruling).
  adjustSpellUse: (el) => {
    const it = itemOf(el);
    const s = summaryOf(el);
    if (!it || !s || s.method.resource !== 'perSpell') return;
    const castings = castingsOf(itemById(s.holderId));
    const e = castings[s.id];
    const u = spellUseState(s, e, it);
    const used = Math.max(0, Math.min(u.max, u.used + (Number(el.dataset.delta) || 0)));
    e.spellUses = { ...e.spellUses, [u.slug]: { used, level: u.level, at: s.castingLevel } };
    writeCastings(s.holderId, castings);
  },
  adjustSlot: (el) => {
    const s = summaryOf(el);
    if (!s) return;
    const lvl = Number(el.dataset.level);
    const castings = castingsOf(itemById(s.holderId));
    const e = castings[s.id];
    const used = SPELL_LEVELS.map((_, i) => Number(e.slotsUsed[i]) || 0);
    used[lvl - 1] = Math.max(0, Math.min(s.slotsMax[lvl - 1] ?? 0, used[lvl - 1] + (Number(el.dataset.delta) || 0)));
    e.slotsUsed = used;
    writeCastings(s.holderId, castings);
  },
  adjustPool: (el) => {
    const s = summaryOf(el);
    if (!s) return;
    const castings = castingsOf(itemById(s.holderId));
    const e = castings[s.id];
    e.pool.used = Math.max(0, Math.min(s.poolMax, e.pool.used + (Number(el.dataset.delta) || 0)));
    writeCastings(s.holderId, castings);
  },
  openPrepareLookup: (el) => { const s = summaryOf(el); const lvl = Number(el.dataset.level); if (s && lvl) openPrepareLookup(s.key, lvl); },
  openLearnedSpells: (el) => { closeCard(el); const s = summaryOf(el); if (s) openLearnedSpells(s.key); },
  effectCreate: (el, e) => editEffect(null, e),
  effectEdit: (el, e) => { const r = el.closest('[data-effect-id]'); editEffect(r?.dataset.effectId, e, r?.dataset.parentId); },
  effectDelete: async (el) => {
    const id = el.closest('[data-effect-id]')?.dataset.effectId;
    if (id && await tavern.ui.confirm('Delete this effect?', { ok: 'Delete' })) guard(tavern.effects.remove(S.doc.id, id));
  },
  effectSwitch: (el) => switchOwnEffect(S.doc, el),
  toggleItemEffect: async (el) => {
    const { toggleItem, toggleEffect, on } = el.dataset;
    if (!toggleItem || !toggleEffect) return;
    await guard(tavern.effects.toggle(toggleItem, toggleEffect, on !== 'true'));
    loadToggles();
  },
};

/** Prepare one copy of a spell into an empty slot of its level (helpers/magic.mjs prepareInto). */
function prepareInto(summary, spell) {
  if (!isPreparing(summary.method)) return false;
  if (!revealed(spell)) return false;
  const items = allItems();
  const castings = castingsOf(itemById(summary.holderId));
  const e = castings[summary.id];
  if (!spellAvailability(summary, e, spell, heldSpellSlugs(items)).available) { toast(`${spell.name} isn't available to prepare.`); return false; }
  const lvl = Number(spell.data.level) || 1;
  if (emptySlotCount(summary, e, lvl) < 1) { toast(`No empty level ${lvl} slot for ${spell.name}.`); return false; }
  e.prepared.push({ spellId: spell.id, slug: spellSlug(spell), slotLevel: lvl, used: false });
  writeCastings(summary.holderId, castings);
  return true;
}

/** The Spell Lookup window: spells preparable into a slot of `level`; picking one prepares a copy. */
function openPrepareLookup(castingId, level) {
  const body = () => {
    const summary = D().casting?.[castingId];
    if (!summary) return '<p class="empty-hint">That casting system is gone.</p>';
    const items = allItems();
    const e = castingOf(summary);
    const held = heldSpellSlugs(items);
    const tagInfo = new Map(S.hb.tags.map((t) => [t.key, t]));
    const seen = new Set();
    const rows = items.filter((s) => s.type === 'osr.spell' && (Number(s.data.level) || 1) === level && revealed(s) && spellAvailability(summary, e, s, held).available)
      .filter((s) => { const k = spellSlug(s); if (seen.has(k)) return false; seen.add(k); return true; })
      .map((s) => { const labels = visibleTagLabels(e, s, tagInfo); return { s, labels, tags: labels.join(', '), count: e.prepared.filter((p) => p.slug === spellSlug(s) && p.slotLevel === level).length }; })
      .sort((a, b) => a.s.name.localeCompare(b.s.name));
    const row = (r) => `<a class="lookup-row" data-action="pick" data-spell-id="${r.s.id}" data-search="${esc(`${r.s.name} ${r.tags}`.toLowerCase())}">${picture(r.s.data.img, 'osr.spell', 'spell-img', 24)}<span class="lookup-info"><span class="lookup-name">${esc(r.s.name)}</span>${r.tags ? `<span class="lookup-tags">${esc(r.tags)}</span>` : ''}</span>${r.count ? `<span class="lookup-count">&times;${r.count}</span>` : ''}</a>`;
    // Group by school/sphere when any spell has one; a spell with several appears under each.
    let list;
    if (!rows.length) list = '<p class="empty-hint">No spells can be prepared at this level.</p>';
    else if (!rows.some((r) => r.labels.length)) list = rows.map(row).join('');
    else {
      const groups = new Map();
      for (const r of rows) for (const g of (r.labels.length ? r.labels : [OTHER_GROUP])) { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
      const names = [...groups.keys()].sort((a, b) => (a === OTHER_GROUP) - (b === OTHER_GROUP) || a.localeCompare(b));
      list = names.map((g) => `<details class="lookup-group" data-group="${esc(g)}"${collapsed.has(g) ? '' : ' open'}><summary class="lookup-group-head">${esc(g)} <span class="lookup-group-count">${groups.get(g).length}</span></summary>${groups.get(g).map(row).join('')}</details>`).join('');
    }
    return `<div class="lookup-body"><div class="lookup-head"><input type="search" class="lookup-search" autocomplete="off" placeholder="Search spells" /><span class="lookup-slots" title="Empty slots left">${icon('circle-dot')} ${emptySlotCount(summary, e, level)}</span></div>
      <div class="lookup-list">${list}
      <p class="hint lookup-no-matches" hidden>No matches.</p></div></div>`;
  };
  const OTHER_GROUP = 'Other';
  const collapsed = new Set(); // group names the user closed; kept across re-renders
  const onRender = (box) => {
    wireFilter(box);
    const search = box.querySelector('.lookup-search');
    for (const d of box.querySelectorAll('.lookup-group')) {
      d.addEventListener('toggle', () => { if (search?.value.trim()) return; if (d.open) collapsed.delete(d.dataset.group); else collapsed.add(d.dataset.group); });
    }
  };
  const m = modal({
    title: `Prepare: Level ${level}`, body, onRender, className: 'wr-lookup',
    onAction: (action, el) => {
      if (action !== 'pick') return;
      const summary = D().casting?.[castingId];
      const spell = itemById(el.dataset.spellId);
      if (summary && spell && prepareInto(summary, spell)) {
        const left = emptySlotCount(summary, castingOf(summary), level) - 1;
        if (left <= 0) m.close();
      }
    },
  });
  lookupRefresh = () => m.render();
}
let lookupRefresh = null;

/** The read-only Learned Spells window for a book-casting system. */
function openLearnedSpells(castingId) {
  modal({
    title: 'Learned spells',
    body: () => {
      const summary = D().casting?.[castingId];
      if (!summary) return '';
      const items = allItems();
      const held = heldSpellSlugs(items);
      const bySlug = new Map();
      for (const s of items.filter((i) => i.type === 'osr.spell')) if (!bySlug.has(spellSlug(s))) bySlug.set(spellSlug(s), s);
      const rows = castingOf(summary).learned.map((slug) => { const s = bySlug.get(slug); return { slug, s, name: s ? shownName(s) : slug, level: s ? Number(s.data.level) || 1 : null, held: held.has(slug) }; })
        .sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name));
      return `<div class="lookup-body"><div class="lookup-head"><input type="search" class="lookup-search" autocomplete="off" placeholder="Search spells" /></div><div class="lookup-list">
        ${rows.map((r) => `<a class="lookup-row${r.held ? '' : ' is-not-held'}${r.s ? '' : ' is-missing'}" data-search="${esc(r.name.toLowerCase())}"${r.s ? ` data-action="open" data-spell-id="${r.s.id}"` : ''}>${picture(r.s?.data.img, 'osr.spell', 'spell-img', 24)}<span class="lookup-info"><span class="lookup-name">${esc(r.name)}${r.level ? ` (Level ${r.level})` : ''}</span></span>${r.held ? '' : `<span class="lookup-not-held" title="No held spellbook has a copy">${icon('book')}</span>`}</a>`).join('') || '<p class="empty-hint">Nothing learned yet.</p>'}
        <p class="hint lookup-no-matches" hidden>No matches.</p></div></div>`;
    },
    onRender: wireFilter, className: 'wr-lookup wr-learned',
    onAction: (action, el) => { if (action === 'open') tavern.sheet.open(el.dataset.spellId).catch(() => undefined); },
  });
}

/**
 * Add (no id) or edit an effect in core's effect editor (TM ADR 0130): one of this character's own,
 * or (`docId`) one on an item it holds, which passes to the character.
 */
function editEffect(effectId, e, docId) {
  const at = e ? { x: e.clientX, y: e.clientY } : undefined;
  const on = docId && docId !== S.doc.id && itemById(docId) ? docId : S.doc.id;
  guard(tavern.ui.editEffect(on, effectId ?? undefined, at ? { at } : {})).then(() => loadToggles());
}

// ---------------------------------------------------------------- events
document.addEventListener('click', (e) => {
  const t = e.target.closest('#sheet [data-action]');
  if (!t || t.classList.contains('is-disabled')) return;
  const fn = ACTIONS[t.dataset.action];
  if (!fn) return;
  e.preventDefault();
  fn(t, e);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.closest('#sheet') || !ed()) return;
  if (el.dataset.skillLayout) return saveOsrFlags({ skillLayout: drawnSkillLayout().map((x) => (x.id === el.dataset.skillLayout ? { ...x, wide: el.value === 'two' } : x)) });
  if (el.dataset.skillPoints) return setPath(el.dataset.skillPoints, 'points', Math.max(0, Math.trunc(Number(el.value)) || 0));
  if (el.dataset.field) setPath(S.doc.id, el.dataset.field, inputValue(el));
});
// Enter in a save's modifier makes the Standard Roll; in the Coins dropdown, adds them.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList?.contains('new-name')) {
    e.preventDefault();
    const btn = e.target.closest('.item-menu')?.querySelector('[data-action="newItem"]');
    if (btn) ACTIONS.newItem(btn);
    return;
  }
  if (e.key === 'Enter' && e.target.classList?.contains('coin-qty')) {
    e.preventDefault();
    const btn = e.target.closest('.coin-menu')?.querySelector('[data-action="addCoins"]');
    if (btn) ACTIONS.addCoins(btn);
    return;
  }
  // In a skill's menu, Enter rolls.
  if (e.key === 'Enter' && e.target.closest?.('.sk-menu')) {
    e.preventDefault();
    const btn = e.target.closest('.sk-menu').querySelector('[data-action="rollSkillMenu"]');
    if (btn) ACTIONS.rollSkillMenu(btn);
    return;
  }
  if (e.key !== 'Enter' || !e.target.classList?.contains('save-mod')) return;
  e.preventDefault();
  const btn = e.target.closest('.save-menu')?.querySelector('[data-mode="standard"]');
  if (btn) ACTIONS.rollSave(btn);
});
// Number inputs don't tick on the scroll wheel (the sheet scrolls instead).
document.addEventListener('wheel', (e) => { if (e.target instanceof HTMLInputElement && e.target.type === 'number' && document.activeElement === e.target) e.target.blur(); }, { passive: true });

/** An item's state. One armor and one shield at a time: readying one stows any other readied of its type. */
function setItemState(it, state) {
  if (it.type === 'osr.armor' && state === 'readied') {
    for (const o of allItems().filter((x) => x.type === 'osr.armor' && x.id !== it.id && x.data.state === 'readied' && x.data.armorType === it.data.armorType)) setPath(o.id, 'state', 'carried');
  }
  return setPath(it.id, 'state', state);
}

/** The Inventory columns as drop targets, and the state an item dropped in one takes. */
const COLUMN_STATES = { readied: 'readied', stowed: 'carried', dropped: 'dropped' };
const NOT_CONTAINERS = new Set(['top', 'ancestry', ...Object.keys(COLUMN_STATES)]);

// Drops (TM F43: the sheet's own rows are dragged too): onto a container row (or one of its
// contents) files the item inside it; onto the Readied, Stowed or Dropped column takes it out to
// the character and readies, stows or drops it; anywhere else takes it out. Spells go only into spellbooks.
// Copies come in from directories and archives.
tavern.sheet.onDrop(async (dropped) => {
  if (!ed()) return;
  if (!String(dropped.type).startsWith('osr.') || dropped.type === 'osr.character') return toast('Only OSR items can go on a character.');
  const items = allItems();
  // An ability of theirs onto another or onto a category: reordered (and recategorized).
  if (dropped.type === 'osr.ability' && /^(ability|category):/.test(dropped.target ?? '') && items.some((i) => i.id === dropped.id)) {
    return placeAbility(dropped.id, dropped.target);
  }
  const column = COLUMN_STATES[dropped.target] ?? null;
  // Once it's on the character (not in a container), a column drop readies or stows it.
  const settle = (id, data) => {
    if (!column || !PHYSICAL_TYPES.has(dropped.type) || dropped.type === 'osr.spell') return;
    if ((data?.state ?? 'carried') !== column) return setItemState({ id, type: dropped.type, data: data ?? {} }, column);
  };
  const targetKey = dropped.target && !NOT_CONTAINERS.has(dropped.target) ? dropped.target : '';
  const target = targetKey ? items.find((i) => i.id === targetKey) : null;
  if (target && !canHold(dropped, target)) return toast(dropped.type === 'osr.spell' ? 'Spells go only in spellbooks.' : 'That can only go in a container.');
  // From an archive (TM F42): brought in with what it holds (a class's abilities, a pack's
  // contents) and its flags (effects), where it was dropped. A class or ancestry's abilities are
  // granted by the rules as they arrive; the sync here just makes it immediate.
  if (dropped.archived) {
    const ids = await guard(tavern.archives.import({ archive: dropped.archived.archiveId, entry: dropped.archived.entryId }, { into: target ? target.id : S.doc.id }));
    if (Array.isArray(ids) && (dropped.type === 'osr.class' || dropped.type === 'osr.ancestry')) await runAction('grants-sync', { actorId: S.doc.id });
    if (Array.isArray(ids) && ids[0] && !target) await settle(ids[0], dropped.data);
    return;
  }
  const mine = items.find((i) => i.id === dropped.id);
  if (mine) {
    const dest = target ? target.id : S.doc.id;
    if (dest === mine.id) return; // onto its own row
    if (target && wouldCycle(mine.id, target.id, childrenIndex(items))) return toast('A container cannot go inside itself.');
    if (mine.parentId !== dest) await guard(tavern.documents.move(mine.id, dest));
    if (!target) await settle(mine.id, mine.data);
    return;
  }
  if (dropped.embedded) {
    const ok = await guard(tavern.documents.adopt(dropped.id));
    if (ok && target) await guard(tavern.documents.move(dropped.id, target.id));
    else if (ok) await settle(dropped.id, dropped.data);
    return;
  }
  // From a directory: copied whole (TM rnd25 follow-up): its effects, even those that never pass
  // to a holder (a spell's @effect ones), and what it holds (a class's abilities, a pack's contents).
  const [id] = (await guard(tavern.documents.copy([dropped.id], { into: target ? target.id : S.doc.id }))) ?? [];
  if (typeof id !== 'string') return;
  if (dropped.type === 'osr.class' || dropped.type === 'osr.ancestry') await runAction('grants-sync', { actorId: S.doc.id });
  if (!target) await settle(id, dropped.data);
});

tavern.store.subscribe('homebrew', (v) => { S.hb = homebrewOf(v); render(); });
watchLevelUps(() => S.doc?.id, () => { if (S.doc) render(); });
document.addEventListener('scroll', (e) => { if (e.target?.classList?.contains('lvl-body')) S.lvlScroll = e.target.scrollTop; }, true);
// A level-up roll's bonus, kept as typed (the panel redraws as the store changes).
document.addEventListener('input', (e) => { const k = e.target?.dataset?.bonusFor; if (k !== undefined) LV.bonus[k] = e.target.value; });
tavern.sheet.subscribe((doc) => {
  if (doc?.id !== S.doc?.id) S.toggles = [];
  S.doc = doc;
  document.body.classList.toggle('is-gm', isGM());
  render();
  loadToggles();
  lookupRefresh?.();
});
