# OSR

## Rules sets

The top of Home Brew has a **Rules set** picker. Picking **Dolmenwood** sets everything
Dolmenwood decides, on every tab:

- movement and ability checks (General);
- saving throw names (General);
- initiative, ties and the base die (Combat);
- combat movement and surprise (Combat);
- retainers' starting loyalty, and leaving at their employer's level (Characters).

Encumbrance, and whether players see loyalty, stay your choice, since Dolmenwood offers three ways. Picking Dolmenwood also offers
its calendar (see Time, below). A campaign that hasn't started keeping time takes it at once.
Otherwise you're asked, once, whether to switch. Every setting can still be changed afterwards. The picker shows **Custom** once the settings no longer match a rules set.

## Themes

**Burnished Bronze** comes in two parts: a document theme for the sheets (the default for OSR
characters and items) and a UI theme for the rest of the app, in the same bronze and gold on
charcoal. Pick the UI theme in your appearance settings. A GM can suggest both to everyone in
the campaign's settings.

## Embeds in descriptions

Write embeds in any spell, ability or item description, a creature's notes, a character's notes, a
tome or chat. Each is a button.

- `@attack[mode]` rolls an attack: `flat`, `bonus` (the default), `melee` (+ STR) or `ranged`
  (+ DEX). Each targeted token is marked **Hit** or **Miss** by its own Armor Class.
- `@damage[formula]` and `@heal[formula]` roll an amount. The card gets **Apply** buttons
  (damage: Apply, Double, Half).
- `@save[category]` has every targeted token roll its own save against its own number. With
  nothing targeted, you save. The category can be written in any naming (see Saving throws):
  `breath`, `blast` and `Dragon Breath` are the same save. When some passed and some failed, the
  card has **Target failed** and **Target passed** buttons that re-target just that group: a
  fireball's damage on the failed, then Half on the passed.
- `@status[paralyzed](rounds: 9)` and `@effect[Bless](turns: 6)` put a condition on targets.
  These two are Tavern Moot's own embeds; the card has **Apply** and **Remove** buttons, which
  act on whatever the presser has targeted (see Conditions from spells).
- `@check[str]` is an ability check (see Ability checks). On a character's text the character
  checks; otherwise each targeted character does.
- `@reaction` and `@morale` are the B/X reaction roll and morale check.
- `@refresh[day]` and `@xp[150]` are for the GM's adventure notes: the game clock moves on a
  day (`@refresh[turn](count: 6)`: six turns), or XP is awarded to the active party (it waits
  there until distributed: see Experience below).

The Documentation page's **Embeds** tab lists all of them with examples.

## Clicking

- **A spell or ability card remembers who its caster targeted.** Its `@save`, `@attack` and
  `@morale` buttons aim at those tokens, whoever presses them: a player casts at the goblins, the
  GM presses **Save vs spell**, and the goblins save, whatever the GM has targeted. The save card's
  **Target failed** / **Target passed** then target that group for the GM to apply damage.
- **Apply uses your targets as you press it,** not as they were when the roll was made. Roll,
  change your targets, then apply.
- **What you may apply to:** a GM's Apply changes anything. A player's changes creatures and their
  own characters, but not other players' characters. Targets you can't change are refused, and
  named.
- **A save rolled for a token you don't control** (a player saving for the GM's monster) is
  worked out on the server: its row shows the total instead of the dice.
- **A spell's picture or name on the Magic tab opens its card,** as a weapon's does: level,
  casting time, schools, the full description, and **Cast** (or **Prepare**). The description's
  buttons work as on the cast card: `@level` is the spell's level, `@casterlevel` that casting
  system's, and `@effect` finds the spell's own effects. An unidentified spell's text is shown
  but its buttons don't act.

## Conditions from spells

`@status` and `@effect` let a spell (or an ability, or any text) put something on its targets.
They're Tavern Moot's own embeds, which work the same in every system; this is how they fit OSR.
Each posts a card saying what and for how long, with **Apply** and **Remove**:

- **`@status[id]`** uses one of the campaign's statuses (Campaign settings ▸ Statuses), by its
  id or its label, in any case: `@status[paralyzed]`, `@status[Held Fast]`. One the campaign
  doesn't have is drawn broken in the text, with the list of those it has.
- **`@effect[name]`** uses an effect on the spell itself: add it on the spell's **Effects** tab
  and set **Applies** to **Never**, so it stays off the caster. It's found by name, in any case.
  Whatever it changes (AC, attack, saves, movement) goes onto the target, along with who cast it.
- **How long:** `rounds: N` (combat rounds, counted only during combat), `turns: N` (10-minute
  Turns of game time), `hours: N` or `days: N`: any of the calendar's units, by name. A formula
  is rolled on the card: `@status[asleep](turns: 4d4)`, `@effect[Haste](rounds: @level)`. One
  duration at a time.
- **Until the combat ends:** `combat: true`, as in `@status[frightened](combat: true)`. It comes
  off everyone in the combat when it ends. Put on outside combat, it lasts through the next one.
  With `rounds` as well, it's "up to N rounds": `@effect[Rage](combat: true, rounds: 4)`.
- **By the caster's turns:** `combatTurns: 1` lasts to the end of the caster's next turn in
  combat (`until: start` for the start; `whose: holder` for the target's own turns).
- **With no duration**, a status lasts its usual time (its default in Campaign settings, or
  until taken off), and an effect keeps the timing set on it.
- **Saves first:** roll the `@save`, press **Target failed**, then press **Apply** on the
  condition's card.
- **Remove** takes it off the presser's targets again. Applying the same card twice renews the
  effect; casting again makes a new card, whose effect stacks with the first.
- **Levels:** on a spell's card, `@level` and `@casterlevel` in the duration are the ones it was
  cast at (see Level variables). Pressed from a spell's sheet, `@level` is the spell's level and
  `@charlevel` the caster's; `@casterlevel` works only on the card.

## Splitting a stack

An inventory item with more than one of it (arrows, rations, coins) has **⇹ Split** on its card,
beside Edit and Delete. It opens a small card by the link that sets the two stacks' sizes: type either number, or move the
slider between them; they always add up to the whole. The new stack is a copy of the old one
(effects and all), in the same place. Splitting coins or treasure isn't written to the treasure
log: it's the same wealth in two stacks. Containers can't be split.

## Dragging

Rows on the sheets can be dragged by anyone who can edit the sheet: inventory items, spells,
abilities, a container's contents and a class's abilities.

- **Into a container:** drop it on the container's row, or on anything already inside it.
- **Out of one:** drop it on the **Readied**, **Stowed** or **Dropped** column. It lands on the
  character, readied, stowed or dropped by the column. Dropping an item on its own column changes
  nothing; dropping a readied item on Stowed stows it (and readying armour stows any other armour
  of its kind). Dropped items stay on the sheet but weigh nothing and give no effects.
- **To another character:** drop it on their sheet and it moves to them (handing over the sword),
  if you can edit both.
- **Elsewhere:** into a container's own sheet, or onto an archive, as with anything dragged from
  Tavern Moot's own windows.
- **Not allowed:** a container inside itself, or a spell anywhere but a spellbook.
- **Abilities tab:** categories sit in two columns. Drag a category by its header (⋮⋮) to
  reorder it or move it to the other column. Drag an ability onto another to put it just above
  that one (in that category), or onto a category's header or space to put it at the end. Moving
  an ability to another category changes its Category. The layout is kept on the character.

## Level variables

Inside `@damage`, `@heal` and `@save` formulas, and on a card in `@status` and `@effect`
durations:

- `@charlevel`: the character's level (its highest active class).
- `@level`: the spell's level when the text is on a spell; otherwise `@charlevel`.
- `@casterlevel`: the casting level of the character's casting system for the spell's source;
  otherwise `@charlevel`.
- `@str`, `@int`, `@wis`, `@dex`, `@con`, `@cha`: ability modifiers.

On a spell's, ability's or skill's chat card, `@level`, `@casterlevel` and `@charlevel` are fixed
when it's cast, so every button on the card (Tavern Moot's own embeds included) rolls with the level
it was cast at.

An ability's **Uses ▸ Max** takes a number or a formula with the same variables, plus
`@classlevel` (the level of the class that granted the ability, otherwise `@charlevel`), and
`floor`, `ceil`, `round`, `min` and `max`: `@charlevel`, `floor(@classlevel / 2) + 1`,
`max(1, @wis)`. It's worked out again as the character changes, and a Refresh fills the ability's
uses to it. Leave it blank for unlimited uses.

In `@save`'s `bonus`, they're the **target's**, not the caster's.

## Weapon attacks

A weapon's attack card works the same way: targets are marked Hit or Miss, and its damage gets
Apply buttons.

## Time

The clock menu's steps are the OSR's: **− Day**, **− Hour** and **− Turn** to go back, then
**+ Turn** (10 minutes), **+ Hour** and **+ Day**. They're also the buttons in the Campaign window's
header (below). The ▸
beside each is a flyout of other counts (+ 2 Turns, + 6 Turns, + 8 Hours …) and Other…; **Pass
time…** asks for any number of turns, rounds (10 seconds), hours, days, weeks, months or years. However the clock moves (a step, a date chosen on the calendar, `@refresh`), every refresh
period it crosses restores what it restores: resources, limited-use abilities, spell slots and
pools (preparing casters prepare again). A day crosses its hours and turns too.

- **Whose:** with parties keeping their own time, the party whose time moved; otherwise every
  character.
- **Loading a party's time** isn't time passing: nothing refreshes. Going back refreshes nothing.
- A chat card says what refreshed, when something did.
- A sheet's **Refresh** buttons restore one period at once, without the clock moving.

### Dolmenwood's calendar and weather

OSR ships the Dolmenwood calendar. B/X campaigns aren't given it. There are two ways to get it:

- pick **Dolmenwood** as the rules set (above);
- start from it in the calendar editor's **Preset** list, under the campaign's packages, as
  "Dolmenwood (OSR)".

Switching calendars reads the clock and every calendar event on the new one. The calendar has:

- twelve months of four 7-day weeks, with the Wysendays outside the week;
- the named moons;
- the four seasons, with sunrise and sunset by month;
- the saints' days, solstices and equinoxes as holidays;
- the unseasons as special periods, rolled as the book says (Hitching, Vague, Colliggwyld, Chame).

The weather tables are in the **Dolmenwood** archive (GMs only by default): Weather — Winter, Spring,
Summer and Autumn, and Weather — Hitching and Vague. The calendar names them, so each day's weather
is rolled on the season's table as the day comes. During Hitching or Vague it's rolled on that
unseason's table instead. Colliggwyld and Chame use the season's. The clock's **Weather ▸** menu
re-rolls or writes a day's.

