# OSR (Whiterook)

## Embeds in descriptions

Write embeds in any spell, ability or item description, a creature's notes, a character's notes, a
tome or chat. Each is a button.

- `@attack[mode]` rolls an attack: `flat`, `bonus` (the default), `melee` (+ STR) or `ranged`
  (+ DEX). Each targeted token is marked **Hit** or **Miss** by its own Armor Class.
- `@damage[formula]` and `@heal[formula]` roll an amount. The card gets **Apply** buttons
  (damage: Apply, Double, Half).
- `@save[category]` has every targeted token roll its own save (death, ray, hold, breath,
  spell) against its own number. With nothing targeted, you save. When some passed and some
  failed, the card has **Target failed** and **Target passed** buttons that re-target just that
  group: a fireball's damage on the failed, then Half on the passed.
- `@check[str]` is an ability check (see Ability checks). On a character's text the character
  checks; otherwise each targeted character does.
- `@reaction` and `@morale` are the B/X reaction roll and morale check.
- `@refresh[day]` and `@xp[150]` are for the GM's adventure notes: the game clock moves on a
  day (`@refresh[turn](count: 6)`: six turns), or XP is split over the active party.

The Documentation page's **Embeds** tab lists all of them with examples.

## Clicking

- **A spell or ability card remembers who its caster targeted.** Its `@save`, `@attack` and
  `@morale` buttons aim at those tokens, whoever presses them: a player casts at the goblins, the
  GM presses **Save vs spell**, and the goblins save, whatever the GM has targeted. The save card's
  **Target failed** / **Target passed** then target that group for the GM to apply damage.
- **Apply uses your targets as you press it,** not as they were when the roll was made. Roll,
  change your targets, then apply.
- **You apply only to what you own.** A player's Apply changes their own characters; a GM's
  changes anything. So players roll damage and the GM applies it to monsters (or a player heals
  their own character). Targets you can't change are refused, and named.
- **A save rolled for a token you don't control** (a player saving for the GM's monster) is
  worked out on the server: its row shows the total instead of the dice.

## Level variables

Inside `@damage`, `@heal` and `@save` formulas:

- `@charlevel`: the character's level (its highest active class).
- `@level`: the spell's level when the text is on a spell; otherwise `@charlevel`.
- `@casterlevel`: the casting level of the character's casting system for the spell's source;
  otherwise `@charlevel`.
- `@str`, `@int`, `@wis`, `@dex`, `@con`, `@cha`: ability modifiers.

On a spell's or ability's chat card, `@level` and `@casterlevel` are fixed when it's cast, so the
card's buttons roll with the level it was cast at.

In `@save`'s `bonus`, they're the **target's**, not the caster's.

## Weapon attacks

A weapon's attack card works the same way: targets are marked Hit or Miss, and its damage gets
Apply buttons.

## Time

The clock menu's steps are the OSR's: **+ Turn** (10 minutes), **+ Hour** and **+ Day**. The ▸
beside each is a flyout of other counts (+ 2 Turns, + 6 Turns, + 8 Hours …) and Other…; **Pass
time…** asks for any number of turns, rounds (10 seconds), hours, days, weeks, months or years. However the clock moves (a step, a date chosen on the calendar, `@refresh`), every refresh
period it crosses restores what it restores: resources, limited-use abilities, spell slots and
pools (preparing casters prepare again). A day crosses its hours and turns too.

- **Whose:** with parties keeping their own time, the party whose time moved; otherwise every
  character.
- **Loading a party's time** isn't time passing: nothing refreshes. Going back refreshes nothing.
- A chat card says what refreshed, when something did.
- A sheet's **Refresh** buttons restore one period at once, without the clock moving.

## Movement

Tokens move on three scales: **Encounter** (per round; its allowance comes back each combat
turn), **Exploration** (per 10-minute turn) and **Overland** (per day). Exploration and Overland
come back as the clock passes a turn or a day.

Each actor has one number, its base movement (feet per exploration turn, 120 unencumbered).
Home Brew ▸ General ▸ **Movement rules** works its speeds from it:

