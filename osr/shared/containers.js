// The container helpers (the Foundry original's module/helpers/containers.mjs), ported to Tavern Moot's real nesting:
// a container holds its contents (their `parentId` is the container), so no `system.container` field
// is needed. Pure functions over plain documents ({ id, type, name, parentId, data }).
import { PHYSICAL_TYPES } from './config.js';

export const isPhysical = (doc) => PHYSICAL_TYPES.has(doc.type);

/** Direct children of a document, by holder id. */
export function childrenIndex(items) {
  const map = new Map();
  for (const i of items) {
    if (!map.has(i.parentId)) map.set(i.parentId, []);
    map.get(i.parentId).push(i);
  }
  return map;
}

/**
 * One coin's weight in the campaign's weight unit (Home Brew): a coin weighs a coin, whatever its
 * denomination, and pounds are 10 coins.
 */
export const coinWeightOf = (hb) => (hb?.weightUnit === 'lb' ? 0.1 : 1);
/** One of an item's weight: coins by `coinWeight`, anything else by its own Weight. */
export const unitWeight = (item, coinWeight = 1) => (item?.type === 'osr.coins' ? coinWeight : Number(item?.data?.weight) || 0);

/** Weight an item counts for: own weight x quantity, plus (for a container) its contents reduced by its Weight Reduction %. */
export function effectiveWeight(item, kids, coinWeight = 1) {
  let total = unitWeight(item, coinWeight) * (Number(item.data?.quantity) || 0);
  const held = (kids.get(item.id) ?? []).filter(isPhysical);
  if (held.length) {
    const contents = held.reduce((n, k) => n + effectiveWeight(k, kids, coinWeight), 0);
    total += contents * (1 - (Number(item.data?.weightReduction) || 0) / 100);
  }
  return total;
}

/** Raw (unreduced) weight of a container's contents: what Capacity is measured against. */
export function contentsWeight(container, kids, coinWeight = 1) {
  return (kids.get(container.id) ?? []).filter(isPhysical).reduce((n, k) => n + effectiveWeight(k, kids, coinWeight), 0);
}

/** Everything nested (any depth) inside a document. */
export function descendantIds(id, kids) {
  const found = new Set();
  const walk = (at) => { for (const c of kids.get(at) ?? []) { if (found.has(c.id)) continue; found.add(c.id); walk(c.id); } };
  walk(id);
  return found;
}

/** Whether moving `itemId` into `targetId` would put it inside itself. */
export const wouldCycle = (itemId, targetId, kids) => !!targetId && (targetId === itemId || descendantIds(itemId, kids).has(targetId));

/** What a character carries: top-level physical items that aren't dropped, with their contents. */
export function carriedWeight(actorId, items, coinWeight = 1) {
  const kids = childrenIndex(items);
  return (kids.get(actorId) ?? []).filter((i) => isPhysical(i) && i.data?.state !== 'dropped').reduce((n, i) => n + effectiveWeight(i, kids, coinWeight), 0);
}

/** Whether a container may hold a document: physical items anywhere, spells only in a spellbook. */
export function canHold(doc, container) {
  if (container?.type !== 'osr.container') return false;
  if (doc.type === 'osr.spell') return container.data?.kind === 'spellbook';
  return isPhysical(doc);
}

export const roundWeight = (w) => Math.round(w * 100) / 100;