Each line carries the book's flags as tags, which OSR's rules will read:

| Flag | Tag | Effect |
|---|---|---|
| I | `impeded` | Travel impeded: −2 Travel Points |
| V | `poor-visibility` | Encounter distance halved, +1-in-6 to get lost |
| W | `wet` | Campfires are difficult |

The tables roll from the archive and don't need importing. To change one, import it (or **Copy to
a campaign archive…**), edit it, and point the season at your copy in the calendar editor.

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

Dolmenwood's Speed is a third of base movement (Speed 40 = 120'), so a Dolmenwood character or
creature records base movement as Speed × 3. A token is offered only the
modes its rules give it: Miles per day under B/X, Travel Points under Dolmenwood, and Forced march
(in miles or Travel Points) under both. Dolmenwood by Speed: 40 is 8 TP (forced 12), 30 is 6 (9),
20 is 4 (6), 10 is 2 (3).

**Effects on the overland pace.** An effect on Travel Points (or miles) changes the forced march by
the same amount, after its half again: Impeded weather (−2 TP) takes 8 (12) to 6 (10), and 2 (3) to
0 (1). A member at 0 holds the party at 0 on foot, but it can still force-march. Neither goes below 0.

**A pace of its own overland.** A creature or vehicle can have its own pace a day, for one that can't
keep its top speed all day. Dolmenwood's riding horses are Speed 80 in a chase but carry a party only
8 Travel Points a day (a mounted party has Speed 40; a wagon party 30). The field on its sheet
(Details ▸ Movement) follows the campaign's movement rules: **Own Travel Points a day** under
Dolmenwood, **Own miles a day** under B/X. It replaces Speed ÷ 5 (or base ÷ 5 miles) on overland
maps, and a forced march is half as much again. Its encounter, running and exploring speeds don't
change. Left at 0, the pace comes from its speed as usual, so it only matters where it's set. The two
are kept apart: a horse given 8 Travel Points still goes base ÷ 5 miles if the campaign switches to
B/X.

**Previously explored** is a second Exploration mode for ground the party has already explored
(most dungeon games move faster there; Dolmenwood triples it): the exploring speed times Home
Brew ▸ General ▸ **Previously explored** (3 by default; 1 or less turns the mode off). Nothing
detects explored ground: switch the token to it from its movement menu, and back to Exploring
when it heads into the unknown.

Moves cost their distance in the map's grid units, so an overland map measures miles (B/X) or
Travel Points (Dolmenwood). Terrain costs (Dolmenwood's 2/3/4 Travel Points a hex, B/X's
slower terrain) come from the map's terrain layer, set up in Tavern Moot's Terrain tool.

## Party travel

A party can stand on a map as one token: drag it from the Parties list onto the map. Its token
menu splits it into its members' tokens (placed around it) and gathers them back. Movement used
carries over both ways, so a party that split halfway through a day has only the rest of the day
left.

The party sheet sets who travels with it, under each member. Members are added by dragging them
onto the sheet. Remove (Members tab) takes a member out, with their retainers and mounts.

- **Retainers** (Retainers tab): each member is a header, with their retainers under it.
  - **Adding one:** drag a character or creature onto the member's header.
  - **Not members:** retainers aren't members of the party.
  - **Shares:** each retainer takes the XP and loot share set there; members always take a full
    share. Experience goes to the members and their character retainers (a creature retainer earns
    none); coins go by loot share to everyone, creatures included.
  - **Loyalty:** see Retainers' loyalty, below.
- **Mounts** (Travel tab): each member is a header that folds, with their mounts and vehicles
  under it. Each of their retainers has a header too, set in beneath the member's.
  - **Adding one:** drag a creature or vehicle onto the member's or retainer's header.
  - **Default:** the one they ride when the party travels Mounted. The first one added is it;
    pick another with its radio. Removing it makes the next one the Default.
  - **On foot or Mounted:** the switch at the top of the tab. See How the party travels below.
  - **Split party:** when the party is Mounted, puts each rider aboard their vehicle (if it's
    ready) or on their Default, on an overland or encounter map (see Riding below), with their
    other mounts and the draft animals beside them. On foot, or in a dungeon (exploration scale),
    everyone is placed on foot with their mounts beside them.
  - **Leaving:** a retainer's mounts leave with them.
- **Vehicles** (Travel tab): every vehicle travelling with the party, each a header of its own:
  the party's (drag a vehicle onto the list) and members' (added under their header, as above).
  - **Needs:** from the vehicle's sheet: **Crew needed**, **Passengers** (besides the crew) and,
    for a kind that's pulled, **Draft animals needed**. Zero needs none; with no crew or passengers
    set, it seats any number.
  - **Aboard:** seat members and retainers with **Seat…**. A rider whose Default is a vehicle is
    aboard it already. A rider is aboard one vehicle at most.
  - **Draft animals:** drag a creature onto the vehicle, or **Harness…** a creature travelling
    with the party. One dragged in from outside joins the party as a draft animal.
  - **Lending a mount:** a rider's mounts have a **Draft** pick: choose a vehicle and the mount
    pulls it, still theirs. Lending their Default makes their next mount the Default (none left:
    they walk). **Their own** (or **Return to …** on the vehicle) takes it back, as their Default
    again if they have none. Picking it as their Default takes it back too.
  - **Ready:** its draft animals are harnessed, its crew is aboard (if anyone is), and no more are
    aboard than it seats. The header says what's missing.

### Retainers' loyalty

A character or creature made a member's retainer gets a **Retainer** button (⚜) in their sheet's
view bar, for the GM only. It opens a panel beside the sheet:

- **Loyalty:** set as they're hired, from their employer's CHA (Home Brew ▸ Characters ▸
  Retainers): B/X by the CHA table (4 to 10), Dolmenwood 7 + the CHA modifier, 7 for a creature
  employer. Change it here or in the **Loyalty** column of the party sheet's Retainers tab: it's
  the same score.
- **Loyalty check:** 2d6, passed on Loyalty (plus the adjustment you type) or less. Call for one
  when they face great danger, are given an order they don't like, or are treated badly.
  On the party sheet's Retainers tab, the GM rolls them from there: 🎲 beside a retainer's Loyalty
  checks them alone, **Roll for all** checks every retainer in the party at once (a card each), both
  with the tab's **Adjust**. The status line names any who failed.
- **GM notes:** wage, terms, temperament. Players never see them.
- **Leaving their employer:** with **Retainers leave on reaching their employer's level**
  (Dolmenwood), a character retainer at their employer's level is marked on the panel and the
  party sheet (⚠). Nothing else happens by itself.

**Players see loyalty** (Home Brew ▸ Characters ▸ Retainers, off by default): players see the
score, read-only, in the party sheet's Loyalty column and on the retainer's sheet, and the
Loyalty check is posted to chat. Off: only GMs see the score, and the check is rolled privately.
The notes are the GM's either way.

A retainer who leaves the party loses the button but keeps their score and notes, so hired again
they come back as they were. Retainers made before the button existed get it the first time a GM
opens the party sheet.

### Experience

The **XP & Treasure** tab gathers the party's experience and pays it out when the GM chooses:

- **Award XP** (GM): an amount and, if you like, what it's for ("Goblin ambush"). The award waits
  in the tab's list, so award through the session as things happen. `@xp[150]` in adventure notes
  awards to the active party the same way. **Remove** takes an award back before it's distributed.
- **Treasure XP:** coins and treasure each character carries that still earn XP, counted as it
  stands.
- **Distribute XP** (GM): pays out the awards and the Treasure XP together, at the end of the
  session, back in town or whenever suits. The total is split between the members and their
  character retainers by share, into each character's Awarded XP (they then distribute it to their
  classes on their sheet). The treasure is marked XP awarded and the list of awards is emptied.
  - **Distribute coins:** tick it to share out the coins too. The coins still earning XP on the
    characters are pooled and split by loot share between the members and retainers, in whole coins
    of the size you pick (**in whole** gp, sp…). What doesn't split evenly stays with whoever held
    it. The table's Coins column shows each share before you distribute; the coins move from purse
    to purse, with change made as needed.
  - **Gems and jewellery** aren't coins: they give their XP and stay where they are.
- **Share coins** (anyone, from a character they play; a GM from anyone): for money that arrives
  after the XP was given, such as treasure sold in town (a ring worth 100 gp gives 100 XP but may
  sell for 80 gp). Pick who's sharing, the amount and coin, and the coin size to split into. Their
  purse is checked first; then each other member and retainer is paid their loot share from it, and
  the one sharing keeps their own share and what doesn't split evenly. The preview shows each share,
  and the session log and chat get one line saying who got what.
- **Past distributions:** the last ten, with what went into each (and the coins shared).

### How the party travels

The Travel tab's switch says whether the party goes **On foot** (the usual) or **Mounted**:

- **On foot:** the party moves at its slowest member's or retainer's walking pace. Their mounts
  go along, unridden.
- **Mounted:** each member and retainer goes aboard their vehicle if it's ready, else on their
  Default mount, else on foot. The party moves at the slowest of them: A and B on horses, C and D
  in the wagon and F walking goes at F's pace. Whoever walks (no mount or seat, or aboard a vehicle
  that isn't ready) is named on the tab.
- **Switching:** the party's token switches on every map it stands on, and a token placed later
  starts the way the party travels. The token's menu can still choose any way (a forced march,
  say); choosing a Mounted way there, or an on-foot one, flips the switch to match.
- **Players switching:** for a player's switch to move the token, the GM grants OSR "Change, make
  and delete documents" for parties (`documents.write:core.party`). Without it, a player's switch
  changes the party but not a token they don't control; a GM's always does.

The tab lists how the party's token moves on each scale, and who holds it back. Each way is the
slowest of those it counts, members and retainers alike, and is offered only when someone has a
speed for it:

