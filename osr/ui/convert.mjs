// Converts exported Foundry compendium documents (Dolmenwood's pack format) into the OSR system's
// Whiterook-shaped documents. Pure functions: no DOM, no tavern calls, so they run in the import
// widget, the archive tool (tools/foundry-to-archive.mjs) and Node tests.
//
// convertPack(json, { lang }) -> { docs: [{ type, name, data, folder, sourceId }], folders, label, skipped, notes }
//
// Mapping notes (Dolmenwood -> Whiterook):
// - Saves: Doom -> Death, Ray -> Ray, Hold -> Hold, Blast -> Breath, Spell -> Spell.
// - Weight: Dolmenwood counts coin-weight; OSR items weigh in pounds (10 coins = 1 lb).
// - Weapons: one damage value. Missile weapons take their damage from ammunition in Whiterook, so a
//   bow's own damage is kept in its description.
// - Holy spells use the Divine source; glamours become abilities. Runes become Fairy spells (lesser,
//   greater, mighty = levels 1-3), and fairy classes get a Fairy Runes casting with the Rune Usage
//   Frequency in its Uses table (1/1/1, from 5th 2/1/1, from 10th 3/1/1) and Refresh table (day / level
//   gained / never, from 5th day / week / never, from 10th day / day / year). Class and kindred traits become abilities beside their class/ancestry.

const RUNE_LEVELS = { lesser: 1, greater: 2, mighty: 3 };
const DENOMS = new Set(['cp', 'sp', 'gp', 'pp']);
const SAVE_MAP = { doom: 'death', ray: 'ray', hold: 'hold', blast: 'breath', spell: 'spell' };

// ---- Text clean-up ----

/**
 * Text where nearly every word has each character doubled ("ttaallll tthhiicckkeettss") is an
 * export fault (spaces are not doubled): collapse the pairs word by word.
 */
export function fixDoubled(text) {
  if (typeof text !== 'string' || text.length < 12) return { text, fixed: false };
  const isDoubled = (w) => w.length >= 2 && w.length % 2 === 0 && [...w].every((c, i) => i % 2 === 1 || c === w[i + 1]);
  const words = text.split(/(\s+)/);
  const real = words.filter((w) => w.trim() && w.length >= 2);
  if (real.length < 3 || real.filter(isDoubled).length / real.length < 0.8) return { text, fixed: false };
  return { text: words.map((w) => (isDoubled(w) ? [...w].filter((_, i) => i % 2 === 0).join('') : w)).join(''), fixed: true };
}

/** Foundry's HTML to the Markdown the OSR sheets show. */
/**
 * Foundry's inline text as Tavern Moot embeds (ADR 0111): inline rolls (`[[/r 1d6]]{Label}`,
 * `[[1d6]]`) become `@roll[…]`; document links (`@UUID[…]{Label}`, `@Compendium[…]{Label}`) keep
 * their label (the documents aren't here); Whiterook's enrichers (`@attack[mode:melee;label:Claw]`,
 * `@damage[formula:2d6;type:fire]`, `@heal[formula:1d8]`, `@save[spell;formula:2]`) become this
 * system's embeds of the same name.
 */
export function foundryEmbeds(text) {
  if (!text || (!text.includes('[[') && !text.includes('@'))) return text ?? '';
  const quote = (v) => `"${String(v).replace(/"/g, '')}"`;
  const params = (raw) => {
    const out = { positional: '' };
    for (const part of raw.split(';').map((p) => p.trim()).filter(Boolean)) {
      const at = part.indexOf(':');
      if (at < 0) out.positional = part;
      else out[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).trim();
    }
    return out;
  };
  return String(text)
    .replace(/\[\[\/(?:r|roll|gmr|br|sr|publicroll)\s+([^\]]+?)\s*\]\](?:\{([^}]*)\})?/gi, (_, f, label) => `@roll[${f.replace(/#.*$/, '').trim()}]${label ? `{${label}}` : ''}`)
    .replace(/\[\[([^/\]][^\]]*?)\]\](?:\{([^}]*)\})?/g, (_, f, label) => `@roll[${f.trim()}]${label ? `{${label}}` : ''}`)
    .replace(/@(?:UUID|Compendium|Actor|Item|JournalEntry|RollTable|Scene|Macro)\[[^\]]*\](?:\{([^}]*)\})?/g, (_, label) => label ?? '')
    .replace(/@(attack|damage|heal|save)\[([^\]]*)\]/gi, (whole, kind, raw) => {
      const p = params(raw);
      const label = p.label ? `{${p.label.replace(/[{}]/g, '')}}` : '';
      switch (kind.toLowerCase()) {
        case 'attack': {
          const mode = (p.mode || p.positional || '').toLowerCase();
          return mode || label ? `@attack[${mode || 'bonus'}]${label}` : '@attack';
        }
        case 'damage':
          return p.formula ? `@damage[${p.formula}]${label}${p.type ? `(type: ${quote(p.type)})` : ''}` : whole;
        case 'heal':
          return p.formula ? `@heal[${p.formula}]${label}` : whole;
        default: {
          const category = (p.category || p.positional || '').toLowerCase();
          return category ? `@save[${category}]${label}${p.formula ? `(bonus: ${quote(p.formula)})` : ''}` : whole;
        }
      }
    });
}

