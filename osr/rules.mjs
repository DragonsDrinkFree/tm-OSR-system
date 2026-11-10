/// <reference path="./sdk/tavern-rules.d.ts" />
// The Whiterook rules on Tavern Moot. `prepare` is WhiterookCharacter#prepareDerivedData; the actions
// are the character sheet's roll handlers (saves, weapons, abilities, spells, learning, level up,
// XP), run on the server so their rolls and cards are trusted. Shared logic lives in ./shared/.
import {
  ABILITIES, ABILITY_ABBR, SAVES, WEAPON_QUALITIES, WEAPON_MODES, getModifier, getSystemShock, signed, normalizeSlug,
} from './shared/config.js';
import {
  homebrewOf, currencyValue, castingsOf, computeCasting, spellAvailability, heldSpellSlugs, heldBookIds, isPreparing,
  poolCost, learnChance, spellSlug, castingEntry,
} from './shared/magic.js';
import { carriedWeight } from './shared/containers.js';

const homebrew = () => homebrewOf(tavern.store.get('homebrew'));

/** Per-effect attributions for a bonus path (`bonuses.ac`), from the effects that apply. */
function effectSources(effects, path) {
  const rows = [];
  for (const e of effects ?? []) {
    for (const c of e.changes ?? []) {
      const key = String(c.key ?? '').replace(/^data\./, '');
      if (key === path && (c.mode === 'add' || !c.mode)) rows.push({ label: e.name, value: Number(c.value) || 0 });
    }
  }
  return rows;
}