| Scale | Ways (the first offered is the default) |
|---|---|
| **Overland** | On foot and Forced march (the members and retainers); Mounted and Mounted, forced march (each member and retainer by what they ride, as above; a vehicle can't force-march, so its passengers go at its usual pace). Miles under B/X, Travel Points under Dolmenwood. |
| **Exploration** | Exploring, and Previously explored: the slowest member or retainer. |
| **Encounter** | Not counted for the party: split it and move members one by one. |

Choose another way from the token's menu (on foot beside the wagon, say). A mount's and a
vehicle's speeds are their own sheets' movement; their loads don't slow them yet.

## Sessions

Each party plays its own sessions, made and started in the Sessions window. OSR logs to the
one being played (its Active session, else the next in Prep), beside the GM's own entries, pins
and chat:

- **Experience awarded** (the XP tab, or `@xp`): the amount and what for, waiting to be
  distributed; also an award taken back. Tagged `xp`.
- **Experience distributed:** the total, how much was treasure and how much awarded, and each
  character's share. Tagged `xp` and `character/<name>`.
- **Level-ups:** who reached which level in which class, and the hit points gained. Tagged
  `level-up` and `character/<name>`. A character in no party isn't logged.

With no session in Prep or Active, nothing is logged. The award still happens. The session's
**Experience** section lists what the party was awarded in it (waiting, or distributed since) and
what was distributed.

## The Campaign window (the GM's console)

With OSR, the menu bar's Sessions button is **Campaign**, and so is its window. **Ctrl+F** opens or
closes it (Keybindings can change the key). It's for GMs and members who manage parties and
sessions. Its header is shared by every tab: the **active party** (switch it there) and the clock,
with the time steps as buttons (− Day, − Hour, − Turn, + Turn, + Hour, + Day; Pass time… stays in
the clock's menu). Then four tabs; the window remembers which was open.

- **Sessions:** core's own: the session picker, its form, the **Experience** section and the log.
- **Party:** the active party's sheet: members, retainers, travel, XP & Treasure, activities.
  Members, retainers and mounts are added by dragging onto the party's own sheet (**Open the party
  sheet**).
- **Location:** where the party is, on the map the table is on.
- **Tracker:** the day's turns, and what's ticking down.

### Location

The tab follows the party's token on the active map. While the party is split, it follows a member's
token: **Following** picks which. For the cell the token stands in it shows:

- **The place's name:** the hex's number ("1205"), and every Journal link layer's place there, top
  layer first: a hex map's cell, a dungeon's painted room, or both on a map with both. Overland and
  dungeon maps aren't told apart; a map gives whatever layers it has.
- **Terrain** and the party's exploration **Status**, when the map has those layers, on the same
  line as the place's name. Terrain is shown (paint it with the Terrain tool); Status can be changed
  here, as the Exploration tool would.
- **The note linked** to each place, shown in full, with **Open ↗**, **Relink…** and **Unlink**.
  An unlinked place offers **Link a note…** (a search by name) and **New note** (named for the
  place, linked, and opened). When the layer has a tome (its **Notes from**), the search looks in
  that tome's pages first, with **Search all notes** for everything else, and **New note** becomes
  **New page**, a page of that tome. An archived tome stays in its archive: its pages are linked
  where they're kept and read while shown. No new page is offered for it, since archives are
  written in the Archives tool. Searching all notes finds archived notes as well as the campaign's.
- **Notes here:** what's been noted at the place, from every session, newest first, with how long
  ago in game time and which session (and party, if not this one).

**Add a note here** writes to the session being played (the party's Active session, else its next
in Prep), tagged `location/<map>/<place>`, so it's also in the Sessions tab's log under that tag.
With more than one place there (a room in a hex), each Journal link layer gets a tab under
Terrain and Status, and the note goes to the open tab's place. Notes are kept by the map,
layer and place, not their names, so renaming a map or a room keeps them. A map with a grid but no
Journal link layer keeps notes on its cells. With no session in Prep or Active, the note has
nowhere to go: start one first.

The tab follows tokens as they move. Exploration painted with the Exploration tool isn't heard:
**↻** reads the place again.

### Tracker

- **The day's turns:** an hour a row, six turns in each, filled up to now. Click a turn to pass time
  to its end (or go back to it).
- **Timers** count down plain things in game time: "the patrol returns in 3 turns", the next
  wandering monster check. Give a name and a length (rounds, minutes, turns, hours, days, weeks) and
  **Add**, or start one from a preset: **Presets…** opens a list to search (Wandering monster check,
  Rest due, Torch, Lantern to start with). Click one, or type and press Enter for the first match.
  **Save as preset** keeps the name and length typed (up to 200), and × in the list removes one.
  Timers of a day or more are listed under **Long term**. **+1 turn** gives one more turn; × removes it.
- **When one runs out:** it's marked **Time's up**, the session log says so (tagged `timer`), and
  the GM gets a notice if the tab is open. Players see nothing. Going back in time past it starts it
  again. **Clear finished** removes those that ran out.
- **Timers are the party's:** each party has its own, read against the clock (its own time, when
  parties keep their own).
- **Running out:** effects with a duration (a Light spell, a curse, Stunned for 2 rounds) or burning
  fuel (a torch, a lantern's oil), on the party's members, companions and what they carry, with
  what's left. **Everyone** shows the whole campaign's (the cursed NPC). They wear off by
  themselves; hidden effects say so. Clicking who has it opens their sheet.

## Activities: camping

The party sheet's **Activities** tab runs things the party does by a game's procedure. **Home
Brew ▸ Activities** lists them under the rules they come from (General ▸ Recovery, Dolmenwood ▸
Camping and Wilderness), each with an **On** switch and its settings.

**Who takes part:** the party's members and their retainers (creatures too). A player moves the
characters they can change, and the GM anyone. The GM can add a **helper** for one camp: a
hanger-on who isn't a retainer, who takes a task but has no sheet and doesn't sleep.

**The GM starts camp** with the season, the wood conditions (Damp −1, Snow −2, Heavy rain −4)
and the fire's chance (6-in-6 unless it's bad), and moves it on stage by stage. The GM can change
the conditions at any stage, **Cancel camp** (top right) stops it at any stage, for everyone; what's already happened stays (wood found or burnt, food eaten, rolls made). After the night it's **Finish camp**.

1. **Setup:** drag each character onto **Prepare the campsite** (at least one must), **Fetch
   firewood** or **Fetch water**. **Resolve setup** rolls each firewood fetcher's wood die plus
   the conditions: that many hours of wood, as the firewood items Home Brew lists. Pieces come
   as the smallest, the fewest, a random mix, or the gatherer's choice. They go onto the
   character, who keeps what isn't burnt. A helper's wood goes straight to the fire. Water is
   noted, nothing more yet.
