// The party sheet's markup, shared by the sheet (party.html) and the GM console's Party tab
// (party-tab.html): party.js puts it in the page's <main> before anything else runs.
export const PARTY_BODY = `
      <h1 id="title">Party</h1>
      <nav class="tabs" role="tablist">
        <button type="button" role="tab" data-tab="members" aria-selected="true">Members</button>
        <button type="button" role="tab" data-tab="retainers" aria-selected="false">Retainers</button>
        <button type="button" role="tab" data-tab="travel" aria-selected="false">Travel</button>
        <button type="button" role="tab" data-tab="xp" aria-selected="false">XP &amp; Treasure</button>
        <button type="button" role="tab" data-tab="activities" aria-selected="false">Activities</button>
      </nav>

      <section id="members" role="tabpanel">
        <table>
          <thead><tr><th>Name</th><th>Class</th><th class="num">Level</th><th class="num">HP</th><th class="num">AC</th><th class="num">Awarded XP</th><th></th></tr></thead>
          <tbody id="members-body"></tbody>
        </table>
        <p class="note">Drag a character or creature onto this sheet to add them. Removing a member takes their retainers and mounts out of the party too.</p>
      </section>

      <section id="retainers" role="tabpanel" hidden>
        <p class="muted">Each member's retainers travel with the party but aren't members of it. Set what share of experience and coin each retainer takes; members always take a full share. A retainer's Loyalty is set from their employer's CHA as they're hired; the GM changes it here or on the Retainer panel of their sheet (Home Brew ▸ Characters decides whether players see it).</p>
        <div id="retainers-check" hidden></div>
        <div id="retainers-legacy"></div>
        <div id="retainers-groups"></div>
        <p class="note">Drag a character or creature onto a member's header to make them that member's retainer. A retainer's sheet is one click away from their name.</p>
      </section>

      <section id="travel" role="tabpanel" hidden>
        <div class="row travel-state" role="radiogroup" aria-label="How the party travels">
          <strong>The party travels</strong>
          <label><input type="radio" name="party-mounted" value="foot" /> On foot</label>
          <label><input type="radio" name="party-mounted" value="mounted" /> Mounted</label>
        </div>
        <p class="note" id="mounted-note"></p>
        <h2>Mounts</h2>
        <div id="mounts-groups"></div>
        <p class="note">Drag a creature or vehicle onto a member's header to add it as theirs. Their Default is what they ride when the party travels Mounted; the first one added is it. On foot, everyone walks and their mounts go along.</p>
        <h2>Vehicles</h2>
        <div data-drop-target="vehicle" id="vehicles-groups"></div>
        <p class="note">Every vehicle travelling with the party: its own (drag a vehicle here) and members' (added under their header). Seat members and retainers aboard, and harness draft animals (drag a creature onto a vehicle, or pick one the party has). A vehicle is ready once its draft animals are harnessed, its crew is aboard and it isn't over its seats. When the party travels Mounted, whoever is aboard a ready vehicle goes at its pace; aboard one that isn't ready, they walk.</p>
        <h2>How the party's token moves</h2>
        <table>
          <thead><tr><th>Scale</th><th>Way</th><th class="num">Speed</th><th>Held back by</th></tr></thead>
          <tbody id="modes-body"></tbody>
        </table>
        <p class="note">Drag the party from the Parties list onto a map to place its token. Its token menu chooses the way it travels and splits or gathers the party. On encounter maps, members move one by one.</p>
      </section>

      <section id="xp" role="tabpanel" hidden>
        <h2>Share coins <span class="info" tabindex="0" role="img" aria-label="About sharing coins" title="Treasure sold after the XP was given (a ring worth 100 gp gives 100 XP, but may sell for 80 gp): whoever holds the money shares it here. Each member and retainer is paid their loot share from that purse, in whole coins of the size you pick; whoever shares keeps their own share and what doesn't split evenly. Anyone can share coins from a character they play.">i</span></h2>
        <div class="row" id="share-row">
          <label>From <select id="share-from"></select></label>
          <label>Amount <input id="share-amount" type="number" min="1" step="1" placeholder="0" /></label>
          <select id="share-den" aria-label="Coin"></select>
          <label>in whole <select id="share-split"></select></label>
          <button type="button" id="share" disabled>Share coins</button>
        </div>
        <p class="muted" id="share-preview"></p>
        <div class="row" id="award-row" hidden>
          <label>XP <input id="award-xp" type="number" min="1" step="1" placeholder="0" /></label>
          <label>For <input id="award-label" type="text" maxlength="120" placeholder="Goblin ambush" /></label>
          <button type="button" id="award" disabled>Award XP</button>
        </div>
        <h2>Awarded, waiting</h2>
        <table>
          <thead><tr><th>Awarded</th><th>For</th><th class="num">XP</th><th></th></tr></thead>
          <tbody id="pool-body"></tbody>
          <tfoot><tr><td class="total" colspan="2">Waiting</td><td class="num total" id="t-pool">0</td><td></td></tr></tfoot>
        </table>
        <h2>To distribute</h2>
        <table>
          <thead><tr><th>Name</th><th class="num">Treasure XP</th><th class="num">XP share</th><th class="num">Gets</th><th class="num">Loot share</th><th class="num" id="th-coins" hidden>Coins</th></tr></thead>
          <tbody id="xp-body"></tbody>
          <tfoot><tr><td class="total">Total</td><td class="num total" id="t-treasure">0</td><td></td><td class="num total" id="t-award">0</td><td></td><td class="num total" id="t-coins" hidden></td></tr></tfoot>
        </table>
        <div class="row" id="coins-row" hidden>
          <label title="Pool the coins still earning XP and share them out by loot share as the XP is distributed"><input type="checkbox" id="dist-coins" /> Distribute coins</label>
          <label>in whole <select id="dist-split"></select></label>
          <span class="muted" id="coins-sum"></span>
        </div>
        <div class="row"><button type="button" class="primary" id="distribute" disabled>Distribute XP (GM)</button> <span class="info" tabindex="0" role="img" aria-label="About distributing XP" title="Award XP through play: it waits here, with the party's treasure, until you distribute it (at the end of the session, back in town, whenever suits). Distributing splits the awarded XP and the Treasure XP between the members and their character retainers by share, into each character's Awarded XP (they distribute that to their classes on their sheet), and marks the treasure XP Awarded. Treasure XP counts coins and treasure they carry that still earn XP. With Distribute coins, the coins still earning XP are pooled and shared out by loot share too (members and retainers, creatures included), in whole coins of the size you pick; what doesn't split evenly stays with whoever held it. Gems and jewellery stay where they are: once they're sold, share the money with Share coins above.">i</span> <span class="muted" id="t-sum"></span></div>
        <h2>Past distributions</h2>
        <ul id="ledger"></ul>
      </section>
      <section id="activities" role="tabpanel" hidden></section>
      <p id="status" class="note" role="status"></p>
`;
