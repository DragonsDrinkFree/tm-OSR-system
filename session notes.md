# Session notes

First live game, 2026-12-14 (GM and 3 players). Sorted on 2026-12-14. What went to TM core is in
`Reference/Feedback/Addressed/feedback_osr_rnd44.md` (F108 to F112), answered in
`feedback_osr_rnd44-solutions.md` beside it. Round 45 (`Reference/Feedback/feedback_osr_rnd45.md`)
is open.

## Still open

- **Mosslings: symbiotic flesh.** The note doesn't say what went wrong. What's there: the Mossling
  ancestry rolls the Symbiotic Flesh table once, at level 1; the Mossling kindred-class rolls it at
  every level (1 to 15). The table's lines are text, so each roll lands on the card as "for the GM
  to add", not on the sheet. A Mossling of another class gets no roll after level 1, because only a
  class's later steps come up at level-up. Which of these was it?
- **Text size super small.** Where: a sheet, chat, the builder, a tome?

## To try at the next game (needs the new core build)

- **Errors on character creation and level up, items not given, "Rulescript crashed".** Fixed on
  both sides. OSR: Create character and Level up do their heavy work as separate job steps, and
  class and ancestry templates no longer go through the effects hook. Core: every call into the
  script has its own 50 ms, one bad run counts once, and a stopped script restarts by itself
  (the GM can also press **Restart rules scripts** in the Package log).
- **Players can gather / deploy the party.** Now a campaign permission in core: Members ▸ **Split
  and gather their party on the map**. Players have it by default, so **take it from the players
  there** if only the GM should do it.
- **Players can't take part in activities (camping); Share coins doesn't work for players.** Core
  now gives the party to a player's action; OSR checks per character who may do what.
- **Sheet jumps back to the Core tab.** Core found it: clicking a floating window reloaded it.
  Fixed there. Popping a sheet out or moving it between zones still reloads it. Tell core if it
  still happens otherwise.
- **Focus on click.** Core thinks it may be the same fault. Note what it looks like now.
- **Re-opening a popped-out sheet** brings its window to the front (core).
- **Character builder: information on ancestry and class.** Each option has an "About" link that
  opens its sheet from the archive.

## Not done by core yet

- Sorting stacked tokens; drag select in the writing tool (F112).