2. **Camp:** one character each for **Build the fire**, **Cook** and **Camaraderie**.
   - **The fire:** players offer firewood their characters carry (set how many, then ✓; a row
     not yet confirmed is marked), and a helper's wood counts too. The builder chooses how many
     hours to burn, at most what's been offered, rolls the fire's chance, and on a success burns
     pieces up to that (a night's fire is 8 hours). Pieces burn whole, so the fewest hours over 8 are used up. With fewer
     hours, the camp can still cook and entertain, but it doesn't count as a fire for sleep.
   - **Cooking:** anyone offers food to the **larder** with **Offer food…**, a search of their
     characters' things (firewood and bedding left out); they can take it back with ×. The
     cook's player ticks what goes in, **Use the ticked**, and the GM approves it. Then the
     check, by default Wisdom; Home Brew can use an ability the character has instead, a
     Cooking skill say. One of each ingredient is used up. Success: everyone +1 to rest. A natural
     failure: the cook saves (by default the Death save, Doom in Dolmenwood's naming), or the meal
     is ruined. The GM can then give the
     **Hunger** ability to those with nothing else to eat.
   - **Camaraderie:** a Charisma check, or one of the checks Home Brew lists. Success:
     everyone +1. A natural failure: they save, or take −1 to their own rest. Home Brew can
     allow it without a fire, at a penalty.
3. **Watches:** set the order by dragging. The GM marks an encounter on a random watch, or
   none; the encounter itself is the GM's for now. Falling asleep on watch is coming later.
4. **Sleep:** the fire's state is shown at the top (lit through the night, too short, or none),
   with each bonus and penalty to rest and where it came from; each character's row shows the
   night's difficulty and the Constitution modifier they'll roll at. Choose each character's
   bedroll and tent from what the party carries. A place in a bedroll or tent is kept for the
   character carrying it, so others can't take the last one, unless its player ticks **Lend out**
   under **Your bedding**; taking it back needs a place free again (Home Brew
   says what counts, and how many each holds). Each night's difficulty comes from the Sleep
   Difficulty table: fire × bedding × season. **Sleep** then works out each character's rest:
   - **Easy:** a good night's rest.
   - **Moderate** or **Difficult:** a Constitution check (Difficult −2), plus cooking and
     camaraderie.
   - **Impossible:** no rest.

   A good night's rest heals 1 HP (Home Brew) and takes any Exhaustion off. A bad one adds a
   copy of the **Exhaustion** ability, up to 4. The chat card reminds spellcasters of the
   1-in-6 chance each spell fails to be memorised or prayed for.

**Hunger and Exhaustion** are abilities the GM makes, with core's effect editor: Exhaustion's
effects are one night's worth (Dolmenwood: −1 to attack and damage), and each bad night adds a
copy. Choose them in Home Brew ▸ Activities.

## Activities: wilderness

**Wilderness** (Dolmenwood) is finding food in the wild: **fishing**, **foraging** and **hunting**,
on the party sheet's Activities tab. A party does one activity at a time, so not while it camps.

**Starting:** the GM picks one of the three, ticks **A whole day, without travelling** when the
party does nothing else (+2 to the check), and for hunting picks the **terrain**. A player can
**suggest** one instead: it waits on the tab for the GM, who takes it up or answers Not now.

**The check:** everyone in the party (members and retainers) is listed with their check and their
chance. Whoever has the best chance is starred, and makes the party's one roll: their player, or
the GM (who may also roll with anyone else). If something that changes a chance is switched on
after the start (a Friar's Foraging), press **Work the chances out again**. A failure finds
nothing, and the GM finishes.

**What was found:** on a success the GM rolls the table linked in Home Brew, or types what was
found (a hex's own plants or game). The roll's chat card has the line, with its details.

- **Fishing and foraging:** the panel shows the yield (Home Brew's, or the line's own) for the GM
  to change if the line says so, then **Roll the yield**.
- **Hunting,** or a fish that fights back: the line's creature and number become an **encounter**.
  The GM drags its chip from the panel onto a map (it's in Encounters too) and runs the fight. A
  hunt's card rolls how far off the quarry is, with a circle to place on the party, and says the
  party has surprise. After the fight the GM types the **HP killed** (every animal's Hit Points
  added together) and presses **Settle the yield**: each HP gives rations by the creature's size.
  Finishing deletes the encounter document; tokens already placed stay.

**Rations:** each character's player **takes** some of what was found, or the GM **shares the rest
out evenly**. They arrive as the Fresh ration item linked in Home Brew, one stack each, named
after what was found ("Rations (Fresh): Gaffer"). Rations not taken when the GM finishes are lost.

**Home Brew ▸ Activities ▸ Wilderness:**

- **How it runs:** the whole day's bonus, whether players may suggest, whether rations are named
  after the find, rations for each HP by size (1, 2 and 4), and how far off a hunt starts
  (1d4 × 30 feet).
- **Each of the three** has its own switch and settings:
  - **The check:** a skill by name (Survival), an ability score check, or an ability by name. A
    skill is looked for in every skill system the character has, and the best counts, with its
    effects. Someone without it rolls **Without the skill** (1d6 needing 6).
  - **Tables:** none ship with the system. Link your own from the campaign or an archive. With
    several, the GM picks one at the start (hunting: one a terrain).
  - **Fresh rations found** (fishing 2d6, foraging 1d6) and the **Fresh ration** item.
  - **Gear it needs** (a fishing rod and tackle): the tab says who carries one, or warns that no
    one does. It doesn't stop the party.

**What a table's lines can do:**

- A line that links **another table** is rolled too: foraging's first roll picks fungi or plants.
- A line that links a **creature**, with a **count** (`3d4`), is that many of them: an encounter.
  For hunting, a text line such as `Boar (1d6)` works too: the creature is looked up by name, in
  the archives first, then the campaign.
- A line tagged **`yield:2d4`** gives that many rations in place of the usual roll.

## Activities: recovery

**Recovery** is the GM's: players don't see its tab. It rests the party somewhere safe (a
settlement, an inn) for days at a time.

**Home Brew ▸ Activities ▸ Recovery** sets what rest heals, each a number or dice (rolled once a
day): **a night's rest** (1) and **a full day's rest** (1d3), and
where the panel's wake-up time starts.

**Resting the party:** the panel lists the members and their retainers, with their HP. HP at 0 or
less is boxed in red, though they heal like everyone else. Tick **Bedrest** for anyone taking full
days of complete rest, set **Rest for** (days) and **Wake at**, and press **Rest**. Each heals a
night's rest a night, or with Bedrest a full day's rest a day, never over max. The clock moves on
in one move to the wake-up time on the last morning (from 02:00, the first morning is today's), so
spells and uses come back once. Resting takes off Camping's **Exhaustion**, if one is set. A chat
card shows what each healed.

**Keeping someone on bedrest:** **Keep on bedrest** puts one person to bed without moving the
clock, such as a wounded retainer left at the inn while the others go on. Each day the clock passes
heals them a full day's rest (logged to the session), and their first day takes off Exhaustion. The
party's Rest leaves them out. **Get up** ends it, with a card of the days and HP. Leaving the party
ends it too.

## Weather effects

Today's weather (rolled on the calendar's season tables, shown beside the date) carries tags:
Dolmenwood's tables mark each line `wet`, `impeded` or `poor-visibility`. OSR can turn those tags
into effects on everyone on a map.

- **Home Brew ▸ Weather** keeps an effect for each tag: **Make an effect** opens core's effect
  editor (wet weather: −1 to ranged attacks, say), and the effect is kept in Home Brew, not on any
  document. Click it to change it. A tag with no effect does nothing, and you can
  add your own tags for your own weather tables. **Weather effects on** switches it all off.
- **The map:** add the **Weather effects** layer from the map's **Add a layer** list. It covers the
  whole map. Only the **active map** counts (the one the table is on).
- **Who gets them:** every actor with a token on that map, and for a party's token its members and
  retainers. Each tag's effect goes on as one of their own, "Weather: Wet", on their
  Effects tab. Nothing is added to their abilities.
- **When they change:** a new day's weather, the GM rolling or writing today's, a token placed or
  removed, the table moved to another map, the layer added or removed, and Home Brew changing. An
  actor who leaves the map loses them.

## Riding on a map

A character can get on a horse or into a cart from the token menu, when the two are side by
side. Rider and mount stay two tokens, each with their own sheet, hit points and turn in
combat, but they move as one.

| Way | Onto | How many | Moves it |
|---|---|---|---|
| **Ride** / Dismount | A creature with **Can be ridden** ticked | One | Yes |
| **Drive** / Step down | A vehicle | One | Yes |
| **Board** / Get off | A vehicle | Its **Passengers** | No: get off to walk away |

- **Moving:** dragging the rider or the mount moves the mount. The rider goes with it.
- **Counting:** the move comes out of the mount's movement, by the mount's mode. The rider's
  own movement is untouched, so they have it all after dismounting. In combat, the rider's
  action bar shows the mount's movement left.
- **Who may:** whoever controls the rider, if they also control the mount (or are the GM).

## Combat rounds

Combats run each round as Dolmenwood, OSE and B/X do:

1. **Declarations:** open. On the tracker's phase strip, each combatant may declare **Cast a
   spell or rune** or **Retreat from melee**. Other actions need not be declared.
2. **Initiative:** rolled again every round. Home Brew ▸ Combat chooses:
   - **Initiative:** per side (1d6 for each side), or individual (1d6 + DEX for each combatant;
     creatures roll 1d6), with the DEX adjustment as B/X and OSE's −2 to +2 or the DEX modifier;
   - **Ties:** both sides act at once (tied sides share each phase: both move, then both shoot,
     cast and fight), or roll again.
   - **Tie-breaks:** a character with a tie-break acts first on a tie, in a beat of their own
     before the shared one. Dolmenwood humans' Decisiveness: give the Human ancestry (or the
     Decisiveness ability) an effect adding 1 to **Bonuses ▸ Initiative tie-break**. Effects on
     **Bonuses ▸ Initiative** add to individual initiative.
   
   These apply to combats made after the change, unless the GM has made the rules in Campaign
   settings ▸ Homebrew ▸ Combat the campaign's own.
3. **Each side, in initiative order:** Movement, Missile, **Magic**, Melee. Magic happens for a
   side only if someone on it declared Cast, and only those who did take a turn in it.
4. **Morale:** one step at the end of the round, for the Referee's checks.

**Surprise** (Home Brew ▸ Combat; round 1 only, before Declarations):

- **Surprise:** each side rolls once, each combatant rolls for itself, or **None** (no Surprise
  phase). **Surprise chance:** surprised on X or less on the die: 2-in-6 for B/X, OSE and
  Dolmenwood.
- **Rolling:** in the Surprise phase, **Roll surprise** rolls for your side (or, by combatant, for
  you). One player rolls for the party, and the whole party is done. The Referee rolls on any
  creature's row for its side. **Ambushed** rolls with +1 to the chance.
- **The Referee's buttons:** **Aware** settles a side (or combatant) with no roll: not surprised.
  **Unaware** makes one combatant surprised whatever its side rolls. Mark it before its side rolls,
  as rolling settles the whole side.
- **Round 1:** the surprised sit out Declarations and their side's Movement, Missile, Magic and
  Melee: a free round for the other side. On the phase strip, a side that sits out the whole
  round shows as one struck-through **Surprised** pill. If every side is surprised, nobody sits out
  (the Unaware still do).
- **Re-rolling:** step back on the strip to before Surprise, and that side's result is undone, so
  it can roll again.
- **Encounter distance:** each surprise card has the Referee's **Distance indoors** (2d6 × 10′) and
  **Distance outdoors** (2d6 × 30′) buttons. When every side is surprised, it's 1d4 in place of 2d6.
  The distance card has an **Encounter distance** circle of that radius: press it, then click on
  the party to place it. The encounter is met at its edge. Its radius is in the map's grid units,
  so on a map measured in miles or hexes, read the distance from the card instead.

**Combat movement** (Home Brew ▸ Combat):

- **Free:** each combatant moves up to its Encounter speed, or runs, in its side's Movement.
- **Dolmenwood:** who's in melee is worked out as each round starts: an opponent's token within
  one square of its own. Hostile fights friendly; neutral tokens stand apart.
  - **In melee:** up to half its Speed.
  - **Fleeing melee:** the Retreat declaration becomes **Flee melee**. A combatant who declares it
    while in melee moves up to its Speed and has no attack that round: its attack buttons are
    greyed. Melee attacks on it get +2 and ignore its shield. The hit or miss on the card says so:
    "Hit (AC 14, fleeing: +2, no shield)".
  - **Out of melee:** up to its Speed, or running (3 × Speed) to flee the encounter. Evasion is
    the Referee's call.

  Being in melee shows as an effect on the combatant: **In melee** or **Fleeing melee**. It caps
  the sheet's Encounter and Running speeds, so the ruler, the movement left at the top right and
  the drag all stop at the limit. The effects come off as rounds start for those no longer in
  melee, and when the combat ends.

Starting a combat switches the map to the Encounter movement scale. A spell cast by someone
fighting who didn't declare Cast this round is marked "Not declared this round" on its card;
nothing is refused.

**The combat toolbar.** While a side acts, the toolbar shows each of its combatants that you
control and what they can do in the phase:

| Phase    | Buttons                                                                                       |
| -------- | --------------------------------------------------------------------------------------------- |
| Movement | **Done moving**. The movement left shows at the top right ("Movement 20/40"), counting down as the token moves. Moving is free. |
| Missile  | Each held weapon that shoots or throws, and a creature's ranged attack routines.               |
| Magic    | Each spell the character can cast now (prepared, with a slot, uses or points left).            |
| Melee    | Each held melee weapon, and a creature's other attack routines.                                |

- **Movement starts afresh** as each side's Movement step starts, every round.
- **A creature's routines** follow its attacks' **Group** (AD&D's attack routines): attacks in the
  same group are one routine, all made each round, and each group or standalone attack is an
  alternative. Its readied weapons are attacks too, listed with them. On the creature's sheet,
  **+ Group** starts a routine and **+ Attack** a standalone attack; drag an attack or weapon into a
  group, or onto Standalone to take it out; a group's own **+** adds to it, ✎ renames it (blank makes
  its attacks standalone). **Per round** is how many times an attack is made in its routine: Claw 2
  and Bite 1 is claw, claw, bite. Every attack rolls from its button on the right (a weapon has one
  per mode). A readied weapon's ✎ edits its attack on this creature: **Per round**, **Attack bonus**
  (the creature's with it, blank for its Weapon attack bonus; the weapon's own bonus adds) and an
  **Effect** for its card.
- **One attack at a time.** Each attack is made on its own, at whatever's targeted then, so a
  routine's attacks can go at different foes. Its row shows the attacks it has left this round
  (2/2). In a fight, the combat toolbar has a button for each attack (a creature's weapons are
  there too, in the mode the phase suits); each costs nothing until the last of the routine, which
  uses its action. Once it has started a routine it keeps to it that round; **Done** stops early.
  A routine with both ranged and melee attacks makes its ranged ones in Missile (the last of them
  ends Missile for it, free) and its melee ones in Melee, where the last uses its action.
  The counts come back as each round starts (or with **↺ New round** on the sheet); out of combat
  its attacks aren't counted.
- **Special abilities** (a breath weapon, a gaze) have **Use**: their description goes to chat as a
  card, its embeds (@save, @damage, @effect…) as buttons. One with **Uses** (0: unlimited) can be used
  that many times per **Round**, **Encounter**, **Day**, **Week**, **Month**, or **Recharge** (back so
  many rounds after it was last used). Round and Recharge uses come back as rounds start; Encounter
  ones as a combat starts or ends; Day, Week and Month ones as the clock passes them. ↺ gives them
  back by hand.

- **One action a round.** Shooting, casting or fighting uses it, so whoever shoots in Missile is
  done for Magic and Melee too. **Done** skips a phase and costs nothing.
- **Greyed buttons say why:** no ammunition, no slots left.
- **Weapons ask first.** Pressing a weapon opens its card: qualities, bonuses, damage and ranges,
  the modes the phase allows (thrown or shot in Missile, melee in Melee), the ammunition that
  fits, and a modifier. **Attack** rolls and uses the action; **Cancel** (or closing it) uses
  nothing.
- **The sheet counts too.** While a character is acting in Missile or Melee, its sheet's weapon
  **Attack** and **M** buttons use the combat action, so attacking from the sheet is the same as
  from the toolbar. A mode the phase doesn't allow (melee during Missile), or an attack out of
  turn, is rolled as an ordinary attack and doesn't touch the round.
- **Weapons and spells** are only offered when the character holds them directly (weapons) or in a
  held spellbook (spells). A weapon in a backpack isn't at hand.
- **Only readied weapons attack,** on the sheet and the toolbar alike. New weapons start Stowed
  (▣): set them to Readied (✓) in the inventory. A stowed one shows greyed out on the toolbar,
  and a dropped one isn't shown. Unidentified spells are offered
  to the Referee only.
- A refused attack or spell doesn't use the action.
- **Moving on:** once everyone acting is done, the combat moves to the next phase by itself.

**The toolbar's layout.** One line on top: the phase and who's acting ("Melee (Friendly): Jim
the bard"), and at its right the movement left (in Movement, its scale in the tooltip), the
action left ("Action 1/1"), and for the Referee **↺ Reset**, with what was used this round as its
tooltip. Actions are square tiles. A weapon or spell shows its own picture and
name. They're in rows you can fold: **Weapons**, a creature's **Attacks**, and spells by level
(**1st level**, **2nd level**…). Beside them, the character acting: **HP** as a bar, **AC**,
**Level**, and a creature's **Morale**. The tracker's **Combat HUD** button shows or hides the
toolbar and phase strip, for you alone.

**Token and combatant menus.** Right-click a character's or creature's token (or its row on the
tracker) for **Saving throw ▸** and the five saves, under the campaign's names (Death, Ray, Hold,
Breath and Spell unless Home Brew names them otherwise), rolled as the sheet rolls it.
With several tokens selected, it rolls a card for each character and creature among them (up to 15
at a time). A GM also has **Morale check** on a creature.
- **Misclicks:** step back (‹) to undo what was used, or, as Referee, click a phase in the round
  bar to go there, or reset a combatant's actions for the round.
- **Players act for their own characters;** the Referee's toolbar shows "Waiting on …" for them.
- **Not yet on the toolbar:** class abilities (turning undead). Use the sheet.

**More declarations:** add them in the tracker's ⚙ Rules, or in Campaign settings ▸ Homebrew ▸
Combat for every new combat. Edit the Declarations step's actions there; a phase can **need** one.
Keep `cast` and the Magic phase's need for it.

## Money and treasure

**Coins** are their own item, **Coins**, one stack per denomination: how many, and whether they
still owe experience. **Gems, art and other valuables** are **Treasure** items, worth a value each in a
denomination. Both count towards a character's treasure and the XP it still owes.

- **Adding coins:** the Inventory's **◎ Coins** button, beside **+ Add**, opens a small menu: how
  many and the denomination, a **No XP** tick, and **Add** (or Enter). Coins go in Stowed.
  - **Earns XP** (the default): treasure from the dungeon, owed as XP until the party is awarded it.
  - **No XP:** gold that has given its XP already, or never will (pay, a sale's takings).

  New coins join a stack of the same denomination and experience, so 30 gp found and then 20 more
  make one stack of 50. They never join a dropped stack. When XP is awarded, Earns XP gold becomes
  No XP and merges with the No XP gold beside it. A GM can also switch a stack on its sheet.
- **Names:** stacks are named by Home Brew's denomination and key: "Gold (gp)".
- **The treasure line** above the inventory shows the total worth in gp, the coins by denomination,
  and the XP still owed. The party sheet's **Distribute XP** pays that out and marks the coins and treasure
  XP awarded.
- **A cost** on an item is for **one** of it. A stack of 20 arrows at 1 sp each has Cost 1 sp.

### Denominations (Home Brew ▸ Currency)

Each has a **key** (gp), a **name** (Gold) and a **value**, what one coin is worth in gold pieces. The
defaults are platinum 5, gold 1, electrum 0.5, silver 0.1 and copper 0.01.

TavernMoot keeps a list of the campaign's coins that other modules use (shops, loot, trading), and the
system keeps it the same as Home Brew. So the GM's coins are what everything else sees. That list has
a few rules, and Home Brew shows any row that breaks one. Until it's fixed, the last good set stays:
- **Keys** start with a letter, then lowercase letters, digits or dashes (32 at most), each used once.
- **Values** are all whole numbers of the smallest one's. With copper at 0.01, 0.1, 0.5, 1 and 5
  work; 0.015 doesn't. No two may be worth the same. At most 20.
- **Deleting** a denomination asks first. Coins of it count as nothing (no worth, no XP) until it's
  added back, and they're left as they are.

### The treasure log (Home Brew ▸ Currency)

Coins and treasure changing on a character are written to their party's session log, so the GM has a
record of who added what. Only GMs read session logs. Nothing is written unless a session is in Prep or
Active. Each entry is tagged `treasure` and with the character (`character/Aldo`).

- **Log treasure:** on or off.
- **Whose changes:** players only (the default), or everyone, GMs too.
- **What's logged**, each on or off:

  | Event | Default | Example |
  |---|---|---|
  | New coins or treasure | on | **Aldo**: + 50 Gold (gp) (earns XP), by Ann |
  | More in a stack | on | **Aldo**: Gold (gp) 50 → 80 (+30), by Ann |
  | Less in a stack | off | **Aldo**: Gold (gp) 80 → 60 (−20), by Ann |
  | A stack removed | off | **Aldo**: − 60 Gold (gp) (removed), by Ann |
  | A treasure's worth changed | on | **Aldo**: Ruby worth 50 gp → 500 gp each, by Ann |
  | A stack moved to another character | off | **Aldo** → **Bryn**: 50 Gold (gp), by Ann |

It catches every way in: the Coins and + Add buttons, drops, and typing a bigger number on a stack. Gold
merging after an XP award isn't logged: it's the same gold. Giving part of a stack shows as less on one
character and more on the other.

### For modules

The system's currency is kind `coin`, held as `osr.coins` stacks (`denomination`, `quantity`). It has
two states: `found` (Earns XP) and `earned` (No XP). Coins a module makes take a state by its reason:
- `loot` and `award` are found;
- `sale` is earned (No XP), since B/X gives XP for treasure recovered, not for gold from selling it;
- change and exchange keep the state of the coins they came from.

A module can name any state to choose otherwise. Every item type has a `price`: its Cost, for one,
or a treasure's value each.

## Encumbrance

Home Brew ▸ General ▸ **Encumbrance** slows a character's base movement by what they carry (off by
default). The base on the character's Details tab is their unencumbered speed; the rate below is a
share of it (a 90' character at the 90' rate moves 67'), and the movement rules work each scale
from the result. Readied items are equipped; everything else not dropped is stowed, and what's
inside a container is stowed. A coin weighs 1 coin, whatever its denomination (0.1 lb if weights are set to pounds): in encumbrance, Carried Weight and container loads alike.

| Rule | What counts | 120' (Speed 40) | 90' (30) | 60' (20) | 30' (10) | Can't move |
|---|---|---|---|---|---|---|
| **Basic** (OSE, Dolmenwood) | heaviest readied armour; carrying treasure? | none | light, or none + treasure | medium/heavy, or light + treasure | medium/heavy + treasure | over 1,600 coins of treasure |
| **B/X Basic** | 300 coins (no/light armour) or 700 (medium/heavy), plus treasure | ≤ 400 | ≤ 800 | ≤ 1,200 | ≤ 1,600 (≤ 2,400: 15') | over 2,400 |
| **BECMI: Detailed** | weight of everything | ≤ 400 | ≤ 800 | ≤ 1,200 | ≤ 1,600 (≤ 2,400: 15') | over 2,400 |
| **Detailed** (OSE, Dolmenwood) | weight of everything | ≤ 400 | ≤ 600 | ≤ 800 | ≤ 1,600 | over 1,600 |
| **Gear slots** (Dolmenwood) | equipped / stowed slots; the slower | 0-3 / 0-10 | 4-5 / 11-12 | 6-7 / 13-14 | 8-10 / 15-16 | over 10 / 16 |

- **Weights** are in coins by default, or pounds (10 coins to the pound): Home Brew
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
- **Creatures** aren't slowed by encumbrance. Their **Carried** tab shows Carried Weight against
  the Carrying capacity set on Details (in coins; shown in pounds if weights are), marked
  overloaded past it. Containers work there as on a character: drop an item onto a container's row
  to put it inside, onto the list to take it out; Weight Reduction and Capacity apply. Items are
  **Readied** or **Carried** (drop onto either list, or click the ✓/▣ on a row): readied items'
  effects apply.
- **A creature's weapons and spells.** Readied weapons are among its attacks (above). They roll the
  base die + its Attack bonus with the weapon (its row's ✎) + the weapon's own bonus; missile
  weapons fire the first ammunition it holds that fits. Spells dropped on a creature (or in a
  spellbook it carries) are listed under **Spells**: it casts any of them, whatever the campaign's
  casting systems. Each spell's **#** is its casts a period, and one **Casts come back each**
  (Encounter, Day, Week or Month) is for them all; **Left** counts down as it casts.
- **The encumbrance bar** on the Inventory tab shows the load against the most that can be moved
  (1,600 or 2,400 coins; treasure for Basic). It's cut into the rule's bands, each labelled with
  the movement it leaves this character (90', or 30 under Dolmenwood movement), with the
  limits underneath. The band the load is in is lit, and a needle marks the load. Gear slots get
  two bars, Equipped and Stowed, and the character moves at the slower.

## Saving throws

### Rolling a save

Click a save on the character sheet's saves bar. A small menu opens under it:
- **Modifier:** added to the roll. Enter rolls straight away.
- **Always applied:** a bonus that always counts, shown when the character has one.
- **Optional bonuses:** tick the ones that apply this time ("vs poison", say).
- **Standard Roll** or **vs Magic**. vs Magic also adds Magic Resist.

The roll succeeds at or above the save's number. A save no class gives shows a dash and can't be
rolled. A creature's saves roll in one click, by its own number.

### What the saves are called

Home Brew ▸ General ▸ **Saving throws** picks a naming:

| Naming | Names |
| --- | --- |
| **OSR** (the default) | Death, Ray, Hold, Breath, Spell |
| **B/X** | Death, Wands, Paralysis, Breath, Spell |
| **Dolmenwood** | Doom, Ray, Hold, Blast, Spell |
| **Custom** | Your own: typing over any name switches to Custom |

Hover over a save on a sheet for its long name, such as "Paralysis or Turn to Stone".

Only the names change. Underneath there are always the same five saves, in the same order. Class
save columns, save bonuses, ability saves and `@save` embeds all point at those five. So content
written for one game works under any naming, and switching naming never changes a number.

### Writing a save in an embed

`@save[...]` accepts any of these for a save, upper or lower case:

| Save | Accepted |
| --- | --- |
| 1st | `death`, `doom`, `poison`, `Death Ray or Poison` |
| 2nd | `ray`, `wands`, `Magic Wands`, `Rays and Wands` |
| 3rd | `hold`, `paralysis`, `petrification`, `Turn to Stone` |
| 4th | `breath`, `blast`, `Dragon Breath` |
| 5th | `spell`, `spells`, `magic`, `Rods, Staves or Spells` |

It also accepts "vs Blast" or "Blast save" wording, and the campaign's Custom names. A creature's
own saves, typed on its sheet, are read the same way.

### Where the names show

- **The chosen names:** the saves bar and its menu, the right-click **Saving throw** menus on
  tokens and tracker rows, creature saves, chat cards, class level tables, an ability's save
  picker, the Home Brew Creatures table and the camping save pickers.
- **Always the OSR names:** the effects list of save bonuses ("Breath save (always)"). It comes
  from the system's fixed definitions. It names the same five saves, in the same order.

## Ability checks

Click an ability's name on the character sheet (STR, DEX…), choose a modifier (+ easier,
− harder), and roll. Home Brew ▸ General ▸ **Ability checks** picks the rule:

- **B/X** (the default): d20 at or under the score, the modifier added to the score. A natural 1
  always succeeds, a natural 20 always fails.
- **Dolmenwood:** d6 + the ability modifier + the modifier; 4 or more succeeds. A natural 6
  always succeeds, a natural 1 always fails.

## The creature sheet

A creature's sheet is its stat block: hit points, level, AC, morale and XP across the top, its
movement under them, and four tabs.

- **Combat:** its saves (click one to roll it), its attacks and its special abilities.
  - **Saves:** all five, under the campaign's save names (see Saving throws), from **Home Brew ▸ Creatures** by its Hit Dice (by default B/X: a
    Fighter of its HD, under 1 HD a normal human). The pencil gives it its own: a number typed
    replaces that save (it's underlined on the bar), and clearing it goes back to the table.
    Creatures made before keep the saves they had.
  - **Attacks** roll at your targets, to hit and then damage, with Apply buttons, the same cards
    as the combat toolbar. Attacks given the same **Routine** (Melee, Ranged…) are listed together,
    and **All** rolls the routine at once, as one combat action does.
  - **Morale** in the header rolls 2d6 against it. The dice beside the stats rolls its hit points
    from its HP dice and sets both current and maximum.
  - The pencils edit in place: the stats, the saves, each attack and each special ability.
- **Details:** what it is, how it's met, its movement and riding, and what it carries (drop items
  on it).
- **Notes:** behaviour, notes, and GM notes (GMs only).
- **Effects:** core's effect editor, as on characters.

## The vehicle sheet

A vehicle's sheet looks like a creature's: hit points, AC, crew, passengers, draft animals and
cargo (carried / capacity) across the top, with its speeds under them. Its tabs:

- **Details:** its **Kind** and what it is ("Covered wagon"), cost, crew and passengers, draft
  animals, Armour Class and HP dice, and movement.
- **Cargo:** the items it carries; drop items on the sheet to load them. It says when it's
  overloaded. Capacity is in coins (shown in pounds when Home Brew weighs in pounds).
- **Notes.**

The **Kind** says which rules apply:

| Kind | Rules |
|---|---|
| **Wagon** (the default) | A cart, wagon or carriage. Needs its draft animals harnessed (party sheet, Travel tab) before it can go. |
| **Ship** | A boat or ship, worked by its crew. No draft animals. Sailing rules are to come. |

Riders and draft animals are the party's: see Party travel.

## Hit points for placed creatures

A creature or vehicle that isn't unique rolls its own hit points from its **Hit Dice** (`3d8`,
`2d8+1`) when its token is placed, so five goblins have five rolls. A unique actor keeps its sheet's
hit points. With no Hit Dice, or one that isn't a formula, the token keeps the sheet's.

## Effects

**Add** and the pencil on an Effects tab open Tavern Moot's effect editor: any number of
changes, formulas, durations, auras and the rest. OSR's own targets come first in its list:
ability scores, AC, attack, initiative, magic resist and each save on a character; AC, morale
and movement rate on a creature. Then, for a character, each skill and resource pool the campaign
has: **Skill: Listen** (under Skills; see [Effects on skills](#effects-on-skills)) and **Resource:
Ki** (a pool's maximum). They come from the campaign and from every archive the GM can browse (a
class kept in an archive holds its skill systems there). The list keeps itself up to date as skill
systems and resources are made, imported, renamed or deleted by a GM, and as a GM edits one on its
sheet (in an archive too, where nothing else would notice). A player's own changes only add to it. Their keys can be typed too: `data.bonuses.skill.<key>`,
`data.bonuses.resource.<identifier>`.

- **When an item's effects apply:** an effect on a weapon, armor or other gear set to apply
  **while equipped** applies while the item is **Readied**. One set to apply **while carried**
  applies while it's Readied or Stowed. A **Dropped** item gives nothing. (Classes, ancestries,
  abilities, skill systems, resources and spells go by their own on/off switch instead.)
- **Active and Inactive:** each character, creature and vehicle Effects tab lists what applies now
  under **Active**. Below that, **Inactive** lists the actor's effects and its items' effects that
  don't apply, each with the reason: **Off**, **Not readied**, **Dropped**, **Class inactive**,
  **Set aside** (an ancestry while a race-as-class is active), **Expired**, **Out of Oil** and so on.
  The actor's own effects have a switch to turn them on or off.
- **Effects from items:** on a character's, creature's or vehicle's Effects tab, the pencil beside an effect
  that comes from an item edits it on the item, without opening the item's sheet. The change is the
  item's, so it follows the item if it's given away.
- **Effects to switch on and off:** tick **Toggleable** in the effect editor (an item's effect that
  applies while equipped or carried) for something its holder lights or wakes: a lantern, a ring.
  The item's card in the inventory then has an **Effects** section, with a switch for each one. It
  switches on only while the item is equipped (or carried, as the effect says); otherwise the card
  says why. The Effects tab lists them all under **Switchable**, on or off. One that burns fuel
  (a lantern's oil) keeps its place in the hour while it's off, and goes on from there.

## Abilities from a class or ancestry

A Class or Ancestry can grant abilities and skill systems: a Thief's skills, an elf's infravision.

- **Setting it up:** open the class or ancestry in the directory, and drop abilities (or a
  [skill system](#skills)) onto its **Grants** tab, or make one there with **New ability** / **New
  skill system** (it opens to fill in). These are templates. Set each one's **Level**: the level
  that grants it (1, the default, is from the start).
- **Everything a level brings is on that tab:** what's granted, the **Rolls and choices** (table
  steps by level, see the Character Builder) and, for a class, the **Skill systems** it advances.
- **Which level counts:** for a class, the character's level in that class. For an ancestry,
  the character's level (their highest active class; a creature's own level).
- **Taking it:** dropping the class or ancestry onto a character, from the directory or an
  archive, gives them a copy of each ability they've reached, effects included. The copies are
  the character's own, so uses, rolls and changes are theirs. A character who took one before
  this worked gets theirs the first time someone who can edit them opens that class or ancestry
  on their sheet.
- **Levelling:** reaching a level gives its abilities. Falling below it (level drain, or the
  level edited down) takes them away again.
- **Removing it:** removing the class or ancestry from the character removes the abilities it
  gave them, however it's removed.
- **On a character:** the class's Grants tab lists all its abilities, with a ✓ on those the
  character has. Changing a Level there, or dropping in another ability, applies to them at
  once. Deleting one there takes their copy away too.
- **Later edits:** changing the class in the directory doesn't change characters who already
  have it.

## Skills

Skills come in a **Skill System**: one document holding a set of skills that all roll the same way.
The skills are its own list, not documents of their own. A character can have several (a class's
thief skills and everyone's Dolmenwood skills, say); each shows as its own box on the
character's **Skills** tab.

### How a system rolls (Details)

The dials:

- **Dice:** what every skill rolls.
- **Success:** the roll must be at least the target, or at most.
- **Skill value:** added to the roll (2d6 + skill), or moving the target (a d6 target dropping
  from 6, a % chance rising).
- **Against:** a difficulty the GM sets (typed in when rolling; blank: no verdict), or a fixed
  **Target**.
- **Attributes:** not used, their modifier added, or their score as the target (roll under).
- **Untrained modifier:** added to an untrained skill (no ranks, or no value from its class's
  table): SWN −1, WWN −2. 0 for none.
- **Identifier:** how classes name the system for its points and values by level (blank: its
  name).

**How it rolls** shows the sum in words, and a skill at untrained and ranks 1–3 for a character
with 13 in everything.

Common systems, and the dials that make them (anything not named stays as it is):

| System | Dice | Success | Skill value | Against / target | Attributes | Progression |
|---|---|---|---|---|---|---|
| Thief skills (d%) | 1d100 | ≤ | Moves the target | Untrained target 0 | Not used | Automatic: the class's values by level hold the %s |
| Dolmenwood (d6) | 1d6 | ≥ | Moves the target | Untrained target 6 | Not used | Rank limit 4 |
| SWN / WWN (2d6) | 2d6 | ≥ | Added to the roll | A difficulty | Its modifier | Rank 1 is worth 0, untrained modifier −1 (WWN −2) |
| d20 + rank | 1d20 | ≥ | Added to the roll | A difficulty | Its modifier | |
| Roll under | 1d20 | ≤ | Moves the target | | Its score is the target | |

### The skills (Skills tab)

Each skill has a name, an **attribute**, a 🔒 and a **Base**:

- **🔒 ticked:** always that attribute (Athletics is STR).
- **🔒 unticked:** the attribute is a suggestion; the roller can pick another.
- **Base:** where the skill starts. Blank means the system's own: its untrained target, or 0 added to the roll.
- **Description:** the text on the skill's roll card. Click the box in its row to open it below
  the row: write on the left, and see how it reads on the card on the right. It's Markdown, so
  bold, italics and lists work, and so do embeds (`@save[doom]`, `@roll[1d6]`, `@damage[…]`). Up to
  6000 characters. A skill's full rules can go here (when it can be tried, retries, what a
  natural 1 does).

↑↓ reorder.

**Show untrained skills as one row**, under the list: on the character sheet, untrained skills
fold into one **Untrained skill** row, to keep long lists short. Its menu picks which skill is
being tried.

### How they grow

A system goes by the level of its class: the class whose **Skill systems** line names it (the
one that gave it, if that one does), else the class that gave it.

Each class chooses how it advances the system (**Advancement**, on its line under **Skill
systems**), so the same system can be Automatic in one class and bought with points in another:

- **Automatic:** skills change by themselves as the class level rises, from the class's **values
  by level** for the system (see below). A skill takes the value of the last row at or below the
  level that sets one; blank cells leave it to the row above, or the skill's base. A skill the
  table sets counts as trained. No points, no ranks.
- **Skill points:** characters get points from their class and spend them on ranks. The class's
  table, if it has one, holds **recommended ranks** instead.

For classes that use skill points, the system's Details has:

- **Rank 1 is worth:** what a skill's first rank adds to the roll (or takes off / adds to the
  target). Usually 1; SWN's level-0 skill is 0.
- **Each rank after:** what each further rank adds. Usually 1; 5 for % skills.
- **Rank limit**, and **Rank caps by class level:** the most ranks any skill can have (0: no
  limit), and at its level, no skill goes above the cap ("from level 1 at most 1, from level 3 at
  most 2").
- **Unspent points:** kept for later, or spent at the level-up. Spent at the level-up means the
  panel stays open until they're spent (or no skill can take another rank).

### On the class (Grants tab, Skill systems)

A class lists the skill systems it advances, under **Skill systems** on its **Grants** tab. Each
line:

- **The system:** its identifier or name. It can be the class's own (dropped above) or any other
  the character has, so one system (everyone's Dolmenwood skills) can advance differently in each
  class.
- **Advancement:** **Skill points** or **Automatic**. Switching it keeps the table and points; it
  only changes which are used.
- **Points** (Skill points systems): at **Level 1** and at **Each level after**. Each is a number
  or a formula: `2 + @int`, `@classlevel`.
- **Values by level** (Automatic) or **Recommended ranks by level** (Skill points): a row for each
  of the class's levels, a column for each skill. A blank cell keeps the value above, shown
  faintly.

The table needs to see the system's skills: it finds the class's own systems, the character's,
and those in the directory.

### Points

- **Paid as levels are reached:** whether the system is the class's own copy or one the
  character got elsewhere. A class taken at level 3 pays levels 1–3. Each class level pays
  once.
- **Paid by the class's line** (above).
- **Spending them:** on the Skills tab, open the system's **Level** button (top right of its box;
  a dot shows when it has points) and click **Spend**. A **+** shows beside each skill until
  **Done**. The level-up panel shows them too, for the points that level gave, with **→ rank N**
  beside a skill below the rank its class recommends.
- **Putting a mistake right:** open the skill system (from the same button). On a character, its
  **Skills** tab has a **Ranks** column: lowering a rank gives its points back, raising one spends
  them.
- **The GM:** can set a system's points by hand in that button's menu.

### Getting one

- **From a class or ancestry:** drop the skill system onto its **Grants** tab, with the level that
  grants it, like an ability. The character's copy keeps their ranks and points. Changing the
  class's system (a skill added, a dial changed) changes their copy too, keeping the ranks.
- **Directly:** drop one onto the character.

### Rolling

- **⬢ beside a skill:** rolls it as it stands.
- **Its name:** opens a menu. It lists what's added (or how the target moves), the attribute if
  it isn't fixed, a **Difficulty** where the system takes one, and a **Modifier**. Then **Roll**,
  or Enter.

The card shows the sum, and Success or Failure when there's a target.

### Effects on skills

An effect (an ancestry's, an item's, a spell's) can change a skill by its **key**, in every skill
system the character has it in. A skill's key is shown when pointing at its name on the system's
**Skills** tab, and listed under it: Listen is `listen`. In the effect editor, pick **Skill: Listen**
(under Skills), or type its key:

- **`data.bonuses.skill.<key>`, mode Add: a bonus.** Always stacks with everything else, in the
  roller's favour: added to the roll (2d6, d20), taking from a d6 target (6 → 5), adding to a %
  chance.
- **`data.bonuses.skill.<key>`, mode At least (or Set to): a floor.** The skill is at least this value, written as the
  system shows it: a target for d6 and % skills (Listen 5), a bonus for skills added to the roll
  (+2). Whichever is better counts: an Elf's Listen 5 until a Bard's table makes it 4. The best of
  several floors counts; bonuses then add. `data.bonuses.skillFloor.<key>` is a floor too, in Add,
  At least or Set to. Multiply and At most do nothing to a skill.

The roll's menu and card show each as a part ("Elf (at least) 5", "Keen ears +1"). A skill an
effect changes keeps its own row, not folded into the Untrained row.

**The same skill in two systems** (Listen in everyone's Dolmenwood list and in the Bard's) is
one skill: the character sees it once, in the system where it's better (trained before untrained;
then the better value, when the two roll the same way; else the first). So the general list can
keep Search, Listen and Survival for everyone, and a class list can still advance one of them.
While spending points, the hidden copy shows, marked with the system it's shown in.

A new skill's key comes from its name. Renaming a skill later keeps its key, so the ranks
characters have bought and the effects on it stay with it.

### Arranging the Skills tab

The tab has two columns. Each character arranges their own:

- **Drag a system's header** (⋮⋮) to move it: above or below another, or to the end of a column.
- **Layout**, in the system's **Level** button menu: **One column** keeps it in its column;
  **Full width, two columns** spans the tab, its skills in two columns.

## Race as class

For B/X's demihuman classes (Elf, Dwarf, Halfling), where the class is the race, tick **Race as
Class** on the class's Details tab. While a character has that class, active:

- **The sheet's Ancestry slot** shows the class (marked *class*).
- **An ancestry they also have** is set aside: shown struck through, it grants none of its
  abilities (copies it gave are taken off), and its effects are switched off. Switch the class
  off or take it away, and the ancestry's abilities and effects come back (an ancestry whose
  **Effects apply** the GM switched off themselves stays off).
- **The Character Builder** doesn't ask for an ancestry: picking the class clears one picked,
  and the Ancestry step says why. Picking another class asks again. Only the class comes onto
  the character. The class list marks such classes *race as class* once the GM has read the
  archives again.

## Spellcasting from an ability

Magic doesn't have to come from a class. An ability can hold spellcasting systems too, on its
**Spellcasting** tab, set up as a class's are. Uses for this include:

- an elf's glamours;
- a GM's gift;
- a power used once.

How it works:

- **On a character:** each system shows on the Magic tab beside any class's, with its own spells,
  slots and uses. The heading names the ability, and the class or ancestry that gave it if one
  did ("Glamours · Fairy Glamours · Elf"). Casting, preparing, learning and Refresh work as they
  do for a class. What's spent is kept on the character's copy of the ability.
- **Giving it:**
  - **From an ancestry or class:** put the ability on the ancestry's or class's **Grants** tab
    (see above), with the level that grants it.
  - **From the GM:** drop the ability onto the character. Delete it to take the magic away.
- **Level From:** where the system's level comes from.
  - **The character's level:** their highest active class.
  - **A class's level:** the class named, or the highest if the name is left blank. A character
    without that class has casting level 0.
  - **A fixed level.**

  **Level Offset** is added to it, as it is for a class.
- **Casting Levels:** how many rows its Slots, Uses and other tables have. One row is enough for
  a power that doesn't grow.
- **A power used once:** a **Per spell** method, with 1 use and that level's Refresh set to
  **Never**. Grant the spell on the Magic tab. Once used, only the GM's **+** gives it back.

## The Character Builder

Players make new characters with the **Character Builder** widget (the menu bar's **Widgets**
menu), with the GM's say-so: each new character uses one of the player's **allowance**. The
allowance doesn't cap how many characters a player has; it only means they need the GM's leave
to make one.

**For the player,** in steps:

1. **Ability scores:** pick one of the ways to roll the GM has opened and roll. The rolls are
   made in chat, for everyone to see. Down the line, they go to STR, DEX, CON, INT, WIS, CHA in
   order. Otherwise the rolls wait above six empty boxes, one per ability:
   - **Drag a roll onto an ability** to place it.
   - **Drag one ability's roll onto another's** to swap them.
   - **Drag it back up to the rolls** to take it off.

   The scores count once all six are placed. Rerolls, as many as the allowance came with:
   - **Reroll all:** a new set, and the old one is gone.
   - **Roll a second set:** keep whichever of the two you like.
   - **Reroll one score:** click the score first; the new roll stands.
2. **Ancestry** and 3. **Class:** from those the GM offers.
   - **Prime requisite** (only for a class that marks any): the class's prime requisites with the
     scores rolled for them, the class's **prime requisite notes** if it has any, and a box for the
     **XP adjustment (%)**. Nothing is worked out: read it from the notes or your game's rules and
     type it (0 for none). It can be changed until the character is
     made, and afterwards on the Details tab.
4. **Hit points:** the class's Hit Die plus the CON modifier, or the most it rolls, as the GM
   chooses (with a minimum). Rolling them settles the scores, ancestry and class.
5. **Starting choices:** what the campaign, the ancestry and the class have a new character roll
   or choose, each marked **Everyone**, **Ancestry** or **Class**. For example: kit rolls, a
   starting spell, a glamour, adventuring items.
   - **Roll** rolls the step's table in chat (as many times as it says).
   - **Choose** picks up to its number from the table's lines, then **Keep these**.
   - **Roll or choose** gives its number of results, each one rolled or chosen as the player
     likes: with 4, say, 2 rolls and 2 picks, or all 4 picked. **Roll one** rolls for one;
     picking lines and **Keep these** uses up that many. What's had so far shows on the step,
     and it's done when none are left. **Finish** keeps what's had and gives up the rest.
   - Where the GM lets players choose, pick **Starting kit** or **Buy with starting gold** first.
     Buying skips the kit steps; the builder has no shop yet, so the GM adds what's bought.
6. **Abilities and skills:** what the ancestry and class give at level 1: their abilities and
   [skill systems](#skills) (those on their **Grants** tab at level 1). For a skill system the class
   advances by skill points, its level 1 points (the class's formula, with the rolled scores) and
   its skills, with **+** and **−** to spend them, up to the system's cap at level 1. A system whose
   points are spent at the level-up must have them spent before the character is made; otherwise
   any left are kept for later.
7. **Name,** then **Create character**. It's the player's, with the ancestry and class brought in
   from the archive and their level 1 abilities and skill systems (with the ranks bought), plus a
   copy of each document their starting choices came up with. A text line that came up is listed
   on the chat card for the GM to add.

A character in the making is kept, rolls and all, until it's made. Closing the widget doesn't
throw it away, and new rolls come only from rerolls.

**Throwing it away:** **Throw this character away**, under the steps, discards it. That uses up
the allowance it was rolled on, as making it would have, so starting again needs the GM to give
another.

**For the GM,** on the widget's **Settings** tab:

- **Ways to roll:** which of Home Brew ▸ Characters' methods players may use now. The defaults
  are 3d6 down the line, 3d6 assigned, and 4d6 drop the lowest either way. Home Brew can add
  others (a formula, and whether the scores are assigned).
- **Archives:** link the archives classes and ancestries come from, then tick those on offer.
  The builder offers players only those. **Read the archives again** picks up changes.
  - **Players must be able to browse a linked archive** (its **Permissions…** in the Archives
    list, Observer or more). The chosen class and ancestry are brought in as the player, so they
    can't come from an archive only GMs see.
  - **The builder checks:** a linked archive some players can't browse is flagged, naming them,
    on Settings and at the top of the widget. After changing its Permissions, use **Read the
    archives and permissions again**. A player who picks from a shut archive is told so at
    **Create character**, and nothing is made.
  - Browsing also lets players look through the archive themselves. Keep house-only and NPC-only
    classes in a separate archive the builder isn't given.
- **Progression choices:** steps that use core tables (the Tables tool), or give an item outright.
  Each has a **Lvl**: level 1's are the builder's; a class's later levels come up when a character
  levels up in it (see Levelling up). There are four kinds:
  - **Give an item:** one item, with a **Qty**, and no table or choice: a thief's tools. Pick
    any item, weapon, armour, container or treasure, from the campaign or an archive. In the
    builder it shows as had already; with **Kit** ticked it's dropped when the character buys
    their equipment instead. On a level-up it goes onto the character at once, with a chat card.
  - **Roll on a table:** a number of times, optionally with no repeats.
  - **Choose from a table:** up to a number of its document lines.
  - **Roll or choose from a table:** a number of results, each rolled or chosen as the player
    likes. **No repeats** means nothing twice: a roll goes again on something already had, and
    a line already had can't be picked. Choosing needs players to be able to see the table's
    lines; without that they can only roll.

  A line that gives nothing (no armour on a kit table) can be a text line, "None", or a line with
  no document. It shows as **None** and isn't left for the GM to add. Other text lines are listed
  on the chat card for the GM.

  Where steps are set:
  - **A class's or ancestry's own:** on its sheet's **Grants** tab, under **Rolls and choices**. They're part of the
    class, so they travel with it through archives and exports. Edit the class in the campaign's
    directory, then put it in an archive (with the tables it uses, so they travel too).
  - **This campaign's version:** the ⚙ beside a class or ancestry in the offered lists shows its
    steps (the number is how many). Changing them there makes this campaign's version, without
    changing the class; **Use the class's own** goes back.
  - **Everyone's:** steps every new character does first (adventuring items, a trinket).

  Each step is a framed row. Its buttons: **↑ ↓** move it, **⧉** copies it for the next level (a
  step every level is set once and copied; change the copy's **Lvl** for every few levels), and
  the bin deletes it. **Sort by level** puts them all in level order, keeping the order within a
  level.

  A step's table is chosen with its table button, which opens a search: type part of the name.
  It finds tables in the campaign and in every archive you can browse, and shows where each one
  is. If more match than fit, type more of the name.

  Each step can be marked **Kit**:
  - **Starting equipment** says whether characters get the kit steps, buy instead (skipping
    them), or choose for themselves.
  - Steps are taken when hit points are rolled, so later edits don't change a character already
    under way.

  Tables need the right permissions:
  - **Roll steps:** players must be allowed to roll the table ("Observers can roll it").
  - **Choose steps:** players must be able to see its lines ("Observers see the lines").
  - **Document lines** become copies on the character (an item, a spell). Text lines are only
    noted.
  - **Counts:** a line's count (the box before its result in the table editor: `20`, or dice like
    `3d6`) becomes the copy's quantity, as in "Sling + 20 stones". Two lines can share a range, so
    a 4 can bring both the sling and its stones.
  - **Archived tables** roll and can be chosen from, straight from their archive. A class and its
    kit tables can live in the same archive and travel together. Players must be able to browse
    that archive, as they must for the class.
- **Hit points:** rolled or maximum, and a minimum.
- **Rerolls:** what a new allowance comes with, as a count of each kind.
- **Players:** each player's allowance (**+1** gives one more), how many they've used (and how
  many of those were thrown away), their rerolls, and the character they're making.
  - **The bin** throws that character away. Like the player doing it, it uses up the allowance.
  - **To let them start over,** give **+1** as well.
  - **Your own** characters in the making use no allowance.

**Not yet:**

- **Buying equipment** with starting gold (a shop step).
- **Skill points.**
- **Steps for later levels:** steps carry a level, and the builder runs level 1's.

## Levelling up

A class with enough XP shows **Level Up** on the character's class list. It rolls the class's Hit
Die in chat (plus CON, split between active classes, at least 1) and opens the **level-up panel**:
a small panel over the sheet with what the level brought:

- **Hit points:** before → after, with the roll and CON.
- **Attack bonus** and **saving throws:** before → after; the ones that changed stand out.
- **Progression choices:** the class's steps for the new level (its **Grants** tab's **Rolls and
  choices**, **Lvl** set to that level), made as in the builder: **Roll**, choose and **Keep**, or roll or
  choose. What each brings goes onto the character at once (a rune, a spell, an item), with a chat
  card; text lines are left on it for the GM. **Skip** gives one up.
- **Skills:** what the class's values by level changed in its Automatic skill systems ("Climb
  87% → 89%").
- **Skill points:** what the level gave each [skill system](#skills), with its skills to spend
  them on, and the ranks the class recommends. A system whose points are spent at the level-up
  keeps the panel open until they are.
- **Granted spells:** a spell that comes from a step (here or in the Character Builder) is granted
  in the character's first casting system that grants (Dolmenwood's **Fairy Runes**) and takes it
  by source and access. A rune the character already has is granted again (another set of uses),
  not copied twice. The card says so; one no system takes just comes onto the character.

Closing the panel with choices left keeps them: the class shows **Level N choices** to open it
again, and the next level up waits until they're made. **Done** closes it for good.

**Rolls with a modifier.** A roll step's second line has a **Bonus**: a number or a formula, and
**Ask the player** for a bonus of their own on top. Dolmenwood's Rune Granted (2d6 + the
enchanter's level + any bonus) is a Bonus of `@classlevel`, asking the player. A formula can use:

| | |
|---|---|
| `@classlevel` (or `@level`) | The class's level: its new level when levelling up, 1 in the Character Builder. |
| `@charlevel` | The character's level (their highest class). |
| `@str`, `@dex`, `@con`, `@int`, `@wis`, `@cha` | That ability's modifier. |

with numbers, `+ - * /`, brackets and `floor`, `ceil`, `min`, `max` (`@classlevel + 1`,
`floor(@classlevel / 2)`). A step that asks shows a **Bonus** box beside its Roll button. The chat card shows the roll with what was
added. A total below the table's lowest line takes its first line, and above its highest its last,
so "2 or less" and "12 or more" catch everything. A table the line leads to (lesser, greater or
mighty runes) is rolled as written.

## Prime Requisite

A character's **Prime Requisite** % (Details tab, beside Awarded XP) adjusts the XP each class gains
when Awarded XP is distributed: B/X gives −20, −10, 0, +5 or +10 by the prime requisite score. It
applies however the XP was awarded (distributed from the party sheet, or typed in).

**On a class:** tick its **Prime Requisites** (STR … CHA) on its Details tab, one or more. Games
work them out differently (one score, two scores that must both be high, a class's own table), so
OSR doesn't: the Character Builder shows a new character the class's prime requisites with their
scores, and the player types the % their rules give. That % is what goes on the character.

**Prime Req. Notes** (class Details tab, under the Prime Requisites) is a short free-text box for
how the class's prime requisites adjust XP, such as "STR 13–15: +5% XP; STR 16–18: +10% XP". The
Character Builder shows it beside the prime requisites and the rolled scores, so the player can
read off their % without looking it up. It's only shown, never worked out.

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

**Glamours** (a shipped method, with the shipped **Glamours** source): All spells, Cast freely,
Unlimited spends, Day refresh. Give each class that casts glamours a Glamours casting with the
Glamours source, and put each glamour spell in that source; every glamour the source holds is
then castable at will.

**Fairy Runes** (the shipped method): Granted, Cast freely, Per spell spends, Per spell refresh,
with lesser, greater and mighty runes as spell levels 1-3. Dolmenwood's Rune Usage Frequency
goes in the Uses and Refresh tables of the Enchanter, Elf and Grimalkin classes' Fairy Runes
casting:

| Casting level | Uses (lesser / greater / mighty) | Refresh (lesser / greater / mighty) |
|---|---|---|
| 1–4 | 1 / 1 / 1 | day / level gained / never |
| 5–9 | 2 / 1 / 1 | day / week / never |
| 10+ | 3 / 1 / 1 | day / day / year |

Runes are Fairy spells. Glamours stay abilities; a second casting (one spell level,
Unlimited) also works for them.