| | Encounter | Running | Exploring | Overland |
|---|---|---|---|---|
| **B/X** | base ÷ 3 a round | base a round | base a turn | base ÷ 5 miles a day; forced march ×1.5 |
| **Dolmenwood** | Speed a round | Speed × 3 | Speed × 3 a turn | Speed ÷ 5 Travel Points a day; forced march ×1.5 |

Dolmenwood's Speed is a third of base movement (Speed 40 = 120'); the importer stores it that
way. A creature's or vehicle's own **Travel Points** replace Speed ÷ 5. A token is offered only the
modes its rules give it: Miles per day under B/X, Travel Points under Dolmenwood, and Forced march
(in miles or Travel Points) under both. Dolmenwood by Speed: 40 is 8 TP (forced 12), 30 is 6 (9),
20 is 4 (6), 10 is 2 (3).

Moves cost their distance in the map's grid units, so an overland map measures miles (B/X) or
Travel Points (Dolmenwood). Terrain costs (Dolmenwood's 2/3/4 Travel Points a hex, B/X's
slower terrain) aren't counted yet.

## Party travel

A party can stand on a map as one token: drag it from the Parties list onto the map. Its token
menu splits it into its members' tokens (placed around it) and gathers them back. Movement used
carries over both ways, so a party that split halfway through a day has only the rest of the day
left.

The party sheet's **Travel** tab sets who travels with it:

- **Mounts:** choose a creature for each member, or drag one onto their row. Split party places
  each mount beside its rider.
- **Vehicles:** a wagon, cart or ship the whole party travels by (any vehicle; drag one onto the
  tab, or choose it).

The tab lists how the party's token moves on each scale, and who holds it back. Each way is the
slowest of those it counts, and is offered only when someone has a speed for it:

| Scale | Ways (the first offered is the default) |
|---|---|
| **Overland** | By vehicle (its vehicles); Mounted and Mounted, forced march (every member's mount, offered only when all of them have one); On foot and Forced march (the members). Miles under B/X, Travel Points under Dolmenwood. |
| **Exploration** | Exploring: the slowest member. |
| **Encounter** | Not counted for the party: split it and move members one by one. |

Choose another way from the token's menu (on foot beside the wagon, say). A mount's and a
vehicle's speeds are their own sheets' movement; their loads don't slow them yet.

## Encumbrance

Home Brew ▸ General ▸ **Encumbrance** slows a character's base movement by what they carry (off by
default). The base on the character's Details tab is their unencumbered speed; the rate below is a
share of it (a 90' character at the 90' rate moves 67'), and the movement rules work each scale
from the result. Readied items are equipped; everything else not dropped is stowed, and what's
inside a container is stowed. Coins weigh 1 coin each, whatever their item says.

| Rule | What counts | 120' (Speed 40) | 90' (30) | 60' (20) | 30' (10) | Can't move |
|---|---|---|---|---|---|---|
| **Basic** (OSE, Dolmenwood) | heaviest readied armour; carrying treasure? | none | light, or none + treasure | medium/heavy, or light + treasure | medium/heavy + treasure | over 1,600 coins of treasure |
| **B/X Basic** | 300 coins (no/light armour) or 700 (medium/heavy), plus treasure | ≤ 400 | ≤ 800 | ≤ 1,200 | ≤ 1,600 (≤ 2,400: 15') | over 2,400 |
| **BECMI: Detailed** | weight of everything | ≤ 400 | ≤ 800 | ≤ 1,200 | ≤ 1,600 (≤ 2,400: 15') | over 2,400 |
| **Detailed** (OSE, Dolmenwood) | weight of everything | ≤ 400 | ≤ 600 | ≤ 800 | ≤ 1,600 | over 1,600 |
| **Gear slots** (Dolmenwood) | equipped / stowed slots; the slower | 0-3 / 0-10 | 4-5 / 11-12 | 6-7 / 13-14 | 8-10 / 15-16 | over 10 / 16 |

- **Weights** are in pounds (10 coins to the pound, as the importer writes) or coins: Home Brew
  says which. The weight rules can count all adventuring gear (items, containers, ammunition) as a
  flat allowance instead (OSE 80 coins, Dolmenwood 100).
- **Basic:** "carrying treasure" starts at a set amount (default 800 coins; 1 counts any).
- **Armour bulk** is on the armour (light, medium, heavy), or worked from its AC: 12 or less light,
  13-14 medium, 15+ heavy. B/X's "metal armour" is medium or heavy.
- **Gear slots:** items have slots per bundle and a bundle size (torches 3 to a bundle), shown on
  the item under slot encumbrance. Armour takes 1/2/3 by bulk, a shield 1, coins 1 per 100,
  containers none (their contents count). A container's slot capacity (a backpack 10) is shown
  against what's in it. The inventory shows slots instead of weight.
- A character who can't move gets no movement modes on their token until they drop something.

## Ability checks

Click an ability's name on the character sheet (STR, DEX…), choose a modifier (+ easier,
− harder), and roll. Home Brew ▸ General ▸ **Ability checks** picks the rule:

- **B/X** (the default): d20 at or under the score, the modifier added to the score. A natural 1
  always succeeds, a natural 20 always fails.
- **Dolmenwood:** d6 + the ability modifier + the modifier; 4 or more succeeds. A natural 6
  always succeeds, a natural 1 always fails.

## Hit points for placed creatures

A creature or vehicle that isn't unique rolls its own hit points from its **Hit Dice** (`3d8`,
`2d8+1`) when its token is placed, so five goblins have five rolls. A unique actor keeps its sheet's
hit points. With no Hit Dice, or one that isn't a formula, the token keeps the sheet's.

## Prime Requisite

A character's **Prime Requisite** % (Details tab, beside Awarded XP) adjusts the XP each class gains
when Awarded XP is distributed: B/X gives −20, −10, 0, +5 or +10 by the prime requisite score. It
applies however the XP was awarded (the party sheet, `@xp`, or typed in). The party sheet's XP
modifier is a separate, extra house-rule % on that award.

## Per-spell spends and refresh (fairy runes)

A casting method's **Spends** and **Refresh** are separate dials (Home Brew ▸ Spellcasting):

- **Spends: Per spell.** Each spell has its own uses. The class has a **Uses** table, by casting
  level and spell level, holding counts (as the Slots table does); 0 means it can't be used.
- **Refresh: Per spell.** Each spell level refreshes on its own period. The class gets a
  **Refresh** table beside its Slots or Uses table, by casting level and spell level, with smart
  fill: turn, hour, day, week, year, **Level gained** (back once the caster is a level higher than
  when it was spent, however the level went up) or **Never** (by hand only). A blank cell is by
  hand. A Pool has no spell levels, so it doesn't refresh this way.

They combine either way: Per spell spends with a plain Day refresh, or Slots (prepared or not) with
the class's Refresh table, where each slot level comes back on its own period.

**Granted** acquisition has no limit. On the Magic tab, **+** beside a spell grants it (again) and
**−** takes a grant back; each grant adds that spell's uses (two grants of a spell with 2 uses are
4). Each spell's own **−** / **+** spends or restores a use by hand (a regrant, a GM's ruling).
Uses follow the caster's **current** level. Day, week and year come back as the clock passes them
or from the Details tab's Refresh buttons.

**Fairy Runes** (the shipped method): Granted, Cast freely, Per spell spends, Per spell refresh,
with lesser, greater and mighty runes as spell levels 1-3. The importer fills Dolmenwood's Rune
Usage Frequency into the Uses and Refresh tables of the Enchanter, Elf and Grimalkin classes'
Fairy Runes casting:

| Casting level | Uses (lesser / greater / mighty) | Refresh (lesser / greater / mighty) |
|---|---|---|
| 1–4 | 1 / 1 / 1 | day / level gained / never |
| 5–9 | 2 / 1 / 1 | day / week / never |
| 10+ | 3 / 1 / 1 | day / day / year |

Runes import as Fairy spells. Glamours stay abilities; a second casting (one spell level,
Unlimited) also works for them.
