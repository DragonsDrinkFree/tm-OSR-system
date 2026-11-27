// The static configuration (the Foundry original's module/helpers/config.mjs), ported. Shared by the rules script
// and the sheet pages. Labels are plain English for now (a language file can replace them later).

export const ABILITIES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
export const ABILITY_ABBR = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };

/** What each ability's modifier applies to (shown in the per-ability dropdown). */
export const ABILITY_APPLICATIONS = {
  str: ['Melee Attack', 'Melee Damage'],
  dex: ['Armor Class', 'Missile Attack'],
  con: ['Hit Points'],
  int: ['Languages'],
  wis: ['Magic Resist'],
  cha: ['Retainers', 'Reaction'],
};

/** The five saving throws, in display order. A save succeeds when the roll meets or beats the target. */
export const SAVES = { death: 'Death', ray: 'Ray', hold: 'Hold', breath: 'Breath', spell: 'Spell' };

/**
 * What the five saves are called (Home Brew ▸ General ▸ Saving throws). Only the names change: the
 * keys stay `death ray hold breath spell` everywhere (classes, bonuses, embeds), so content written
 * for one naming works under the others. `names` are the long forms, shown on hover.
 */
export const SAVE_PRESETS = {
  osr: { label: 'OSR (Death, Ray, Hold, Breath, Spell)', labels: { ...SAVES }, names: { death: 'Death or Poison', ray: 'Rays and Wands', hold: 'Paralysis or Petrification', breath: 'Breath Attacks', spell: 'Spells, Rods and Staves' } },
  bx: { label: 'B/X (Death, Wands, Paralysis, Breath, Spell)', labels: { death: 'Death', ray: 'Wands', hold: 'Paralysis', breath: 'Breath', spell: 'Spell' }, names: { death: 'Death Ray or Poison', ray: 'Magic Wands', hold: 'Paralysis or Turn to Stone', breath: 'Dragon Breath', spell: 'Rods, Staves or Spells' } },
  dolmenwood: { label: 'Dolmenwood (Doom, Ray, Hold, Blast, Spell)', labels: { death: 'Doom', ray: 'Ray', hold: 'Hold', breath: 'Blast', spell: 'Spell' }, names: { death: 'Doom', ray: 'Ray', hold: 'Hold', breath: 'Blast', spell: 'Spell' } },
};
/** The save naming choices: the presets, then the GM's own. */
export const SAVE_NAMINGS = { ...Object.fromEntries(Object.entries(SAVE_PRESETS).map(([k, p]) => [k, p.label])), custom: 'Custom' };

/** Refresh cadences shared by ability uses, resources and casting. `custom` is manual-only. */
export const REFRESH_PERIODS = { turn: 'Turn', hour: 'Hour', day: 'Day', week: 'Week', year: 'Year', custom: 'Custom' };

export const ABILITY_ACTIVATIONS = { passive: 'Passive', active: 'Active', toggle: 'Toggle' };
export const ABILITY_RESOLUTIONS = { none: 'None', formula: 'Formula', target: 'Target Number', save: 'Saving Throw' };
export const TARGET_COMPARISONS = { gte: 'Roll ≥ target', lte: 'Roll ≤ target' };
export const ABILITY_COST_MODES = { all: 'Spend all', choice: 'Choose one' };

/** Where a physical item sits: wielded/worn, stowed on the person, or left behind. */
export const ITEM_STATES = { readied: 'Readied', carried: 'Stowed', dropped: 'Dropped' };
export const ITEM_STATE_ICONS = { readied: '✓', carried: '▣', dropped: '✕' };

