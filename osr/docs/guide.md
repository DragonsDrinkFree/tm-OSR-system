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
- `@reaction` and `@morale` are the B/X reaction roll and morale check.
- `@refresh[day]` and `@xp[150]` are for the GM's adventure notes: time passes for the
  active party, or XP is split over it.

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