// ---- derived values ----
tavern.documents.prepare('osr.character', (doc) => {
  const d = doc.data;
  const hb = homebrew();
  const held = doc.held ?? [];
  const out = {};

  // Abilities: effective = score + bonus (effects add to the bonus); modifier and System Shock from tables.
  out.abilities = {};
  for (const key of Object.keys(ABILITIES)) {
    const a = d.abilities?.[key] ?? {};
    const base = Number(a.value) || 0;
    const bonus = Number(a.bonus) || 0;
    const effective = base + bonus;
    out.abilities[key] = { base, bonus, effective, mod: getModifier(effective), sources: effectSources(doc.effects, `abilities.${key}.bonus`) };
  }
  out.abilities.con.systemShock = getSystemShock(out.abilities.con.effective);

  // Resource pool bonuses: effects on `bonuses.resource.<slug>`.
  out.resourceBonuses = {};
  for (const r of held.filter((i) => i.type === 'osr.resource')) {
    const slug = normalizeSlug(r.data.identifier || r.name);
    const sources = effectSources(doc.effects, `bonuses.resource.${slug}`);
    out.resourceBonuses[slug] = { value: sources.reduce((n, s) => n + s.value, 0), sources };
  }

  // Active classes drive level, saves, attack and spellcasting.
  const classes = held.filter((i) => i.type === 'osr.class' && i.data.active !== false);
  out.level = classes.reduce((m, c) => Math.max(m, Number(c.data.level) || 0), 0);
  out.classNames = classes.map((c) => `${c.name} ${Number(c.data.level) || 0}`).join(' / ');
  const rowOf = (c) => (c.data.levels ?? [])[(Number(c.data.level) || 0) - 1] ?? null;

  out.casting = {};
  for (const cls of classes) {
    for (const id of Object.keys(castingsOf(cls))) {
      const summary = computeCasting(out.abilities, cls, id, hb);
      if (summary) out.casting[id] = summary;
    }
  }

  out.saves = {};
  out.saveBonuses = {};
  for (const key of Object.keys(SAVES)) {
    const targets = classes.map((c) => rowOf(c)?.[key]).filter((v) => Number.isFinite(v));
    out.saves[key] = targets.length ? Math.min(...targets) : null;
    out.saveBonuses[key] = { always: Number(d.bonuses?.saves?.[key]?.always) || 0, optional: effectSources(doc.effects, `bonuses.saves.${key}.optional`) };
  }

  const mod = (k) => out.abilities[k].mod;
  out.magicResist = {
    value: mod('wis') + (Number(d.bonuses?.magicResist) || 0),
    sources: [{ label: 'WIS', value: mod('wis') }, ...effectSources(doc.effects, 'bonuses.magicResist')],
  };

  // Armor Class: the best readied armor overrides base 10, the best readied shield adds, then DEX and effects.
  const readied = held.filter((i) => i.type === 'osr.armor' && i.data.state === 'readied');
  const best = (t) => readied.filter((i) => i.data.armorType === t).reduce((b, i) => (!b || (i.data.ac ?? 0) > (b.data.ac ?? 0) ? i : b), null);
  const armor = best('armor');
  const shield = best('shield');
  const baseAC = armor ? Number(armor.data.ac) || 0 : 10;
  const acSources = [{ label: armor ? armor.name : 'Base', value: baseAC, base: true }];
  if (mod('dex')) acSources.push({ label: 'DEX', value: mod('dex') });
  if (shield) acSources.push({ label: shield.name, value: Number(shield.data.ac) || 0 });
  acSources.push(...effectSources(doc.effects, 'bonuses.ac'));
  out.ac = { value: baseAC + mod('dex') + (shield ? Number(shield.data.ac) || 0 : 0) + (Number(d.bonuses?.ac) || 0), sources: acSources };

  // Attack: the best class attack + general bonus (headline); STR/DEX and melee/missile pools shown, not summed.
  const bestClass = classes.map((c) => ({ name: c.name, attack: rowOf(c)?.attack })).filter((c) => Number.isFinite(c.attack))
    .reduce((b, c) => (b && b.attack >= c.attack ? b : c), null);
  const attackSources = [];
  let attackValue = Number(d.bonuses?.attack) || 0;
  if (bestClass) { attackSources.push({ label: bestClass.name, value: bestClass.attack }); attackValue += bestClass.attack; }
  attackSources.push(...effectSources(doc.effects, 'bonuses.attack'));
  attackSources.push({ label: 'STR (Melee)', value: mod('str'), conditional: true });
  attackSources.push({ label: 'DEX (Missile)', value: mod('dex'), conditional: true });
  for (const r of effectSources(doc.effects, 'bonuses.attackMelee')) attackSources.push({ label: `${r.label} (Melee)`, value: r.value, conditional: true });
  for (const r of effectSources(doc.effects, 'bonuses.attackMissile')) attackSources.push({ label: `${r.label} (Missile)`, value: r.value, conditional: true });
  out.attack = { value: attackValue, sources: attackSources };

  out.carriedWeight = Math.round(carriedWeight(doc.id, held) * 100) / 100;

  // Treasure: its total worth (gp) and what is still owed as XP.
  let worth = 0;
  let unawardedXp = 0;
  const coins = {};
  for (const t of held.filter((i) => i.type === 'osr.treasure')) {
    const each = (Number(t.data.value) || 0) * currencyValue(hb, t.data.denomination);
    const total = each * (Number(t.data.quantity) || 0);
    worth += total;
    if (t.data.givesXp !== false && !t.data.xpAwarded) unawardedXp += total;
    if (t.data.coin) coins[t.data.denomination || 'gp'] = (coins[t.data.denomination || 'gp'] ?? 0) + (Number(t.data.quantity) || 0);
  }
  out.treasure = { worth: Math.round(worth * 100) / 100, unawardedXp: Math.floor(unawardedXp), coins };

  // What the sheet can't see as children: documents nested in containers.
  const direct = new Set(held.filter((i) => i.parentId === doc.id).map((i) => i.id));
  out.nested = held.filter((i) => !direct.has(i.id)).map((i) => ({ id: i.id, type: i.type, name: i.name, parentId: i.parentId, data: i.data }));
  return out;
});

// ---- helpers for actions ----
const die = () => homebrew().baseAttackDie;
const charOf = (ctx) => {
  if (!ctx.doc || ctx.doc.type !== 'osr.character') throw new Error('Run this from a character sheet.');
  const actor = ctx.doc.derived ? ctx.doc : tavern.documents.get(ctx.doc.id);
  if (!actor?.derived?.abilities) throw new Error('This character has no worked-out values yet (its derived data is missing).');
  return actor;
};
const heldDoc = (id) => {
  const it = id ? tavern.documents.get(id) : null;
  if (!it) throw new Error('That item is gone.');
  return it;
};
/** Post a card, roll on it, then mark it with a success/failure badge. */
function rolledCard(card, rolls, judge) {
  const { messageId } = tavern.chat.card(card);
  const results = rolls.map((r) => tavern.rolls.onCard(messageId, r));
  if (judge) {
    const verdict = judge(results);
    if (verdict) tavern.chat.updateCard(messageId, verdict);
  }
  return { messageId, totals: results.map((r) => r.total) };
}
const footerRows = (parts) => (parts.length ? [{ label: '', value: parts.join(' · ') }] : []);
/** Every document an actor holds (any depth), by walking parents. */
function heldIds(actorId) {
  const parents = new Map(tavern.documents.list({}).map((d) => [d.id, d.parentId]));
  return (id) => { for (let p = parents.get(id); p; p = parents.get(p)) if (p === actorId) return true; return false; };
}