export const ITEM_MATERIALS = { wood: 'Wood', metal: 'Metal', leather: 'Leather', cloth: 'Cloth', stone: 'Stone', glass: 'Glass', other: 'Other' };
export const ARMOR_TYPES = { armor: 'Armor', shield: 'Shield' };
export const WEAPON_QUALITIES = { melee: 'Melee', twoHanded: 'Two-Handed', thrown: 'Thrown', missile: 'Missile' };
export const WEAPON_MODES = ['melee', 'thrown', 'missile'];
export const AMMO_RECOVERABILITY = { na: 'N/A', half: '50%', full: '100%' };
export const CONTAINER_KINDS = { generic: 'Generic', spellbook: 'Spellbook' };
export const CASTING_TIME_UNITS = { segment: 'Segment', round: 'Round', turn: 'Turn', extended: 'Extended' };
export const SPELL_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const CASTING_ACQUISITIONS = { all: 'All spells', known: 'Known spells', book: 'Spellbook', granted: 'Granted' };
export const CASTING_PREPARATIONS = { none: 'Cast freely', prepare: 'Prepare' };
export const CASTING_RESOURCES = { slots: 'Slots', pool: 'Pool', unlimited: 'Unlimited', perSpell: 'Per spell' };
/** A casting method's Refresh: one refresh period for everything, or Per spell (the class's Refresh table). */
export const METHOD_PERIODS = { ...REFRESH_PERIODS, perSpell: 'Per spell' };
/** What a class Refresh table cell may say: a refresh period, when the caster gains a level, or never (by hand only). */
export const SPELL_PERIODS = { turn: 'Turn', hour: 'Hour', day: 'Day', week: 'Week', year: 'Year', level: 'Level gained', ever: 'Never' };
export const ACCESS_GRADES = { full: 'Full', limited: 'Limited', barred: 'Barred' };

/** The item types that are physical (inventory) items. */
export const PHYSICAL_TYPES = new Set(['osr.item', 'osr.armor', 'osr.weapon', 'osr.ammunition', 'osr.container', 'osr.treasure', 'osr.coins']);
/** The item types with identified / unidentified state. */
// Coins are always what they look like.
export const IDENTIFIABLE_TYPES = new Set([...[...PHYSICAL_TYPES].filter((t) => t !== 'osr.coins'), 'osr.spell']);

/** Core attribute modifier by score: each row applies to scores up to `max`; out-of-range clamps. */
export const MODIFIER_TABLE = [
  { max: 3, value: -3 }, { max: 5, value: -2 }, { max: 8, value: -1 }, { max: 12, value: 0 },
  { max: 15, value: 1 }, { max: 17, value: 2 }, { max: 18, value: 3 },
];
/** System Shock % by Constitution. */
export const SYSTEM_SHOCK_TABLE = [
  { max: 3, value: 35 }, { max: 5, value: 45 }, { max: 8, value: 60 }, { max: 12, value: 80 },
  { max: 15, value: 90 }, { max: 17, value: 95 }, { max: 18, value: 99 },
];

function lookup(table, score) {
  for (const row of table) if (score <= row.max) return row.value;
  return table[table.length - 1].value;
}
export const getModifier = (score) => lookup(MODIFIER_TABLE, score);
export const getSystemShock = (score) => lookup(SYSTEM_SHOCK_TABLE, score);

/** "+3" / "-1" / "+0". */
export const signed = (v) => { const n = Number(v) || 0; return n >= 0 ? `+${n}` : `${n}`; };

/** Case-insensitive slug matching (resource costs, weapon ids). */
export const normalizeSlug = (s) => String(s ?? '').trim().toLowerCase();

/** "Fire Ball" -> "fire-ball". */
export const slugify = (s) => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');


// ---- combat: initiative (Home Brew ▸ Combat; applied to new combats by the `combat.rules` hook) ----
export const INITIATIVE_STYLES = { side: 'Per side: 1d6 for each side', individual: 'Individual: 1d6 + DEX for each combatant' };
export const INITIATIVE_MODS = { bx: 'DEX initiative adjustment (B/X, OSE: −2 to +2)', dex: 'DEX modifier (−3 to +3)' };
export const INITIATIVE_TIES = { together: 'Both sides act at once', reroll: 'Roll again' };
/** B/X and OSE individual initiative by DEX: 3 −2, 4-8 −1, 9-12 0, 13-17 +1, 18 +2. */
export const dexInitiative = (score) => (score <= 3 ? -2 : score <= 8 ? -1 : score <= 12 ? 0 : score <= 17 ? 1 : 2);
