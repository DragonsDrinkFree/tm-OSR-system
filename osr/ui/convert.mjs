// Converts exported Foundry compendium documents (Dolmenwood's pack format) into OSR documents.
// Pure functions: no DOM, no tavern calls, so they run in the import widget and in Node tests.
//
// convertPack(json, { lang }) -> { docs: [{ type, name, data, children?: [...] }], skipped: [..], notes: [..] }
// A doc's `children` are documents it holds (a class's abilities); the widget creates them with
// the parent's id.

const ABILITY_KEYS = {
  strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha',
};
const SAVE_LABELS = { doom: 'Doom', ray: 'Ray', hold: 'Hold', blast: 'Blast', spell: 'Spell' };
const DENOMS = new Set(['cp', 'sp', 'gp', 'pp']);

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
export function htmlToMarkdown(html) {
  if (!html) return '';
  return String(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n')
    .replace(/<\s*(strong|b)\s*>/gi, '**').replace(/<\/\s*(strong|b)\s*>/gi, '**')
    .replace(/<\s*(em|i)\s*>/gi, '*').replace(/<\/\s*(em|i)\s*>/gi, '*')
    .replace(/<\s*li\s*>/gi, '- ').replace(/<\/\s*li\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const humanize = (id) =>
  String(id || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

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

// ---- Shared helpers ----

const clampText = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

function gearBase(sys) {
  const den = DENOMS.has(sys.costDenomination) ? sys.costDenomination : 'gp';
  return {
    quantity: Math.max(0, Math.trunc(num(sys.quantity, 1))),
    cost: Math.max(0, num(sys.cost)),
    costDenomination: den,
    weight: Math.max(0, num(sys.weightCoins)),
    equipped: !!sys.equipped,
    notes: htmlToMarkdown(sys.notes),
  };
}

function applyFix(report, label, value) {
  const r = fixDoubled(value);
  if (r.fixed) report.repaired = (report.repaired || 0) + 1;
  return r.text;
}

// ---- Traits (class and kindred) to abilities ----

function traitAbilities(traits, lang, report) {
  const out = [];
  for (const [group, list] of Object.entries(traits || {})) {
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      const name = resolveKey(t.nameKey, lang) || humanize(t.id);
      const desc = resolveKey(t.descKey, lang);
      if (!resolveKey(t.nameKey, lang)) report.unresolved += 1;
      const active = t.traitType === 'active';
      out.push({
        type: 'osr.ability',
        name: clampText(name, 100),
        data: {
          category: clampText(humanize(group), 40),
          activation: active ? 'active' : 'passive',
          formula: clampText(t.rollFormula || '', 60),
          usesMax: Math.max(0, Math.trunc(num(t.maxUses))),
          usesValue: Math.max(0, Math.trunc(num(t.maxUses))),
          period: '',
          notes: htmlToMarkdown(desc) || (t.usageFrequency ? `Usage: ${resolveKey(t.usageFrequency, lang) || t.usageFrequency}` : ''),
        },
      });
    }
  }
  return out;
}

// ---- Per-type converters: (foundry item, ctx) -> doc | null ----

const CONVERTERS = {
  Item(it) {
    const s = it.system || {};
    return { type: 'osr.item', name: it.name, data: { ...gearBase(s), availability: 'standard' } };
  },
  Foraged(it) {
    const s = it.system || {};
    return {
      type: 'osr.item', name: it.name,
      data: {
        ...gearBase(s), availability: 'foraged',
        foragedType: ['plant', 'fungus'].includes(s.type) ? s.type : 'other',
        forageRoll: Math.min(6, Math.max(1, Math.trunc(num(s.availability, 6)))),
        effectText: htmlToMarkdown(s.effects),
      },
    };
  },
  Container(it) {
    const s = it.system || {};
    return {
      type: 'osr.container', name: it.name,
      data: { ...gearBase(s), capacityCoins: Math.max(0, Math.trunc(num(s.capacityCoins, 400))), capacitySlots: Math.max(0, Math.trunc(num(s.capacitySlots, 10))), infinite: !!s.infiniteCapacity, ignoreEncumbrance: !!s.ignoreEncumbrance },
    };
  },
  Weapon(it) {
    const s = it.system || {};
    return {
      type: 'osr.weapon', name: it.name,
      data: {
        ...gearBase(s), damage: clampText(s.damage || '1d6', 40), toHit: Math.trunc(num(s.toHitBonus)),
        weaponType: clampText(s.weaponType || '', 40), qualities: Array.isArray(s.qualities) ? s.qualities.map(String) : ['melee'],
        rangeShort: Math.max(0, Math.trunc(num(s.rangeShort))), rangeMedium: Math.max(0, Math.trunc(num(s.rangeMedium))), rangeLong: Math.max(0, Math.trunc(num(s.rangeLong))),
        charges: { value: Math.max(0, num(s.charges?.value)), max: Math.max(0, num(s.charges?.max)) },
      },
    };
  },
  Armor(it) {
    const s = it.system || {};
    return {
      type: 'osr.armor', name: it.name,
      data: {
        ...gearBase(s), ac: Math.trunc(num(s.ac, 10)), armorType: s.armorType === 'shield' ? 'shield' : 'armor',
        bulk: ['none', 'light', 'medium', 'heavy'].includes(s.bulk) ? s.bulk : 'light', fit: ['small', 'medium', 'large'].includes(s.fit) ? s.fit : 'medium',
        charges: { value: Math.max(0, num(s.charges?.value)), max: Math.max(0, num(s.charges?.max)) },
      },
    };
  },
  Treasure(it) {
    const s = it.system || {};
    return {
      type: 'osr.treasure', name: it.name,
      data: {
        quantity: Math.max(0, Math.trunc(num(s.quantity, 1))), value: Math.max(0, num(s.cost)),
        denomination: DENOMS.has(s.costDenomination) ? s.costDenomination : 'gp', givesXp: true, banked: !!s.banked,
        coin: false, weight: Math.max(0, num(s.weightCoins)), notes: htmlToMarkdown(s.notes || s.effects),
      },
    };
  },
  Spell(it) {
    const s = it.system || {};
    return {
      type: 'osr.spell', name: it.name,
      data: { source: 'arcane', rank: Math.trunc(num(s.rank, 1)), range: clampText(s.range, 100), duration: clampText(s.duration, 100), notes: htmlToMarkdown(s.description) },
    };
  },
  HolySpell(it) {
    const s = it.system || {};
    return {
      type: 'osr.spell', name: it.name,
      data: { source: 'holy', rank: Math.trunc(num(s.rank, 1)), range: clampText(s.range, 100), duration: clampText(s.duration, 100), prayerName: clampText(s.prayerName, 100), notes: htmlToMarkdown(s.description) },
    };
  },
  Glamour(it) {
    const s = it.system || {};
    const always = /always/i.test(s.usageFrequency || '');
    return {
      type: 'osr.ability', name: it.name,
      data: {
        category: 'Glamour', activation: always ? 'passive' : 'active', period: '', usesMax: 0, usesValue: 0,
        notes: htmlToMarkdown(`${s.range ? `<p><strong>Range:</strong> ${s.range}</p>` : ''}${s.duration ? `<p><strong>Duration:</strong> ${s.duration}</p>` : ''}${s.usageFrequency ? `<p><strong>Usage:</strong> ${s.usageFrequency}</p>` : ''}${s.description || ''}`),
      },
    };
  },
  Rune(it) {
    const s = it.system || {};
    const text = htmlToMarkdown(s.description);
    const range = /Range:\*\*\s*([^\n]+)/i.exec(text)?.[1] || '';
    const duration = /Duration:\*\*\s*([^\n]+)/i.exec(text)?.[1] || '';
    const usage = /Usage Frequency:\*\*\s*([\s\S]*)$/i.exec(text)?.[1]?.trim() || '';
    // The refresh period is per rune and set by hand: the prose isn't parsed (see Reference/DevelPlan).
    return {
      type: 'osr.rune', name: it.name,
      data: {
        magnitude: ['lesser', 'greater', 'mighty'].includes(s.magnitude) ? s.magnitude : 'lesser',
        range: clampText(range, 100), duration: clampText(duration, 100), usesMax: 1, usesValue: 1, period: 'day',
        usageText: clampText(usage, 4000), notes: text,
      },
    };
  },
  Kindred(it, ctx) {
    const s = it.system || {};
    const children = traitAbilities(s.traits, ctx.lang, ctx.report);
    return {
      type: 'osr.ancestry', name: it.name,
      data: {
        size: ['small', 'medium', 'large'].includes(s.size) ? s.size : 'medium', creatureType: clampText(s.creatureType || 'mortal', 40),
        ageFormula: clampText(s.ageFormula, 60), lifespanFormula: clampText(s.lifespanFormula, 60),
        heightFormula: clampText(s.heightFormula, 60), weightFormula: clampText(s.weightFormula, 60),
        languages: Array.isArray(s.languages) ? s.languages.map(String) : [],
      },
      children,
    };
  },
  Class(it, ctx) {
    const s = it.system || {};
    const levels = (arr) => (Array.isArray(arr) ? (arr.length > 15 ? arr.slice(1) : arr).map((n) => Math.trunc(num(n))) : []);
    const saves = Object.entries(s.saveProgressions || {}).map(([k, v]) => ({ label: SAVE_LABELS[k] || humanize(k), progression: levels(v).map((n) => Math.max(1, Math.min(30, n))) }));
    const skills = Object.entries(s.skillProgressions || {})
      .filter(([, v]) => Array.isArray(v) && v.length)
      .map(([k, v]) => ({ label: humanize(k), progression: levels(v).map((n) => Math.max(2, Math.min(6, n))) }));
    const slots = (Array.isArray(s.spellProgression) ? s.spellProgression : []).map((row) => {
      const r = {};
      for (let i = 0; i < 6; i++) r[`r${i + 1}`] = Math.max(0, Math.trunc(num(row?.[i])));
      return r;
    });
    const thresholds = Array.isArray(s.xpThresholds) ? (s.xpThresholds.length > 15 && s.xpThresholds[0] === 0 && s.xpThresholds[1] === 0 ? s.xpThresholds.slice(1) : s.xpThresholds) : [];
    return {
      type: 'osr.class', name: it.name,
      data: {
        classId: clampText(s.classId, 40), requiredAncestry: clampText(s.requiredKindred, 60),
        primeAbilities: (s.primeAbilities || []).map((a) => ABILITY_KEYS[a] || a),
        hitDie: clampText(s.hitDice?.die || '1d6', 20), hitFlat: Math.max(0, Math.trunc(num(s.hitDice?.flat))),
        combatAptitude: ['martial', 'semi-martial', 'non-martial'].includes(s.combatAptitude) ? s.combatAptitude : 'non-martial',
        weaponProficiency: (s.weaponsProficiency || []).map(String), armorProficiency: (s.armorProficiency || []).map(String),
        xpThresholds: thresholds.map((n) => Math.max(0, Math.trunc(num(n)))), attackProgression: levels(s.attackProgression),
        saves, skillProgressions: skills, spellSlots: slots, spellSource: s.spellType === 'arcane' || s.spellType === 'holy' ? s.spellType : '',
        notes: '',
      },
      children: traitAbilities(s.traits, ctx.lang, ctx.report),
    };
  },
  Creature(it, ctx) {
    const s = it.system || {};
    const hp = s.hp || {};
    const text = (label, v) => applyFix(ctx.report, `${it.name} ${label}`, typeof v === 'string' ? v : '');
    return {
      type: 'osr.creature', name: it.name,
      data: {
        level: num(s.level, 1), hpDice: clampText(s.hpDice || '1d8', 20), hp: { value: Math.max(0, num(hp.value)), max: Math.max(1, num(hp.max, 1)) },
        ac: Math.trunc(num(s.ac, 10)),
        saves: Object.entries(s.saves || {}).map(([k, v]) => ({ label: SAVE_LABELS[k] || humanize(k), target: Math.max(1, Math.min(30, Math.trunc(num(v, 14)))) })),
        morale: Math.max(2, Math.min(12, Math.trunc(num(s.morale, 7)))), xpAward: Math.max(0, Math.trunc(num(s.xpAward))),
        size: ['small', 'medium', 'large'].includes(s.size) ? s.size : 'medium', monsterType: clampText(s.monsterType, 40), intelligence: clampText(s.intelligence, 40), alignment: clampText(s.alignment, 40),
        attacks: (s.attacks || []).map((a) => ({
          attackName: clampText(a.attackName, 80), numAttacks: Math.max(1, Math.trunc(num(a.numAttacks, 1))), attackBonus: Math.trunc(num(a.attackBonus)),
          attackDamage: clampText(a.attackDamage || '', 40), attackEffect: clampText(a.attackEffect, 80),
          attackType: ['attack', 'breath', 'spell', 'other'].includes(a.attackType) ? a.attackType : 'other',
          rangeShort: Math.max(0, Math.trunc(num(a.rangeShort))), rangeMedium: Math.max(0, Math.trunc(num(a.rangeMedium))), rangeLong: Math.max(0, Math.trunc(num(a.rangeLong))), attackGroup: clampText(a.attackGroup, 40),
        })),
        specialAbilities: (s.specialAbilities || []).map((a) => ({ name: clampText(a.name, 80), description: htmlToMarkdown(text(`${a.name} ability`, a.description)) })),
        encounters: clampText(String(s.encounters ?? ''), 40), lairChance: Math.max(0, Math.min(100, Math.trunc(num(s.lairChance)))),
        behaviour: htmlToMarkdown(text('behaviour', s.behaviour)), speech: clampText(text('speech', s.speech), 200),
        possessions: clampText(text('possessions', s.possessions), 200), treasureType: clampText(String(s.treasureType ?? ''), 60),
        movement: { base: Math.max(0, num(s.speed) * 3), travelPoints: 0 },
        // Dolmenwood Speed is feet per round; the OSR base speed is feet per exploration turn (3x).
        notes: '',
      },
    };
  },
};

/** Fold the Foundry item type names Dolmenwood's compendia use (some are lowercase subtypes). */
const TYPE_ALIASES = { plant: 'Foraged', fungus: 'Foraged', HolySpell: 'HolySpell' };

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
      const doc = conv(it, ctx);
      if (doc) { doc.folder = it.folder || null; doc.sourceId = it._id || null; docs.push(doc); }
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