// ---- saving throws ----
tavern.actions.register('save', (ctx) => {
  const actor = charOf(ctx);
  const key = String(ctx.args.key);
  const target = actor.derived?.saves?.[key];
  if (target == null) return { error: 'No class provides this save.' };
  const bonus = actor.derived.saveBonuses?.[key] ?? { always: 0, optional: [] };
  const chosen = (ctx.args.optional ?? []).map((i) => bonus.optional[Number(i)]).filter(Boolean);
  const modifier = Number(ctx.args.modifier) || 0;
  const vsMagic = ctx.args.mode === 'magic';
  const mr = actor.derived.magicResist?.value ?? 0;
  const total = modifier + bonus.always + chosen.reduce((n, o) => n + o.value, 0) + (vsMagic ? mr : 0);
  const footer = [];
  if (bonus.always) footer.push(`Always ${signed(bonus.always)}`);
  for (const o of chosen) footer.push(`${o.label} ${signed(o.value)}`);
  if (vsMagic) footer.push(`vs Magic ${signed(mr)}`);
  if (modifier) footer.push(`Modifier ${signed(modifier)}`);
  const label = SAVES[key] ?? key;
  return rolledCard(
    { title: `${label} Save`, subtitle: `${actor.name} · Target ${target}`, rows: footerRows(footer) },
    [{ formula: total ? `${die()} + ${total}` : die(), label: `${label} save` }],
    ([r]) => {
      const ok = r.total >= target;
      return { tone: ok ? 'success' : 'danger', rows: [{ label: 'Result', value: ok ? 'Success' : 'Failure', tone: ok ? 'success' : 'danger' }, ...footerRows(footer)] };
    },
  );
});

