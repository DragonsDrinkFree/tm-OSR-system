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

The clock menu's steps are the OSR's: a round, a turn (10 minutes), an hour, a day, a week, a
year. However the clock moves (a step, a date chosen on the calendar, `@refresh`), every refresh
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
