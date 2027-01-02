# WH3 Lewd Mod Manager

Desktop app plus a curated catalog for the scattered adult ("lewd") mods of Total War: Warhammer 3:
catalog with dependencies and images, campaign profiles with every optional add-on, installation check,
community contributions. App UI and catalog texts are English.

## Layout

- `catalog/catalog.json` – the generated catalog the app reads; types in `catalog/schema.ts`.
- `app/` – Electron 45 + electron-vite + React 19 + TypeScript.
  - `src/main/` game/Workshop detection and pack scan (`game.ts`: Steam's own folders, then where the registry says Steam is, then
    the usual library folders on every drive; without the game a card asks for its folder, and any folder of it or the library
    above it will do, `gameFolderOf`; the install step lists nothing while the game is not found), catalog loading with an ETag update
    check every two hours, also while the app stays open (`catalog.ts`, `catalog:refresh`; a newer catalog replaces the shown one quietly), JSON storage of profiles/settings/rules/contributions in the app's userData (`store.ts`)
  - Look (2026-12, mocks/st1_home.png, st2_character.png): `design.css` over `styles.css` – Steel & Ember with Barlow
    (headings at 90 %) + Inter (Slaanesh and Exalted are palettes of it with their own ornaments in `design.css`, mocks/sk1–sk8: Slaanesh with silk, the game's Slaanesh mark and the motto in the title bar, the Daemonettes banner over the start page and rosette headings; Exalted in steel and gold with gold headings, steel cards with rivets and the author's war banner over their playsets – its works gallery is fixed, so `main` has its own layer above it), the menu at the bottom, the app's own title bar
    (`TitleBar.tsx`, frameless window, opening where and how big it was last time – `main/windowState.ts`, userData/window.json; its smallest size never exceeds the smallest screen, `minSize`; check pages at 1360 × 728 and 1088 × 566, 768p with and without 125 % scaling – only the app's one `<main>` hides what overflows, so no page uses that element; the first start opens it big enough for the start page, or maximized on a small screen; the app's version next to its name opens Settings → Updates, and reads "0.5.0 → 0.5.1 ·
    Restart" once an update is downloaded, mocks/ver1–3), most views in three columns (list · the picked item · details).
    Pictures go through `Pic` (`renderer/src/Start.tsx`): never larger than they are – of a subject's pictures the first
    that fills the frame, else the biggest at its own size on a blur of itself; `PORTRAITS` names a hand-picked one per
    start-page subject (picked by the maintainer 2026-12-09 from all of its mods' pictures); it may come from a mod the
    subject's lists load or recommend (the Beastmen's herd from Marks of the Wild).
  - Start (`renderer/src/Start.tsx`): Continue (the playset played last, ▶ Play opens it and starts it once through
    sessionStorage `playNow`, or Install when something is missing), Import Modlist above the tiles, and "Who will you
    play?" by how much lewd content a subject's lists bring (`Subject.depth`, `depthOf` in `setups.ts`, checked in
    `catalog-data.test.ts`): Full Lewd Campaigns (two or more campaign/progression mods in its lists) as large tiles,
    Lewd Stories (one such mod, or a character without) smaller – both rows share the column's width –, and below a wall
    that takes the height left, split in two halves by a glowing slanted line – Lewd Factions (a theme
    without such a mod: Beastmen, Greenskins) and Looks & Add-ons (the game's own lords) – each leading to a page of its
    own; a template's `depth` (preset-desc.json) overrides the rule, "none" (no adult content yet: Shenzoo) keeps it off
    the start page and only the search finds it. Every tile shows a picture no other tile shows (same folder and file name
    count; hand-picked ones first), and the story mod a Lewd Story theme is built on gives its pictures to that theme before
    the characters it can also be played as (Khalida's Corruption is not Azazel's picture).
    Something big leads the page: a pick of manual.json `featured` with a `headline` (title, `character`, who else can be played, `with`: the mods
    that alone turn with it in the banner; `Headline` in `catalog/schema.ts`, `headliner`/`bannerMods` in feed.ts, tested; mocks/pu1) stands first in
    the featured banner with *Play as …* to the character's page, and that character's tile comes first in its row with a burning frame, a
    sweeping light and a *New* ribbon (`.who.fresh`; still with reduced motion). The first one: Libinde's Rebels (Dust's Corrupted Heroes, Pulvis) with MrDustV's mods, 2026-12-19 to 2026-12-31. A pick with `"why": "version"` (or `"new"`) shows as a maker's new version rather than as a pick ("New version from MrDustV ✦").
    On top, side by side (`.top-row`, mocks/cp1–cp4): the featured mods and *Community Playsets* (`CommunityPlaysets` in Scene.tsx: one tile that opens
    Community → Full Playsets, showing the best of three characters, `topPlaysets` tested; *Share yours*).
    The search narrows the tiles and finds mods to play with; on the right the player's playsets. A character's page: portrait, sizes with
    what vouches for each, Begin, the community's setups and Good to know. ⇄ Compare next to "How much do you want?" (`renderer/src/Compare.tsx`,
    `src/shared/compare.ts`, tested; mocks/co5–co7; asked for on Discord, 2026-12-19): two of the character's lists – its sizes, the community's setups,
    the player's own playsets – side by side, each with what only it has, campaigns first and general mods last; a name opens the mod's page above it.
    A size nobody tried yet – neither played or launch-tested as it is nor run an hour without a crash by players (`triedTier` in setups.ts; the public
    statistics count from 5 players on) – says "Not tried by players yet" on its card and keeps no "Recommended" (the largest tried size of the app's own takes
    it); under the sizes a list players shared that counts as tried (`triedSetup`: 1 h+ without a crash, or 3+ "worked" and more than "didn't") stands as
    "Tried by players" with Look at it (`triedAlternative`; not while the community favourite already stands as a size; mocks/ut1–ut2).
  - "Play" (the start tab, `renderer/src/PlayView.tsx` + `src/shared/setups.ts`, tested): the guided way in. Templates
    are grouped by character ("Play as", the first playAs, spellings joined; lords' names take the game's spelling from
    `curator/work/vanilla-lords.json`, `wiki_spellings` in the build) or by `theme`; a character's card names the other lords its
    lists also play that have no lists of their own (`Subject.alsoAs`: Azazel's lists also play Archaon, Be'lakor, a Daemon Prince).
    A list for one character's campaign that other lords can also play is no theme (Readman's WoC list is Azazel's); per subject up to four sizes
    – Essentials (smallest guide/derived list), Full campaign (largest tested early list, recommended), Extended (+ the
    editor's suggested mods), Everything (+ every lewd suggestion); a general (non-lewd) mod joins a size only when players of
    the list want it – tied to its mods or the setup's recommends, used in community lists for the character, or made for them –
    not because it fits the faction (Bestial Gunners rearms all Beastmen), nor because it builds on a general mod of the list (MIXER, Variant Selector: Lustria Rises and Immortal Empires Expanded came into every corruption size that way, 2026-12-28); a reskin joins when it fits – with what vouches for each (played by its author,
    launch-tested). Then the pick-one choices as steps with pictures (the character's look, add-ons, looks the list
    already changes, other characters, quality-of-life mods to drop) and a review that saves an ordinary profile and
    opens it in the Profiles tab at the install step (`openProfile`), named "<character> – <size>" once (`profileName`; the build's
    `undouble` repairs shared setups named "Alarielle – Alarielle – …" by app 0.3.0 and earlier). "Advanced" links lead to the full editor at
    every stage. Suggestions that would bring a conflict along (through a dependency) are not offered.
    Lords no campaign mod makes playable ("In the game's own campaign", `origin: "vanilla"`, from `curator/work/vanilla-lords.json`:
    every legendary lord with race, faction and DLC from the Total War wiki; the build makes a template for each lord the catalog
    has a look for that the app would offer, and none once a campaign template for the lord exists) have no mods of their own:
    sizes Looks (the lord's look and the army's look), Lewd add-ons (the file's `recommends`/`factionRecommends`, recommended),
    Everything; `factionAvoid` (ATB and Alarielle's Wood Elf mechanics for Wood Elf lords) are never suggested. A recommendation's
    `played`/`playedNote` adds a sentence for the lords it names (the Slaanesh Expanded mods count a lady the player plays herself
    as already won over); its `playedTip` becomes `Preset.tips`, shown as "Good to know" on the lord's page and, for the mods a profile has, in Play's review. What works with any faction (tags `all factions` / `many factions`: an all-faction hero, loading screens,
    unit cards) is offered for every list ("Works with every faction") but fills only these lords' Everything size; a setup's
    sizes stay what its community plays. Extended and Everything bring the catalog's English translation (tag `english`,
    `extends`) of a mod written in another language (tags `chinese`, `korean`, `russian`) along (`withEnglish`). Lin's Corrupted
    Drycha is no recommendation for Wood Elf lords: its script removes the game's Ariel from every Wood Elf faction. An army pack
    that also dresses the faction's lords (`Mod.alsoLooks`, read from its pack: Endo's Wood Elves has its own Sisters of Twilight)
    makes the look step's first card "Keep the look from …" with that pack's picture (`PickOne.kept` in the editor), not "the game's look".
    A look whose files a mod in the list holds whole (`Mod.contains`: [Endo] Wood Elves holds Endo's Sisters pack, the Combined pack the
    Alternative) is not offered next to it, and a look made of the game's own model files (`Mod.baseModels`: Beautiful Sisters of
    Twilight) is greyed out as "Not visible with …" once another look or an army pack gives her its own models; Play drops such a pick.
    Heroes an army pack dresses (`alsoLooks`: "Spellsinger") count as characters for looks, so [Endo] Spellsinger is a look of its own; an
    add-on of a size that a picked pack holds whole (Endo's Spellsingers in the Combined pack) is dropped from the profile. A reskin with
    `Mod.factionLook` replaces a faction's units wholesale (read from the packs: such reskins overwrite the same files), so they are
    one "army's look" choice (`They all change how the Wood Elves army looks`), loaded below the character looks the player picked.
    `Mod.units` (the base game's unit models a reskin replaces, read from its packs; so far the Cathay reskins) makes that exact:
    reskins that share a unit model clash with the units named ("both replace the Jade Warrior … models"), a pack for a few units
    (one Sexiest Grand Cathay pack per unit) joins the army's choice and goes with the packs of other units, and two army packs
    whose models differ do not exclude each other.
    Shared setups (`origin: "community"`) are listed under "Setups from the community" by what speaks for them
    (`rankPlaysets`/`playsetScore` in setups.ts, tested: the Wilson lower bound of the votes, players using it, players who
    ran it an hour without a crash, how far the sharer played – `turnsPlayed` reads "turn 100" from their words; more "didn't"
    than "worked" pulls it down), shown on the cards as "⚔ Played to turn N" and "N players: 1 h+ without a crash"; one a mod author shared as theirs (ShareDialog "Share as … ✦": main sends their stored key along,
    the relay checks it and keeps only their id, `community.author`; authors_layer sets `managedBy` while the key stands,
    `byMaker`) stands first, whatever its votes – a gold box on the character's page and the first of the start page's Community Playsets (mocks/f1) – and is theirs to edit like their other playsets; `setupEdits` `author`
    assigns one shared before; a list of the author whose campaign the character plays is the **official** one (`Preset.official`, decided by the
    build: their key, and a campaign or progression mod of theirs in it that plays the character): a gold card above the sizes, *Everything* left out where it is smaller (`offeredTiers`,
    `OfficialSize`, mocks/of1), in no community view (`isShared`), straight to the review (`asIs`), recommended instead of the app's own size when its
    author ticks it (`Preset.recommended`, `setLook`), shared again under its name it is an update: the list keeps its id and has the new mods and order, its players are asked (`again`); a tested list its author keeps up to date says whose it is (`listAuthor`); the community favourite (`favouriteOf`: the most "worked" votes, at least 10 and more than "didn't") stands as a fifth card next to the sizes and is chosen like one. A setup's page
    shows what it adds to and leaves out of its template; "Use this setup" leads through the same choices.
    `ShareDialog.tsx` shares a profile (Share… in the editor, "Share your setup" on a character's page, "Share yours" on the start page, where
    the player picks one of theirs by its picture; three fields, what it is and what it builds on under More options – a list of no character
    asks for both –, "turn 100" in the words counts as how far it was played: `farFromNotes`; `setupFromProfile`:
    an entry that names no pack is shared with the mod's own packs; the build repairs setups app 0.1.0 shared with the mod's name;
    mods the catalog does not know go by name in `own`, and `ownAt` says where each stands – how many entries are above it –, placed
    by the editor's own rules, for which the dialog reads the packs first; the build puts them there once the catalog knows them.
    Apps before 1.1.5 sent no places: `community.json` `setupEdits` can give such a list its `entries`, `own` and `ownAt`).
    After a game session of 20 minutes or more, one card per profile and day asks "Did it work?" (`App.tsx`, relay `/vote`).
    A profile Play makes from a shared setup counts once per install (relay `/use` → `raw/uses.json` → `Preset.uses`, "N players
    use it"). Community → Playsets → "Shared by you" (only once something was shared) lists what this install shared (`userData/shared-setups.json`) with its votes, the
    reasons it did not work (`votes.reasons`), its users and whether a maintainer corrected it (`community.corrected`); "Edit your
    notes…" changes its name and words (relay `/setup/edit`, only from the install that shared it). Community → Your contributions shows
    what became of each sent contribution (its GitHub issue, read without a token at most daily, `main/contribStatus.ts`), of flagged
    rules, and the player's own rules. Sharing asks for "Your name" (shown as "by …", localStorage `shareName`; a maker's name comes
    by itself, `sharedBy`) and what it is "Based on": its template, another one, or nothing – a list of its own for a character or
    theme the player picks.
    Play with friends (`renderer/src/Friends.tsx`, `src/shared/friends.ts` tested, `relay/friends.js` tested; mocks/mp1–mp3): a
    playset shared by a code (8 characters without I/O/0/1), not published – no GitHub issue, nothing in the catalog or the
    statistics; the relay keeps it in D1 (tables `friends`, `friend_members` in `relay/schema.sql`; KV's 1,000 writes a day would
    not do, and friends' status written at once must not overwrite each other) for 60 days after its last change or status (the
    daily export deletes older codes); every action on an unknown code counts against the sender's limit. The host's app
    (`Profile.hosting`) sends the packs it starts the game with, in load order (`friendList`: Workshop packs with Steam's
    installed version from `steamapps/workshop/appworkshop_1142710.acf` → `GameScan.workshopVersions`, every pack with its
    size and SHA-256 – `main/packHash.ts`, each file read once and kept in userData/pack-hashes.json by size and time,
    `usePackHashes`; with a hash on both sides the hashes decide in `compareCopies`, so a Workshop file changed or damaged on
    disk differs too –, packs only the host has marked `own`), and sends it again a few seconds after each change (`useHostSync`; the relay
    writes nothing when nothing changed). A friend joins on the start page (*Join with a code*, `JoinDialog`): the list becomes
    an imported profile (`friendProfile`, keys the host's app used: `ImportedMod.key`) with `Profile.friend`, locked (no
    switches, no dragging, no Choices/Check/Ideas; *Make a copy* for an own one, *Leave*). It loads exactly the host's files
    (`compareCopies`, by name and Workshop item), not what the catalog would match. ▶ Play first runs `FriendPlay`: the
    host's current list (changes since the last start, `listChanges`), Workshop items missing here subscribed, older or
    differing ones downloaded again (`redownloadWorkshop`: the Steam worker unsubscribes and ends, since Steam removes files only once nothing counts as the game; the app waits for them to go (what is unsubscribed stands in userData/steam-owed.json until it is subscribed again, also over a restart), then subscribes
    again – only items Steam still shows as public or unlisted, so a removed or hidden mod is never lost), then the game starts once everything is in place; what still differs is named, with *Play anyway*. Each friend's
    app reports its name, readiness and differing copies (`/friends/status`, `useFriendStatus`); the host's dialog lists them,
    and a copy that is newer at a friend's (or differs after their download) offers *Download it again here*, also as a card
    when the playset is opened. `WH3LMM_STEAM_FAKE=1` (tests) answers Steam calls without asking Steam.
  - Co-op test (alpha; `renderer/src/Coop.tsx`, `src/shared/coop.ts`, `src/main/coop.ts` + `coop/*.lua`, `relay/coop.js`, tested; mocks/mt1–mt3): the corruption stories do nothing in a
    co-op campaign, since the game answers `cm:get_local_faction_name()` with false there (`true` as argument gives every PC another faction, so the campaigns drift apart), shows several dilemmas
    triggered at once last one first, and ATB's upgrade button gave the unit only on the PC it was clicked on. For a test the app loads `<game>/wh3lmm_coop/!!!wh3lmm_coop.pack` on top: copies of the
    story mods' scripts (`COOP_PACKS`, from the player's own packs, nothing of them is kept or sent) that ask `wh3lmm_story_faction_name()` – the player whose story it is, the same answer on every
    PC –, line dilemmas up and send the upgrade to all (`story.lua`), and `recorder.lua`, which writes what the mods do and the factions' state per turn into `wh3lmm_coop.log`. The same packs
    give the same bytes. A maintainer ticks *Co-op test* under Play with friends (`HostLink.test`, the relay keeps `test` with the list); who joins with the code gets the things to do before
    ▶ Play and three questions after the game; `/coop/send` keeps log (Soil's building locks folded into one line per turn, repeated script errors once: `foldCoopLog`) and answers in D1 (`coop_results`, gone with the code, readable by the app that made it), and `compareCoop` shows the first
    turn and command in which both PCs differ (the host's dialog and the Review tab). Within a turn the order does not count, nor what one PC keeps for its own screen (Just Good UI's portrait order, `THIS_PC`), turns only one log has are "not compared", and a log is about the campaign played last (`mainRun`), also one left in its first turn by a crash, not one only opened. A wait for the intro flight or the advisor's voice (Miao Ying's prologue: each PC has its own) waits its fixed time alone in co-op, so both PCs line the scenes up in one order. Soil's units and TDW's buildings are rewritten too: Miao Ying's buildings and technologies follow her stage on every player's turn, Lua's `math.random` becomes the game's dice (`wh3lmm_random`, the same on both PCs), "whose turn is it" for one faction, which the game refuses in co-op, the first faction whose turn it is (`wh3lmm_whose_turn`: TDW's slave mechanic stopped there), and opening the technology panel sets no technologies in co-op. The other player's faction is left alone: every command of ATB and Azazel's Realm that acts on a faction, settlement or character goes through `wh3lmm_cm` (`COOP_ACTS`, `story.lua`), which leaves it out
    when that is another player's (the start mergers, lost armies and gifts meant for the computer, wars, blocked treaties); a second story lord counts as the computer's for the story's own start (`wh3lmm_story_human`),
    Katarin keeps her own story and Miao Ying her corruption per turn while a player has her (Azazel's Realm switches both off for the computer), and only the story's High Elf has Alarielle's forests. What a story's new-campaign start does only to keep a lady of the computer alive (Kerberos' own words: Sael, Vilitch and Zhatan merged away from Miao Ying, Boris slowed for Katarin) is left out while another player has her (`COOP_FOR_THE_AI`, `wh3lmm_partner`), and a Katarin another player has may confederate Kislev, which Azazel's Realm's table forbids for the computer's (`force_diplomacy`, untried in the game). Wood Elves next to Alarielle stay out (the mod gives their forests to her). Tried with every legendary lord as the second
    player in a made-up campaign: wh3-dev-tools/coop/second.py (after realpack.mjs); which lord works: coop/sheet. One player's story only: ATB and Azazel's Realm share saved values. Tried in the game on one PC with co-op
    feigned (2026-12-24); a real co-op campaign is what the test is for. Tests without the game: wh3-dev-tools/coop/luatest.py (both scripts in a made-up campaign), app_test/coop (three apps).
    At start `newsFor` (`shared/community.ts`, tested) turns what changed since last time (`userData/news-seen.json`) into a few
    "News" cards: a setup now in Play, more players saying it worked or using it, a contribution added or not, a flag decided.
    "Play with a mod…" (`PlayWith.tsx` + `src/shared/playwith.ts`, tested): a search by name or Steam/LoversLab/Nexus link;
    for the chosen mod, the setups whose sizes have it, whose lists offer it (as a character's look, an add-on) or that can
    take it without a conflict, the mod's own character first. A mod that belongs to one setup goes straight to its sizes;
    the mod is pinned there (every size includes it, sizes it conflicts with are greyed out) and no choice offers to
    replace it. A mod the game does not start with (`Mod.stopsGame`, or something it needs) offers its character's setups
    without it, the fixes players shared (`Mod.fixes`, links and steps, accepted by a maintainer) with "Play … using this
    fix" (`Profile.fixes`; the install step asks for the fix's files, `installFromFile(modId, fixId)` records them, the
    launch list takes them before the Workshop copy, no stale warning) and "Share a fix…" (contribution type `fix`). The
    review page shows Made by with the creators' support links.
  - Christmas greeting (`renderer/src/Greeting.tsx`, `shared/greeting.ts` tested; mocks/xm1–xm2): once per player over the whole window, 24 to 27 December 2026
    (localStorage `greeting2026`), before the look offer. A later year only needs the year and the texts.
  - Continue campaign (`renderer/src/Continue.tsx`, `src/shared/saves.ts`, `src/main/saves.ts`, tested; mocks/cc1–cc3): the Continue card shows the newest save of its
    playset and loads it right away, as the game's own launcher does: `game_startup_mode campaign_load "<file>.save";` as the last line of the mod list (`buildModList`) – not as an
    argument, where a name in another script (every save of a Chinese game) arrives broken and the menu opens with hardly any mod. The saves (…/Warhammer3/save_games, only read;
    `WH3LMM_SAVES` for tests) tell faction, turn, portrait, campaign and which packs came and went at which turn (`readHistory`; the layout is described in main/saves.ts). All saves of a
    campaign belong to one playset (`assignSaves`): the one it was played with from the app (localStorage `campaignPlaysets`, written when the game closes), else the one whose mods are
    at least 75 % the same. Mods are compared, not packs, and the app's own packs count for nothing (`modsOfSave`, `fitOf`). Without mods it was made with a save often crashes
    (seen 2026-12-24, from the game's menu as well), so the app asks first (`loadAnyway`). The game writes its auto-save anew whenever it loads a campaign, with or without the app.
    `wh3lmm://leader/<portrait>` is the lord's picture from the game's ui packs, else from the installed mod that brings the lord. Tests: wh3-dev-tools/app_test/cont, probe zz_saves.test.ts.
  - Playsets for no character (`shared/profile.ts` `EMPTY_PRESET`, `templateOf`, `isLoose`; `shared/addmods.ts`, `renderer/src/AddMods.tsx`,
    tested; mocks/ep1–ep3): *+ Empty playset* above the Playsets list makes a profile with `presetId: 'empty'` (a template that is
    not in the catalog; always look a profile's template up with `templateOf`). Its first step is *Add mods* instead of Choices, two
    columns: left one field (name, Steam/LoversLab/Nexus link, file) over everything installed on this PC (by name or newest), right
    what is in it with what came along (`cameAlong`), the import from the WH3 Mod Manager or the game's launcher while it is empty,
    and the translations, patches and add-ons made for exactly its mods (`madeForThese`). A translation can be found before its mod
    is in the list and says what it lacks. An imported list that is like no template (below 10 % shared) builds on nothing either.
    Small collections (`Catalog.collections`, `Preset.kind: "collection"`, relay `/setup` with `kind`): a few mods that belong
    together (up to 40), for no character; the share dialog asks which of the two it is. They are kept apart from `presets`, where
    apps before 0.9 would look for a character. Community → Collections lists them; a click opens the list in Playsets with *Add to
    playset ▾* (`withCollection`, `collectionFit`: what is new, what it would conflict with) and *New playset with it*.
  - Back/forward (`renderer/src/nav.ts`): navigation state is `useNavState` (tab, open mod, Play's subject/size/setup/mod page/step,
    the selected profile and its step); each change the player makes records a snapshot of the mounted values, mouse buttons 4/5 and
    Alt+←/→ restore one (values of views not on screen wait in `pending` until they mount); a view's own default choice uses
    `{ replace: true }` and joins the current place. `openPlace` goes to a place in one step (catalog → Play's page for a mod).
  - Mods tab (`renderer/src/CatalogView.tsx`): filters and tiles; a click opens the mod's page in the drawer (`ModDetail`),
    or – the switch in the bar (`.view-toggle`), localStorage `modsDetails` = `side` – in a third column. The three-column views
    keep the window's height (`.camp` row `minmax(0, 1fr)`), so each column scrolls itself; a grid that scrolls itself
    needs `grid-auto-rows: max-content`, or its rows collapse.
  - Steam Workshop in the Mods tab (`renderer/src/Workshop.tsx`, `src/shared/workshop.ts` tested; mocks/ws1–ws4): *Include Steam Workshop* next to
    the search, off by default (localStorage `workshopSearch`), adds a tab beside the catalog's. The Steam worker asks the player's own client
    (`searchWorkshop`, ISteamUGC text search, 50 items a page; no key, no server of ours): when the tab opens, on Enter and when a filter changes, never
    per key, since each question shows the game as running for a moment. Steam looks for whole words and leaves out unlisted items (most hidden lewd
    mods) and what the player's account hides. A mod of the catalog opens its page there; any other gets `WorkshopPage` with what Steam says and a note that
    nobody checked it. Steam names only how many items a mod needs. No guess from its date
    that it stops the game (of 76 such items read, 12 did): the scan knows once it is installed. *Add to playset* subscribes first, then adds it under its number (`steamId:…`). `WH3LMM_STEAM_FAKE=<file>.json` answers with that file's items (tests).
  - Community → Full Playsets (`renderer/src/PlayerPlaysets.tsx`, `src/shared/showcase.ts` tested; mocks/ct1–ct3): the lists as their players', by
    character (the most shared first, characters with one list together at the end, mod authors' lists in a section of their own on top; while the start
    page leads with a character – `headline.character` – that character's section comes first, the official list of their campaign on top, `lead`). A card
    has who shared it ("A player" without a name), when, how far it was played (from turn 10 on), the mods' pictures that few other lists for the character
    have (`playsetShowcase`: not shown on another card yet, others before LoversLab's), the sharer's words, what was added to the template (through
    other shared lists, `rootTemplate`) and what other players say in words (`playersSay`). The app's own names ("Alarielle – Everything") are
    shown as "Alarielle, 171 mods" (`playsetTitle`). The first card of a character takes the room the others leave; *See all* and the names on top
    show one character's. Who shared without a name is asked once (`namelessShares`, localStorage `shareNameAsked`, relay `/setup/edit`).
  - Catalog buttons (`renderer/src/ModActions.tsx`, on cards and the mod's page): Subscribe (Steam, the mod and what it strictly
    needs in one go) or Download (an install dialog with `InstallPanel` for LoversLab/Nexus/Discord); "+ N it needs"
    (`missingNeeds`), and "Add to profile ▾" with how the mod fits each profile (`fitInProfile` in `src/shared/fit.ts`, tested:
    in / switched off / fits + what comes along / avoided by the setup / conflict / alternative / another character's campaign /
    does not start / outdated; an empty or imported playset takes any character's campaign, the note says whose it is);
    "New profile with this mod…" opens Play's page for it.
  - Closing (`renderer/src/escape.ts`): Esc closes the topmost of picture → mod page → dialog (`useEscape`, not while typing in a
    field); the mod page's close button sits at its top left ("← Close") and a large picture has "Close picture" below it, so nobody
    hits the window's own × in the corner by mistake.
  - Profile search (`ProfileEditor.tsx`): one field below the steps filters the open step (load order, install list, choices)
    by name or pack file (`matchScore`). The profile's name is saved a moment after the last key, on Enter or on leaving the
    field (`ProfileName`), not per key. The Profiles tab opens the profile the player had open last (localStorage `lastProfile`)
    and sorts the own profiles by last use (default, "used today"), name or the player's dragged order (`src/shared/profileSort.ts`,
    tested; localStorage `profileSort`, `profileUsed`, `profileOrder`; mocks/h1_find_and_sort.png).
  - Support bubble (`SupportBubble` in `App.tsx`, `src/shared/support.ts` tested; mocks/d1, dn2): after a clean session of a game the app
    started – 20+ minutes, exit code 0 (`launch.ts` passes it with `game:exited`), the script log written during it and no real script
    failure; after "It worked" when "Did it work?" is asked for that game. With a mod the app had repaired (`LaunchSnapshot.repaired`, filled in by main)
    at most every 30 days and once per mod, else at most every 90 days; never for someone who unlocked Astrolabe, never again after
    "Don't ask again" or a click on Ko-fi (localStorage `supportState`). Players a version before 1.0.1 asked (`supportAsked`, "You see this
    only once") are only asked after a repair.
  - Makers in a playset's header (`MakersLine` in `Creators.tsx`, mocks/dn1): who made its mods and how many take donations, a click opens
    Made by, where those with support links follow the makers of the main mods. Nobody takes donations: no line.
  - Community, the scene's showcase (0.6, `renderer/src/CommunityView.tsx`, `renderer/src/Scene.tsx`, `src/shared/feed.ts` tested,
    `curator/scene.py`; mocks/cn1–cn3, mocks/community-konzept.md): full width, tabs For you · Featured · New · Updated ·
    Favourites · Full Playsets · Collections · Your contributions · Statistics (played most, the catalog, the community, players per day and new mods
    per week from `Catalog.stats.daily`; the maintainers' lists folded under one line); ★ Subscriptions and Suggest a mod. In the Parchment look ♥ is a wax seal with the Empire's
    mark. The start page's right column holds Continue with four lines that are always filled (installed, new versions and makers'
    changes, a game update since the last start, the last start: `lastStart:<profile>` in localStorage, written by ▶ Play and when
    the game closes, `dbstopStore.ts`). ▶ Play outside the editor goes through `playnow.ts` (sessionStorage `playNow` plus an event,
    so an editor that is already open starts too). Featured as a magazine (one big, two beside it) and on the start page as a banner in the left half of the top row (it changes every 8 s; the tiles are flatter so nothing scrolls). The build (`scene.py`) keeps
    `raw/first_seen.json` (the day each mod came into the catalog and the day a new version – LoversLab, Nexus or its maker's
    "New version…", not Workshop updates – was first seen: a version no page of the mod named before, `versions` keeps them; filled once from the git history with `python scene.py backfill`) →
    `Mod.added`, `Mod.newVersion`; `Catalog.scene` lists lewd modders by reach (Workshop subscribers, LoversLab and Nexus
    downloads), the 12 most reached and every Exalted author are `big`; a big name's new lewd mod is featured 21 days, a new
    version 14 (`Mod.featured`), a maintainer's pick (manual.json `featured`: mod, text, since, until; without until it stays) comes first. The app
    downloads the catalog from main, so these fields reach players only once the catalog with them is on main. ♥ Recommend (one
    per install and mod, relay `/mod/vote` – keyed by the install's hash, so "Delete my data" takes them away, and a repeated
    heart costs no KV write –, also with statistics off) → `raw/mod_votes.json` → `Mod.hearts`; Favourites rank
    by hearts (few count for less) plus the "1 h+ without a crash" numbers when statistics are on. Subscriptions to authors
    (by their Exalted id or name), factions, characters and themes (reskins, campaigns, translations) stay on this PC
    (localStorage `subscriptions`; ★ Subscribe on mod, author, creator and character pages; the dialog suggests the
    playsets' authors and characters); "From your subscriptions" shows their new and updated mods, and a news card tells
    each new mod or version once (`subscriptionNews`, `subNewsSeen`; what a subscription already had when taken out is only
    remembered). "For you" ranks featured, new, updated and favourites by the player's subscriptions, characters,
    factions, the mods their playsets build on and the authors they use (`forYou`), each card saying why; "Not for me"
    (localStorage `notForMe`) hides one ("N hidden – show them again" brings them back). Nothing of the ranking leaves the PC.
  - Anonymous statistics (`src/shared/stats.ts`, `src/main/stats.ts`, `renderer/src/Stats.tsx`, `relay/stats.js`, tested;
    mocks/stats1–7): on unless the player turns them off (`Settings.stats`; a card once after the update, localStorage
    `statsTold`, "Learn more" → Settings → Statistics). Once a day (`stats-last.json`) the app sends that it was used (app
    version, Windows/Linux, language, game version), the catalog mods, Play sizes and shared setups of sessions of an hour or
    more that quit normally, reached the main menu and had no real script error (`playedFrom`; noted after `game:exited` in
    `stats-pending.json`), downloads that failed because the catalog's source is broken (a LoversLab page without the file the
    catalog names, an archive without the pack, a Workshop item gone) and installed Workshop items the catalog does not know
    (`gapsFrom`, with the template that loads them). What was sent is listed in Settings (`stats-sent.json`); "Delete my data"
    (relay `/stats/delete`). Relay `/ping` keeps it in D1 (`STATS`, `relay/schema.sql`; KV's free 1,000 writes a day would
    not do), the install only as a salted hash, at most four rows per ping and only what changed, nothing older than 90 days.
    The daily job (`fetch_community.py` `public_stats`) publishes numbers from 5 installs on (broken downloads from 3) into
    `raw/stats.json` → `Catalog.stats`; fresher, the relay's `GET /stats/public` gives the same public numbers (thresholds
    in `publicCounts`, today so far counted; counted once an hour for all data centers and kept in the D1 table `snapshot`) and the app fetches it at most every two hours while
    statistics are on (`publicStats` in main, `stats-public.json`; App.tsx lays it over the catalog's): players who had a mod, size or setup running 1 h+ without a crash (mod page, character
    page and size cards), broken downloads (mod page), Community → The app in numbers (and, for maintainers, broken downloads
    and missing Workshop items). Fair share: with statistics off nothing is sent (not even `/use`) and these numbers, "N
    players use it" included, show a lock with "Turn on"; turning off asks first and says so.
  - Repair for 9.0 (`src/main/repair.ts`, `src/shared/repair.ts`, `renderer/src/Repair.tsx`, tested; mocks/r1–r4): game 9.0 gave the
    table `land_units_to_unit_abilites_junctions` a third column; a mod that still has version 0 stops every start. Each scan marks such
    packs (`InstalledPack.old`, looked at once per file, userData/old-tables.json; only when the installed game's own table is
    version 1) – any installed pack, known to the catalog or not. The player has them repaired (`repairs.json`, for exactly that
    file: an update of the mod ends it): before each start `withRepairs` writes the same rows as version 1 (culture `*`) from the
    player's own file into `<game>/wh3lmm_repairs/wh3lmm_repair_<pack>`, loaded right above the mod under the same table file names;
    the same tables give the same bytes, so friends have the same pack. A pack that also has
    `cdir_military_generator_unit_qualities` version 1 counts as "broken" (no repaired one started). ▶ Play asks first (`RepairDialog`;
    a friend's locked playset repairs without asking); a stop on a repaired pack (`DbStopMark.repaired`) marks it failed, so the repair
    is not offered again. `Mod.repair` (the launch test says it helps) lets Play with a mod and "Add to playset" offer the mod;
    suggestions and Play's sizes still leave it out.
  - Repair recipes (`src/main/recipe.ts`, `src/main/recipes/*.json`, tested): for a mod with more faults than that table, a whole repair that was
    tested in the game. A recipe holds, for each file the repair changes, what to copy from the player's own packs and the few new bytes
    between (Miao Alchemy: 93 files, 2.3 MB, from 19 KB of recipe), nothing of the mod itself; every file made is compared with its hash, so it
    fits exactly the version it was made from (name and size of the packs first) and gives the same bytes on every PC. `markOldPacks` marks
    the packs of a fitting recipe (every copy of them, also when they are in the data folder as well) `repairable` with `InstalledPack.recipe` (id, game version it was tested with); from there it is the
    repair above: `repairs.json` (with the recipe's id, so a table repair that failed before does not count), one pack above the first of
    the recipe's packs. Made by wh3-dev-tools/alchemy/make_recipe.mjs from the original packs and the tested repair, only with the
    author's permission (wikuwi allowed fixes). The catalog only names the recipe (`raw/old_tables.json` `recipe` → `Mod.recipe`), because it also reaches
    older apps: one that has the recipe sets `Mod.repair` when it loads the catalog (`offerRecipes`), any other says the mod does not start. For its packs the table alone never counts (`needsRecipe`): who had it repaired before the recipe existed is offered the recipe. When the Workshop files here are others than the recipe is for (`InstalledPack.differs`, `OldMod.again`: a fix kit passed around on Discord rewrites them), row, side column and ▶ Play offer to download them again. Miao Alchemy's uses the unit
    names of Soil's merged pack, so it requires that one, which in turn requires Azazel's Realm.
  - Recipes, community fixes (Modding → Recipes, marked Alpha; `renderer/src/Recipes.tsx`, `RecipeMaker.tsx`, `src/shared/recipes.ts`, `src/main/recipe.ts`,
    `recipeMake.ts`, `recipeDesk.ts`, tested; mocks/rc1–rc4): a modder picks the mod as published and their repaired version (the whole mod or only
    the changed files), the app makes the recipe, checks that it gives the same files back, starts the game with the mod and what it needs (`testList`), and
    only one that reached the main menu can be shared. The relay (`/recipe`, `relay/recipes.js`, tested) reads the kinds of files from the paths itself: one that
    changes only tables (`db/…_tables/…`) and texts (`text/….loc`), or comes with a mod author's key, gets its issue labelled `recipe` + `accepted` and is
    in the apps after the run; scripts, user interface and anything else wait in the Review tab. `curator/recipes.py` checks it again and keeps
    `recipes/<id>.json` and `recipes/index.json` → `Catalog.recipes`; the rule for the kinds is the same in those three places. The issue stays open while the
    fix is offered: closing it (a maintainer, or the sender's *Take it back*) takes it out. No mod author is asked, since it fits exactly one version of the
    mod (name, size, then every file's hash) and ends with the mod's next update (`ended`: the mod is newer than the recipe).
    A recipe is made from picked changes (`src/shared/modified.ts`, `src/main/modified.ts`, `renderer/src/Modified.tsx`, tested; mocks/mc1–mc3): the original next to the
    modder's own copy, value by value of a row, text by text, script by lines, anything else as a whole file; only what is ticked goes in (`withPicked` puts those changes into the
    original's files, all of a file's changes give the modder's file byte for byte). *Your modified copies* on the overview lists the packs in the data folder that differ from the Workshop
    file of the same name (`modifiedCopies`), with when the author last updated the original (`originOf`: Steam's timeupdated of the installed version, else the catalog's date) and links to
    its page and change notes; packs of mods the Workshop does not have are listed apart (`withoutOriginal`), their original is a file the modder picks. An original updated after the copy was saved holds things the copy lacks: these are "probably from the update" and not ticked (`whoseIs`); with the version the
    modder started from it is certain, and a place both changed stands apart. The test loads the original under another name (`besideCopies`), since the game would take the copy in the data
    folder first. Any choice of changes can be checked on real versions with wh3-dev-tools/scripts/probes/zz_modified.test.ts; the pages with app_test/modified.
    The app downloads only recipes for packs on the PC (checked against the hash in the catalog, kept in userData/recipes). Of several for one pack
    the one in use stays, else the app's own comes first, then the best rated; one that players do not mostly say works gives way to the app's own repair of
    the old table where the launch tests showed that this is enough (`tableIsEnough`). After 20 minutes with a community fix the app asks about that fix alone
    (votes and users under `recipe-<id>`, relay `/vote`, `/use`): from 3 "works", and more than "doesn't", the mod counts as playable again (`Mod.repair`;
    never put into a size by itself), from 3 "doesn't", and more than "works", it is no longer offered. A recipe without `stops` is for a mod that starts but
    has a fault: offered at the mod in the load order, never asked about at ▶ Play. End-to-end test without anything leaving the PC:
    wh3-dev-tools/app_test/recipes.
  - Translation Hub (Modding → Translations, Alpha; `renderer/src/Translations.tsx`, `src/shared/modtexts.ts`, `src/main/modtexts.ts`, `relay/modtexts.js`, tested;
    mocks/tr1–tr3, mocks/translation-hub-konzept.md): mods' texts apply in every game language, so players translate a mod's texts and share them. A translation
    is a list per pack: text key → [text, how it was made, fingerprint of the original] (`sourceHash`); nothing of the mod but the keys. How each text was made
    is required (1 by a person, 2 machine translated and checked by a person, 3 machine translated only; nothing preselected, the share dialog fills what the
    list leaves open) and shown everywhere as shares ("by a person 70 %"); players can say "reads like machine translation" (`soundsMachine`). The editor
    reads the mod's .loc files (`sourceOf`), groups an event's or mission's texts into a scene (`sceneOf`), filters by area (`areaOf`) and state, checks markup
    (`tokenProblem`: a text that lost a colour tag or `%+n` is left out when shared) and saves a draft per mod and language as one types (userData/mod-texts/drafts).
    Before a start `textRules` turns, per mod of the list, the player's own draft (when "Use my texts in the game"), the one they picked or else the best shared
    one (`bestOf`: votes, then how complete, then written by people) into a rule that sets those texts in the mod's own .loc files (`takesFor`; the rule engine
    of modrules.ts, the same bytes on every PC); a text whose original changed since (an update of the mod) is left out, so a translation never stops a start and
    never ends with an update. Settings → Language → Mods' texts: like the app (default), another language, or always the original (`Settings.modTexts`). A
    mod's page lists the shared translations and the catalog's translation mods ("not stated how it was made"), with Use, Show it in the original, a vote and,
    for maintainers, Take it out; "Save as a pack…" writes the mod's .loc files with the texts for a Workshop upload. The texts stay at the relay (D1 `mod_texts`,
    gzip; event texts are explicit, so never in the public repository); its list is one row (`snapshot` 'modtexts', made anew on each change), fetched at most every
    two hours. Suggestions: "Suggest changes" on someone else's translation opens it in the editor; only the texts one changes are kept (a draft of its own,
    `TextDraft.suggestTo`) and sent (relay `/modtext/suggest`, one open suggestion per install and translation); its translator sees them next to their
    translation, side by side with the original and what they have, and takes one over (merged at the relay and into their draft, the suggester named under
    "with help from") or declines it; a suggestion nobody answered for 30 days a maintainer may decide; the suggester sees what became of it (`/modtext/mine`).
    The app itself is the hub's first entry: its own translation editor (Translate.tsx `TranslateEditor`, also in Settings → Language) with the same
    required mark how the texts were made (relay `/translation` `origin` → `origins` in translations/<lang>.json, counted in index.json, curator/translations.py;
    shown as "by a person 20 %, machine 80 %, not stated …"; the German texts were written by an AI and are marked so). Not yet: an author's opt-out,
    importing one's own Workshop translation.
  - Rules for mods that do not go together as they are (Modding → Recipes → New rule, Alpha; `renderer/src/ModRules.tsx`, `src/shared/modrules.ts`,
    `src/main/modrules.ts`, `ruleDesk.ts`, `anytable.ts`, tested; mocks/ru1–ru4): "when these mods are loaded together (all or any of them, but not with …, in any or only this
    version), take these files, folders, table rows, texts or required packs out of that pack, or give single values of its rows another one" (`RuleTake.set`: field → value, the row's key included, the text of a .loc entry). A rule holds only names and the values its maker typed, nothing of a mod. No pack is changed: before a start
    (after the repairs, before the guard) `withRules` works out what the game would load without them – the next pack of the list that has the path, or the one the modder picked (`use`),
    else the game's own file, else an empty table (in the game's version of it), text file or script – and puts that into `<game>/wh3lmm_rules/!!!wh3lmm_rules.pack` on top. A file only that
    pack has and a pack it declares as required are only gone in a copy of the pack (`copyPack`), loaded in its place. Same files and rules, same bytes; kept until something changes.
    A changed value is written into the mod's own file of the table, everything else byte for byte (`withoutRows`; checked with every value of 1,603 tables of the game); of two mods' rows with one key the game
    takes the one whose table file's name sorts first, so the check says when a changed row does not count (`over`) and when two rows get one key (`twice`).
    Proven in the game 2026-12-22 (a changed value and text, empty table, .loc and script, single rows, the copy; wh3-dev-tools/rules_test). Any table can be read by its rows: `tables.json` (RPFM's schema, made by
    wh3-dev-tools/moddb/make_tables.mjs; make it anew when the game changes tables). The maker shows for each file what counts without it, both pictures (textures drawn by the graphics card,
    `RulePicture.tsx`) or lines, rows with their names in the game and what they change, tests with and without the rule, and hands a rule on as text. `solves`: the catalog's conflict between
    its two mods counts no more (`withoutSolved`; only for exactly two mods without exceptions, `canSolve`). A shared rule (relay `/mod-rule`, `relay/modrules.js` tested → issue labelled `recipe` + `accepted`, block type `mod-rule`, open while offered →
    `curator/mod_rules.py`, `recipes/rules.json` → `Catalog.rules`) applies by itself in every playset with its mods, says so at the mod in the load order, and can be turned off there
    (`Profile.ruleChoice`); rated after a session like a fix (`rule-<id>`). A changed rule is a new one that names its earlier versions (`replaced`): a player's choice for them holds on (`choiceOf`), and the
    catalog drops them. A mod counts under every key a pack belongs to (`loadedMods`); keys of mods the catalog has learned since are mapped by the build. A rule that cannot be applied never keeps the game from
    starting: it is left out and named (`LaunchResult.rulesFailed`, launch.log); a rule's test says it instead. Copies stay as long as their own pack and what goes from it are the same, and packs that require
    a copied one ask for the original no more. A database stop on the pack on top names the mod and the rule (`ruleStop`). Friends get the host's rules with the playset (an app that knows none is told to update). Since 2026-12-31 everyone can make and share rules
    (`RULES_FOR_ALL`, `FOR_ALL` in the relay; first only mod authors with a key): one without a key behind it goes under the name its maker gives and is only
    offered to players, each of whom switches it on (`ruleState`: votes cannot do it, an install id is easily made up; the catalog gives its votes as `offerVotes`, which apps up to 1.5.12, that would switch it on from three, do not read); `solves` counts only with a key (`withoutSolved`).
  - Script guard (`src/main/guard.ts`, `src/shared/luafind.ts`, tested): game 9.0.6's own `string.find` leaves the script memory broken when it
    gets a fourth argument (`find(s, "x", 1, true)`; seen in the main menu without any mod, 2026-12-18), and the game crashes some time
    later. Each start reads the scripts of the list's packs (once per file, userData/script-guard.json); when one holds such a call, a
    small pack of the app's (`wh3lmm_repairs/!!!!wh3lmm_script_guard.pack`, `script/_lib/mod/`, loaded first in menu, campaign and
    battle) stands in front of the function. It does nothing once the game finds patterns again. The same bytes on every PC, so friends
    who play one list have the same files. Searches with a pattern, which also find nothing since 9.0, stay as they are: code that never
    ran would wake up. Checked in the game 2026-12-18: main menu, a campaign, a battle. Settings → Game turns it off (`Settings.scriptGuard` false). After a game update: wh3-dev-tools/campaign_test/lab.py.
  - Units nobody has (`src/shared/units.ts`, `src/main/units.ts`, `renderer/src/UnitsDialog.tsx`, tested; mocks/um1, um2): the game closes without a
    word while loading when a group of armies or a faction is given a unit that does not exist (an older merged pack in the data folder, same
    file name, without the units a newer pack builds on; seen 2026-12-18). ▶ Play reads which units each pack brings (`main_units`) and names
    (`units_to_groupings_military_permissions`, `units_to_exclusive_faction_permissions`; once per file, userData/units.json), as the game sees
    them: a table file of the same path replaces the lower one, a repair's tables count, and packs a loaded one declares as required come from the
    data folder by themselves. With a gap it asks first: installed mods that have the units (*Add it and play*, then it looks again), packs it
    builds on from the data folder (*Get the current version*), switching the mod off, or *Play anyway*. A table it cannot read: no question. All
    189 launch tests that reached the main menu pass it, 12 of 15 silent crashes do not. A friend's playset is not asked about.
  - Database stops (`src/shared/dbstop.ts`, tested; mocks/e1_crash_card.png, e2_crash_list.png): when a game the app started stops
    while loading its database, the game writes `crash_report/bad_mods_report.txt` (pack, table, entry); main reads it with
    `game:exited` when it was written during this start (`WH3LMM_CRASH_DIR` for tests). App.tsx names the profile's mod that
    started that pack (`culpritOf`) and whether it was loaded at the profile's last start that got to the main menu
    (localStorage `goodStart:<profile>`), keeps the stop until the next start (`dbStop:<profile>`, `dbstopStore.ts`) and shows a
    card; the load order shows a banner and marks the row ("Switch it off and play", "Report it to the catalog": relay report with
    the signature `dbStopLine`, which the build turns into a known issue from 3 players on, like script errors).
    When the pack the game named is an old copy in the data folder (`staleDataPacks`, a catalog `cleanup` rule: Gorak's
    LoversLab Compendium next to its Workshop version), card and banner say so and offer "Move it to a backup folder and play"
    instead. ▶ Play first asks about old copies of the list's own mods (`staleFor` in `match.ts`, tested; a copy that works where the Workshop's file stops the game since 9.0 is the player's own repaired one: never stale, loaded instead of it, nothing to repair, `replacesOld`; the download of a mod in the list is no old copy of another mod's Workshop file of the same name while the list does not load that mod – the English EFT.pack next to the Chinese original's, #130; which of the others are a question: `shared/localcopies.ts`, tested – the same file as the Workshop's (same size, then the hashes) says nothing, *Keep mine* is remembered on this PC against exactly that Workshop file, localStorage `keptCopies`; one from before 9.0 that stops the game while the Workshop's file is a current one – `stops` – can only be moved away, and its mod is not said to be broken; `LocalCopies.tsx`; pressed while files are compared, ▶ Play goes on by itself): "Move to a backup
    folder and play" or "Play anyway"; the load order names them too. After moving, the start waits until the game's folder
    was read again without them (sessionStorage `playNowMoved`).
  - Crashes that name no mod (`src/shared/crash.ts` tested, `renderer/src/CrashReport.tsx`; mocks/cr1–cr3): `runEnd` tells from the exit code (Windows
    only; under Proton it is the wrapper's) or a new `crash_report/*.mdmp` whether the game crashed or was ended from outside. Each run is kept as
    `lastRun` (localStorage), and one of ten minutes or more that closed normally as `goodRun:<playset>`; `freshSince` compares the two: mods added, and
    mods whose files have another size. The card (*Copy for Discord*, *Crash report…*) and Game check → Last start show it; "Switch the added ones off
    and play" (`offAndPlayNow`) names what goes off with them first. The report is English whatever the app's language, without user names and folders; the
    app sends nothing. Test: wh3-dev-tools/app_test/crash (a stand-in for the game that ends as told).
  - Game settings and players' hints (`renderer/src/Hints.tsx`, `src/shared/gamesettings.ts` + `src/main/gamesettings.ts`, tested;
    mocks/k1–k3): `Mod.gameSettings` (a setting of the game's `preferences.script.txt` and its lowest level, e.g. Total Warmaidens III:
    `gfx_unit_quality` 3 = Unit Detail Ultra, its author on Nexus) is checked in the install step ("Game settings this list needs") and,
    while something is off, above the load order; "Set it for me" raises only that line of the file and only while Warhammer3.exe is
    not running (`WH3LMM_PREFS` / `WH3LMM_GAME_RUNNING` for tests; on Linux the file is in the Proton prefix). Only the settings in
    `GAME_SETTINGS` can be named (Unit Detail, Unit Size, Texture Quality; the relay and the build list the same keys). Every mod page
    shows its game settings and "Hints from players" with "Leave a hint…" (General / Load order / Game setting / With another mod;
    relay `/hint` → GitHub issue labelled `hint`; `/hint/vote` Helpful · Not helpful · Report, one per install and hint;
    `/hint/edit` changes or deletes one's own, only from the install that wrote it; userData/my-hints.json, localStorage `hintVotes`).
    The daily job brings them to `raw/hints.json`; `apply_hints` in the build puts them on their mods, checked ones and the most helpful
    first: a maintainer's Accept (Review tab) marks one checked, Reject (closed as not planned) hides it, 5 reports hide an unchecked
    one, a hint changed after it was accepted is unchecked again, and a game setting hint a maintainer accepted or that 5+ players found
    helpful (80 %+, no report) becomes a `gameSettings` entry (`from: "players"`).
  - Modding (`renderer/src/Modding.tsx`, `src/shared/events.ts` + `src/main/modding.ts`, tested; mocks/md1–md3): a tab for modders, there
    unless Settings → Modding turns it off (`Settings.modding` false), marked Beta since 1.0 (`.beta`, menu and heading). *Events* reads a pack's dilemmas and incidents – the tables it knows
    (`main/dbtable.ts`: every format mods use, from RPFM's schema), the .loc texts and the scripts – and puts them together
    (`buildEvents`): texts, choices, what follows each (tables, or a script's answer to `context:dilemma() == "x"` with `choice == n`,
    read by its indentation), what starts it (an event, a mission, a script with file and line, a list that names it, a name put
    together with `..`, another table of the pack), what is missing (title, text, picture, placeholder) and keys in
    `trigger_dilemma` nobody has. "No start" is a list of its own, not a fault: another mod can start an event. `scenes` groups events
    of one story ("(2/7)" after "(1/7)", the same title, a key that goes on; an incident joins the dilemma that leads to it). Pictures
    (`wh3lmm://modding/<path>?w=`) come from the mod's packs, packs next to an opened file, the game's ui packs, then any other
    installed pack. A pack opened from a folder is remembered (userData/modding-packs.json) and read again when it was saved.
    Editing (`EventEditor.tsx`, `src/main/modedit.ts`, `packwrite.ts`, tested): only local packs (`isLocal`: the data folder or a file from a
    folder; never a Workshop item, whose next update would undo it, nor the game's own packs). The page turns into fields
    (`EventForm`, kept per event while the app is open), main gets an `EventDraft` – how the event shall be, texts only where
    changed – and works out tables and texts (`EventFiles`). A table or .loc file is written only when the app can write it back
    byte for byte; `changePack` writes a new pack next to the old one, reads it back and only then swaps them, refuses a pack
    saved elsewhere since, and keeps everything else as it is; the files before lie in userData/modding-undo (last 10 saves).
    A follow-up dilemma gets `VAR_FOLLOWUP_CHANCE` 100, as every mod looked at has it. A picked picture is drawn anew as PNG (no
    folder names in it) and never replaces one another event shows. Checked on copies of 35 Workshop mods: undo gives the same bytes.
    *Compare versions* (`Versions.tsx`, `src/shared/packdiff.ts`, `src/main/compare.ts`, `keytables.ts`): two packs file by file, events by
    what they say, units, characters, skills, buildings … by key with their names in the game, other tables by name; a changelog
    draft (`changelog`: only what is certain), what running campaigns may miss (`saveWarnings`), a table from before 9.0, pictures that
    name a folder. A local pack is compared with the installed Workshop copy of the same file first; an author can send the
    draft as "New version…".
  - Menu bar (`menuFit` in `App.tsx`): what does not fit goes step by step (`data-fit`), measured, whatever tabs and look a player has.
  - Report a bug (`renderer/src/BugDialog.tsx`, `bugs.ts`, `src/shared/bugreport.ts` tested; mocks/bg1–bg3): *Bug* left of Support in the
    menu bar. The player's words, where to ask back (optional), and what the app adds (`bugDetails`: version and how it runs, system,
    game, language, look, window, where the player was – `placeValue` in `nav.ts` –, the open playset in numbers, the last errors of this
    run – script errors, a page that broke, error cards –, a crash of the last three days from queue.log), shown in full before sending,
    without user names, folders or playset names. Relay `/bug` → a public GitHub issue labelled `bug` ("@name" in it notifies nobody).
    "A mod or the game" only leads to Game check, the mod pages and "Flag as wrong…". The Review tab closes one as fixed or for a
    reason (`closeBug`: a comment "About this bug: …"); the player sees it under Community → Your contributions and as a news card.
  - Feedback (`renderer/src/FeedbackDialog.tsx`; mocks/fb1–fb3): left of *Bug*, an idea or an opinion about the app in the player's words; only the app's
    version goes with it. Relay `/feedback` → a public GitHub issue labelled `idea` (titles "Idea: …" / "Opinion: …"; the label `feedback` is what players
    say about a mod and starts the apply run). In the Review tab a maintainer answers (`answerIdea`, a comment "About this idea: …"): *On the list* (label
    `on the list`, stays open, no longer counted as waiting), *Built* or *Not planned* close it; an opinion is closed as read. The player sees each step
    under Your contributions and as a news card (`issueStatus`, `newsFor` in `shared/community.ts`, tested; only comments of people who
    belong to the repository count as an answer, since anyone can write under a public issue). *Report a bug instead* takes the text along.
  - Languages (`renderer/src/i18n.ts`, `Translate.tsx`, `main/translations.ts`): every text the app shows goes through
    `t('English text', { vars })` / `tn(n, one, many)`; a text is its own key, `mark()` marks texts in label tables that
    `t(TABLE[x])` shows. `app/scripts/i18n-template.mjs` collects them into `renderer/src/i18n-template.json` (the
    translators' list) and `translations/template.json` (run it after changing texts; it names calls it cannot read). The first start
    of a new version waits up to 2.5 s for the newest language file (`main.tsx`, localStorage `trVersion`), so its new texts are there at once.
    Settings → Language picks one of `translations/index.json` (next to the catalog; kept in userData/translations so the
    app starts in it offline, `Settings.language`); what a file lacks stays English. "Help translate" lists every text with
    a field (draft in userData/translations/draft-<lang>.json); Send goes to the relay (`/translation`, texts whose
    {placeholders} differ are dropped) → issue labelled `translation`; a maintainer's `accepted` makes
    apply-contribution.yml merge it into `translations/<lang>.json` (`curator/translations.py`, later sends replace texts). A translator can give a name ("Translated by …" under the language,
    `TranslationInfo.credits`) with the texts or any time later from the PC that sent them (relay `/translation/credit`, known by its
    install; block type `translation-credit`, accepted like a translation; taking the name away is applied without a maintainer);
    a translation sent without one is asked about once, when its language is in the app (`uncredited`, localStorage `trCredit:<lang>`).
  - Looks (`renderer/src/look.tsx`, mocks/g1–g8): Bronze (default, now Steel & Ember), Slaanesh, Exalted (authors) or a faction look
    (`skins.css`, mocks/bold1–bold7: Avelorn – elven arches; Grand Cathay – red lacquer, gold frames, a jade Play; Parchment – a light book
    page with framed pictures and a wax-seal Play; Khorne and Kislev were tried and dropped; **Warpstone** for the Skaven, `warpstone.css` and `assets/warpstone`: scrap metal, lashed
    frames, warpstone crystals; what moves is `Vermin.tsx` (mocks/wp_motion.html): rats now and then and with a job (`warp()` in `warp.ts`: ▶ Play, a mod added or taken out, news, five clicks on
    the mark), eyes, fog, a pipe for Steam downloads; all of it rests behind another window and with reduced motion; `skaven()` in `look.tsx` gives a few lines in their words), each
    with the faction's mark from the player's `data/ui.pack` (`wh3lmm://game/<look>-icon`, `GAME_ICONS` in `main/index.ts`; `<html
    data-skin-icon="game">` once loaded, no mark without the game) in the title bar, before the start page's heading and as a faint
    watermark. Per PC in localStorage `look`, set on
    `<html data-theme>` before the first render (`main.tsx`); the Slaanesh look is a second set of tokens plus ornaments in
    `styles.css` (`:root[data-theme="slaanesh"]`), a few headings in Play in the theme's voice (`useLook`; instructions stay
    plain), and pictures from Slaanesh mods picked by the maintainer (`BANNERS`/`CORNERS`: mod id + a piece of the image
    address, resolved through the catalog, credited on Play and in Settings, blurred with "Blur images"). Its mark is the
    game's own Slaanesh icon, read at runtime from the player's `data/ui.pack` (`readPackFile` in `main/pack.ts`, zstd;
    served as `wh3lmm://game/slaanesh-icon` with CORS for the CSS mask; `<html data-sla-icon="game">` once it loaded);
    without the game a drawn rosette. `LookOffer` ("Pick a look") shows the looks anyone can pick once at a player's first start, a click tries one on the whole window (localStorage `lookOffered`).
    Exclusive looks (Settings → Look, mocks/cel1–cel9, ex1–ex2): **Astrolabe** for people who supported the app on Ko-fi and
    **Exalted** for mod authors; everyone sees both, locked with a short hint on hover, a maintainer may use both. Astrolabe
    (`skins.css`): black and gold, instrument dials before the headings, viewfinder corners on tiles, a knurled Play; it moves
    only under the pointer, every effect fades in and out, and hearts rise from Support. Its code (`wh3lmm-supporter-…`) comes
    from Settings → Maintainer → Supporter codes (`makeSupporterCode`: an issue labelled `supporter-code` holds only its
    hash; closing it revokes the code) and is entered in Settings → Supporter (built like Mod author)
    (`main/supporter.ts`, userData/supporter.json; relay `/supporter/redeem`, `/supporter/check`, `relay/supporter.js`,
    tested): one install at a time – a code active elsewhere asks "Use it here" first, and the other PC goes back to Steel &
    Ember at its next check (every six hours; offline the look stays).
  - "Also by the same maker" (`renderer/src/OtherApps.tsx`, list `OTHER_APPS` in `src/shared/api.ts`, icon in
    `renderer/src/assets/`): a small card on Play below the Continue cards for the maintainer's other apps (the Stellaris Lewd
    Playset Builder, its LoversLab page); × hides it for good (localStorage `otherAppsHidden`), a new app in the list shows again.
  - Maintainers: Settings → Maintainer takes a fine-grained GitHub token (Issues: read and write on the catalog repository),
    checks it and keeps it encrypted with `safeStorage` (`src/main/maintainer.ts`, userData/maintainer.bin; sent to
    api.github.com, and to the project's own relay when a maintainer takes a shared translation out or decides a suggestion – it asks GitHub whose it is). With it the Review tab (`ReviewView.tsx`) lists open app-made issues not yet accepted (labels setup,
    new-mod, rule, correction, and bug reports); a shared setup is shown against the catalog (template, packs nobody knows with a
    guess by name, the list as played – the relay puts the whole list into the issue's ```json block). Accept adds the
    label `accepted` (apply-contribution.yml does the rest), Reject comments the reason and closes the issue.
    Tests: `WH3LMM_GITHUB_API=<url>` points it at a fake API.
  - Mod authors as admins of their own mods (`renderer/src/Author.tsx`, `src/main/author.ts`, `src/shared/authors.ts` tested,
    `relay/authors.js`, `curator/authors_layer.py`; mocks/a1–a5). An author gets a key – a maintainer invites them (Settings →
    Maintainer → Invite a mod author: the app opens an `author-key` issue holding the key's hash and shows the key once) or they
    claim their names themselves (Settings → Mod author: a code to put in their Steam profile’s summary or a public Workshop item, the relay
    looks for it there first; LoversLab and Nexus Mods show automatic visitors a challenge page, so authors only there get an invite).
    Spellings of a name count as one, in every script (`normName`: 混沌破龍斩 and 워령 stay apart; an id without Latin letters is
    `author-<hash>`). The same name with a number ("Kerberos 2", his LoversLab name with ATB, AZR and CL) is taken along when a name is
    picked (invite and claim); names whose mods link the same profile page are only asked ("Same person?": a co-author or a
    re-uploader links it too) – `relatedNames`, tested. Settings → Maintainer lists every key with the names it lacks; "+ name"
    adds one to the same key (`addAuthorNames` edits the key's issue; the relay reads the names from it, the apply run takes them over). With the key the "Your mods" tab shows
    quick questions about their mods (`Mod.questions`, yes / no / "I don't know": a requirement only Discord, one player or the wiki names – not the
    Workshop's own required items, the packs or a note quoting the author, and never whether a submod, patch or translation needs the
    campaign or framework it builds on –, which version of a mod with versions it needs, and – only with a reason: a disputed flag, such
    an unsure source or 3+ shared setups using both – whether it works with a mod the catalog calls incompatible; at most 5 per mod, never twice), open flags, hints and fixes about their mods
    (decided through the relay like a maintainer would; a decision shows "by the mod's author"), their mods with Edit (about,
    packs, needs/conflicts, load order, warnings, game settings, support links; `opsFromForm`; a mod is named by its name or a link to its
    page, `targetOf` – a Workshop mod the catalog does not know goes by its number (`{steamId}`), and the build takes it in like a suggestion) and New version… (link, version,
    what changed, "works with the current game version" → `Mod.authorUpdate`, `Mod.confirmed`, a "New version" card for players
    with the mod in a profile, `updateNews`), their page (a few words, links) and the playsets managed by them. Every change is a
    GitHub issue labelled `author` that apply-contribution.yml applies at once (`curator/authors.json`); the build applies the
    edits as its very last step, so the author's word wins, except fields a maintainer lists in manual.json `authorLocks`
    (`{mod, field}`); closing an edit's issue as not planned undoes it, closing an `author-key` issue revokes the key.
    `Mod.makers`, `Preset.managedBy` ("Managed by …" in Play and Profiles) and `Catalog.authors` (the pages) come from the build.
    A creator's name anywhere (mod page, Made by, Play with) opens their page in the app (`CreatorLink`): an Exalted author's
    page, or for anyone else one put together from the catalog (`CreatorPage`: their mods); both carry buttons to their
    Workshop/LoversLab profiles and support pages, taken from all their mods (`pagesOf`).
    "✦ Exalted" next to a name opens the author's page (`AuthorPage`: their banner, words, links, mods, playsets). Only with an
    author key the app offers the **Exalted** look (a maintainer may try it – by default as themselves: their GitHub name and picture from `/user` (the app's maker – the catalog repository's owner – with their own logo, assets/maker-logo.png), the apps as their works – or as any catalog author: Settings → Look → Preview as,
    `useExaltedPreview`/`previewAuthor`, localStorage `exaltedPreview`; an author without a key is put together from the catalog, no picture) (mocks/b5–b7, `look.tsx` 'exalted', `ExaltedTitle`/`ExaltedBanner`/`ExaltedHero`/
    `ExaltedGallery` in Author.tsx): iron and rivets, parchment scrolls for headings, their war banner in their colour (`--ex-color`,
    `--ex-accent`) with their name set inside the cloth at a fixed width (it never runs past the edges), their picture in a gold
    ring and their works behind everything (blurred with "Blur images"). `Catalog.authors[].picture` is their own choice (Your page)
    or their public Steam or LoversLab profile picture (`fetch_community.py` `author_pictures` → raw/author_pictures.json, daily),
    `color` their choice or one of eight picked by their id, `images` their choice or the first picture of each of their mods.
    Playsets (mocks a4/a5; relay `/author/playset`, `apply_playset_op` in authors_layer.py): in one they manage (`Preset.managedBy`)
    an author changes everything – the load order (move, take out, add, which file), recommends, leave out (with a reason), Good to
    know, and under *Texts & look* its name, the line on its size card, highlights, picture, text and whether it is played as it is first
    (`setLook`, `PlaysetEditor`); of a mod also its pictures and, while the start page leads with it, its title and text there (`images`,
    `headline`); in anyone else's only the entries of their own mods – their files, take them out, a note
    (`OwnEntries`) – and "Use its current files everywhere" (`currentPacks`) swaps files a mod no longer has in every playset.
    The build keeps what changed (`Preset.authorChanges`: date, who, a few words, the entries before; the last 5). A profile older
    than a change plays the list as it was until its player decides (`presetForProfile`, tested): the editor shows "Updated by its
    makers" with "Take the changes over" (`Profile.templateSeen`) or "Keep my list" (`Profile.templateKept`, the entries as they
    were); a note alone changes no list and asks nothing.
    End-to-end test without anything leaving the PC: wh3-dev-tools/scripts/author_local.mjs (relay, fake GitHub, catalog).
  - `src/shared/match.ts` installed packs ↔ catalog, preset status, stale data packs (tested); an installed Workshop item
    counts for every catalog entry that names it (`steamOwners`: a mod and a placeholder for the same tool). A pack name several mods
    list (fixed re-upload, translation, a bundle carrying another mod's pack) means the mod it is a current main pack of;
    a data pack the app installed for a current mod that lists it as a download is no stale copy of a Workshop item with
    the same name (Community Beastmen light from the author vs. the older Workshop copy). A pack named like a copy ("x - Kopie.pack", "x - Copy (2).pack", "x (1).pack": `copyOrigin`) counts
    as the original's mod when no catalog pack has its exact name; where the original is on the PC too, the scan reads both
    (`markCopies` in `main/packHash.ts`): the same SHA-256 marks it `copyOf`, another file `notCopy` (then it stays an own mod).
    The build reads a shared setup's own packs the same way (`copy_origin`) and loads them under the original's name.
  - Load order switches (`ProfileEditor.tsx`, step 3): every mod of a profile has an on/off switch and stays in its place when
    off (dimmed, not loaded, not installed). A template mod switched off goes to `Profile.removed`, an added or own mod to
    `Profile.off` (`activeProfile`/`everythingOn` in `profile.ts`); a requirement goes off and on with the mods that need it.
    Switching off what loaded mods need asks first and names them (`dependentsOf`, tested): "Switch both off" / "Keep it on" /
    "Switch off anyway" (mocks/fo1–fo3: for when the catalog is wrong; `Profile.forcedOff`, `switched`, `neededButOff`: such a mod is
    not pulled back in as a requirement, nor what only it needs; its row says who needs it with "Switch on again" and "Flag as
    wrong…" for the `requires` rule, the mod needing it says it may not work, a line above the list counts them). Add mods asks the
    same when removing ("Remove both" / "Remove anyway" / "Keep it"); a shared setup has the list as played.
    *remove* on every row (a template mod's shows under the pointer) and in the side column takes a mod out altogether (mocks/rt1–rt3;
    `Profile.takenOut` on top of `removed`/`forcedOff`, `takeModsOut`/`putModsBack`, tested): the load order no longer lists it, *Switch all on* and a
    change by the template's makers leave it out, "N taken out · Put back…" above the list brings it back. When loaded mods need it the app asks (Keep it / Remove
    all N / Remove anyway); one that only switched-off mods need stays out without a question, and says so once they are on. A playset that started empty remembers none.
    Packs of one mod can stand apart in a list as it was played (ATB's assets on top, ATB itself below the pack that wins over it): the mod is one row, where its
    first pack stands, and the game gets each pack at its own place (`src/shared/apart.ts`, tested: `Profile.imported.files`, else the template's entries; `planLaunch`,
    sharing, overlaps and Check use it; the row names such a pack; packs of a mod that stand together load in the list's order, not as they lie on disk).
    wh3-dev-tools/scripts/probes/zz_order_all.test.ts checks every list and every Play size. A mod the player moved stays together. Lists imported before 1.3.5 have no `files`.
    Every row has a grip (⠿) to drag it elsewhere, template mods included (mocks/lo1_drag.png, lo2_moved.png); a click on
    its number makes it a field for another position (`PlaceField`, `indexForPlace`, tested; only loaded mods count; mocks/np1, np2): `Profile.moved` keeps
    the key it now sits above (`applyMoves` in `src/shared/moves.ts`, tested; a switched-off target counts by its place in the full
    list), on top of the recommended order; the launch list, the Check tab and a shared setup use it. The row reads "Moved by you",
    the side column says where the app would put it with "↺ Put back"; above the list "N mods moved by you", "↺ Back to the
    recommended order" and "Share this order…" (a load-order rule against the neighbour it passed, prefilled, not applied locally).
  - `src/shared/profile.ts` profile builder: options per template, dependencies, conflicts,
    alternatives (exclusiveGroup), load order (tested; added mods are placed one by one and then moved until every
    load-order rule between two entries holds, whoever declares it, and an added submod/patch/translation beats what it
    builds on unless a rule says otherwise; template entries keep their order). What a mod recommends for one of its versions only (`Relation.whenPack`,
    Community Beastmen's Beastmen-campaign add-ons) and an add-on that needs one version (`Relation.pack`) are offered while the
    list loads that version, the chosen one of an added mod (`Profile.variants`). A requirement counts as met by a mod in the profile that
    `supersedes` it (Soil's merged pack for Soil's Corrupted Units); conflicts of an option count against what the
    profile's extras pull in too. A `requires` relation can name the `pack` it needs of a mod with versions (the
    Community Beastmen Slaanesh version needs the full, not the light pack); that entry then loads exactly that pack.
  - `src/shared/community.ts` user rules (applied locally) and GitHub issue contributions (tested)
  - `src/shared/suggest.ts` "Fill this profile" (tested; ranking: tied to a template mod or the setup's `recommends` first,
    then for the template's character or faction, then use in lists for other characters; the theme comes from the
    template's own mods, not from add-ons the player switched on): lewd and general mods that fit the template (same
    character/faction, recommended by or extending profile mods) and that community lists for the same
    character use; Workshop subscribers / LoversLab downloads (refreshed weekly) break ties. Never conflicts,
    removed template mods or other characters' campaigns, also not through a dependency (conflicts count against what the
    profile's extras pull in too); no mod the game does not start with (`Mod.stopsGame`), no patch that would pull in what
    it patches (an SFO patch bringing SFO), no `modder-resource` (source files). `Mod.suggestOnly` (gameplay changes a player adds by choice, like Gifts of Athel Loren) keeps a
    mod among the editor's suggestions and out of every Play size. Suggestions that exclude each other (incompatible,
    versions of one add-on, reskins of the same character, packs that dress the same army) come as one choice; `PickOne.clash`
    says which options cannot go together and why ("Not with [Endo] Wood Elves: both dress the same units"), and where some do go
    together (`PickOne.multi`: Endo's Wood Elves with Female Auxiliaries and his Spellsingers) Play's cards and the editor's Decide
    tick boxes take several, picking one drops the picked ones it clashes with, and every preselectable option that goes with the
    others is selected at first (`preselects`); a mod an army pack holds whole joins that army's choice; a reskin of a character the
    profile already reskins says what it replaces ("Replaces …", `Suggestion.replaces`). In the editor (`{ decided: true }`) a look that would only replace looks the
    player added is not offered again; looks of the template (or an imported list's own) stay a choice. An option is selected at first
    only when players of this kind of list really use it (same-character lists, tied to a profile mod, or for the
    template's character) and it replaces nothing; otherwise "None". A fresh profile opens on these choices.
    UI: `renderer/src/Suggestions.tsx`.
  - `src/renderer/src/Creators.tsx` credits: every creator whose mod is in a profile (makers of the template's
    campaign/progression/framework mods first), with support links (Patreon, Ko-fi, …) and author pages that
    `build_catalog.py` takes from the mods' own pages; Workshop uploader names come from
    `curator/raw/steam_creators.json` (refreshed by `update.py`).
  - `src/main/pack.ts` reader for .pack indexes (PFH5/PFH6: header, dependency list, file index, RPFM's
    dependency note; never reads file data otherwise), cached per file (tested)
  - `src/shared/conflicts.ts` overlaps between packs: same file path = real override (higher pack wins);
    same database table = hint only, tables most packs use are ignored (tested)
  - Install + launch: `src/shared/install.ts` picks the source per missing entry (Steam > LoversLab >
    Discord > manual, tested; an added mod that names no pack comes from where the pack it loads is – Community Beastmen's Light
    version, the first of its pick-one group, from its download, not the Steam full version; a pack posted elsewhere than its mod's page has `PackRef.url`, e.g. Soil's Kislev units on
    Discord, and is fetched from there); every missing Workshop item of a mod is subscribed in one go, and every missing download pack of a mod is asked for in one
    LoversLab/Nexus window (`packsToFetch`: a page with one file per pack, e.g. a base pack and six stage packs). The row names what a mod still lacks (`neededParts`: "Hair (one of 4)"), and a Nexus window says after each file what is still needed; another version of a part counts as done (`hintsLeft`), and a pack a list names from a pick-one group counts as installed when another
    version of that group is (Ensign Loi from the Workshop for a list that names the LoversLab copy; the launch loads the installed one) – except a pack a mod in the profile needs exactly (`Relation.pack` →
    `ResolvedEntry.exact`: dd_bst needs Community Beastmen's full version, its Light pack would stop the game), which must be
    installed itself. Discord drops a
    leading "@"/"!" from attached file names, so the installer gives such a pack its catalog name back
    (`catalogPackName`), and a pack the catalog marks optional for the mod never overwrites a file already in data (the old
    Soil asset pack vs. its fixed re-upload of the same name). A reskin the player adds goes on top of the load order
    (unless a rule places it), so it beats the template's mods that change the same models; `src/main/steamWorker.ts` is a separate utilityProcess that uses
    steamworks.js as app 1142710 to subscribe/download and then exits (`steam.ts` drives it);
    `src/main/installer.ts` installs .pack/.7z/.zip/.rar into data (7zip-bin, node-unrar-js), records
    them in userData/installed.json, moves stale packs to userData/backup, and opens LoversLab in its own
    window (persistent partition) to catch the download; the window's boxes say which file to take
    (`downloadHints`/`packHints`; Nexus files are matched through their content previews) and the
    sign-in box shows only while signed out; a window closes after the files the profile needs. Unless
    the setting `autoLoversLab` is false, one window
    downloads all missing LL mods of a profile in a row (`downloadQueueFromLoversLab`; file choice via
    `PackRef.archive` + `pickDownloads` in `src/shared/install.ts`, of several uploads of the same file the newest, else the player picks; any wait is
    LoversLab's own in that window, the app adds none and never gets around it); every download window shows the running download on top of
    its page, in its title and taskbar button (`trackDownload`, texts from `src/shared/progress.ts`, tested: percent, size, speed, time left,
    after a minute without data what to do), a page that does not load gets *Reload* / *Open in your browser* (`watchWindow`), the queue
    shows a status page instead of an empty window and waits for a running download as long as data arrives (gives up after 10 minutes
    without any), and every window logs to userData/queue.log; `src/shared/launch.ts` + `src/main/launch.ts`
    write `wh3lmm_mods.txt` (add_working_directory per Workshop folder, `mod "x.pack";` in priority
    order, first line wins – confirmed in game) and start `Warhammer3.exe wh3lmm_mods.txt;` with
    `SteamAppId` set (without it the game restarts through Steam and the CA launcher drops the list).
    Linux (beta, `src/main/proton.ts` + `src/shared/proton.ts`, tested): the game is the Windows game under Proton; the app
    finds Steam in the home folder (native, Flatpak, ~/.steam links), the Proton Steam uses for the game (config.vdf
    `CompatToolMapping`, the game's entry, else "0"; Valve's in steamapps/common, others in compatibilitytools.d; or
    `Settings.protonPath`), the runtime its toolmanifest asks for (sniper's `_v2-entry-point`) and the prefix
    (steamapps/compatdata/1142710), and runs what Steam runs (`… --verb=waitforexitandrun -- proton waitforexitandrun
    Warhammer3.exe wh3lmm_mods.txt;` with the STEAM_COMPAT_* variables). Workshop folders go into the list as drive Z:
    (`wineDrivePath`); crash reports and the CA launcher's list are read inside the prefix (`gameAppData`). Every start is
    logged to userData/launch.log. The game's version comes from the exe's own version block (`src/shared/pe.ts`), no
    PowerShell. The npm package's 7-Zip for Linux has no "executable" mark and the AppImage is read-only, so
    `src/main/sevenzip.ts` runs a marked copy in userData/bin (and `build/after-pack.cjs` marks the packed one).
    Untested with the real game on Linux so far.
    A mod that is in the list only because others need it loads without its whole editions (optional packs of a pick-one group:
    Total Warmaidens III's all-in-one conversion, `editionsLeftOut`); the load order lets the player switch one on.
  - Which files of a mod (`src/shared/modfiles.ts` tested, `renderer/src/ModFiles.tsx`; mocks/ve1–ve3): some 33 mods have optional files (an edition,
    armour, a patch) the install step never offered, and of an added mod everything installed loaded without a word. A mod that comes in versions, or
    is nothing but files to pick from, asks when the player adds or downloads it (`asksForFiles`; from Play and for several at once nobody asks); the
    load order's side column changes it later and fetches what is missing. `Profile.files` holds the optional files picked per mod (with
    `Profile.variants` for the pick-one groups): exactly these load (`packsWithPick`; `ResolvedEntry.picked`: no other version stands in), extras above the
    main packs whose files they change. A mod nobody picked for loads as before, except a file known to crash next to another (`leftOutUnpicked`); one that
    breaks a mod of the playset (`Relation.whenPack`) is named above the load order with *Leave it out*. Names, warnings and rules per file are in
    `curator/work/pack-texts.json` (`PackRef.label`, `about`, `warn`, `recommended`, `onlyWith`, `notWith`, `notFor`, `below`, `hidden` = never offered: broken,
    outdated or part of another file; `Mod.fileGroups`), checked against the packs. A new optional file needs an entry there. A file can be a mod of its own
    in the catalog too (Hooveric's LOD fix = the Workshop's Improved LOD): `filesHere` finds it all the same. Test: wh3-dev-tools/app_test/editions.
    Packs the app installed are matched to their mod via userData/installed.json.
  - Mods nobody can get any more (`src/shared/gone.ts`, tested; `unobtainable`/`goneNeeds`, the build's `gone_needs` mirrors it):
    every Workshop item removed, the LoversLab page removed, nothing else offering it. What strictly needs such a mod (also
    through what it needs, unless a successor supersedes it) cannot work: never suggested, "Add to profile" and Play with a mod
    say why, and in a profile the gone mod shows "gone" (not counted as missing, nothing to install) and the mod needing it
    offers "Switch it off". Nobody marks this by hand: `update.py` checks the public page of every Workshop item the API no
    longer shows (adult items are hidden from it too; a gone one answers with an error), the build marks one seen gone in two
    weekly runs in a row `removed`, a LoversLab page the crawl no longer finds gets `loverslab.removed`, and every build
    writes the known issue ("Needs …, which nobody can get any more") afresh.
  - Files the player already has (Settings → Files you already have, `Settings.sourceFolders`, default this PC's Downloads):
    `src/main/localfiles.ts` lists the packs below those folders, loose or inside .7z/.zip/.rar archives (7-Zip / unrar
    listings, nothing extracted; cached in userData/local-files.json; one look at a time, each logged to userData/local-files.log; a folder
    that cannot be read is named in Settings and in the install step, which offers "Look again"); `src/shared/localfiles.ts` (tested) matches a
    profile's missing download packs by name (also without the "@"/"!" Discord drops, a file from the mod's own download
    folder first) and reads the date a name carries (Nexus time stamp, Discord message id). The install step shows what it
    found and installs it under the catalog's name (`local:install`, only files the last look found); copy by default,
    `sourceMove` moves loose packs and archives the profile uses whole. A one-file mod whose copy is older than the
    catalog's date is downloaded instead unless the player says otherwise (`preferNewer`).
  - Mods the catalog learned (`src/shared/learned.ts`, tested): a playset names a mod the catalog does not know by its Workshop item or
    file; main reads every playset with the names of today's catalog (`asKnown`), so the mod stays in it, on or off, where the player
    put it. Apps up to 1.1.4 left such a mod out of the game without a word, so a batch of new entries waits a few days
    after 1.1.5: a file in `curator/work` with `"_from": "<day>"` counts from that day on (`WH3LMM_BUILD_DATE` for tests).
    When the catalog learns mods a shared list had from the start, they come into the list that day (`came` in `apply_author_edits`; `raw/learned.json` keeps the day per list and mod): whoever
    plays it is asked as for a change by its makers, and a load order its maker set before they saw them does not take them out again.
    An entry that stood for a series of mods of their own (superseded, all its packs optional: DOVAKIN's reskins, split 2026-12-20) is
    replaced in a playset by the mods of the packs its list loads or that are on the PC (`splitKeys`), so nothing offers to remove it.
  - A mod that counts for nothing in the suggestions (`candidates` in `profile.ts`, tested): one of which the list loads only what it uses, not itself (its first needed pack is missing: Miao Ying's lists take
    ATB's pack of Kerberos' assets, Katarin's the framework pack of Lazy's Miao Ying progression), and one that is only here because others
    need some of its files: nobody added it, every mod needing it says so (`Relation.files`, set with `{"ref", "files", "wholeFor"}` in `discord-mods.json`;
    Azazel's Realm needs of ATB only the assets), and the playset plays nobody its story is for (its `playAs`, `Relation.wholeFor`). What would bring the story itself
    along (`Candidate.needsWhole`: it names the missing pack, or needs a mod that is here only for its files) is not suggested either; a requirement
    that names no pack counts as met by a mod the list loads only part of. The tag `not suggested` (`notSuggested`) keeps a mod out of every recommendation of
    the app (suggestions, Made for these mods, For you); searches, New and its page have it. **What a playset loads is not touched by any of this.** Splitting the
    assets into a mod of their own was built and dropped (2027-01-02): every app version reads the same catalog, so older apps would have taken ATB's
    campaign out of playsets with running saves. A change of the catalog that changes what existing playsets load needs a real defect as its reason.
    Loading only those files is the player's choice per playset (`Profile.filesOnly`, `SideWhole` in `ModFiles.tsx`: *What loads* in the load order's side column; whole unless they pick it): offered where the mod is
    there only as a requirement, nobody its story is for is played (`wholePlayed`) and nothing loaded needs or builds on all of it (`neededFiles`; `Relation.wholeWith` names mods that do without saying so, read from the packs
    with wh3-dev-tools/moddb/atb_only.mjs). A playset of the player's own has to say whom it plays first (*Plays as*) where its campaigns could be
    that character's; one that plays them later says so above the load order with *Load the whole mod*. Added later, a mod that needs it all brings it back and the row says who needs it. Continue campaign compares mods, so `partsOf` tells it of these: a save made with the
    whole mod counts as made with one that is gone, and the app asks before loading it. Apps before 1.6.8 ignore the choice and load the whole mod.
  - Another character's story (`shared/story.ts`, tested; mocks/as1–as2): Miao Ying's lists load only Kerberos' assets, and MrDustV's patch lets Miao Ying go through ATB's campaign. Both are one choice: the first step in Play
    ("Do you want Alarielle's story too?", none by default) and *Alarielle's story* at ATB in the load order. With it the patch is added, and since it names the campaign's pack as what
    it needs (`Relation.pack`) all of ATB loads, in older apps too (up to 1.6.8 not in an imported list that names only files of it); off, out or back it takes the campaign with it. Without that pack its tables name ancillaries nobody has and the game would stop (read from the packs,
    2027-01-02), so an imported list that has the patch and only the assets gets the campaign as well (one without ATB is as it was played; Check names it). The patch's entry says what to call the campaign and what to know (`Mod.story`, with `onlyFor`), so only such a patch is offered this way (`storyFor`), and it is no suggestion of its own
    there. Imported lists get the choice from the packs they name. The build puts such a patch above what it has to win over in every list of its character (`story_order`).
    A list that has only files of a mod (`onlyPart`) is not said to have it: Play with a mod, Compare, Add to playset and the stage looks count it as not there.
    A template that was a mistake (manual.json `retiredTemplates`: a spell mod and MIXER, taken for campaigns) keeps its id and mods for the playsets on it, but plays nobody (`Preset.retired`, `playAs` empty, depth none), since older apps would
    offer it; `retiredAs` says whom those playsets play (`templateOf`), and nothing lists it. `suggestionFixes` corrects what a player's suggestion says of a mod (kind, tags, whom it plays) after the community layer. A shared list that says for
    nobody who plays it gets whom most of its campaigns are for, or is left out: it would stand on the start page under its own name. A theme built on one story (Khalida's Corruption) takes no other campaign into its sizes.
  - Play-as overwrites and compat packs (`Mod.onlyFor`, `src/shared/onlyfor.ts`, tested): MrDustV's Miao Ying and Pulvis packs replace scripts of
    ATB, Azazel's Realm, Lazy's Morathi, TDW and the Compendium and belong only in a campaign as their character (read from the packs, 2026-12-30;
    wh3-dev-tools/overrides). For a playset that plays someone else (`playsetCharacters`: the template's, the import's, in a list of the player's
    own its campaigns') they are never suggested, `fitInProfile` refuses them (a list of the player's own takes one with a note), the load-order row
    says so with *Switch it off*, and ▶ Play asks first (*Switch off and play* / *Play anyway*); two for different characters are always a
    question. The build (`only_for`) makes every list for someone else that has what such a pack builds on avoid it, so older apps leave it out too,
    and a shared list that has one says so under Good to know. Kerberos' Play as Azazel overwrite (an optional pack of Azazel's Realm) keeps its
    pack-level `notFor` and conflicts with the Pulvis pack (both replace the Compendium's scripts). An import never takes the played character from
    such a pack (`profileFromImport`). The row's hint can be flagged (`onlyfor|<key>`, `onlyForPoint` in check.ts); a retired flag takes `onlyFor` and what
    the build made of it away. A mod author sets it for their own packs under Edit → Warnings (field `onlyFor`); the build runs `only_for` again after the authors' edits.
  - Outdated mods in a playset (`src/shared/replaced.ts`, tested): a mod the catalog calls superseded or abandoned (or nobody can get) that
    another one `supersedes` – without a condition, the newest of a chain, one clear successor – is swapped for it by main when it reads the
    playsets, if the old one is not on this PC (no file of its name either; only once the game's folders were read) and the new one fits the
    playset (`fitInProfile`: in it or fits); the swap is written to profiles.json at once and kept in `Profile.replaced`, so a mod the player
    puts back stays. Only added mods are swapped, never a template's or a friend's playset, and never into a successor the player took out or
    keeps off; one that was off stays off with its successor, and an own mod pinned above the old one keeps its place. A card names each
    once (localStorage `replacedSeen`). An outdated mod that is installed stays – it may run, and a swap mid-campaign can cost the save –:
    its load-order row offers "Replace with …" (`replaceMod`), or says why the successor does not go with the playset.
  - Own mods (installed packs the catalog does not know): `src/shared/own.ts` keys them
    (`steamId:<id>` / `pack:<file>`), collects pack facts (dependencies, shared files, tables) and places
    them in a profile's load order with a reason; user moves are stored as `Profile.pins` (tested).
    `renderer/src/OwnMods.tsx`: "Your mods" cards, drop-to-install, Workshop link; a name typed into that field instead
    shows the mod in the profile, among the installed own mods and in the catalog (`src/shared/findmod.ts`, tested: case and
    punctuation do not count, every word must be in the name or a pack file, a plural "s" may be missing), else a link to the
    Workshop search. A hit's name and picture open its details (a Workshop item without catalog entry: its page); a mod found by
    one of its packs says so ("Has Sons of Gork.pack – one of its 18 packs", `matchedPack`). Titles of unknown
    Workshop items come from the player's Steam client once (userData/workshop-details.json);
    previews via the `wh3lmm://workshop/<id>` protocol.
  - `src/shared/importlist.ts`: mod lists of the CA launcher (`Launcher/20190104-moddata.dat`, `.twmods`)
    and the WH3 Mod Manager (`wh3mm/config.json`: up to 2.32 `gameToCurrentPreset`/`gameToPresets`, from 2.33 `configVersion` 3 with
    `games.wh3.currentPreset`/`presets`, mods only by pack name and enabled unless `isEnabled: false`; `withWorkshopIds` takes their
    Workshop ids from the installed packs; the order is worked out as it does it – `src/shared/wh3mmorder.ts`: by character code, its user's rules, fixed places among the
    mods that are on, checked against its own code with 60,000 random lists –, "always enabled" mods are in every preset, and `used_mods.txt` in the game's folder is its last start, `parseUsedMods`) become a playset of their own on no template (tested; since 1.2.5 – on the closest template
    every template mod the list lacks stood switched off in it; the closest template only gives `Profile.playAs`, and `asOwnList` turns a
    playset imported before into its own list when main reads it); a campaign or submod the
    list adds that makes the player another character than the template's (MrDustV's pack that plays Miao Ying in ATB) sets
    `Profile.playAs`, which sharing the list uses. `importPlan` keeps the list
    as it was played (`Profile.imported`: its load order and exact packs, own mods pinned to their place): nothing is pulled in on
    its account, and of a mod only the packs it names are needed (`ResolvedEntry.asListed`); only what the player adds later is placed by the rules and completed. Such a profile has two more tabs
    (`renderer/src/ProfileCheck.tsx`): **Check** (`src/shared/check.ts`, tested) says what the catalog would warn about (conflict,
    does not start, outdated, missing requirement, load order, against the setup, older than the last big update), each with its
    reason and source, as hints, since the list runs for the player: change it, `Profile.keptPoints` ("Keep as it is"), or flag it.
    **Ideas** (also in a playset started empty; `ideaGroups` in `suggest.ts`, tested) sorts the suggestions into other looks, add-ons, what lists for the same
    character use and what is for its characters, with the list's own mods as the template.
  - Looks by stage (`Mod.stageLooks`, from reading a mod's packs and scripts, in `work/followup-archives.json`; `suggest.ts`, tested): a mod
    can change a character's model by itself as a campaign goes on (Temptation's Bloom has 8 stages for Alarielle). A reskin that
    only changes her base model then holds until her first stage. Where such a mod is in the list, the look choice has
    `PickOne.stage`, nothing is selected, keeping the stages is the recommended answer (Play: `KeepStagesCard`; editor: Decide, not
    counted as "to decide"), each look says "Until her first stage" (`Suggestion.until`, `partly` when it also changes textures the
    stages use) and does not claim to replace the stage mod. `exempt` names mods that also replace the stage models or are no
    look of hers; `fromStart` means her model is replaced from turn 1, so no look is offered. Whether a mod belongs here cannot be told
    from file overlaps alone, so it is read and written down per mod. The claim can be flagged (`looks|mod:x|Character`).
  - Flagging a rule ("Flag as wrong…", `renderer/src/FlagDialog.tsx`, on every Check point and on the conflicts and "older than"
    warnings of every profile): every rule has a stable id (`conflict|mod:a|mod:b`, `requires|a|b`, `load|high|low`,
    `outdated|old|new`, `outdated|key`, `stops|key`, `avoid|preset|key`, `old|key|<date of the game update>`, `looks|key|character`). The relay's `/flag` keeps
    one flag per install and rule and writes all of a rule's flags into one GitHub issue (label `flag`). The Review tab shows them;
    the app writes the decision into the issue's JSON block and labels it `accepted`, `apply_contribution.py` records it in
    `community.json`, and `apply_rule_flags` in `build_catalog.py` applies it as the last step of the build: retire (the relation,
    load-order rule, `stopsGame`, `avoid` or the `stageLooks` entry goes), change (a new reason), keep (players see the answer). A later decision on a rule
    replaces the earlier one; a flag after a decision opens a new issue. One flag changes nothing: `fetch_community.py` brings the
    counts to `raw/flags.json`, and `Catalog.ruleFlags` shows a rule as disputed from 3 players on. Without a decision a
    rule falls by itself (`by: "players"`) once 5 players flagged it and the voted lists that go against it (both mods of a
    conflict in one list, a mod without what it "needs", a mod that "does not start") have 5+ "Did it work?" votes, 80 %+ of
    them "it worked" (`AUTO_FLAGS`/`AUTO_VOTES`/`AUTO_SHARE` in `build_catalog.py`); other rule types wait for a maintainer.
    `src/shared/health.ts`: mods that change game data and are older than the last major game update
    (`catalog.gameUpdates`, read by update.py from the game's Steam announcements; hotfixes excluded; a launch test since then that
    reached the main menu with the mod, `Mod.confirmed`, counts like an update),
    and script errors from `lua_mod_log.txt` mapped to their packs (tested); errors a mod's `harmlessScriptErrors` names
    (script – or, ending in `*`, a whole folder: DCH's own loader makes the game write 66 such lines – + message text, e.g. ATB's `!kerb_alar.lua`) are listed as known and harmless and not counted.
  - Problem reports: `src/shared/report.ts` (tested) builds a Markdown report for modders from a launch
    snapshot (`userData/last-launch.json`, written by ▶ Play: load order, origin base/extra/own, template,
    game version from Warhammer3.exe + Steam build) and the script log: differences from the template, mods
    older than the last major update, file overlaps; user names and local folders are replaced
    (`anonymize`). Main sends `game:exited` when a started game closes; the app then reads the log again.
    UI: `ReportDialog.tsx` (copy for Discord / full / save), `Notices.tsx` (message cards with action and
    timer), tab counters (`setTabCount`), image placeholders while loading (`data-done`, set in `main.tsx`).
  - Made by (`renderer/src/Creators.tsx`): one line per creator of a template/profile with their mods, what
    those do, and one ♥ Support menu; `build_catalog.py` marks support links that belong to someone credited on
    another author's page (`support[].owner`). A creator's links count from all their catalog mods (`creatorOfMod`), so a
    link that is only on their main mod's page also shows next to their other mods. Who helped with a mod – its pictures, its writing – is `Mod.credits` (manual.json `credits`, or the mod's author under
    Edit → Who helped): a line of their own under Made by ("Art for …"), at the mod, and a page with what they helped with, each with their own support link.
    manual.json `supportOwners` says whose page a link is where the mod pages say so, `supportGone` drops pages that no longer exist, `supportAdd` adds one an author names somewhere else;
    wh3-dev-tools/scripts/support_links.py prints every link with the words around it, support_live.mjs asks each page. An author's own support links are on
    their page (Your page → Your support links: title, address, order) and stand for what the build finds on all their mods; links of people they name stay.
  - Sending without an account: `relay/` (Cloudflare Worker, setup in `relay/README.md`, tests
    `node relay/worker.test.mjs`) stores problem reports privately and files contributions as GitHub issues;
    the app posts from the main process (`relay:report`, `relay:contribution`, `DEFAULTS.relayUrl`, random
    install id in userData/install-id.json).
  - Nexus Mods: entries read by hand from nexusmods.com (`curator/raw/nexus/list-*.txt`, curated with neutral texts
    in `curator/work/nexus-curation.json`, mirrors of catalog mods only get `sources.nexus`). Its `details` hold what a
    mod page itself says (version, packs from the file previews with pick-one groups, requirements, conflicts, load
    order, known issues, support) and replace the list-page guesses. No automatic Nexus
    crawl: its numbers stay as read. The app downloads Nexus files in its own window (`persist:nexus`, like
    LoversLab), with the player's browser as fallback.
  - Dev/test: `WH3LMM_USER_DATA=<folder>` uses throwaway app data; `WH3LMM_STEAM_LIBRARY=<folder>` scans only that Steam library (a fresh player: `<folder>/steamapps/common/Total War WARHAMMER III` with an empty data folder); `--tab=profiles-order` (or any tab)
    opens a view directly.
  - `src/main/catalog-data.test.ts` checks the real `catalog/catalog.json`: no relation to a missing mod or a collection,
    templates name current mods and their own packs once, contain every strict requirement of their mods and no
    conflict, and no preselected choice replaces or conflicts with a template mod. Run `npm test` after every build.
  - `src/renderer/` UI; commands in `app/`: `npm run typecheck`, `npm test`, `npm run build`, `npm run start`, `npm run dist`
    (electron-builder: Windows installer + portable exe in app/release/, see RELEASE.md); `npm run dist:linux` builds the
    AppImage, on Linux only (`.github/workflows/release-linux.yml`: every published release builds its tag and attaches the AppImage and
    `latest-linux.yml`; by hand with a tag it re-attaches a Linux fix, without one it keeps the AppImage as an artifact). `src/main/appUpdate.ts`: the installed Windows app and
    the AppImage update themselves (electron-updater, `publish` github in package.json; the release carries `latest.yml` /
    `latest-linux.yml` and the blockmap): a new version downloads in the background, installs when the app closes, and a
    card offers "Restart now" (`update:ready`/`update:install`); Settings → Updates turns it off (`Settings.autoUpdate`).
    The portable exe, a build from source and a player who turned it off get the old card instead (GitHub's latest release
    asked at most daily). Changelog (`renderer/src/Changelog.tsx`, `src/shared/changelog.ts`, tested; mocks/cl1–cl2):
    the notes in RELEASE.md, read when the app is built (`__CHANGELOG__` in `electron.vite.config.ts`, dates from the
    git tags) – headline, `- ` items and items under `Bugfixes:` (summed up as "+ N bugfixes"); after an update a card
    names every version since the one the player had (localStorage `changelogSeen`; before 0.5.2 nothing was kept, so
    `statsTold` stands for 0.5.1), Settings' side column lists all of them. `WH3LMM_UPDATE_URL` points the updater at a local folder with the same files (tests).
    Settings show the version with the build date and commit (`__BUILD_INFO__`, set in `electron.vite.config.ts`).
  - Release defaults (catalog URL, contribution repo) live in `DEFAULTS` in `src/shared/api.ts`.
- `curator/` – Python pipeline that builds the catalog (`pip install -r curator/requirements.txt`).

## Maintenance (automatic, the default)

The project keeps itself current without anyone's manual work or paid service.
- `.github/workflows/update-catalog.yml` (weekly): `curator/update.py` re-crawls the LoversLab club,
  refreshes public Steam data, adds automatic entries for uncurated mods (`curator/work/auto-new.json`,
  confidence low), rebuilds the catalog, writes `CHANGES.md`, commits. Versions/dates always come fresh
  from the raw data on every build.
- `curator/fetch_reports.py` (called by update.py when the secrets RELAY_URL / RELAY_EXPORT_TOKEN exist) writes
  only counts per error to `curator/raw/error_reports.json`; build_catalog.py makes errors reported by 3+ players
  a known issue of the mod until the mod is updated. A database stop reported by 3+ players also sets `Mod.stopsGame`
  (never suggested, Play with a mod offers the fixes players shared) unless a launch test since the last big update
  reached the main menu with the mod (`confirmed`: then the stop came from a combination); a flag decision on `stops|…`
  lifts it.
- `.github/workflows/apply-contribution.yml`: a maintainer labels an app-created issue `accepted` →
  `curator/apply_contribution.py` records it in `curator/community.json` → `build_catalog.py` applies it
  (rules → relations/load order, feedback → counters, corrections → community notes,
  new mods → unverified entries (a suggestion that only links to Steam, LoversLab or Nexus Mods is accepted without a
  maintainer, and so is a player's feedback on a mod (works / issues / broken; `auto_ok`): it is only counted, and from 3 problem reports since the mod's last update (`PROBLEM_REPORTS`) the mod gets a known issue with
  what the players wrote; the Review tab no longer lists feedback. A mod suggested twice stays one entry: the later suggestion fills in what the
  first left out (kind, characters, description, pack), never what is there and never an entry a maintainer curated. A suggested mod gets its Workshop item's id, title, picture and creator, the packs that item holds – else the pack the player's app named
  ("Pack: x.pack") – and, when a placeholder (`external`) already names the item, takes its place everywhere: templates, setups and
  relations point at the one entry, as with `externalToMod`), shared setups → reviewed, fixes → `Mod.fixes`, http(s) links only;
  votes for a fix come with the votes of the setup that used it). Every run applies all open issues labelled `accepted`
  (GitHub keeps only one waiting run per concurrency group and cancels the others), starts from the newest main and,
  when its push loses a race, rebuilds on the newer main instead of merging generated files; it can also be started by hand. A mod
  suggestion it accepts by itself is applied in the same run (the issue list can lag behind the label, and a label the bot sets starts no run).
- Shared setups and votes (`.github/workflows/community-daily.yml`, daily, no crawl): `curator/fetch_community.py`
  reads the setups players shared and the "it worked / it didn't" votes from the relay → `curator/raw/community_setups.json`
  (mod list, template it builds on, name/notes/how far the sharer wrote) + `raw/votes.json` (counts per template id; no
  install ids) → `build_catalog.py` adds the setups as templates with `origin: "community"` (a list made only of catalog
  mods right away; one with own or unknown packs right away too, as `community.reviewed: false` until a maintainer labels
  its `setup` issue `accepted`, and gone once a maintainer closes it as not planned; Workshop items it named that the catalog
  (or loose packs it named) has learned since become entries; its free text loses links and markup; `community.json` `setupEdits` lets a maintainer
  correct a setup's shown name and character, e.g. an imported list matched to the wrong character's template) and `votes`
  to every template. Players' hints on mods come along the same way (`raw/hints.json`, see Game settings and players' hints).
  Commits only when something changed. Every job that commits takes the whole `curator/raw` folder, not a list of files
  (a list without `stats.json` kept the statistics out of the catalog once); a part the fetch could not get (missing
  secrets in CI, the relay answering an error) is a warning and a line in `FETCH_PROBLEMS`, and the last step of the daily
  and the weekly job fails after committing the rest, so GitHub mails the maintainer. `app/src/main/workflows.test.ts` checks both.
- LoversLab can refuse automatic visitors (a Cloudflare check, HTTP 403; seen 2026-12-13) – it is never got around. The weekly
  job then keeps LoversLab's data as they were, refreshes Steam and the rest, commits, and fails at the end. The crawl
  writes nothing without a listing, stops after 5 pages in a row without an answer, and takes a listing that lacks more
  than a fifth of the known files for a broken one, so no outage marks mods as removed.
- Apps download only `catalog.json` (asked every two hours, downloaded only when it changed: ETag); they never query LoversLab/Steam/Discord
  except for showing images. Sending (reports, contributions, setups, votes) goes to the relay only when the player does it.

## Optional curation (by hand)

Curated data is layered; later layers override earlier ones field by field (a field is replaced whole):
`auto-new.json` < `part-*.json` < `followup-ll.json` < `followup-steam.json` < `followup-research.json` < `followup-review.json`
< `followup-archives.json` < `followup-discord.json` < `followup-setups.json` < `followup-community.json` < `manual.json`; then
`community.json` is applied on top. In a layer, `"field+": [...]` appends to a list field and `"field-": [...]` drops the items
that contain one of the texts (relations/packs: by target mod, pack, Steam id or file), so a later pass can retire a fixed
warning without repeating the whole list; these changes apply after every layer's whole-field replacements, so manual.json
replacing a field never swallows them. When manual.json replaces a field a follow-up file set to something else, the
build lists it in `work/report.md`; an entry marks a replacement it means with `"_replaces": ["packs"]`. `followup-discord.json` holds the facts of the Discord pass (2026-11-02: the mod's author, a
Modder-role member or several players; never a single report). Relations and known issues from `discord-mods.json` are
added after the layers, so fix those in that file; a requirement that only holds in a case is written
`{"ref": "...", "condition": "..."}` there, one that needs exactly one pack of a mod with versions
`{"ref": "...", "pack": "x.pack"}` (`Relation.pack`). A Workshop id a post links that belongs to a tool the catalog knows (Variant
Selector, MCT) never becomes one of the mod's own items. Texts (`description`, `summary`, `recommendedFor`, `features`) come from `desc-*.json`, which win
over all layers – fix texts there.
- `curator/analyze_pack.py` – reads a mod's .pack files (index + reference files only): file list,
  declared dependencies, tables, and which packs provide the models/materials/textures it refers to
  (`--with` suspected requirements, `--vanilla` the game's data folder) → `curator/raw/packs/<mod>.json`.
  Findings go into `followup-archives.json`. `build_catalog.py` takes pack names (when the curated
  entry has none) and pack-header dependencies from these files; `curator/pack_report.py` summarises
  all analyses (cross-mod file needs, shared files) into `work/pack-report.md` (local).
- `curator/crawl_ll.py` – LoversLab club → `curator/raw/ll/` (page text with `[[SPOILER]]` and `[img …]`
  markers, images, Steam ids). LL pages need a full browser user agent; downloads need a login.
- `curator/raw/steam_items.json` (public Workshop API), `steam_hidden.json` (pages only visible when
  logged in), `ll_files.json` (download lists, read with a login without downloading anything).
  The API gives no pack names, so `steam_items.json` `packs` were read from the downloaded Workshop folders
  (2026-11-02, all catalog items); the build gives Steam mods whose pages name no pack these packs.
  `steam_required.json`: the required items ("children") of every catalog Workshop item from the Steam Web API
  (`IPublishedFileService/GetDetails`, needs a key, so refreshed by hand). A listed item the API cannot show (private or deleted) becomes a known issue of the
  mod, not a requirement: nobody could subscribe to it. The build adds them as `requires` where no
  curated relation names the same mod (curated ones win, e.g. "optional" for a listed item that is no longer
  needed); `collections` (their children are members) are skipped, translations get `extends`, and pages listed in
  `recommendationsOnly` (they say so themselves) get `recommends`. Relations to a Steam collection are dropped (pages
  that link one also name its members), and a requirement of a mod another mod `supersedes` points at the successor.
- `curator/work/part-*.json` structured entries (ids `ll-<file id>`, `steam-<id>`, `dc-<slug>`),
  `desc-*.json` long texts + image captions, `preset-desc.json` template texts, `kpw.json` per-character
  guides, `discord-mods.json` Discord-only mods, `followup-*.json` later passes.
- `curator/manual.json`: `packAliases`, `refAliases` (free-text names → mod), `mergeMods` (duplicates),
  `externalToMod`, `mods` overrides (incl. `cleanup` rules for stale LoversLab packs).
- `curator/parse_twmods.py` turns CA launcher mod lists (.twmods) into tested presets.
- `curator/build_catalog.py` → `catalog/catalog.json` + `curator/work/report.md`. It also derives presets
  from KPW guides and from campaign/progression mods' requirements, so templates follow the catalog. Guide and
  derived templates are not tested load orders, so the catalog's `loadOrder` rules (above/below) order them
  (stable topological sort, duplicates of a pack dropped); tested lists keep the order they were played with.
  The app loads exactly the packs a template names, so guide and derived entries name every needed pack of a mod
  (main + assets; the first of a pick-one group; a mod made only of pick-one packs keeps one entry without an exact
  pack so the player's choice applies; a pack a KPW guide names is taken as named – exact name, else the only pack it
  starts or is part of; Steam collections are no entries). KPW templates also get the strict (unconditional)
  requirements of the mods the guide names.
  `manual.json` `presetReplacements` apply to all templates; `noTemplate` lists mods that get no derived template
  (with the reason, e.g. they stop the game at launch); a reason saying "stops the game" also sets `Mod.stopsGame` and a
  known issue, and the app never suggests such a mod. `notMods` lists LoversLab pages that are no mods (this app's own
  page): no automatic entry, not in the catalog.
- `curator/launch_test.py` (Windows, the game installed): starts the game once per template with exactly its packs
  (hard links in a test folder, its own list file; data folder and the player's lists untouched) and records main
  menu / database error (the game's `crash_report/bad_mods_report.txt`) / crash / script errors.
  `plan --game <folder> --packs <download folders>` lists what is missing; `run` does the starts (Steam running, PC not
  in use, about 1 h for all templates); helper `launch_test_watch.ps1`. Run it after a major game update. A template
  that stops the game gets a known issue with the game's report and is fixed through `presetReplacements` or
  `noTemplate`. First run 2026-11-02 (game 9.0.4): all 20 templates reach the main menu. Every mod of a list that reached
  the main menu is recorded in `curator/raw/launch_mods.json` (game version, date). `--presets <file>` adds lists that
  are not templates – the profiles Play makes from every size and random choices (generator and halving helper in the dev
  tools); their results stay in the test folder. Of two packs with the same name the copy in the mod's own archive folder
  (`ll/<id>`, `nexus/<id>`) is used. A list with a pack of which the game's data folder has another file is skipped (`shadowed`): that file wins over the test folder's. A list entry can name the exact file to test (`path`, e.g. a fix posted on Discord next to
  the mod's own older copy). Every result also goes into
  `curator/raw/launch_results.json` (result, game version, date, a fingerprint of the template's packs); the build
  sets `Preset.launchTest` only while the template still has exactly the tested packs, and the app shows
  "launch-tested" from it.
- Old mods that change game data are held back: `curator/mod_tables.py <archive analysis>` writes which mods change
  database tables (`raw/mod_tables.json`, else guessed by kind); the build sets `Mod.updated` (newest file date),
  `Mod.changesData` and `Mod.confirmed` (date of the last launch test that reached the main menu with it, from
  `launch_mods.json` and launch-tested templates). Suggestions skip a data-changing mod older than the last major game
  update unless a launch test since then confirms it (`isHeldBack` in `suggest.ts`); tested and community lists keep it.
- `curator/derive_order.py <archive analysis>` → `raw/tested_order.json`: two mods that overwrite the same files and stand
  in the same order in every tested list that has both keep that order (a `loadOrder` rule, unless a curated rule says
  otherwise) – the case of Readman's TTT below CCC.
- `raw/body_conflicts.json`: pairs of mods of which one gives a unit its body and the other its animations, made for another
  body (the minotaurs of Community Beastmen with Total Warmaidens III's all-in-one pack). Read from the packs with a local tool
  (a database of every table, file and script of the downloaded packs against the game's, not in the repository: other people's
  content); `body_conflicts` in the build makes them `incompatible`, or a `loadOrder` rule when one order is fine, unless a curated
  relation names the two, and drops a pair once one of its mods is newer than the pack that was read. An `incompatible` with
  `whenPack` always gets a `condition`: without one the app takes it as holding for every pack of the mod.
- `raw/old_tables.json`: packs whose table `land_units_to_unit_abilites_junctions` still has version 0 (from before game 9.0). Every
  start with one stopped the game, no list that started had one (launch tests 2026-11 and 2026-12-12); `old_tables` in the build sets
  `Mod.stopsGame` (or a known issue when only one of the mod's packs is affected) until the mod is newer than the tried pack;
  `repaired` there (it started once the app had written the table again) sets `Mod.repair`.
- A requirement that holds only for one of a mod's own packs ("Alarielle version") gets `Relation.whenPack`, derived from
  the condition text; the profile adds it only when that pack is loaded. `Relation.pack` names the pack a requirement
  needs of a mod with versions.
- `curator/work/community-setups.json`: setups written from a community's own Discord channel (Beastmen, Greenskins, Lin's
  Corrupted Ascension, Imrik): the mods it names (`pack` picks one pack of a mod) become a guide template plus what they
  strictly need, ordered by the catalog's rules; `theme` groups it in Play. Facts behind them are in `work/followup-setups.json`.
  **Standard for every setup:** it follows what its community says the core feature is. `recommends` (what serves it, with
  the reason: for Community Beastmen the reskins that make *other* factions female, as targets of its matched animations)
  become `Preset.recommends` – Play's Extended size takes all of them, the editor ranks them first; `avoid` (what runs
  against it: mods that make the Beastmen themselves female, the Slaanesh version, packs with known texture conflicts)
  become `Preset.avoid` – never suggested, never in a size (`catalog-data.test.ts`). A relation that holds only for one
  version of a mod ("with the full version") names that version's pack in `manual.json` `conditionPacks`, so the build
  sets `Relation.whenPack` and the app counts the conflict or requirement whenever that pack is loaded. Being popular in
  lists for other characters (camera or weather mods) is no reason to add a mod to a setup.
  `manual.json` `characterAvoid` does the same for every list that plays a character (templates, guides, shared setups): the
  Slaanesh Legion packs of Succubus Legion and League of Evil Girls make Azazel a woman with Dechala's voice (read from the packs),
  so Azazel's lists avoid both mods (`character_avoid` in the build).
  `manual.json` `modAvoid` is the same for mods that run against other mods, whoever is played: every list that loads a corruption
  mod avoids Total Warmaidens III and what needs it (both hold versions of the same files – Miao Ying's head –, and it overwrites
  game textures a few corrupted models use; modders on the Discord advise against the two together), and a shared list that has both says so
  under Good to know (`mod_avoid` in the build).
  `manual.json` `packMoves` is for mods that were merged into others after lists were made: every list, the shared ones included, that has what
  the new packs need loads them at the old one's place and none of the packs they replaced (`pack_moves` in the build, tested in
  `catalog-data.test.ts`). Since 2026-12-19 Soil's units (with their asset pack) and the TDW buildings are two Workshop packs by MrDustV that need each
  other – and Azazel's Realm: their tables name its technologies, read from the packs, though the Workshop pages do not say so. Katarin's lists
  without Azazel's Realm therefore keep Soil's older Kislev pack. The entries kept their ids (`dc-soil-merged-…`, `dc-tdw-…`), so playsets go on working.
  Pulvis Libinde (Dust's Corrupted Heroes) has two lists: `setup-pulvis` (his campaign alone) and `dust-pulvis-corruption`, MrDustV's own list with his
  compatibility pack, in raw/discord/twmods.json like Readman's (`PRESET_SOURCE` says whose it is, so MrDustV manages it). `pitch` in preset-desc.json is
  a list's own line on its size card; `asIs` (its author asks to play the list as it is first) selects nothing in Play's choices.
  `manual.json` `characterTips` adds a hint to every list that plays a character and has a mod (`Preset.tips`, "Good to know";
  a shorter name counts, "Miao" for "Miao Ying"): ATB in Miao Ying's lists can fire dilemmas for the AI Alarielle faction, its author
  points to MrDustV's unofficial patch (`character_tips` in the build).
  `manual.json` `playCoverage` lists the communities that must stay reachable from Play (one of their mods in a template);
  `catalog-data.test.ts` fails when one is missing.
- `curator/work/preset-desc.json` `theme`: a template about a group rather than one character ("Daemons of Slaanesh");
  the start page groups it by its depth like a character (Full Lewd Campaigns, Lewd Stories or Lewd Factions). `depth`
  overrides the start page's level where the rule is wrong.
- `curator/work/part-5.json`: Workshop finds from the Discord research and the Steam items they refer to.
  Tags: `general` = normal gameplay/UI/visual mods players combine with the lewd ones (own group in
  profiles, "Content" filter in the catalog), `beautification` = reskins without nudity.
  `work/research-steam-skipped.txt` lists what is deliberately not in the catalog, with the reason.
- `curator/work/part-6.json`: mods found in the Discord pass of 2026-11-02, each checked against its Workshop data.
- Never guess facts; mark uncertainty in `curation.confidence` / `openQuestions`. Texts neutral, non-graphic.
- Reading the Discord server is manual and must look like a person reading (no API, no automation).
  Discord's search only matches exact spellings: try several variants (apostrophes, spaces, underscores)
  and unique tokens (Steam/LL ids, pack file names, `from:`, `has:link in:`); "no hits" proves little.

## Conventions

- Load order: higher in the list = loaded later = wins.
- Old LoversLab `.pack` copies in the game's data folder shadow Workshop versions; see `cleanup` rules.
- Only non-explicit images may be stored in this repository; everything else is linked externally.
- Machine- or person-specific notes stay in local, gitignored files, never in tracked files.