// ---- weapons ----
tavern.actions.register('weapon', (ctx) => {
  const actor = charOf(ctx);
  const weapon = heldDoc(ctx.args.itemId);
  const w = weapon.data;
  if (weapon.type !== 'osr.weapon') return { error: 'Not a weapon.' };
  const modes = WEAPON_MODES.filter((m) => w.qualities?.[m]);
  if (!modes.length) return { error: `${weapon.name} has no attack mode (Melee, Thrown or Missile).` };
  if ((Number(w.quantity) || 0) <= 0) return { error: `No ${weapon.name} left.` };
  const quick = !!ctx.args.quick;
  const mode = modes.includes(ctx.args.mode) ? ctx.args.mode : modes.includes(w.selectedMode) ? w.selectedMode : modes[0];
  const modifier = quick ? 0 : Number(ctx.args.modifier) || 0;
  const weaponSlug = normalizeSlug(w.missile?.weaponId || weapon.name);

  let ammo = null;
  let ammoRow = null;
  if (mode === 'missile') {
    const ammoId = quick ? w.selectedAmmo : ctx.args.ammoId || w.selectedAmmo;
    if (!ammoId) return { error: `Choose ammunition for ${weapon.name}.` };
    ammo = heldDoc(ammoId);
    ammoRow = (ammo.data.weaponDamages ?? []).find((r) => normalizeSlug(r.weaponId) === weaponSlug);
    if (ammo.type !== 'osr.ammunition' || !ammoRow) return { error: `${ammo.name} doesn't fit ${weapon.name}.` };
    if ((Number(ammo.data.quantity) || 0) <= 0) return { error: `No ${ammo.name} left.` };
  }

  const ab = actor.derived.abilities;
  const isMelee = mode === 'melee';
  const abilityKey = isMelee ? 'str' : 'dex';
  const abilityMod = ab[abilityKey].mod;
  const ammoAttack = Number(ammo?.data.attackBonus) || 0;
  const footer = [];
  let attack = abilityMod + (Number(w.attackBonus) || 0) + ammoAttack + modifier;
  if (!quick) {
    const pool = isMelee ? Number(actor.data.bonuses?.attackMelee) || 0 : Number(actor.data.bonuses?.attackMissile) || 0;
    const classAttack = actor.derived.attack?.value ?? 0;
    attack += classAttack + pool;
    if (classAttack) footer.push(`Attack ${signed(classAttack)}`);
    if (pool) footer.push(`${WEAPON_QUALITIES[mode]} ${signed(pool)}`);
    if (modifier) footer.push(`Modifier ${signed(modifier)}`);
  }
  if (abilityMod) footer.push(`${ABILITY_ABBR[abilityKey]} ${signed(abilityMod)}`);
  if (w.attackBonus) footer.push(`${weapon.name} ${signed(w.attackBonus)}`);
  if (ammoAttack) footer.push(`${ammo.name} ${signed(ammoAttack)}`);

  // One damage value (Whiterook's S/M vs L split is simplified away). DEX never adds damage.
  const damage = mode === 'melee' ? w.melee?.damage : mode === 'thrown' ? w.thrown?.damage : ammoRow?.damage;
  const flat = (Number(w.damageBonus) || 0) + (Number(ammo?.data.damageBonus) || 0) + (mode === 'missile' ? 0 : ab.str.mod);
  const rolls = [{ formula: attack ? `${die()} + ${attack}` : die(), label: 'Attack' }];
  if (damage) rolls.push({ formula: flat ? `${damage} + ${flat}` : damage, label: 'Damage' });

  // Firing uses one ammo; throwing uses one of the weapon (it stays at 0, recoverable).
  if (ammo) {
    tavern.documents.update(ammo.id, [{ op: 'inc', path: 'quantity', by: -1, min: 0 }]);
    footer.push(`${ammo.name}: ${Math.max(0, (Number(ammo.data.quantity) || 0) - 1)} left`);
  }
  if (mode === 'thrown') {
    tavern.documents.update(weapon.id, [{ op: 'inc', path: 'quantity', by: -1, min: 0 }]);
    footer.push(`${weapon.name}: ${Math.max(0, (Number(w.quantity) || 0) - 1)} left`);
  }
  return rolledCard({ title: weapon.name, subtitle: `${actor.name} · ${WEAPON_QUALITIES[mode]}${quick ? '' : ' (full)'}`, rows: footerRows(footer) }, rolls);
});

// ---- abilities ----
tavern.actions.register('ability', (ctx) => {
  const actor = charOf(ctx);
  const item = heldDoc(ctx.args.itemId);
  const a = item.data;
  if (item.type !== 'osr.ability') return { error: 'Not an ability.' };
  if ((a.uses?.max ?? 0) > 0 && (a.uses?.value ?? 0) <= 0) return { error: `${item.name} has no uses left.` };

  // Resource costs: every one ("all"), or the one chosen in the sheet ("choice"). The sheet passes the
  // character's resources as { id, slug }; their values are read here.
  const resources = new Map((ctx.args.resources ?? []).map((r) => [normalizeSlug(r.slug), r]));
  const costs = (a.costs ?? []).filter((c) => c.slug);
  let spends = [];
  if (a.costMode === 'choice' && costs.length >= 2) {
    const pick = costs.find((c) => resources.get(normalizeSlug(c.slug))?.id === ctx.args.resourceId);
    if (!pick) return { error: 'Choose which resource to spend.' };
    spends = [{ cost: pick, res: heldDoc(ctx.args.resourceId) }];
  } else {
    for (const c of costs) {
      const ref = resources.get(normalizeSlug(c.slug));
      if (!ref) return { error: `No resource "${c.slug}".` };
      spends.push({ cost: c, res: heldDoc(ref.id) });
    }
  }
  for (const s of spends) if ((Number(s.res.data.value) || 0) < s.cost.amount) return { error: `Not enough ${s.res.name}.` };

  if ((a.uses?.max ?? 0) > 0) tavern.documents.update(item.id, [{ op: 'inc', path: 'uses.value', by: -1, min: 0 }]);
  for (const s of spends) tavern.documents.update(s.res.id, [{ op: 'inc', path: 'value', by: -s.cost.amount, min: 0 }]);

  const abilMod = a.modifier ? actor.derived.abilities[a.modifier]?.mod ?? 0 : 0;
  const withMod = (f) => (abilMod ? `${f} + ${abilMod}` : f);
  const footer = [];
  if ((a.uses?.max ?? 0) > 0) footer.push(`Uses ${Math.max(0, a.uses.value - 1)}/${a.uses.max}`);
  for (const s of spends) footer.push(`${s.res.name} −${s.cost.amount}`);
  if (a.modifier) footer.push(`${ABILITY_ABBR[a.modifier]} ${signed(abilMod)}`);
  const card = { title: item.name, subtitle: a.category || 'Ability', text: a.description || undefined, rows: footerRows(footer) };

  if ((a.resolution === 'formula' || a.resolution === 'target') && a.formula) {
    const t = Number(a.target) || 0;
    return rolledCard(card, [{ formula: withMod(a.formula), label: item.name }], a.resolution === 'target'
      ? ([r]) => {
        const ok = a.comparison === 'lte' ? r.total <= t : r.total >= t;
        return { tone: ok ? 'success' : 'danger', rows: [{ label: `${a.comparison === 'lte' ? '≤' : '≥'} ${t}`, value: ok ? 'Success' : 'Failure', tone: ok ? 'success' : 'danger' }, ...footerRows(footer)] };
      } : null);
  }
  if (a.resolution === 'save' && a.save) {
    const target = actor.derived.saves?.[a.save];
    return rolledCard(card, [{ formula: withMod(die()), label: `${SAVES[a.save]} save` }], target == null ? null
      : ([r]) => ({ tone: r.total >= target ? 'success' : 'danger', rows: [{ label: `Target ${target}`, value: r.total >= target ? 'Success' : 'Failure', tone: r.total >= target ? 'success' : 'danger' }, ...footerRows(footer)] }));
  }
  return tavern.chat.card(card);
});

