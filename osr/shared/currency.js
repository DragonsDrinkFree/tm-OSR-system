// Money, as core's currency register sees it (TM ADR 0157). Coins are `osr.coins` stacks: a
// denomination, a quantity and their XP flags. The denominations are the GM's (Home Brew ▸ Currency:
// key, label, worth in gp); the rules hand them to core with `tavern.currency.define` when they
// change. Gems and art (`osr.treasure`) are items with a worth, not currency. Pure, so it's tested.

export const COIN_TYPE = 'osr.coins';
export const COIN_KIND = 'coin';

/**
 * A coin stack's two XP states, named for modules that don't know the system (a merchant offers the
 * GM "Coins paid out: No XP"): gold that will give XP, and gold that has or never will. No XP is
 * what found gold becomes once its XP is awarded, so the two then merge (`mergeableCoins`). Our
 * `currency.mint` hook picks one by reason; a caller's choice wins.
 */
export const COIN_STATES = {
  found: { label: 'Earns XP', data: { givesXp: true, xpAwarded: false } },
  earned: { label: 'No XP', data: { givesXp: true, xpAwarded: true } },
};
/** Whether a coin stack still owes XP (anything else is No XP). */
export const coinOwesXp = (data) => data?.givesXp !== false && !data?.xpAwarded;

/**
 * Coin stacks that are one and the same but for how many: held in the same place, same
 * denomination, the same XP (owed or not) and the same everything else. Groups of two or more, the
 * first (oldest) to keep. A dropped stack only joins another dropped one.
 */
