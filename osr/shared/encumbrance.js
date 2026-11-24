// Encumbrance, by the campaign's encumbrance rules (Home Brew ▸ General). It slows a character's
// base movement (`movement.base`, feet per exploration turn unencumbered); the movement rules then
// work each scale's speed from the result (shared/movement.js).
//
// Rates are B/X feet per turn (Dolmenwood's Speed 40/30/20/10 is 120/90/60/30), applied as a share
// of the character's own base: a 90' character at the 90' rate moves 67'.
//
// - armour   Basic (OSE option 1, Dolmenwood Basic Weight): the heaviest readied armour and whether
//            significant treasure is carried. Treasure over 1,600 coins can't be moved.
// - bx-basic B/X Basic rulebook: 300 coins for unarmoured or light armour, 700 for metal (medium or
//            heavy), plus treasure, on the B/X table (400 / 800 / 1,200 / 1,600 / 2,400).
// - bx-weight BECMI: Detailed: the weight of everything carried, on the same table.
// - weight   Detailed (OSE option 2, Dolmenwood Weight): everything carried, on the OSE table
//            (400 / 600 / 800 / 1,600).
// - slots    Dolmenwood gear slots: equipped (readied) up to 10, stowed up to 16; the slower of the
//            two speeds.
//
// Coins weigh 1 coin each whatever the item's own weight says (every one of these books agrees).
// Other weights are in Home Brew's weight unit (pounds, 10 coins to the pound, or coins).
import { childrenIndex, isPhysical } from './containers.js';

export const ENCUMBRANCE_RULES = {
  none: 'None: movement as entered',
  armour: 'Basic: armour and treasure (OSE, Dolmenwood)',
  'bx-basic': 'B/X Basic: armour allowance plus treasure',
  'bx-weight': 'BECMI: Detailed (weight of everything carried)',
  weight: 'Detailed: weight of everything carried (OSE, Dolmenwood)',
  slots: 'Gear slots (Dolmenwood)',
};
export const WEIGHT_UNITS = { lb: 'Pounds (10 coins = 1 lb)', cn: 'Coins' };
export const ARMOUR_BULK = { auto: 'By AC', none: 'None', light: 'Light', medium: 'Medium', heavy: 'Heavy' };

const BULK_ORDER = { none: 0, light: 1, medium: 2, heavy: 3 };
const BULK_SLOTS = { none: 0, light: 1, medium: 2, heavy: 3 };
const BX_TABLE = [[400, 120], [800, 90], [1200, 60], [1600, 30], [2400, 15]];
const OSE_TABLE = [[400, 120], [600, 90], [800, 60], [1600, 30]];
const ARMOUR_RATES = { none: [120, 90], light: [90, 60], medium: [60, 30], heavy: [60, 30] };
const EQUIPPED = [[3, 120], [5, 90], [7, 60], [10, 30]];
const STOWED = [[10, 120], [12, 90], [14, 60], [16, 30]];
export const MAX_EQUIPPED = 10;
export const MAX_STOWED = 16;
export const COINS_PER_SLOT = 100;

const num = (v) => Math.max(0, Number(v) || 0);
const rateBy = (table, n) => (table.find(([max]) => n <= max) ?? [0, 0])[1];
const tableMax = (table) => table.at(-1)[0];

/**
 * A bar for the sheet (current load against the most that can be moved), cut into bands: each runs
 * from the last one's end up to its limit, at its rate and the movement it leaves (`move`, feet a
 * turn of this character's own base). Past the last band, nothing moves. `current` is the band the
 * load is in (-1 past the end); by default the first whose limit it's within.
 */
function barOf(id, label, unit, value, limits, unencumbered, current) {
  const bands = [];
  let from = 0;
  for (const [to, rate] of limits) {
    if (to > from) bands.push({ from, to, rate, move: Math.floor((unencumbered * rate) / 120) });
    from = Math.max(from, to);
  }
  const at = current ?? (value > from ? -1 : bands.findIndex((b) => value <= b.to));
  return { id, label, unit, value, max: from, bands, current: at };
}

/** An armour's bulk: as set, or by its AC (12 or less light, 13-14 medium, 15+ heavy). Shields have none. */
export function bulkOf(armor) {
  if (armor?.data?.armorType === 'shield') return 'none';
  const set = armor?.data?.bulk;
  if (set in BULK_ORDER) return set;
  const ac = Number(armor?.data?.ac) || 0;
  return ac <= 10 ? 'none' : ac <= 12 ? 'light' : ac <= 14 ? 'medium' : 'heavy';
}

/** Gear slots one stack takes: armour by bulk (a shield 1), coins per 100, the rest slots per started bundle. Containers take none. */
export function itemSlots(item) {
  const d = item?.data ?? {};
  if (item?.type === 'osr.container') return 0;
  if (item?.type === 'osr.armor') return (d.armorType === 'shield' ? 1 : BULK_SLOTS[bulkOf(item)]) * num(d.quantity);
  if (item?.type === 'osr.treasure' && d.coin) return Math.ceil(num(d.quantity) / COINS_PER_SLOT);
  const slots = d.slots === undefined ? 1 : num(d.slots);
  return slots * Math.ceil(num(d.quantity) / Math.max(1, Math.trunc(Number(d.bundle) || 1)));
}

/**
 * What a character carries: every physical item not dropped, with the share of its weight that counts
 * (containers' Weight Reduction, compounded) and whether it is equipped (readied, not inside a container).
 */