// ---- spells ----
function castingContext(ctx) {
  const actor = charOf(ctx);
  const spell = heldDoc(ctx.args.itemId);
  const summary = actor.derived.casting?.[ctx.args.castingId];
  if (spell.type !== 'osr.spell' || !summary) throw new Error('That spell or casting system is gone.');
  const cls = heldDoc(summary.classId);
  const castings = castingsOf(cls);
  const entry = castings[summary.id];
  return { actor, spell, summary, cls, castings, entry };
}
const saveCastings = (cls, castings) => tavern.documents.update(cls.id, { data: { castings } });

/** The character's spellbooks and spells, as plain docs, for availability checks. */
function booksAndSpells(actorId) {
  const mine = heldIds(actorId);
  return [...tavern.documents.list({ type: 'osr.container' }), ...tavern.documents.list({ type: 'osr.spell' })]
    .filter((i) => mine(i.id)).map((i) => tavern.documents.get(i.id)).filter(Boolean);
}

tavern.actions.register('cast', (ctx) => {
  const { actor, spell, summary, cls, castings, entry } = castingContext(ctx);
  const s = spell.data;
  const level = Number(s.level) || 1;
  if (!s.identified && ctx.user.role !== 'gm') return { error: 'Unidentified spells cannot be cast.' };
  const held = heldSpellSlugs(booksAndSpells(actor.id));
  if (!spellAvailability(summary, entry, spell, held).available) return { error: `${spell.name} isn't available.` };
  const method = summary.method;
  const slug = spellSlug(spell);
  let footer;
  if (isPreparing(method)) {
    const index = entry.prepared.findIndex((p) => p.slug === slug && p.slotLevel === level && !p.used);
    if (index < 0) return { error: `${spell.name} isn't prepared.` };
    entry.prepared[index] = { ...entry.prepared[index], used: true };
    footer = `Level ${level}: ${entry.prepared.filter((p) => p.slotLevel === level && !p.used).length}/${summary.slotsMax[level - 1]} left`;
  } else if (method.resource === 'unlimited') {
    footer = 'Unlimited';
  } else if (method.resource === 'pool') {
    const cost = poolCost(method, level);
    const left = summary.poolMax - entry.pool.used;
    if (cost > left) return { error: `Not enough points for ${spell.name} (${cost}).` };
    entry.pool.used += cost;
    footer = `Pool −${cost}: ${left - cost}/${summary.poolMax} left`;
  } else {
    const max = summary.slotsMax[level - 1] ?? 0;
    const used = Number(entry.slotsUsed[level - 1]) || 0;
    if (used >= max) return { error: `No level ${level} slots left for ${spell.name}.` };
    const slotsUsed = Array.from({ length: 9 }, (_, i) => Number(entry.slotsUsed[i]) || 0);
    slotsUsed[level - 1] += 1;
    entry.slotsUsed = slotsUsed;
    footer = `Level ${level}: ${max - used - 1}/${max} left`;
  }
  castings[summary.id] = entry;
  if (method.resource !== 'unlimited') saveCastings(cls, castings);
  const time = s.castingTimeValue > 0 ? `Casting time: ${s.castingTimeValue} ${s.castingTimeUnit}` : '';
  return tavern.chat.card({
    title: spell.name, subtitle: `Level ${level} · ${cls.name}`, text: s.description || undefined,
    rows: footerRows([time, footer].filter(Boolean)),
  });
});