export function htmlToMarkdown(html) {
  if (!html) return '';
  return foundryEmbeds(String(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n')
    .replace(/<\s*(strong|b)\s*>/gi, '**').replace(/<\/\s*(strong|b)\s*>/gi, '**')
    .replace(/<\s*(em|i)\s*>/gi, '*').replace(/<\/\s*(em|i)\s*>/gi, '*')
    .replace(/<\s*li\s*>/gi, '- ').replace(/<\/\s*li\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim());
}

const humanize = (id) => String(id || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** A localisation key resolved against a lang object ({ "DOLMEN": { "Traits": {...} } } or flat). */
export function resolveKey(key, lang) {
  if (!key) return '';
  if (lang) {
    if (typeof lang[key] === 'string') return lang[key];
    let cur = lang;
    for (const part of key.split('.')) cur = cur?.[part];
    if (typeof cur === 'string') return cur;
  }
  return '';
}

// ---- helpers ----
const clampText = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const lbs = (coins) => Math.round(Math.max(0, num(coins)) / 10 * 100) / 100;
/** Hit dice as Whiterook writes them: "1d6" -> "d6". */
const hd = (die) => String(die || 'd6').replace(/^1d/i, 'd');
const lines = (pairs) => pairs.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `**${k}:** ${v}`).join('\n\n');

function physical(sys, extra = {}) {
  return {
    identified: true, quantity: Math.max(0, Math.trunc(num(sys.quantity, 1))), weight: lbs(sys.weightCoins),
    costValue: Math.max(0, num(sys.cost)), costDenomination: DENOMS.has(sys.costDenomination) ? sys.costDenomination : 'gp',
    state: sys.equipped ? 'readied' : 'carried', description: htmlToMarkdown(sys.notes), ...extra,
  };
}

/** Gear slots (Dolmenwood slot encumbrance): its slots when the pack sets them (else 1, a general item), per stack. */
const slotted = (sys) => ({ slots: num(sys.weightSlots) > 0 ? num(sys.weightSlots) : 1, bundle: Math.max(1, Math.trunc(num(sys.stackSize, 1))) });
const BULKS = new Set(['none', 'light', 'medium', 'heavy']);

function applyFix(report, value) {
  const r = fixDoubled(value);
  if (r.fixed) report.repaired = (report.repaired || 0) + 1;
  return r.text;
}

// ---- traits (class and kindred) to abilities ----
function traitAbilities(owner, traits, lang, report) {
  const out = [];
  for (const [group, list] of Object.entries(traits || {})) {
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      const name = resolveKey(t.nameKey, lang) || humanize(t.id);
      if (!resolveKey(t.nameKey, lang)) report.unresolved += 1;
      const desc = resolveKey(t.descKey, lang);
      const maxUses = Math.max(0, Math.trunc(num(t.maxUses)));
      const usage = t.usageFrequency ? resolveKey(t.usageFrequency, lang) || humanize(String(t.usageFrequency).split('.').pop()) : '';
      out.push({
        type: 'osr.ability', name: clampText(name, 100),
        data: {
          category: clampText(`${owner} (${humanize(group)})`, 60), activation: t.traitType === 'active' ? 'active' : 'passive',
          resolution: t.rollFormula ? 'formula' : 'none', formula: clampText(t.rollFormula || '', 100),
          uses: { max: maxUses, value: maxUses, period: maxUses ? (/day/i.test(usage) ? 'day' : 'custom') : '', customLabel: maxUses && !/day/i.test(usage) ? clampText(usage, 60) : '' },
          description: htmlToMarkdown(desc) || (usage ? `Usage: ${usage}` : ''),
        },
      });
    }
  }
  return out;
}

// ---- per-type converters: (foundry item, ctx) -> doc | doc[] | null ----
const CONVERTERS = {
  Item(it) { return { type: 'osr.item', name: it.name, data: physical(it.system || {}, slotted(it.system || {})) }; },
  Foraged(it) {
    const s = it.system || {};
    const text = [htmlToMarkdown(s.notes), s.effects ? `**Effect:** ${htmlToMarkdown(s.effects)}` : '', `**Foraged** (${s.type || 'plant'}), availability ${num(s.availability, 6)}-in-6.`].filter(Boolean).join('\n\n');
    return { type: 'osr.item', name: it.name, data: { ...physical(s, slotted(s)), description: text } };
  },
  Container(it) {
    const s = it.system || {};
    return { type: 'osr.container', name: it.name, data: { ...physical(s), kind: 'generic', capacity: s.infiniteCapacity ? 0 : lbs(s.capacityCoins), weightReduction: s.ignoreEncumbrance ? 100 : 0, slotCapacity: s.infiniteCapacity ? 0 : Math.max(0, Math.trunc(num(s.capacitySlots, 10))) } };
  },
  Weapon(it) {
    const s = it.system || {};
    const quals = Array.isArray(s.qualities) ? s.qualities : ['melee'];
    const missile = quals.includes('missile');
    const melee = quals.includes('melee') || !missile;
    const ranges = { rangeShort: Math.max(0, num(s.rangeShort)), rangeMedium: Math.max(0, num(s.rangeMedium)), rangeLong: Math.max(0, num(s.rangeLong)) };
    const base = physical(s, slotted(s));
    return {
      type: 'osr.weapon', name: it.name,
      data: {
        ...base, qualities: { melee, twoHanded: false, thrown: false, missile }, attackBonus: Math.trunc(num(s.toHitBonus)), damageBonus: 0,
        melee: { length: 0, speed: 0, damage: melee ? clampText(s.damage || '1d6', 60) : '' },
        missile: { weaponId: missile ? clampText(s.weaponType || it.name, 60) : '', ...ranges },
        thrown: { damage: '', rangeShort: 0, rangeMedium: 0, rangeLong: 0 },
        description: [base.description, missile && s.damage ? `**Damage:** ${s.damage} (from its ammunition in this system)` : ''].filter(Boolean).join('\n\n'),
      },
    };
  },
  Armor(it) {
    const s = it.system || {};
    return { type: 'osr.armor', name: it.name, data: { ...physical(s), armorType: s.armorType === 'shield' ? 'shield' : 'armor', ac: Math.max(0, Math.trunc(num(s.ac, 10))), bulk: BULKS.has(s.bulk) ? s.bulk : 'auto' } };
  },
  Treasure(it) {
    const s = it.system || {};
    return { type: 'osr.treasure', name: it.name, data: { ...physical(s, slotted(s)), costValue: 0, value: Math.max(0, num(s.cost)), denomination: DENOMS.has(s.costDenomination) ? s.costDenomination : 'gp', givesXp: true, xpAwarded: !!s.banked, coin: false } };
  },
  Spell(it) {
    const s = it.system || {};
    return { type: 'osr.spell', name: it.name, data: { identified: true, level: Math.max(1, Math.trunc(num(s.rank, 1))), sources: ['arcane'], tags: [], castingTimeValue: 1, castingTimeUnit: 'round', description: [lines([['Range', s.range], ['Duration', s.duration]]), htmlToMarkdown(s.description)].filter(Boolean).join('\n\n') } };
  },
  HolySpell(it) {
    const s = it.system || {};
    return { type: 'osr.spell', name: it.name, data: { identified: true, level: Math.max(1, Math.trunc(num(s.rank, 1))), sources: ['divine'], tags: [], castingTimeValue: 1, castingTimeUnit: 'round', description: [lines([['Range', s.range], ['Duration', s.duration], ['Prayer', s.prayerName]]), htmlToMarkdown(s.description)].filter(Boolean).join('\n\n') } };
  },
  Glamour(it) {
    const s = it.system || {};
    const always = /always/i.test(s.usageFrequency || '');
    return { type: 'osr.ability', name: it.name, data: { category: 'Glamour', activation: always ? 'passive' : 'active', resolution: 'none', description: [lines([['Range', s.range], ['Duration', s.duration], ['Usage', s.usageFrequency]]), htmlToMarkdown(s.description)].filter(Boolean).join('\n\n') } };
  },
  Rune(it) {
    const s = it.system || {};
    // A Fairy spell by magnitude; its uses come from the casting class's Uses table (Fairy Runes).
    const magnitude = RUNE_LEVELS[s.magnitude] ? s.magnitude : 'lesser';
    return { type: 'osr.spell', name: it.name, data: { identified: true, level: RUNE_LEVELS[magnitude], sources: ['fairy'], tags: [], castingTimeValue: 1, castingTimeUnit: 'round', description: [`**${humanize(magnitude)} rune**`, htmlToMarkdown(s.description)].filter(Boolean).join('\n\n') } };
  },
  Kindred(it, ctx) {
    const s = it.system || {};
    const text = lines([['Size', humanize(s.size)], ['Type', humanize(s.creatureType)], ['Languages', (s.languages || []).map(humanize).join(', ')], ['Age', s.ageFormula], ['Lifespan', s.lifespanFormula], ['Height', s.heightFormula], ['Weight', s.weightFormula]]);
    return [{ type: 'osr.ancestry', name: it.name, data: { description: text } }, ...traitAbilities(it.name, s.traits, ctx.lang, ctx.report)];
  },
  Class(it, ctx) {
    const s = it.system || {};
    const trim = (arr) => (Array.isArray(arr) ? (arr.length > 15 ? arr.slice(1) : arr).map((n) => Math.trunc(num(n))) : []);
    const xp = Array.isArray(s.xpThresholds) ? (s.xpThresholds.length > 15 && s.xpThresholds[0] === 0 && s.xpThresholds[1] === 0 ? s.xpThresholds.slice(1) : s.xpThresholds) : [];
    const atk = trim(s.attackProgression);
    const saves = Object.fromEntries(Object.entries(s.saveProgressions || {}).map(([k, v]) => [SAVE_MAP[k] ?? k, trim(v)]));
    const count = Math.max(1, xp.length, atk.length, ...Object.values(saves).map((v) => v.length));
    const levels = Array.from({ length: count }, (_, i) => ({
      xp: Math.max(0, Math.trunc(num(xp[i]))), attack: atk[i] ?? atk.at(-1) ?? 0,
      ...Object.fromEntries(['death', 'ray', 'hold', 'breath', 'spell'].map((k) => [k, Math.min(20, Math.max(0, saves[k]?.[i] ?? saves[k]?.at(-1) ?? 18))])),
    }));
    const castings = {};
    if (s.spellType === 'arcane' || s.spellType === 'holy') {
      const slots = (Array.isArray(s.spellProgression) ? s.spellProgression : []).map((row) => (Array.isArray(row) ? row.map((n) => Math.max(0, Math.trunc(num(n)))) : []));
      castings.main = { method: s.spellType === 'arcane' ? 'vancian-book' : 'divine-prepared', source: s.spellType === 'arcane' ? 'arcane' : 'divine', progression: { slots, pool: [], maxLevel: [], known: [] } };
    }
    if (s.spellType === 'fairy') {
      const uses = Array.from({ length: count }, (_, i) => [i < 4 ? 1 : i < 9 ? 2 : 3, 1, 1]);
      const refresh = Array.from({ length: count }, (_, i) => (i < 4 ? ['day', 'level', 'ever'] : i < 9 ? ['day', 'week', 'ever'] : ['day', 'day', 'year']));
      castings.runes = { name: 'Fairy Runes', method: 'fairy-runes', source: 'fairy', progression: { slots: [], pool: [], maxLevel: [], known: [], uses, refresh } };
    }
    const prof = [s.weaponsProficiency?.length ? `**Weapons:** ${s.weaponsProficiency.map(humanize).join(', ')}` : '', s.armorProficiency?.length ? `**Armour:** ${s.armorProficiency.map(humanize).join(', ')}` : '',
      s.primeAbilities?.length ? `**Prime abilities:** ${s.primeAbilities.map(humanize).join(', ')}` : '', s.requiredKindred ? `**Kindred:** ${humanize(s.requiredKindred)}` : ''].filter(Boolean).join('\n\n');
    const skills = Object.entries(s.skillProgressions || {}).filter(([, v]) => Array.isArray(v) && v.length)
      .map(([k, v]) => ({ type: 'osr.ability', name: humanize(k), data: { category: `${it.name} (Skills)`, activation: 'active', resolution: 'target', formula: '1d6', comparison: 'gte', target: trim(v)[0] ?? 6, description: `Target by level: ${trim(v).join(', ')}` } }));
    return [{ type: 'osr.class', name: it.name, data: { hitDice: hd(s.hitDice?.die), xp: 0, level: 1, active: true, levels, castings, description: prof } },
      ...traitAbilities(it.name, s.traits, ctx.lang, ctx.report), ...skills];
  },
  Creature(it, ctx) {
    const s = it.system || {};
    const hp = s.hp || {};
    const text = (v) => applyFix(ctx.report, typeof v === 'string' ? v : '');
    const SL = { doom: 'Doom', ray: 'Ray', hold: 'Hold', blast: 'Blast', spell: 'Spell' };
    return {
      type: 'osr.creature', name: it.name,
      data: {
        level: num(s.level, 1), hpDice: clampText(s.hpDice || '1d8', 20), hp: { value: Math.max(0, num(hp.value)), max: Math.max(1, num(hp.max, 1)) }, ac: Math.trunc(num(s.ac, 10)),
        saves: Object.entries(s.saves || {}).map(([k, v]) => ({ label: SL[k] || humanize(k), target: Math.max(1, Math.min(30, Math.trunc(num(v, 14)))) })),
        morale: Math.max(2, Math.min(12, Math.trunc(num(s.morale, 7)))), xpAward: Math.max(0, Math.trunc(num(s.xpAward))),
        size: ['small', 'medium', 'large'].includes(s.size) ? s.size : 'medium', monsterType: clampText(s.monsterType, 40), intelligence: clampText(s.intelligence, 40), alignment: clampText(s.alignment, 40),
        attacks: (s.attacks || []).map((a) => ({
          attackName: clampText(a.attackName, 80), numAttacks: Math.max(1, Math.trunc(num(a.numAttacks, 1))), attackBonus: Math.trunc(num(a.attackBonus)),
          attackDamage: clampText(a.attackDamage || '', 40), attackEffect: clampText(a.attackEffect, 80), attackType: ['attack', 'breath', 'spell', 'other'].includes(a.attackType) ? a.attackType : 'other',
          rangeShort: Math.max(0, Math.trunc(num(a.rangeShort))), rangeMedium: Math.max(0, Math.trunc(num(a.rangeMedium))), rangeLong: Math.max(0, Math.trunc(num(a.rangeLong))), attackGroup: clampText(a.attackGroup, 40),
        })),
        specialAbilities: (s.specialAbilities || []).map((a) => ({ name: clampText(a.name, 80), description: htmlToMarkdown(text(a.description)) })),
        encounters: clampText(String(s.encounters ?? ''), 40), lairChance: Math.max(0, Math.min(100, Math.trunc(num(s.lairChance)))),
        behaviour: htmlToMarkdown(text(s.behaviour)), speech: clampText(text(s.speech), 200), possessions: clampText(text(s.possessions), 200), treasureType: clampText(String(s.treasureType ?? ''), 60),
        movement: { base: Math.max(0, num(s.speed) * 3), travelPoints: 0 }, notes: '',
      },
    };
  },
};

/** Fold the Foundry item type names Dolmenwood's compendia use. */
const TYPE_ALIASES = { plant: 'Foraged', fungus: 'Foraged' };

/**
 * Convert one exported pack (or a single exported document).
 * @param {object} json   The parsed export.
 * @param {{ lang?: object }} [opts]
 */
export function convertPack(json, opts = {}) {
  const report = { unresolved: 0, notes: [] };
  const ctx = { lang: opts.lang, report };
  const docs = [];
  const skipped = [];
  const list = Array.isArray(json?.items) ? json.items : json?.name && json?.type ? [json] : [];
  if (!list.length) skipped.push('Nothing to import: no "items" in this file.');
  if (json?.type === 'JournalEntry' || (json?.type === 'text')) skipped.push('Journal entries are not imported.');
  for (const it of list) {
    const key = TYPE_ALIASES[it.type] || it.type;
    const conv = CONVERTERS[key];
    if (!conv) { skipped.push(`${it.name ?? '(unnamed)'}: ${it.type} is not supported.`); continue; }
    try {
      // A converter may give several documents (a class and its traits): they share its folder.
      const out = [].concat(conv(it, ctx) ?? []);
      out.forEach((doc, i) => { doc.folder = it.folder || null; doc.sourceId = it._id ? (i ? `${it._id}-${i}` : it._id) : null; docs.push(doc); });
    } catch (err) {
      skipped.push(`${it.name ?? '(unnamed)'}: ${err.message}`);
    }
  }
  if (report.repaired) report.notes.push(`Repaired doubled characters in ${report.repaired} text fields.`);
  if (report.unresolved) report.notes.push(`${report.unresolved} trait names used keys that were not found in a language file; they were made readable from their ids. Add Dolmenwood's lang/en.json to resolve them.`);
  // Foundry's folders: { _id, name, folder (parent id or null) }. Only those the documents use, with their parents.
  const byId = new Map((Array.isArray(json?.folders) ? json.folders : []).map((f) => [f._id, f]));
  const used = new Set();
  for (const d of docs) for (let f = d.folder; f && byId.has(f) && !used.has(f); f = byId.get(f).folder) used.add(f);
  for (const d of docs) if (d.folder && !byId.has(d.folder)) d.folder = null;
  const folders = [...used].map((id) => ({ id, name: String(byId.get(id).name || 'Folder').slice(0, 100), parent: byId.get(id).folder || null }));
  // Parents before the folders inside them.
  const depth = (f) => { let n = 0; for (let p = f.parent; p && byId.has(p) && n < 20; p = byId.get(p).folder) n++; return n; };
  folders.sort((a, b) => depth(a) - depth(b));
  const label = json?.metadata?.label || json?.metadata?.name || json?.package || '';
  return { docs, folders, label: String(label), skipped, notes: report.notes };
}

const safe = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '-').replace(/-+/g, '-');
const slug = (s) => safe(String(s).toLowerCase()).replace(/^-|-$/g, '');