export function carriedItems(actorId, items) {
  const kids = childrenIndex(items);
  const out = [];
  const walk = (parentId, factor, top) => {
    for (const i of kids.get(parentId) ?? []) {
      if (!isPhysical(i) || (top && i.data?.state === 'dropped')) continue;
      out.push({ item: i, factor, equipped: top && i.data?.state === 'readied' });
      if (i.type === 'osr.container') walk(i.id, factor * (1 - Math.min(100, num(i.data?.weightReduction)) / 100), false);
    }
  };
  walk(actorId, 1, true);
  return out;
}

const isCoin = (i) => i.type === 'osr.treasure' && !!i.data?.coin;
const GEAR = new Set(['osr.item', 'osr.container', 'osr.ammunition']);

/** Weight in coins of one carried entry (coins 1 each; else weight x quantity in the unit, times its share). */
function coinsOf({ item, factor }, perUnit) {
  const qty = num(item.data?.quantity);
  return (isCoin(item) ? qty : num(item.data?.weight) * qty * perUnit) * factor;
}

/**
 * The encumbrance of a character: its rate, its base movement after encumbrance, and the load that set it.
 * `hb` is Home Brew (encumbranceRules, weightUnit, gearAllowance, treasureLoad).
 */
export function encumbranceOf(actorId, items, movementBase, hb = {}) {
  const rules = hb.encumbranceRules in ENCUMBRANCE_RULES ? hb.encumbranceRules : 'none';
  const unencumbered = num(movementBase);
  const result = (rate, extra) => ({ rules, rate, unencumbered, base: Math.floor((unencumbered * rate) / 120), over: rate === 0, ...extra });
  if (rules === 'none') return { rules, rate: 120, unencumbered, base: unencumbered, over: false, text: '' };

  const perUnit = hb.weightUnit === 'cn' ? 1 : 10;
  const carried = carriedItems(actorId, items);
  const round = (n) => Math.round(n);

  if (rules === 'slots') {
    let equipped = 0; let stowed = 0; let coinsEquipped = 0; let coinsStowed = 0;
    for (const c of carried) {
      if (c.factor <= 0) continue; // inside a container that doesn't count
      if (isCoin(c.item)) { if (c.equipped) coinsEquipped += num(c.item.data.quantity); else coinsStowed += num(c.item.data.quantity); continue; }
      if (c.equipped) equipped += itemSlots(c.item); else stowed += itemSlots(c.item);
    }
    equipped += Math.ceil(coinsEquipped / COINS_PER_SLOT);
    stowed += Math.ceil(coinsStowed / COINS_PER_SLOT);
    const over = equipped > MAX_EQUIPPED || stowed > MAX_STOWED;
    const rate = over ? 0 : Math.min(rateBy(EQUIPPED, equipped), rateBy(STOWED, stowed));
    return result(rate, { equipped: { value: equipped, max: MAX_EQUIPPED }, stowed: { value: stowed, max: MAX_STOWED },
      bars: [barOf('equipped', 'Equipped', 'slots', equipped, EQUIPPED, unencumbered), barOf('stowed', 'Stowed', 'slots', stowed, STOWED, unencumbered)],
      text: `Equipped ${equipped}/${MAX_EQUIPPED} · Stowed ${stowed}/${MAX_STOWED} slots` });
  }

  const armour = carried.filter((c) => c.equipped && c.item.type === 'osr.armor').map((c) => bulkOf(c.item))
    .reduce((b, k) => (BULK_ORDER[k] > BULK_ORDER[b] ? k : b), 'none');
  const treasure = round(carried.filter((c) => c.item.type === 'osr.treasure').reduce((n, c) => n + coinsOf(c, perUnit), 0));

  if (rules === 'armour') {
    const threshold = hb.treasureLoad === undefined ? 800 : num(hb.treasureLoad);
    const carrying = treasure > 0 && treasure >= threshold;
    const max = 1600;
    const rate = treasure > max ? 0 : ARMOUR_RATES[armour][carrying ? 1 : 0];
    const [light, laden] = ARMOUR_RATES[armour];
    return result(rate, { armour, treasure, carryingTreasure: carrying, load: treasure, max,
      bars: [barOf('treasure', `Treasure (${ARMOUR_BULK[armour].toLowerCase()} armour)`, 'coins', treasure, [[threshold, light], [max, laden]], unencumbered,
        treasure > max ? -1 : carrying && threshold > 0 ? 1 : 0)],
      text: `${ARMOUR_BULK[armour]} armour · treasure ${treasure} coins${carrying ? ' (laden)' : ''} of ${max}` });
  }

  const table = rules === 'weight' ? OSE_TABLE : BX_TABLE;
  const max = tableMax(table);
  let load;
  if (rules === 'bx-basic') load = (BULK_ORDER[armour] >= 2 ? 700 : 300) + treasure;
  else {
    const allowance = num(hb.gearAllowance);
    const counts = (c) => !(allowance && GEAR.has(c.item.type));
    load = round(carried.filter(counts).reduce((n, c) => n + coinsOf(c, perUnit), 0));
    if (allowance && carried.some((c) => GEAR.has(c.item.type))) load += allowance;
  }
  return result(rateBy(table, load), { armour, treasure, load, max,
    bars: [barOf('load', rules === 'bx-basic' ? 'Load (armour allowance + treasure)' : 'Load', 'coins', load, table, unencumbered)], text: `${load} of ${max} coins` });
}

/** "Encumbered: 90' (540 of 1600 coins)", for a sheet; '' when there are no encumbrance rules. */
export function encumbranceLine(e) {
  if (!e || e.rules === 'none') return '';
  if (e.over) return `Over the limit: can't move (${e.text})`;
  return `${e.base}' a turn (${e.text})`;
}