tavern.actions.register('learn', (ctx) => {
  const { actor, spell, summary, cls, castings, entry } = castingContext(ctx);
  if (summary.method.acquisition !== 'book') return { error: 'This casting system does not learn from books.' };
  if (!spell.data.identified && ctx.user.role !== 'gm') return { error: 'Identify the spell first.' };
  const slug = spellSlug(spell);
  if (entry.learned.includes(slug)) return { error: 'Already learned.' };
  const books = heldBookIds(booksAndSpells(actor.id));
  if (!books.has(spell.parentId)) return { error: `${spell.name} must be in a spellbook you carry.` };
  const level = Number(cls.data.level) || 0;
  if (entry.failedLearn.some((f) => f.slug === slug && f.level === level)) return { error: `You can try ${spell.name} again at your next level.` };
  const chance = learnChance(actor.derived.abilities, entry, homebrew());
  const name = spell.data.identified ? spell.name : spell.data.unidentifiedName || 'Unknown Spell';
  const { messageId } = tavern.chat.card({ title: `Learn ${name}`, subtitle: `${cls.name} · ${chance}% chance` });
  const roll = tavern.rolls.onCard(messageId, { formula: '1d100', label: 'Learn' });
  const ok = roll.total <= chance;
  entry.failedLearn = entry.failedLearn.filter((f) => f.slug !== slug);
  if (ok) entry.learned = [...entry.learned, slug]; else entry.failedLearn.push({ slug, level });
  castings[summary.id] = entry;
  saveCastings(cls, castings);
  tavern.chat.updateCard(messageId, { tone: ok ? 'success' : 'danger', rows: [{ label: `≤ ${chance}`, value: ok ? 'Learned' : 'Failed', tone: ok ? 'success' : 'danger' }] });
  return { ok };
});

// ---- class advancement ----
function activeClasses(actorId) {
  return tavern.documents.list({ type: 'osr.class' }).filter((x) => x.parentId === actorId)
    .map((x) => tavern.documents.get(x.id)).filter((x) => x && x.data.active !== false);
}

tavern.actions.register('levelup', (ctx) => {
  const actor = charOf(ctx);
  const cls = heldDoc(ctx.args.itemId);
  if (cls.type !== 'osr.class') return { error: 'Not a class.' };
  const c = cls.data;
  const next = (c.levels ?? [])[Number(c.level) || 0];
  if (!next || (Number(c.xp) || 0) < next.xp) return { error: 'Not enough XP to level up.' };
  const conMod = actor.derived.abilities.con.mod;
  const divisor = Math.max(1, activeClasses(actor.id).length);
  const newLevel = (Number(c.level) || 0) + 1;
  const hd = String(c.hitDice || 'd8').replace(/^d/i, '1d');
  const { messageId } = tavern.chat.card({ title: `${cls.name}: Level ${newLevel}`, subtitle: `${actor.name} · Hit Dice ${c.hitDice}` });
  const roll = tavern.rolls.onCard(messageId, { formula: hd, label: 'Hit points' });
  const gained = Math.max(1, Math.floor((roll.total + conMod) / divisor));
  tavern.documents.update(cls.id, [{ op: 'set', path: 'level', value: newLevel }]);
  tavern.documents.update(actor.id, [{ op: 'inc', path: 'hp.max', by: gained }, { op: 'inc', path: 'hp.value', by: gained }]);
  tavern.chat.updateCard(messageId, { tone: 'success', rows: [{ label: 'HP gained', value: `+${gained}` }, { label: '', value: `CON ${signed(conMod)}${divisor > 1 ? ` · ÷${divisor} classes` : ''}` }] });
  return { gained };
});