/**
 * An archive file (`{ format: 1, name, entries }`, what a package's `archives` entry points at) from
 * one converted pack: its folders as core.folder entries, then its documents in them, with what a
 * document holds (a class's abilities) under it. Parents come before what they hold.
 * @param {{docs: object[], folders: object[], label: string}} pack  a convertPack() result
 * @param {{ prefix: string, name?: string }} opts  prefix keeps ids unique between archives
 */
export function buildArchiveFile(pack, { prefix, name }) {
  const entries = [];
  const fid = (id) => `${safe(prefix)}-f-${safe(id)}`.slice(0, 64);
  for (const f of pack.folders) {
    entries.push({ id: fid(f.id), type: 'core.folder', name: f.name, ...(f.parent ? { parentId: fid(f.parent) } : {}) });
  }
  const taken = new Set(entries.map((e) => e.id));
  const unique = (base) => { let id = base.slice(0, 60); let n = 2; while (taken.has(id)) id = `${base.slice(0, 56)}-${n++}`; taken.add(id); return id; };
  for (const d of pack.docs) {
    const id = unique(`${safe(prefix)}-${safe(d.sourceId || slug(d.name))}`);
    entries.push({ id, type: d.type, name: d.name.slice(0, 100), ...(d.folder ? { parentId: fid(d.folder) } : {}), data: d.data });
    for (const c of d.children || []) {
      entries.push({ id: unique(`${id}-${slug(c.name).slice(0, 20)}`), type: c.type, name: c.name.slice(0, 100), parentId: id, data: c.data });
    }
  }
  return { format: 1, name: name || pack.label || prefix, entries };
}