export function mergeableCoins(stacks) {
  const keyOf = (s) => {
    const { quantity, givesXp, xpAwarded, ...rest } = s.data ?? {};
    const sorted = Object.fromEntries(Object.keys(rest).sort().map((k) => [k, rest[k]]));
    return `${s.parentId}|${coinOwesXp(s.data)}|${JSON.stringify(sorted)}`;
  };
  const groups = new Map();
  for (const s of stacks) { const k = keyOf(s); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  return [...groups.values()].filter((g) => g.length > 1);
}

/**
 * Which state new coins take, by why they're made (core's reasons, and others'). Loot and awards are
 * found treasure; a sale's coins earn no XP (B/X gives XP for treasure recovered, not gold from
 * selling it). Anything else not listed: found.
 */
export const MINT_STATES = { award: 'found', loot: 'found', sale: 'earned' };

/** Core's rules for ids (`[a-z][a-z0-9-]{0,31}`), labels (60), abbreviations (8), denominations (20). */
const ID = /^[a-z][a-z0-9-]{0,31}$/;
const LABEL_MAX = 60;
const ABBR_MAX = 8;
const MOST = 20;

/** A denomination's name on coins and in pickers: "Gold (gp)". */
export const coinLabel = (row) => `${String(row?.label ?? '').trim() || row?.key} (${row?.key})`;

/**
 * What's wrong with Home Brew's denominations for core's register (none: it can take them). Each
 * value must be a whole multiple of the smallest, so rates in the smallest unit come out whole.
 */
export function currencyProblems(rows) {
  const out = [];
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return ['There must be at least one denomination.'];
  if (list.length > MOST) out.push(`At most ${MOST} denominations.`);
  const keys = new Set();
  for (const r of list) {
    const key = String(r?.key ?? '');
    if (!ID.test(key)) out.push(`"${key}": a key starts with a letter, then lowercase letters, digits or dashes (32 at most).`);
    if (keys.has(key)) out.push(`"${key}" is used twice.`);
    keys.add(key);
    if (coinLabel(r).length > LABEL_MAX) out.push(`"${key}": its name is too long.`);
    if (!(Number(r?.value) > 0)) out.push(`"${key}": its worth must be more than 0.`);
  }
  const values = list.map((r) => Number(r?.value)).filter((v) => v > 0);
  if (values.length === list.length) {
    const least = Math.min(...values);
    for (const r of list) {
      const rate = Number(r.value) / least;
      if (Math.abs(rate - Math.round(rate)) > 1e-6) out.push(`"${r.key}" (${r.value} gp) isn't a whole number of the smallest (${least} gp).`);
    }
    if (new Set(values.map((v) => Math.round((v / least) * 1e6))).size !== values.length) out.push('Two denominations are worth the same.');
  }
  return out;
}

/**
 * Home Brew's denominations as core's kind: smallest first, each rated in the smallest. Null if
 * core couldn't take them (see `currencyProblems`).
 */
export function currencyKindOf(rows) {
  if (currencyProblems(rows).length) return null;
  const least = Math.min(...rows.map((r) => Number(r.value)));
  return {
    id: COIN_KIND,
    label: 'Coin',
    denominations: [...rows].sort((a, b) => Number(a.value) - Number(b.value)).map((r) => ({
      id: r.key, label: coinLabel(r), ...(r.key.length <= ABBR_MAX ? { abbr: r.key } : {}), rate: Math.round(Number(r.value) / least),
    })),
    held: { as: 'items', type: COIN_TYPE, denomination: 'denomination' },
    states: COIN_STATES,
  };
}

/** Whether core's kind already says what ours does (so it needn't be defined again). */
export function sameKind(a, b) {
  if (!a || !b) return false;
  const den = (k) => (k.denominations ?? []).map((d) => `${d.id}|${d.label}|${d.abbr ?? ''}|${d.rate}`).join(',');
  return a.id === b.id && den(a) === den(b) && a.held?.type === b.held?.type && JSON.stringify(Object.keys(a.states ?? {}).sort()) === JSON.stringify(Object.keys(b.states ?? {}).sort());
}

/**
 * New coins' data (the `currency.mint` hook): change and exchange keep what they came from; others
 * take the state for their reason. The caller's own state and data go over this, in core.
 */
export function mintedData(p) {
  // Core starts change and exchange coins from the coins they replace: their flags stay.
  if (p?.from) return { ...p.data };
  return { ...p?.data, ...COIN_STATES[MINT_STATES[p?.reason] ?? 'found'].data };
}

// ---- loot shares: coins shared out between a party (the party sheet's XP & Treasure tab) ----

/** A coin stack's worth in the kind's smallest unit (`rates`: denomination → rate); unknown: 0. */
export const stackValue = (data, rates) => (rates?.[data?.denomination || 'gp'] ?? 0) * Math.max(0, Math.trunc(Number(data?.quantity) || 0));

/**
 * A value (in the smallest unit) shared out by loot share, in whole coins worth `unit` each: each
 * person gets floor(coins × their share ÷ all the shares) coins. `people`: [{ id, share }]. What each
 * gets (`amounts`, by id, in the smallest unit) and what couldn't be split evenly (`left`).
 */
export function shareCoins(total, people, unit = 1) {
  const value = Math.max(0, Math.trunc(Number(total) || 0));
  const u = Math.max(1, Math.trunc(Number(unit) || 1));
  const coins = Math.floor(value / u);
  const share = (p) => Math.max(0, Number(p.share) || 0);
  const sum = people.reduce((n, p) => n + share(p), 0);
  const amounts = {};
  let given = 0;
  for (const p of people) {
    const n = sum > 0 ? Math.floor((coins * share(p)) / sum + 1e-9) : 0;
    amounts[p.id] = n * u;
    given += n * u;
  }
  return { amounts, left: value - given };
}

/**
 * Who pays whom, so each holds what they're owed (`held` and `owed`: by id, in the smallest unit).
 * Those holding more pay those holding less, the biggest first; what's over (left from the split)
 * stays with whoever holds it. [{ from, to, amount }].
 */
export function coinTransfers(held, owed) {
  const ids = [...new Set([...Object.keys(held ?? {}), ...Object.keys(owed ?? {})])];
  const diff = (id) => (Number(held?.[id]) || 0) - (Number(owed?.[id]) || 0);
  const payers = ids.filter((id) => diff(id) > 0).map((id) => ({ id, n: diff(id) })).sort((a, b) => b.n - a.n);
  const takers = ids.filter((id) => diff(id) < 0).map((id) => ({ id, n: -diff(id) })).sort((a, b) => b.n - a.n);
  const out = [];
  for (const t of takers) {
    for (const p of payers) {
      if (!t.n) break;
      const amount = Math.min(p.n, t.n);
      if (amount <= 0) continue;
      out.push({ from: p.id, to: t.id, amount });
      p.n -= amount;
      t.n -= amount;
    }
  }
  return out;
}

/**
 * A value in the smallest unit, as a worth in one denomination (gold, else the biggest): "26.66 gp".
 * (Which coins it's paid in is core's to choose.) `denoms`: [{ id, rate }].
 */
export function valueText(value, denoms, inDen = 'gp') {
  const v = Math.max(0, Math.trunc(Number(value) || 0));
  const list = (denoms ?? []).filter((d) => d.rate > 0);
  if (!list.length) return String(v);
  const d = list.find((x) => x.id === inDen) ?? list.reduce((a, b) => (b.rate > a.rate ? b : a));
  return `${Number((v / d.rate).toFixed(4))} ${d.id}`;
}

// ---- the treasure log (Home Brew ▸ Currency): coins and treasure changing on characters, written to the
// party's session log so the GM has a record. What's logged is the GM's choice.

/** Whose changes are logged. */
export const TREASURE_LOG_WHO = { players: 'Players only', everyone: 'Everyone (GMs too)' };
/** What's logged, each on or off. */
export const TREASURE_LOG_EVENTS = {
  added: 'New coins or treasure',
  increased: 'More in a stack',
  decreased: 'Less in a stack',
  removed: 'A stack removed',
  value: "A treasure's worth changed",
  transfers: 'A stack moved to another character',
};
export const TREASURE_LOG_DEFAULTS = { enabled: true, who: 'players', added: true, increased: true, decreased: false, removed: false, value: true, transfers: false };

/** The treasure log's settings, cleaned. */
export function treasureLogOf(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const out = { enabled: s.enabled === undefined ? TREASURE_LOG_DEFAULTS.enabled : !!s.enabled, who: s.who in TREASURE_LOG_WHO ? s.who : TREASURE_LOG_DEFAULTS.who };
  for (const k of Object.keys(TREASURE_LOG_EVENTS)) out[k] = s[k] === undefined ? TREASURE_LOG_DEFAULTS[k] : !!s[k];
  return out;
}

const TREASURE_TYPES = new Set([COIN_TYPE, 'osr.treasure']);
const qtyOf = (doc) => Math.max(0, Math.trunc(Number(doc?.data?.quantity) || 0));
const signedN = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

/**
 * What to log for a change to a coin or treasure stack, or null (not one, not wanted, nothing to
 * say). `kind`: created / updated / deleted. `where`: the character it's on (`name`), and before an
 * update, the one it was on (`fromName`, when it moved between characters). `byName`: who did it.
 * `denomination(key)`: a denomination's name ("Gold (gp)"). Settings from `treasureLogOf`.
 */
export function treasureLogLine({ kind, doc, previous, where, byName, denomination }, settings) {
  const st = treasureLogOf(settings);
  if (!st.enabled || !doc || !TREASURE_TYPES.has(doc.type)) return null;
  const coin = doc.type === COIN_TYPE;
  const den = (d) => denomination(d?.data?.denomination || 'gp');
  const what = (d, n = qtyOf(d)) => (coin ? `${n} ${den(d)}` : `${d.name}${n !== 1 ? ` ×${n}` : ''} (${Number(d.data?.value) || 0} ${d.data?.denomination || 'gp'} each)`);
  const xp = (d) => (coin ? (coinOwesXp(d.data) ? ' (earns XP)' : ' (no XP)') : '');
  const by = byName ? `, by ${byName}` : '';
  const on = `**${where.name}**`;
  if (kind === 'created') return st.added && qtyOf(doc) > 0 ? `${on}: + ${what(doc)}${xp(doc)}${by}` : null;
  if (kind === 'deleted') return st.removed && qtyOf(doc) > 0 ? `${on}: − ${what(doc)} (removed)${by}` : null;
  if (!previous) return null;
  if (where.fromName && where.fromName !== where.name) return st.transfers ? `**${where.fromName}** → ${on}: ${what(doc)}${xp(doc)}${by}` : null;
  const lines = [];
  const was = qtyOf(previous);
  const now = qtyOf(doc);
  const label = coin ? den(doc) : doc.name;
  if (now > was && st.increased) lines.push(`${label} ${was} → ${now} (${signedN(now - was)})`);
  if (now < was && st.decreased) lines.push(`${label} ${was} → ${now} (${signedN(now - was)})`);
  if (!coin && st.value && (Number(previous.data?.value) !== Number(doc.data?.value) || previous.data?.denomination !== doc.data?.denomination)) {
    lines.push(`${doc.name} worth ${Number(previous.data?.value) || 0} ${previous.data?.denomination || 'gp'} → ${Number(doc.data?.value) || 0} ${doc.data?.denomination || 'gp'} each`);
  }
  if (coin && st.value && previous.data?.denomination !== doc.data?.denomination) lines.push(`${now} ${den(previous)} → ${den(doc)}`);
  return lines.length ? `${on}: ${lines.join('; ')}${by}` : null;
}