tavern.actions.register('distribute', (ctx) => {
  const actor = charOf(ctx);
  const pending = Number(actor.data.xp?.pending) || 0;
  const classes = activeClasses(actor.id);
  if (!classes.length) return { error: 'No active classes.' };
  const share = Math.floor(pending / classes.length);
  if (share < 1) return { error: 'Not enough Awarded XP to distribute.' };
  for (const c of classes) tavern.documents.update(c.id, [{ op: 'inc', path: 'xp', by: share }]);
  tavern.documents.update(actor.id, [{ op: 'set', path: 'xp.pending', value: pending - share * classes.length }]);
  return { share };
});

// ---- effects (pages can't add or remove effects themselves) ----
tavern.actions.register('effect-save', (ctx) => {
  const target = String(ctx.args.targetId || ctx.doc?.id || '');
  if (!target) return { error: 'No document.' };
  return { id: tavern.effects.add(target, ctx.args.effect) };
});
tavern.actions.register('effect-remove', (ctx) => ({ removed: tavern.effects.remove(String(ctx.args.targetId), String(ctx.args.effectId)) }));

// ---- refresh: casting, resources and ability uses on a period (sheet, party sheet, OSR tools widget) ----
function refreshActor(actorId, period) {
  const actor = tavern.documents.get(actorId);
  if (!actor || actor.type !== 'osr.character') return 0;
  const derived = actor.derived ?? {};
  let changed = 0;
  const mine = heldIds(actorId);
  // Casting systems on this period regain slots and pool; preparing methods also clear their prepared list.
  const byClass = new Map();
  for (const s of Object.values(derived.casting ?? {})) {
    if (s.method.period !== period || s.method.resource === 'unlimited') continue;
    if (!byClass.has(s.classId)) byClass.set(s.classId, castingsOf(tavern.documents.get(s.classId)));
    const castings = byClass.get(s.classId);
    const e = castingEntry(castings[s.id]);
    e.slotsUsed = [];
    e.pool.used = 0;
    if (isPreparing(s.method)) e.prepared = [];
    castings[s.id] = e;
  }
  for (const [id, castings] of byClass) { tavern.documents.update(id, { data: { castings } }); changed++; }
  for (const r of tavern.documents.list({ type: 'osr.resource' }).filter((x) => mine(x.id))) {
    const doc = tavern.documents.get(r.id);
    if (doc?.data.period !== period) continue;
    const slug = normalizeSlug(doc.data.identifier || doc.name);
    tavern.documents.update(r.id, [{ op: 'set', path: 'value', value: (Number(doc.data.max) || 0) + (derived.resourceBonuses?.[slug]?.value ?? 0) }]);
    changed++;
  }
  for (const a of tavern.documents.list({ type: 'osr.ability' }).filter((x) => mine(x.id))) {
    const doc = tavern.documents.get(a.id);
    if (!doc || !(doc.data.uses?.max > 0) || doc.data.uses.period !== period) continue;
    tavern.documents.update(a.id, [{ op: 'set', path: 'uses.value', value: doc.data.uses.max }]);
    changed++;
  }
  return changed;
}

tavern.actions.register('refresh', (ctx) => {
  const period = String(ctx.args.period ?? 'day');
  const target = ctx.doc ?? tavern.parties.active();
  const ids = target?.type === 'core.party' ? target.data.members ?? [] : target ? [target.id] : [];
  let changed = 0;
  for (const id of ids) changed += refreshActor(id, period);
  if (target?.type === 'core.party' || !ctx.doc) tavern.chat.card({ title: `Refresh: ${period}`, subtitle: `${changed} things refreshed.` });
  return { changed };
});

// ---- the party's XP award (shares per retainer; deposits into each character's Awarded XP) ----
export const SHARES = { none: 0, '1/5': 0.2, '1/4': 0.25, '1/3': 1 / 3, '2/5': 0.4, '1/2': 0.5, '3/5': 0.6, '2/3': 2 / 3, '3/4': 0.75, '4/5': 0.8, full: 1 };
const shareOf = (v, d = 1) => (typeof v === 'string' && v in SHARES ? SHARES[v] : d);

/** perHead = floor(total / headcount); each gets floor(perHead x share), then x (100 + modifier) / 100. */
export function splitXp(total, members) {
  const perHead = Math.floor(total / Math.max(1, members.length));
  return members.map((m) => ({ id: m.id, name: m.name, xp: Math.floor((Math.floor(perHead * m.xpShare) * (100 + m.modifier)) / 100) }));
}

function partyMembers(party) {
  const splits = party.flags?.osr?.retainers ?? {};
  return (party.data.members ?? []).map((id) => tavern.documents.get(id)).filter((a) => a && a.type === 'osr.character').map((a) => {
    const retainer = splits[a.id]?.retainer ?? false;
    return {
      id: a.id, name: a.name, retainer,
      xpShare: retainer ? shareOf(splits[a.id]?.xpShare) : 1, lootShare: retainer ? shareOf(splits[a.id]?.lootShare) : 1,
      modifier: Number(splits[a.id]?.xpModifier) || 0,
      treasureXp: a.derived?.treasure?.unawardedXp ?? 0,
    };
  });
}

tavern.actions.register('preview-xp', (ctx) => {
  if (!ctx.doc || ctx.doc.type !== 'core.party') return { error: 'Open this from a party.' };
  const members = partyMembers(ctx.doc);
  const treasure = members.reduce((n, m) => n + m.treasureXp, 0);
  const monster = Number(ctx.args.monsterXp) || 0;
  return { treasure, monster, total: treasure + monster, split: splitXp(treasure + monster, members), members };
});

tavern.actions.register('award-xp', (ctx) => {
  if (ctx.user.role !== 'gm') return { error: 'Only a GM awards XP.' };
  if (!ctx.doc || ctx.doc.type !== 'core.party') return { error: 'Open this from a party.' };
  const members = partyMembers(ctx.doc);
  if (!members.length) return { error: 'The party has no characters.' };
  const treasure = members.reduce((n, m) => n + m.treasureXp, 0);
  const monster = Number(ctx.args.monsterXp) || 0;
  const total = treasure + monster;
  const split = splitXp(total, members);
  for (const s of split) tavern.documents.update(s.id, [{ op: 'inc', path: 'xp.pending', by: s.xp }]);
  // The treasure has been paid out as XP: mark it XP Awarded, so it isn't counted again.
  let marked = 0;
  const parents = new Map(tavern.documents.list({}).map((d) => [d.id, d.parentId]));
  const ownedByMember = (id) => { for (let p = parents.get(id); p; p = parents.get(p)) if (members.some((m) => m.id === p)) return true; return false; };
  for (const t of tavern.documents.list({ type: 'osr.treasure' })) {
    if (!ownedByMember(t.id)) continue;
    const doc = tavern.documents.get(t.id);
    if (doc && doc.data.givesXp !== false && !doc.data.xpAwarded) { tavern.documents.update(t.id, [{ op: 'set', path: 'xpAwarded', value: true }]); marked++; }
  }
  const entry = { at: Date.now(), session: tavern.sessions?.active?.()?.id ?? null, treasure, monster, total, split, marked };
  const key = `ledger.${ctx.doc.id}`;
  tavern.store.set(key, [...(tavern.store.get(key) ?? []), entry].slice(-100));
  tavern.chat.card({ title: 'Experience awarded', subtitle: `${total} XP: ${treasure} from treasure, ${monster} from creatures.`, rows: split.map((s) => ({ label: s.name, value: `${s.xp} XP` })) });
  return entry;
});

// ---- creature and vehicle (kept from the first pass until they get Whiterook-style sheets) ----
tavern.rolls.register('damage', (doc, ctx) => {
  const row = doc.data.attacks?.[ctx.row ?? 0];
  return { formula: row?.attackDamage || '1d6', label: `${row?.attackName || 'Attack'} damage` };
});
tavern.rolls.register('hitdice', (doc) => ({ formula: doc.data.hpDice || '1d8', label: `${doc.name} hit points` }));
tavern.documents.prepare('osr.vehicle', (doc) => {
  let cargo = 0;
  for (const h of doc.held ?? []) cargo += (Number(h.data.weight) || 0) * (Number(h.data.quantity) || 1);
  return { cargoLoad: cargo };
});
