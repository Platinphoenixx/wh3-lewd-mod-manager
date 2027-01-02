# Releasing a version

The app checks GitHub's *latest release* once a day and shows a card when a newer version exists, so a
release is all it takes for players to hear about it.

1. Raise `version` in `app/package.json` (e.g. `0.1.0` → `0.2.0`).
2. Check: `cd app && npm run typecheck && npm test && node ../relay/worker.test.mjs && node ../relay/authors.test.mjs && node ../relay/friends.test.mjs`. When `relay/schema.sql` changed: `npx wrangler d1 execute wh3lmm-stats --remote --file=schema.sql` (in `relay/`) before deploying the relay.
3. Build: `npm run dist` → `app/release/WH3-Lewd-Mod-Manager-Setup-<version>.exe` and
   `WH3-Lewd-Mod-Manager-<version>-portable.exe`. Start the portable one once to check it opens.
4. Commit and push the version bump.
5. Publish (tag `v<version>`, the two exe files, `latest.yml` and the setup's `.blockmap`, notes below):
   ```
   gh release create v0.5.0 app/release/WH3-Lewd-Mod-Manager-Setup-0.5.0.exe app/release/WH3-Lewd-Mod-Manager-Setup-0.5.0.exe.blockmap app/release/latest.yml app/release/WH3-Lewd-Mod-Manager-0.5.0-portable.exe --title "0.5.0" --notes-file notes.md
   ```
   From 0.5.0 on the installed app updates itself from the newest release (electron-updater reads `latest.yml`, the
   blockmap lets it download only what changed): a release without `latest.yml` reaches nobody automatically. Check that
   `latest.yml` names the version being released. The portable exe cannot update itself; it still gets the card with
   the download page. The catalog is bundled as of the build; the app downloads newer catalogs by itself.
   The notes below are also the app's changelog (`src/shared/changelog.ts`, read when the app is built): the bold
   headline, the changes as `- ` items, small fixes as items under a line `Bugfixes:` (the app sums them up);
   paragraphs that are no items (download hints) are only shown on GitHub. Write the notes before `npm run dist`.
6. Linux: publishing the release starts Actions → *Linux build*, which builds the release's tag and attaches the AppImage
   (`WH3-Lewd-Mod-Manager-<version>-Linux-x86_64.AppImage`) and `latest-linux.yml`
   a few minutes later; AppImages of 0.5.0 on update themselves from it. Check that the run went through. Run by hand with
   a tag it re-attaches a Linux fix to that release without a new Windows build; without a tag it only builds one for
   testers (the run's artifact).

## Notes for 1.7.0

**Warpstone: a look for the Skaven**

- New look in Settings → Look: rusty scrap metal, lashed frames, a glowing crack, warpstone buttons and brass levers. Rats run along the menu, carry your mods to the playsets and flee when you press Play. It all rests while you play. Yes-yes.
- Setting up Miao Ying now asks whether you want Alarielle's story too: Alarielle, Temptation's Bloom (ATB) by Kerberos together with MrDustV's patch for Miao Ying. Without it your list is the same as before.
- In a playset whose list loads only ATB's files, pick it in the load order at Temptation's Bloom under "Alarielle's story". Do it for a new campaign.

Bugfixes:

- "Play as Miao Ying in ATB" always brings ATB's campaign along now. Miao Ying's lists could take it without, and then the game most likely closes while loading.
- It also loads above Azazel's Realm. Below it a second N'Kari could come back and Miao Ying's portals could close.
- Miao Ying's Essentials is KPW's list again. An old spell mod had taken its place.
- The start page no longer shows a character called "all".
- Play with a mod, Compare and Add to playset no longer say a list has a mod when it loads only some of its files, and Play with a mod says when a setup avoids it.
- Miao Ying's lists no longer claim that Alarielle changes her look by stage when her story is not in them.
- Your choices in Play stay when you look at another page and come back.
- Ideas for an imported list count the lists of its own character only.

## Notes for 1.6.8

**Suggestions that fit who you play**

- Playsets with Miao Ying Alchemy, Soil's units or Azazel's Realm no longer get a pile of Alarielle add-ons suggested when you don't play her. Nothing changes in the playsets you have.
- New playsets "Miao Ying – Extended" and "– Everything" no longer bring Alarielle's campaign along.
- Azazel's Realm needs only the assets of Temptation's Bloom. In a playset of your own where you play someone else (set "Plays as"), you can now load just those: select Temptation's Bloom in the load order and pick under "What loads". Do it for a new campaign; the start page warns you when a save was made with the whole mod.

Bugfixes:

- "Made for these mods" and "Play with a mod" offer play-as packs (Miao Ying in Temptation's Bloom, Pulvis) only for their own character.
- A suggestion that needs a certain version of a mod is no longer offered when that version clashes with your list (Community Beastmen's Slaanesh version and Vassal Dilemmas).
- Play with friends: a mod that has finished downloading says "Installed" instead of "Waiting".
- Ideas in a playset of your own name whom it plays instead of "Empty playset".

## Notes for 1.6.7

**Ideas for empty playsets**

- A playset you started empty now has the Ideas tab too: other looks, add-ons for its mods, what is often played with them and what fits its characters.

## Notes for 1.6.6

**A lost link no longer stops the app**

Bugfixes:

- A link in the data folder to a file that is no longer there (another mod manager puts such links there) no longer keeps the app from starting; it is left out and named under Game check.
- A file dropped onto the app that another manager links into the data folder is copied as a real file, and the original stays where it was.

## Notes for 1.6.5

**Your own mods as a list**

- "Your mods" in a playset is folded at first; opened, each mod is one line with its check in a few words, and Details shows the rest.

Bugfixes:

- The game's own lords' look lists are no longer marked as not tried by players.

## Notes for 1.6.4

**Sizes nobody has tried yet**

- A character's page marks a size no player has tried yet ("Not tried by players yet"); such a size is not recommended, and a list players did try stands under the sizes.
- Translations lists every installed mod that has texts of its own, with how many, the stories first.

## Notes for 1.6.3

**Delete a translation draft**

- Translations: a draft can be deleted ("Delete this draft…" in the editor).

Bugfixes:

- A draft without any text is no longer kept and listed under "Yours".

## Notes for 1.6.2

**Translations know a mod's language better**

Bugfixes:

- A mod the catalog does not mark as Chinese (or Korean, Russian, Japanese) is recognised by its own texts: Translations no longer offers to translate it into its own language, and nobody's texts in that language replace it by themselves.

## Notes for 1.6.1

**Compare two lists**

- A character's page has ⇄ Compare next to the sizes: two of its lists side by side – sizes, setups players shared, your own playsets – each with what only it has. A name opens the mod's page.

Bugfixes:

- Translations no longer offers to translate a mod into the language it is written in.
- The search bar of the Mods tab fits narrow windows again.

## Notes for 1.6.0

**Translation Hub: mods in your language**

- Modding → Translations (Alpha): translate a mod's texts and share them. Every text says whether a person wrote it or a machine made it, checked or not, and players see that.
- The game shows a mod's texts in your language where players shared a translation. Settings → Language → Mods’ texts chooses the language, or always the original.
- A mod's page lists its translations: use one, say how it reads, or keep the original.
- Suggest changes to someone else's translation; its translator takes them over or declines them.
- The app itself is in the hub too, and its languages say how they were made.
- Rules for mods that do not go together are open to everyone now. A rule without a mod author behind it is offered to players, who switch it on themselves.

Bugfixes:

- Bug and crash reports name the mods with script errors, not only how many.

## Notes for 1.5.12

**Small fixes**

Bugfixes:

- Smaller fixes behind the scenes.

## Notes for 1.5.11

**Say whom your own playset plays**

- A playset of your own (empty or imported) has "Plays as" in its header. While it is not set, a play-as pack in the list asks at its row whom the playset plays.
- The note on a play-as pack can be flagged as wrong, and mod authors can mark their own packs as "only for a campaign as …".

Bugfixes:

- An imported list no longer counts as a campaign for the character of a play-as pack in it.

## Notes for 1.5.10

**Play-as packs stay in their own campaign**

- MrDustV's "Play as Miao Ying in ATB" and "Play as Pulvis" packs are only offered for a campaign as that character. In a playset for someone else the load order says so with "Switch it off", and ▶ Play asks first; two such packs for different characters are always asked about.

## Notes for 1.5.9

**Bugfixes**

Bugfixes:
- After ▶ Play the message says how many mods and how many files were started ("Started with 231 mods (412 files)"); many mods come in several files.

## Notes for 1.5.8

**Bugfixes**

Bugfixes:
- Test logs of long campaigns can be sent again.

## Notes for 1.5.7

**Bugfixes**

Bugfixes:
- Miao Ying's corruption no longer stays at stage 1 in some campaigns.

## Notes for 1.5.6

**Smaller Extended and Everything sizes**

- Mods that only build on MIXER or the Variant Selector no longer count as part of a list. Extended and Everything of Alarielle, Miao Ying, Morathi, Pulvis, Azazel, Katarin, Sigvald and the Daemons of Slaanesh no longer bring Lustria Rises, Immortal Empires Expanded, Grudgebringers, Dwarf Lords of Legend and other overhauls along; with them a new campaign could crash at its start.

Bugfixes:
- After a game with script errors, "Report to the modder" opens the first real error, not a message the app knows as harmless.

## Notes for 1.5.5

**Co-op test: Soil's units and TDW's buildings**

- Miao Ying's corrupted technologies and buildings (Soil Corrupted Units) now unlock with her stage in the co-op test, for whichever player has her.
- TDW's slave buildings roll their values with the game's dice, so both PCs get the same, and opening the technology panel no longer changes technologies on one PC only.

## Notes for 1.5.4

**Co-op test: Alarielle with Miao Ying**

- Miao Ying's prologue waited for the intro flight on each PC separately, so the two players' first scenes came in a different order on each PC and each saw the other's scene. In the co-op test it now waits a fixed time, the same on both PCs.
- A co-op test that crashed in its first turn is now the one that is sent, not the campaign played before it.

## Notes for 1.5.3

**Files with the same name**

- A mod's own download is no longer taken for an old copy when another mod has a Workshop file of the same name. Before ▶ Play the app no longer offers to move the English version of Slaanesh's image and text (EFT.pack) away while the Chinese original is subscribed.

## Notes for 1.5.2

**Outdated mods get replaced**

- When the catalog marks a mod in your playset as outdated and names the mod that replaces it, the app swaps them by itself – as long as the old one is not installed. A card says which mods it replaced.
- An outdated mod you still have installed stays where it is: it may run for you, and swapping mods in a running campaign can break the save. The load order offers "Replace with …" next to it.

## Notes for 1.5.1

**Lost playsets come back**

- In rare cases the app damaged its list of playsets when it saved twice at the same moment: they were gone, and no new one could be made. That can no longer happen, and playsets lost this way are back with the first start.
- Co-op test (alpha, by invitation): Katarin and Miao Ying keep their own stories when your partner plays them next to Alarielle, and Alarielle's story leaves your partner's faction alone.

## Notes for 1.5.0

**Pick which files of a mod you want**

- Mods with several downloads now ask which version you want when you add them, Total Warmaidens III for example.
- Extras such as armour sets, voice packs and patches can be switched on, off and downloaded in the load order, next to the selected mod.
- The app says when a file does not go with another mod in your playset, and leaves out files that are known to crash together.

Bugfixes:
- Installed extra files of a mod now load above its main file. Before, some of them had no effect.
- A full conversion that is installed no longer loads unnoticed next to mods it breaks: the load order points it out.

## Notes for 1.4.1

**Merry Christmas**

- A small greeting when you open the app, once, until 27 December.

Bugfixes:
- "Download it again" no longer leaves mods unsubscribed when the app or Steam is closed before it is done.
- Co-op test: a tester with missing files can get them from the test's window, a new campaign counts instead of the first one, and a fought battle no longer counts as a loaded save.
- Co-op test: the comparison says up to which turn both logs reach, and what it did not compare.

## Notes for 1.4.0

**Co-op test for Alarielle's story**

- For testers with a code: Alarielle, Temptation's Bloom for two players. The app makes the story work in a co-op campaign from the mod files on each PC, says what to try, and sends the result with one click. *Join with a code* on the start page takes the test's code like any other. This is an early test, so expect the game to get out of sync now and then.

Bugfixes:
- "Open the post" for *Play as Miao Ying in ATB* and the *Alarielle-Morathi expansion* now opens the post with the file instead of just the channel.
- Miao Ying's Corrupting Alchemy can be repaired when its files are also in the game's data folder. Before, the app took the Workshop's files for another version, and downloading them again changed nothing.
- "Download it again" is faster, and says so when Steam keeps the old files.

## Notes for 1.3.9

**Continue your campaign from the start page**

- The Continue card shows the last save of your playset with its lord, faction and turn. *Continue campaign* starts the game and loads that save right away; *Main menu* starts it as before.
- *Other saves* lists more of them. A save of another campaign brings the playset it belongs to: the game writes into each save which mods it was made with.
- The card says when mods were added or removed since the save. Before a save is loaded without mods it was made with, the app asks, since the game often crashes then.
- Modding → Recipes: changed packs from Nexus, LoversLab or Discord can be compared too. Choose your copy and the file as its author published it.

Bugfixes:
- Recipes: a changed copy that is exactly as large as the original was mixed up with it, so the recipe could not be tested or was tested with the copy.
- Recipes: a copy saved again while its changes are shown is compared anew, so only what you see goes into the recipe.
- Recipes: when the author updated the mod since your copy, whole files of it are no longer ticked by themselves, and you can always choose the version you started from.
- Recipes: one test at a time; a second one could pass because of the first.

## Notes for 1.3.8

**Turn your own fixes into recipes, change by change**

- Modding → Recipes now lists *Your modified copies*: mods in your data folder that differ from the original, with the date of the author's last update and a link to the mod's page.
- *Compare* shows every single change: old and new values, texts and script lines. Tick what goes into the recipe.
- When the author updated the mod after you made your copy, the app sorts out what probably came with the update, so your recipe does not undo it. Choose the version you started from, and it knows for certain.
- Not for sharing? Save the ticked changes as a pack of your own.

Bugfixes:
- Testing a recipe loads the original mod, not your changed copy from the data folder.

## Notes for 1.3.7

**Load orders are exact down to the last pack**

- Several packs of one mod that stand next to each other in a list now load in the list's order. They came in the order they lie on your disk, so for some mods another version of a picture or a table won. This goes for the app's playsets, shared lists and imports; no new import is needed for it.

Bugfixes:
- Lists from the WH3 Mod Manager follow its load order rules also where several rules, or rules and fixed places, meet.
- Your own mods in an imported list keep their place when the mod below them is switched off.
- "Switch it on again" brings back a mod that was removed although others need it.
- "Put back" also switches on what the mod needs.
- A playset's own mod that was removed and added again can be switched off.
- An added mod that belongs below a mod with several packs now loads below all of them.
- A removed mod stays out when the makers of a playset add it to their list.

## Notes for 1.3.6

**Lists from the WH3 Mod Manager keep its exact order**

- Mods without a fixed place were sorted without regard to capital letters, so "TLA…" or "Miao…" came in at another place than in the WH3 Mod Manager. The import now sorts as it does, follows its load order rules and has your "always enabled" mods in every preset.
- New in the import: *last game start*, the list the WH3 Mod Manager last started the game with, exactly as the game got it.
- Lists imported before keep the order they came with: import them again to get the right one.

## Notes for 1.3.5

**Imported lists load exactly as they were played**

- When a mod has several packs that stand apart in your list (Alarielle, Temptation's Bloom and its assets), each pack now loads at its own place. Before, they all loaded where the first one stood, which could put a campaign above the pack that builds on it. Import the list again to get the exact order.
- The same goes for the app's own playsets and for lists you share. The load order names packs that load away from their mod's row.

Bugfixes:
- For such lists the Check tab no longer asks to move mods above a campaign that already loads below them.
- Mods the catalog does not know count towards the 40 of a small collection, so a whole playset is no longer offered as one.

## Notes for 1.3.4

**Take mods out of a playset for good**

- Every mod in a playset's load order now has *remove*, also the ones that came with the app's own playsets. Until now those could only be switched off and stayed in the list.
- *Put back…* above the list brings removed mods back, one by one or all at once. Nothing is deleted from your PC and nothing is unsubscribed on Steam.
- When other mods need the one you remove, the app asks first: keep it, remove them all, or remove it anyway.
- Removed mods stay out when the playset's makers change their list, and *Switch all on* leaves them out too.

Bugfixes:
- Switching a mod of a playset back on also switches on what it needs, instead of leaving that off without a word.

## Notes for 1.3.3

**When the game crashes, the app helps you find out why**

- After a crash a card says so and names the mods that are new or updated since the playset last ran without a crash.
- *Copy for Discord* copies versions, what is new and the whole load order, ready to ask for help; *Crash report…* adds where it happened and what you did last.
- Game check → Last start shows the crash again later, and can switch the newly added mods off and start the game.

Bugfixes:
- After a crash without a script error the app said "Game closed. No script errors.", as if nothing had happened.
- Switching off a mod that another one needs only through one of its packs asks first, instead of the mod coming straight back.

## Notes for 1.3.2

**Add any campaign to your own list**

- "Add to playset" no longer turns down another character's campaign for an empty or imported playset. It says whose campaign it is, and you decide.
- An imported list counts every character whose campaign it holds, not only the one it was made for.

## Notes for 1.3.1

**Rules work in more playsets**

- A rule is found for mods the catalog knows under more than one name (Community Beastmen, some of Lazy's packs), and goes on working when the catalog learns a mod.
- A rule that cannot be applied no longer keeps the game from starting: the app leaves it out and tells you which one.

Bugfixes:
- A pack that is both in the data folder and on the Workshop counts once.
- A rule never overrides another mod that loads above, or the app's repair of another mod.
- Large copies of a pack are only written again when that pack changes.
- "Share the change" replaces the old rule even when an answer got lost, and what you turned off stays off.
- Playing with a friend whose app is older than 1.3.1: when rules are on, they are asked to update first.

## Notes for 1.3.0

**Rules: mods that did not go together can**

- Mod authors can make rules now (Modding → Recipes → New rule): "when these mods are loaded together, leave these files or table rows of that one out, or change single values in it". For what is left out the game takes another mod's version or its own.
- A rule applies by itself in every playset with its mods. The load order says what is left out and why, and you can turn it off there. No file of a mod is changed.

## Notes for 1.2.9

**Miao Alchemy: changed files are downloaded again**

- The app's repair fits the files on the Workshop. When yours are different (a fix kit changed them, or they were copied from elsewhere), the app now says so and has Steam download the mod again instead of telling you to switch it off.

## Notes for 1.2.8

**Miao Alchemy: the right repair for everyone**

Bugfixes:
- Whoever had Miao Ying's Corrupting Alchemy repaired before 1.0.2 kept the first, too small repair, and the game closed while loading. The app now offers the full repair.
- "Repair and play" for Miao Ying's Corrupting Alchemy no longer warns that the game would crash and offers to switch the mod off: the check for missing units looked at the mod as it was before the repair.

## Notes for 1.2.7

**Type a mod's position**

- In a playset's load order, click the number in front of a mod, type where it should go and press Enter. No more dragging through a hundred mods.

Bugfixes:
- An old copy in the game's data folder that the game stops on no longer makes the mod itself look broken: the list and Play offer to move the copy away.
- The load order shows the mods' names in small windows again.

## Notes for 1.2.6

**Small fixes**

Bugfixes:
- An imported mod list shows its character's picture on the start page again, and "Share your setup" on the character's page offers it.
- Sharing an imported list asks for a name instead of taking the file's, and suggests "A playset for a character".
- A playset someone shared twice is listed only once.

## Notes for 1.2.5

**An imported mod list is your own playset**

- Importing a list from the WH3 Mod Manager, the game's launcher or a .twmods file makes a playset with exactly your mods. It no longer builds on the closest list of the catalog, whose other mods stood switched off in yours.
- Playsets imported before are turned into such a list by themselves: your mods stay in their order, the switched-off mods of the other list are gone.

## Notes for 1.2.4

**Pulvis first among the players' playsets**

- While the start page leads with Pulvis, Community → Full Playsets does too: his section comes first, with MrDustV's official list on top of the players' lists.

Bugfixes:
- A playset that has one of the former series entries (DOVAKIN's reskins, the Thirteenth Spell reskins) now shows the single mods it really loads, instead of an outdated entry with "Remove it".
- When the app has to look for Steam on other drives, it does so once per start instead of every time it reads the game folder.

## Notes for 1.2.3

**Small fixes**

Bugfixes:
- The app finds the game where Steam is installed on another drive or in another folder. Where it still cannot, a card asks for the game folder, and any folder of the game or the Steam library will do. Until then the install step no longer lists every mod as missing.
- An imported mod list asks only for the files it names. A mod that stood in the catalog for a whole series (DOVAKIN's reskins, the Thirteenth Spell reskins and others) no longer asks for all of them: each is a mod of its own now.

## Notes for 1.2.2

**Small fixes**

Bugfixes:
- A mod's page no longer calls a download broken because players took another file of the page (samples, for example). The message then names the mod's own files.
- Blender files for modders have a link to their page instead of a download button.

## Notes for 1.2.1

**Small fixes**

Bugfixes:
- When Steam is closed, the app says so in plain words and in your language, wherever it needs Steam.
- The message after ▶ Play is translated and counts one mod correctly.
- In another language, the new texts of a version are there at its first start instead of the second.

## Notes for 1.2.0

**Search the Steam Workshop from the Mods tab**

- Tick Include Steam Workshop next to the search and the Mods tab also shows what the Workshop has for your words, in a tab of its own beside the catalog. It is off until you tick it. Press Enter to search; sort by best match, subscribers or newest, and pick a kind.
- Every mod there shows its picture, text, ratings and subscribers, can be subscribed to and added to a playset. Mods that are in the catalog open their page there.
- These mods come straight from Steam and nobody has checked them, and the app says so. Once one is installed, the app reads its files like those of any other mod.
- Steam has to run for it. Mods their authors took off the Workshop's search do not turn up; many lewd ones are only in the catalog.

Bugfixes:
- Add to playset no longer offers playsets you joined from a friend, which stay as their host has them.

## Notes for 1.1.7

**Your own copies of mods stay yours**

- Files in the game's data folder that load instead of a Workshop version: the app says nothing any more when both are the same file. About the others it asks once, with the new answer Keep mine, and again only when the Workshop version is updated. Until now it called each of them outdated and asked at every start.
- The message names how many there are and lists them folded, with the dates of both files, instead of one long line of names.
- A size that is an author's own list says so on its card (Pulvis Libinde, Alarielle, Miao Ying and others).
- Game check → Copies in the data folder: keep or move each file on its own, and see what you keep.

Bugfixes:
- An imported playset kept only one pack of a mod made of several when the catalog learned the mod.
- A mod you had added and switched off stays off when the playset gets it itself.
- Play with a mod names the official list, and What's in it → Use this setup goes straight to the review.

## Notes for 1.1.6

**The official list of a campaign's author, on their character's page**

- When the author of a campaign shares their own playset for it, it now stands above the sizes on the character's page, marked as official, and no longer among the community's. The first one: MrDustV's Pulvis Rebels Max Playlist for Pulvis Libinde. It starts as the author plays it, without choices to go through; they stay one click away. The size Everything is left out where the official list has more mods.
- Mod authors can have their official list recommended instead of the size the app recommends (Your mods → the playset → Texts & look).

## Notes for 1.1.5

**Playsets keep every mod, and shared ones their whole load order**

- A shared playset keeps its whole load order. Until now the app lost the places of the mods the catalog did not know.
- Mods of your own stay in your playsets when the catalog learns them. Until now such a mod looked as if it were not installed and was left out of the game without a word: if you play with Soil's units or the TDW buildings, check that both are in your load order.
- Your own repaired copy of a mod is left alone. The app took it for an outdated one, moved it away and wanted to repair the Workshop file instead.
- Mod authors can name any mod as a conflict or requirement, also by its Workshop link when the catalog does not know it yet.

Bugfixes:
- Readman's CCC in a playset made the app leave out the asset pack of Alarielle, Temptation's Bloom when the playset was installed or shared.

## Notes for 1.1.4

**Libinde's Rebels: play Pulvis Libinde, and Soil and TDW from the Workshop**

- New to play: Pulvis Libinde, with the big December update of MrDustV's Dust's Corrupted Heroes. Take his own campaign on its own (Essentials), or the Full campaign in MrDustV's order, with the corruption of Morathi, Alarielle, Miao Ying and Katarin in the same campaign. Melvina's Citadel of Dusk and Anziana's Deadwood Sentinels are playable with the same playsets. You find it first on the start page.
- Soil's corrupted units and the TDW corrupted buildings are on the Workshop now, one pack each, kept up to date by MrDustV. Every playset and shared setup with Azazel's Realm uses them: press Install once, and let the app move the old Soil and TDW files out of the data folder when it asks. Left there, they can crash the game without a message.
- The bigger sizes for Alarielle, Morathi and the Daemons of Slaanesh now bring both along.
- Mod authors can now set everything players see of their playsets themselves: name, texts, highlights and picture next to the load order, and the pictures of their mods (Your mods → Edit).
- Game check tells harmless script messages from real errors, also when one mod has both (Dust's Corrupted Heroes writes dozens of harmless ones).

Bugfixes:
- A character's page was cut off on smaller screens (1360 × 768, or with Windows scaling): some sizes and Begin could not be reached and the page did not scroll. Now everything can be reached.
- The window no longer opens bigger than a small screen, where its lower edge with the menu was hidden.

## Notes for 1.1.3

**Tell us what you think**

- New in the bar at the bottom: Feedback. Send an idea for the app or say what you like and what gets in your way, in a few words and without an account. The answer comes back into the app: on the list, built or not planned.

## Notes for 1.1.2

**Playsets with a face**

- Community → Full Playsets shows what players built: who shared a list and when, pictures of the mods they added, their own words and what other players say about it. Sorted by character, the best of each first and bigger; pick a character on top to see all of theirs.
- Shared a playset without a name? The app asks you once whether your name shall stand with it.

Bugfixes:
- A shared playset that was only played for a turn or two no longer shows that as a plus.

## Notes for 1.1.1

**Play warns before a crash nobody explains**

- A mod can need units from another mod that is missing or too old. The game then closes while loading, without a message. Play now sees that first and says which mod it is, what is missing and which installed mod has it: add it, get the current version or switch the mod off with one click.

Bugfixes:
- Soil's corrupted units for Miao Ying and Azazel: the catalog links the fixed packs, which work with game 9.0.

## Notes for 1.1.0

**Broken mods get fixed by the community**

- New in the Modding tab: Recipes (Alpha). Got a broken mod running again? Make a recipe from your repair, test it in the game and share it. It holds only what you changed, no file of the mod.
- Players with that mod are offered the fix: ▶ Play says it is a community fix, who submitted it, what it repairs and how many players say it works. Nothing to download by hand.
- Players rate each fix after playing. The best one is offered first, one that fails for most is no longer offered, and every fix ends by itself when the mod gets an update.
- Look inside every fix, line by line, or save the repaired files as a pack to build on.
- Who made the pictures or wrote the texts of a mod is named now, with their own support link: SOBORO and Gannicus, for example.
- Mod authors edit and title their support links in one place for all their mods, and name who helped them.

Bugfixes:
- Support links of 12 more creators, and no more links to pages that are gone or belong to somebody else.

## Notes for 1.0.2

**WH3 Lewd Mod Manager 1.0.2 – Miao Alchemy plays again. 18+ only.**

- *Miao Ying's Corrupting Alchemy* by wikuwi runs again with game 9.0, and together with the other corruption mods: the app puts
  a tested repair together from your own Workshop copy. Search for it on the start page, pick a setup, press Play and choose
  *Repair and play*. Cauldron, Jade Dungeon, flesh lab, schemes and Soil's units work. The author allowed fixes; nothing of
  the mod is passed on, and the repair ends by itself when the mod is updated.
- The repair can do more than before: whole mods with many faults, not only one old table. More mods can follow.

## Notes for 1.0.1

**WH3 Lewd Mod Manager 1.0.1 – fewer crashes from mod scripts. 18+ only.**

- *Protection from a game bug*: since game 9.0 one form of text search in mod scripts breaks the game's script memory, and the
  game crashes some time later. Several mods use it. When one is in your playset, the app loads a small script that
  prevents this, for any mod, known to the catalog or not. Settings → Game turns it off. Playing with friends? Everyone
  should have this version.
- *Made by* in a playset's header: who made your mods and how many of them take donations. One click takes you to their
  support links.
- *Tips for the app*: it asks only after a game that ran well, at most every three months (or when a mod it repaired runs
  again), with "Don't ask again" – and never if you already supported it.

## Notes for 1.0.0

**WH3 Lewd Mod Manager 1.0 – out of beta, community playsets up front. 18+ only.**

- *Version 1.0*: the app is out of beta. Thank you to everyone who tested, reported bugs, shared playsets and
  translated. Only the Modding tab, new in 0.10, carries the word Beta for now.
- *Community Playsets* stand on top of the start page now, next to the featured mods: one click and you see them all.
- *Share yours* right there: pick one of your playsets by its picture, give it a name, done. No account needed. What it
  builds on and what kind it is, the app finds out itself (More options changes it).

## Notes for 0.10.0

**WH3 Lewd Mod Manager 0.10.0 – a Modding tab. 18+ only.**

- *Modding tab* for people who make mods, next to Community (Settings → Modding turns it off).
- *Events*: every dilemma and incident of a mod the way the game shows it, with picture, text and choices, sorted by story,
  with what starts it, what follows each choice, the script lines, and the command to try it in the game.
- *Edit events* in your own packs: texts with the game's colours, pictures, choices, what comes next; add new events or
  duplicate one. Only what you changed is written, and every save can be undone. Workshop mods are only shown.
- *To check* lists missing titles, texts and pictures, placeholders and misspelled event names in scripts.
- *Compare versions*: what is new, changed and gone between two versions of a pack, by the names in the game, with a draft
  of the changelog and what to try with running campaigns.
- *Switch off anyway*: a mod another one needs can now be switched off anyway, for when the catalog is wrong about it
  (a translation, a patch). The playset says what may not work, and you can tell the catalog.

Bugfixes:
- With many tabs the bottom menu no longer runs out of the window.

## Notes for 0.9.1

**WH3 Lewd Mod Manager 0.9.1 – report a bug. 18+ only.**

- *Report a bug*: the new Bug button next to Support. Write what went wrong; the app adds what is needed to find it (version,
  where you were, its last errors) and shows you all of it before you send. No account needed. You see the answer under
  Community → Your contributions.

## Notes for 0.9.0

**WH3 Lewd Mod Manager 0.9.0 – empty playsets and small collections. 18+ only.**

- *Empty playset*: start with nothing and add only the mods you want (Playsets → + Empty playset). Everything installed on
  your PC is listed right there, one click each; or type a name, paste a Workshop link or drop a file. What a mod needs comes
  along by itself, and the app shows the translations, patches and add-ons made for exactly your mods.
- You have a list already? An empty playset takes it over from the WH3 Mod Manager or the game's launcher.
- *Small collections*: share a few mods that belong together, for example a campaign with its translation and patches. Others
  find them under Community → Collections and add them to any playset in one go.
- Corruption campaigns no longer come with Total Warmaidens III or the mods that need it: it changes some of
  the same files, so faces could look broken (Miao Ying's above all). Your own playsets stay as they are.
- The app speaks German now (Settings → Language), and the Chinese translation was reworked.

Bugfixes:
- Total Warmaidens III's all-in-one pack no longer loads by itself when it is installed and another mod needs the resource
  packs; players reported that the game stopped on it while loading.
- A mod added from its page while its playset was open no longer gets lost with the next change to that playset.
- Slaanesh Expanded's visuals now come with the resource packs they need.
- Long mod names no longer run out of the box next to the load order.
- Community: all tabs fit into a small window.

## Notes for 0.8.3

**WH3 Lewd Mod Manager 0.8.3 – LoversLab's new download list. 18+ only.**

Bugfixes:
- LoversLab's download list shows each file's size and date next to its name; the app now finds the right file in it
  again and downloads it by itself (Khalida's Corruption) instead of asking you to pick one.

## Notes for 0.8.2

**WH3 Lewd Mod Manager 0.8.2 – downloads with two uploads of one file. 18+ only.**

Bugfixes:
- A LoversLab page that lists the same file twice no longer stops the automatic download: the app takes the newer one
  (Khalida's Corruption).

## Notes for 0.8.1

**WH3 Lewd Mod Manager 0.8.1 – credit for translators. 18+ only.**

- *Credit for translators*: whoever translates the app can be named. Give your name when you send a translation, or add,
  change or remove it later in Settings → Language, from the PC you sent it from. Players see "Translated by …" below the
  language.
- The app now speaks Korean (한국어), translated by a player. Pick it in Settings → Language.

## Notes for 0.8.0

**WH3 Lewd Mod Manager 0.8.0 – old mods start again. 18+ only.**

- *Repair for 9.0*: many mods from before game 9.0 stop the game while it loads, because one of their data tables still has
  the old format. The app now finds them, writes that table again from your own copy and loads it above the mod. The mod's
  file stays as it is, and the repair goes away by itself once its author updates the mod. It helped 13 of the 20 mods tried
  (they reach the main menu again, for example Formations 3); try a repaired mod in a new campaign first.
- ▶ Play asks before the game starts when such a mod is in your list: repair it, switch it off, or play anyway. If a repair
  was not enough, the app says so and offers to switch the mod off.
- The load order names mods the game does not start with, also ones the catalog does not know.
- The catalog now knows more than 80 pairs of mods whose units break together (bodies from one mod, animations from the other), for
  example minotaurs with Community Beastmen and Total Warmaidens III.

Bugfixes:
- A pack named like a copy ("x - Copy.pack", "x (1).pack") counts as the mod it is a copy of.

## Notes for 0.7.1

**WH3 Lewd Mod Manager 0.7.1 – a friend's playset stays theirs. 18+ only.**

Bugfixes:
- A friend's playset no longer offers *remove* on the mods the host added, and no row says *Added by you*: every mod
  shows that it comes from the host. The count above the list and the playset's line no longer mix in the host's own mods.
- Before a friend's start, mods that were just subscribed show as added.

## Notes for 0.7.0

**WH3 Lewd Mod Manager 0.7.0 – play with friends. 18+ only.**

- *Play with friends*: a playset gets a code (⚔ Play with friends in the playset's bar). Friends enter it on the start page
  under *Join with a code* and get exactly that playset – the same mods, files and load order – without it being
  published. When you change the playset, their app takes the change over before they start the game.
- Before a friend starts, their app compares their copies with yours: Workshop mods they have in an older version are
  downloaded again (unsubscribed and subscribed), missing Workshop mods are subscribed. When a copy still differs, you
  see it in your dialog with *Download it again here*, since yours may be the outdated one.
- You see who joined and whether they are ready; mods only you have (not in the catalog) are named, so you can send them
  the files.

## Notes for 0.6.4

**WH3 Lewd Mod Manager 0.6.4 – the window remembers. 18+ only.**

- The window opens where and how big you left it. The first start opens it big enough for the start page (maximized on
  a small screen).
- *Pick a look*: the first start shows all five looks to choose from, a click tries one.

## Notes for 0.6.3

**WH3 Lewd Mod Manager 0.6.3 – a bar that fits. 18+ only.**

Bugfixes:
- The bottom bar fits narrow windows: a long playset name is cut short, then hidden, and the menu shows only its icons;
  the window no longer gets a scrollbar of its own (it did in the exclusive looks with a long name).
- *Settings → Maintainer*: a supporter code just made counts at once (GitHub lists it a few seconds later).

## Notes for 0.6.2

**WH3 Lewd Mod Manager 0.6.2 – exclusive looks. 18+ only.**

- **Exclusive looks** in *Settings → Look*: *Astrolabe*, black and gold with small instrument details, for everyone who
  supported the app on Ko-fi (enter your code in *Settings → Supporter*), and *Exalted* for mod authors, now with
  small movements under the pointer too.

Bugfixes:
- *Community*: the tab with the players' shared lists is called *Full Playsets*.
- A download posted on Discord says that Discord shows the post only to members of its server, with a link to join it.

## Notes for 0.6.1

**WH3 Lewd Mod Manager 0.6.1 – moving mods works, better playsets first. 18+ only.**

- **Playsets from the community** are ordered by what speaks for them: "It worked" votes, how many players use them,
  how many had them running an hour without a crash, and how far their sharer played. A card shows "Played to turn 100"
  and the hour without a crash where the eye goes.

Bugfixes:
- *Load order*: dragging a mod by its grip moves it (in 0.6.0 it only selected the text of the rows); the list scrolls
  when you drag near its top or bottom.
- *Exalted* look: Continue on the start page stands level with the featured banner again, your banner below it.
- *Statistics*: the lists for maintainers are folded under one line.

## Notes for 0.6.0

**WH3 Lewd Mod Manager 0.6.0 – the Community: what is new in the scene. 18+ only.**

- **Community** is now the scene's showcase: *For you*, *Featured*, *New*, *Updated*, *Favourites* and *Playsets*.
  Featured shows new mods and new versions from the scene's best-known modders, and a pick now and then.
- **Featured on the start page:** a banner above "Who will you play?" changes every few seconds; ‹ › and the dots pick one.
- **♥ Recommend** a mod you like (one heart per mod); *Favourites* ranks mods by them.
- **★ Subscribe** to authors, factions, characters and themes: their new mods and versions come first in *For you*,
  and a card tells you about each one once. Your subscriptions stay on your PC.
- **For you** picks mods by your playsets and subscriptions and says why; *Not for me* hides one.
- **Statistics** has a tab of its own: what players play most, the catalog and the community in numbers, and how both
  grow over time.
- **Your contributions** lists what you sent, the rules you flagged and your own rules on one page; the playsets you
  shared stand on top of *Playsets*.
- **Sharing a playset** asks for your name (shown as "by …", or leave it empty), and what it is based on: its template,
  another one, or nothing – a list of its own.
- **Load order:** drag any mod by its grip to another place, also the template's mods. *Put back* or *Back to the
  recommended order* undoes it, *Share this order…* suggests the place to the catalog.
- **Continue** on the start page says before you play whether everything is installed, which mods have a new version,
  whether the game had a big update and how your last start went. ▶ Play is in the bottom bar on every page.

Bugfixes:
- Dialogs darken the whole window again.
- A playset's name reads as a heading, without a box around it.
- Sharing a playset no longer sends mods you switched off.
- A creator with several spellings of their name has one page (Kerberos, Less Is Good, Endo and others).

## Notes for 0.5.4

**WH3 Lewd Mod Manager 0.5.4 – a page for every creator. 18+ only.**

- A creator's name opens their page in the app: their mods in the catalog and buttons to their Steam Workshop,
  LoversLab profile and support pages (Patreon, Ko-fi, …). Exalted authors keep their own page, now with these buttons too.

Bugfixes:
- *♥ Support* next to a creator no longer gets cut off at the edge of a mod's page.

## Notes for 0.5.3

**WH3 Lewd Mod Manager 0.5.3 – Mods with more room. 18+ only.**

- *Mods*: a click on a mod opens its page over the list, so the list gets the whole width. The switch next to the
  sorting brings back the column on the right instead.

Bugfixes:
- *Mods*: the list of mods, the filters and a mod's details scroll again (since 0.5.0 they could not be scrolled).

## Notes for 0.5.2

**WH3 Lewd Mod Manager 0.5.2 – a small changelog. 18+ only.**

- **What's new:** after an update the app shows what changed – every version since the one you had, also when you
  skipped a few. *Settings* lists all versions next to the app's version (a click on the version in the title bar
  opens it).

Bugfixes:
- *Community → The app in numbers* says that it counts from app 0.5.0 on.
- A game that ended while the app sent its daily statistics could lose its "1 h without a crash" note.

## Notes for 0.5.1

**WH3 Lewd Mod Manager 0.5.1 – fresher numbers. 18+ only.**

- *Community → The app in numbers* and the "without a crash" counts now update every few hours instead of once a day,
  and show how many players use the app today.
- The first update that installs itself: if you have 0.5.0, it downloads in the background and installs when you close
  the app (or click *Restart now*).

## Notes for 0.5.0

**WH3 Lewd Mod Manager 0.5.0 – a new look, a start page, and updates that install themselves. 18+ only.**

- **The last version you download by hand:** from now on the app updates itself. A new version downloads in the
  background and installs when you close the app, or at once with *Restart now* (or a click on the version in the
  title bar). *Settings → Updates* turns it off. The portable version cannot update itself and keeps the card with the
  download page.
- **New design:** dark steel with ember accents, the app's own title bar, the menu at the bottom, and most views in three
  columns – list, the picked item, details.
- **Start page:** *Continue* starts the playset you played last with one click. *Who will you play?* shows Full Lewd
  Campaigns, Lewd Stories, Lewd Factions and Looks & Add-ons, every tile with its own picture; the search finds
  characters and mods to play with.
- **Looks:** Slaanesh reworked (silk, the game's Slaanesh mark, the Daemonettes banner), Exalted for mod authors, and three
  faction looks – Avelorn, Grand Cathay and Parchment – with the faction's mark taken from your game.
- **Languages:** *Settings → Language* picks a translation players made; *Help translate* lets you translate the app
  yourself and send it.
- **Playsets from mod makers:** a setup a mod author shares from the app stands first on the character's page and the
  start page, in gold with their picture.
- **Old copies in the data folder** (an old LoversLab pack next to its Workshop version) are found when the game stops on
  one and before *Play*, with an offer to move them to a backup folder.
- **Anonymous statistics** (on unless you turn them off): how many players had a list or mod running for an hour without
  a crash, downloads that broke, Workshop mods the catalog is missing, and how many use the app. No name, no Steam
  account, no folders, no clicks; numbers only from 5 players on. *Settings → Statistics* shows what was sent and deletes
  it. Fair share: who turns them off does not see these numbers either.

Windows: not code-signed, so SmartScreen or your browser may warn once (*More info → Run anyway* / *Keep*) – for the
last time, as later versions install themselves. Linux: the AppImage now comes with every release, under a plain name
(`WH3-Lewd-Mod-Manager-0.5.0-Linux-x86_64.AppImage`), and updates itself too. Make it executable (`chmod +x`, or *Properties → Allow
executing*) and start it; if the game starts without your mods, please say so on the LoversLab page or Discord and
include `~/.config/wh3-lewd-mod-manager/launch.log`.

## Notes for 0.4.2

**WH3 Lewd Mod Manager 0.4.2 – fixes for mod authors. 18+ only.**

- Authors whose names are written in Chinese, Korean, Japanese or other non-Latin letters are told apart correctly.
- Claiming your mods yourself: put the code in your Steam profile’s summary or a public Workshop item. LoversLab and Nexus Mods
  pages cannot be read by the app; authors whose mods are only there get an invite with a key.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*). Linux: this release carries a new AppImage of the "Potentially Shitty Vibecoded Version" (beta), the first since 0.2.4, with everything up to 0.4.2. Make it executable (`chmod +x`, or *Properties → Allow executing*) and start it. Nobody has played with it on Linux yet: if the game starts without your mods, or not at all, please say so on the LoversLab page or Discord and include `~/.config/wh3-lewd-mod-manager/launch.log`.

## Notes for 0.4.1

**WH3 Lewd Mod Manager 0.4.1 – mod authors edit their playsets. 18+ only.**

- **For mod authors:** the playsets you made or that are built around your mods are yours to edit – load order, which files,
  what to recommend or leave out, "Good to know" notes, the text. In other people's lists you can change the entries of your own
  mods (their files, take them out, add a note), and swap old files of a mod for its current ones in every list at once.
- **For players:** when the makers of the playset your profile is built on change it, the profile keeps playing the list as it
  was and asks you first: *Take the changes over* or *Keep my list* – nothing changes mid-campaign without you deciding.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.4.0

**WH3 Lewd Mod Manager 0.4.0 – mod authors in charge of their own mods. 18+ only.**

- **For mod authors:** with an author key (from the maintainer, or claimed yourself with a short code on one of your mod pages)
  the new **Your mods** tab lets you correct everything the app says about your mods – versions and packs, requirements,
  conflicts, load order, warnings, game settings, support links – and your word wins over what was collected from forums.
  - **New version?** Publish it as always, then enter the link in the app; players with your mod in a profile get a short note.
  - **Quick questions:** the app asks only what it is unsure about ("Does your mod need X?") – yes, no or "I don't know".
  - Decide on what players report about your mods (flagged rules, hints, shared fixes), and write your own page with your links.
  - **Exalted:** authors get a look of their own – their war banner in their colour, their picture, their works behind it,
    iron and parchment – and the title "Exalted" next to their name everywhere in the app.
- **For players:** "✦ Exalted" next to an author who looks after their mods here opens their page; playsets show who manages them;
  a card tells you when the author of a mod in your profile releases a new version.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.3.1

**WH3 Lewd Mod Manager 0.3.1 – small fix. 18+ only.**

- A profile made in Play from a community setup no longer repeats the character in its name ("Alarielle – Alarielle – Everything");
  setups already shared with such a name are shown with it once.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.3.0

**WH3 Lewd Mod Manager 0.3.0 – game settings and hints from players. 18+ only.**

- **Game settings a mod needs:** some mods only look right with a certain graphics setting – Total Warmaidens III needs
  *Unit Detail* on *Ultra*, or its models stretch and lose textures. The install step now reads your game's settings and
  shows what a profile's mods need; *Set it for me* changes just that setting (only while the game is closed).
- **Hints from players:** every mod page has *Hints from players* and *Leave a hint…* – a load-order trick, a setting, what a mod
  works with. No account needed. Hints show for everyone within a day, marked as not checked until a maintainer has looked at
  them; mark them *Helpful*, or *Report* the bad ones. A game setting hint that is checked or that enough players find helpful
  becomes part of the settings check.
- *Your shared setups* (Community) works again: setups shared since 0.1.3 were sent but not remembered by the app.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.2.9

**WH3 Lewd Mod Manager 0.2.9 – no more database stop from the wrong Community Beastmen version. 18+ only.**

- A mod that needs one exact version of another mod now gets exactly that version. Before, the app counted any installed
  version as good enough: with only the Light version of Community Beastmen installed, *Beastmen – Extended* started with
  the Light pack, and dd_bst (Community Beastmen slaves for Marks of the Wild), which needs the full version, stopped the
  game while loading. Now the install step asks for the full version and the game starts with it. (Thanks for the report!)

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.2.8

**WH3 Lewd Mod Manager 0.2.8 – mod lists of the WH3 Mod Manager can be imported again. 18+ only.**

- *Bring it from another launcher*: newer versions of the WH3 Mod Manager (2.33 and later) save their mod lists in a new
  way, so the app showed none of them. It reads both the old and the new way now: the current list and every preset.
  Its newer lists name only the pack files, so the app takes each mod's Workshop item from the mods you have installed.
  (Thanks for the report!)

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.2.7

**WH3 Lewd Mod Manager 0.2.7 – installed mods are recognised again. 18+ only.**

- A Workshop mod that the catalog knew twice (a tool the community lists name, and the same mod suggested by a player) now
  shows as installed once you have it. Rotate Lords and Heroes kept asking to *Subscribe* although it was there. (Thanks
  for the report!)
- Mods players suggest from the app get their pack names, so the app recognises them right away.
- A mod for which 3 or more players reported that the game stopped while loading its data is no longer suggested,
  unless a launch test since the last big game update reached the main menu with it.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.2.6

**WH3 Lewd Mod Manager 0.2.6 – mods nobody can get any more. 18+ only.**

- When a mod's Workshop item and pages are gone (its author removed it), the app no longer offers it, nor a mod that
  needs it – such a mod cannot work. In a profile the gone mod shows as *gone* instead of *not installed*, it no longer
  counts as missing, and the mod that needs it says so with a *Switch it off* button. (Thanks for the report about Dead's
  Kislev Units and Pretty Reindeer Riders!)
- The catalog notices removed Workshop items by itself from now on.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.2.5

**WH3 Lewd Mod Manager 0.2.5 – the catalog stays current while the app is open. 18+ only.**

- The app now asks for a new catalog every two hours instead of once a day, also while it stays open. A newer catalog
  (new setups players shared, votes, fixes and corrected rules) replaces the shown one without a restart. It is only
  downloaded when it changed.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux: the current Linux version (the "Potentially Shitty Vibecoded Version", beta) is the AppImage of
[0.2.4](https://github.com/Platinphoenixx/wh3-lewd-mod-manager/releases/tag/v0.2.4).

## Notes for 0.2.4

**WH3 Lewd Mod Manager 0.2.4 – a fix for the mod search on Play. 18+ only.**

- *Play with a mod…*: the list of mods found lay behind the *Continue* cards, so a hit was hard to see or click. It lies
  on top again.
- The app reads the game's version straight from the game's own file instead of asking Windows' PowerShell for it.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

Linux (the "Potentially Shitty Vibecoded Version", beta): the AppImage below, added afterwards with a fix. In 0.2.3 the
Linux version could not unpack .zip and .7z downloads, so most Nexus files and many LoversLab files were not
installed and their download window just closed. That works now. Thanks for the report! If the app still closes or
something is not installed, send `~/.config/wh3-lewd-mod-manager/queue.log`.

## Notes for 0.2.3

**WH3 Lewd Mod Manager 0.2.3 – fewer false "missing" and "old" hints. 18+ only.**

- A mod a list names in one version no longer shows as missing when you have another version of it installed – for
  example Ensign Loi from the Steam Workshop in a list that names the LoversLab copy. The game loads the version you have.
- A mod that changes game data and is older than the last big game update is no longer marked in the load order when the
  catalog's launch test has reached the main menu with it since that update.

Windows: not code-signed, so SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

**New: a Linux version to test – the "Potentially Shitty Vibecoded Version" (beta).** Take the `.AppImage` below, make it
executable (`chmod +x`, or *Properties → Allow executing*) and start it. Start the game once from Steam with Proton first,
so Proton sets it up; the app then starts it with the Proton Steam uses for the game (*Settings → Proton* shows which and
lets you choose another). Nobody has played with it on Linux yet: if the game starts without your mods, or not at all,
please say so on the LoversLab page or Discord and include `~/.config/wh3-lewd-mod-manager/launch.log`.

(The AppImage was added to 0.2.3 afterwards. Later releases carry one only when the Linux version was rebuilt; the
others get one line instead: "Linux: the current Linux version is the AppImage of <version>.")

## Notes for 0.2.2

**WH3 Lewd Mod Manager 0.2.2 – smoother profiles, a better mod search. 18+ only.**

- Typing a profile's name no longer lags.
- The *Profiles* tab opens the profile you had open last, also after coming back from another tab or a restart.
- Your profiles can be sorted: *Last used* (the default, with "used today", "used 3 days ago" …), *Name*, or *Your order* –
  drag a profile to its place.
- *Add a mod of your own*: a name typed there finds mods with a missing or extra plural "s" ("OvN Lost Worlds"), says which
  pack a mod was found by when it is one of several in a bundle, and the hits' names and bigger pictures open their details.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.2.1

**WH3 Lewd Mod Manager 0.2.1 – a fix for the Slaanesh look. 18+ only.**

- In the Slaanesh look, a mod's page opened behind the list instead of on top of it. It opens on top again, as in
  the Bronze look.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.2.0

**WH3 Lewd Mod Manager 0.2.0 – a Slaanesh look, and the app names the mod when the game stops while loading. 18+ only.**

- **A Slaanesh look.** Rose and lilac instead of bronze, silk in the background, the Prince's mark at the headings,
  pictures from Slaanesh mods (a banner on *Play* and one in the corner, credited to their mods) and a few headings in
  the Dark Prince's voice. The app asks once whether you want to try it; switch any time in *Settings → Look of the app*.
  The mark is read from your own game installation; nothing of the game is shipped with the app.
- When a game the app started stops while loading its database ("crash to database"), the app reads the game's own
  report and names the mod of your profile it came from – and whether you switched it on after the last start that
  worked. *Switch it off and play again* does that in one click.
- The load order keeps the hint until the next start: the mod's row is marked, with the table and entry the game named.
  *Report it to the catalog* sends that report (you see the text first); once 3 or more players report the same stop,
  the catalog shows it as a known problem of the mod.
- The *Support on Ko-fi* button in the one-time thank-you bubble sat a little too high; it is in line now.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.11

**WH3 Lewd Mod Manager 0.1.11 – a one-time thank-you. 18+ only.**

- After a game the app started ends cleanly – at least 20 minutes played, quit normally, no mod failed – a small bubble
  under *Support this app* asks once whether the app saved you time and points to Ko-fi. It never comes again, whatever
  you click. When the app asks "Did it work?" after the same game, the bubble only follows an "It worked".

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.10

**WH3 Lewd Mod Manager 0.1.10 – see how big downloads are doing. 18+ only.**

- Every download window (LoversLab, Nexus Mods, the LoversLab queue) shows the running download on top: percent, how much
  of how much, speed and time left; the window title and its taskbar button show it too.
- After a minute without data a hint says so: keep the window open, it goes on by itself – and if nothing moves for five
  minutes, download the file in your browser and drop it onto the app window.
- The LoversLab queue no longer gives up on a big file after 15 minutes while data is still coming; only a download that
  got nothing for 10 minutes is stopped.
- No more empty white window while LoversLab answers: the queue says it is opening LoversLab. A page that does not load
  says so, with *Reload* and *Open in your browser*.
- The download windows write what they do to `queue.log` in the app's data folder, for finding out why one did not work.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.9

**WH3 Lewd Mod Manager 0.1.9 – details in Play's choices, no gameplay surprises in the big sizes. 18+ only.**

- *Play*: every mod in the "Which of these do you want?" step has a *details* link (its picture opens it too), so you can
  read what a mod you don't know does before you keep or untick it.
- From the catalog (no app update needed): *Bestial Gunners – Guns for Beastmen!* is no longer part of the Beastmen list's
  sizes. It rearms the whole faction with guns, and a player saw deformed models and an ammunition bar on melee Ungors
  with it; it stays available as a suggestion in the editor, with that note.
- The same goes for every list: the bigger sizes (Extended, Everything) no longer add gameplay mods – units, new lords and
  heroes, overhauls, skill trees – just because they fit the faction. Such a mod comes along only when the list's own mods
  or its community recommend it, community lists for the character use it, or it is made for the character; the editor
  still suggests the others.
- Profiles: once you picked a look for a character (another Morathi look instead of the list's), the suggestions no longer
  offer further looks that would only replace your pick. Looks for the list's own skins stay a choice.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.8

**WH3 Lewd Mod Manager 0.1.8 – no more closing the app by mistake. 18+ only.**

- A mod's page closes with **← Close** at its top left, away from the window's own × in the corner.
- A picture opened large has its own **Close picture** button right below it (a click anywhere still closes it too).
- **Esc** closes what is open on top: the picture, then the mod's page, then a dialog. While you type in a field, Esc stays
  with the field, so nothing you wrote is lost.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.7

**WH3 Lewd Mod Manager 0.1.7 – back button, get mods from the catalog, find mods in a profile. 18+ only.**

- **Back and forward:** the mouse's side buttons (and Alt+← / Alt+→) go back to where you were – the tab, a character's
  page and step in Play, the profile and its step, an open mod.
- **Catalog:** every mod has its own button. *Subscribe* for Steam Workshop mods, *Download* for LoversLab and Nexus Mods
  (in the app's own window, with your login), *Open post* for Discord files. What the mod needs comes along
  ("+ 2 it needs").
- **Add to profile ▾** next to it lists your profiles and says how the mod fits each: already in it, fits (and what comes
  along), the setup avoids it, conflicts with …, another character's campaign. *Add* puts it in the profile; the notice
  takes you to the install step. *New profile with this mod…* starts Play with it.
- **Profiles:** a search field below the steps finds a mod in the profile by its name or pack file – in the load order,
  the install list and the choices.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.6

**WH3 Lewd Mod Manager 0.1.6 – a new app by the same maker. 18+ only.**

- *Play* shows a small card for the **Stellaris Lewd Playset Builder** (alpha), the same kind of app for Stellaris,
  with a link to its LoversLab page. Click × and it stays away.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.5

**WH3 Lewd Mod Manager 0.1.5 – find a mod by its name. 18+ only.**

- *Add a mod of your own* (profile editor, step 1) now takes a mod's name as well as a Workshop link. Typing a name
  shows where that mod is: already in the profile (or switched off there – *Switch on*), among your installed mods
  (*Switch on*), or in the catalog (*Add*). It also finds a mod by its pack file name, and ignores case and
  punctuation ("grandolphs" finds "Grandolph's"). If the mod is not there, a link opens the Steam Workshop search
  for that name; paste the mod's link back into the field.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.4

**WH3 Lewd Mod Manager 0.1.4 – Azazel in Play. 18+ only.**

- *Play as* now has **Azazel**: the Chaos route of Azazel's Realm (Readman's list and KPW's quick list) is her own
  character page instead of hiding in the *Chaos lords* theme. Her card also names the lords these lists play
  (Archaon, Be'lakor, a Daemon Prince) – the same goes for every character whose lists also play other lords.
- Lords' names follow the game's spelling everywhere (Be'lakor, N'Kari).

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.3

**WH3 Lewd Mod Manager 0.1.3 – see what your shared lists do. 18+ only.**

- *Play*: once players vote for a shared setup, the most popular one (at least 10 "it worked", more than "it didn't")
  stands as a fifth card next to the four sizes – *Community favourite* – and is chosen like one.
- *Community → Your shared setups*: every list you shared, with how many players said it worked or didn't (and why),
  how many use it, and whether a maintainer looked at it. *Edit your notes…* changes its name and words later.
- *Sent contributions* now say what became of them: in the catalog, waiting, or not added (with the reason); flagged
  rules say whether they were retired or kept.
- A *News* card at start tells you when something changed: your setup is in Play, more players said it worked, your
  suggestion was added.
- Importing a list from another launcher: when it plays another character than its closest template (Miao Ying through
  ATB), that character is kept and used when you share it.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.2

**WH3 Lewd Mod Manager 0.1.2 – shared setups show up faster. 18+ only.**

- *Share your setup*: a setup with mods the catalog does not know appears within a day too, marked as *not reviewed*
  until a maintainer has looked at it, instead of waiting for that check. Its page says so; the votes show how it
  played for others.
- The catalog side changed as well (no app update needed for it): suggested mods that link to Steam, LoversLab or
  Nexus Mods are added on their own, and a rule enough players flagged as wrong falls by itself once the lists that go
  against it played well.

Windows only. Not code-signed: SmartScreen or your browser may warn once because the app is new
(*More info → Run anyway* / *Keep*).

## Notes for 0.1.1

**WH3 Lewd Mod Manager 0.1.1 – small fixes. 18+ only.**

- *Share your setup*: mods you added to a list by hand are now shared with their pack files. 0.1.0 sent their names
  instead; the catalog repairs setups shared that way, so nothing you already shared is lost.
- *Play*: *Themes* now come before *In the game's own campaign*.

The catalog keeps updating itself as before (new since 0.1.0, among others: Kerberos' Alarielle-Morathi expansion for ATB,
launch-tested with the Alarielle early game list). Windows only. Not code-signed: SmartScreen or your browser may warn
once because the app is new (*More info → Run anyway* / *Keep*); no antivirus engine on VirusTotal flagged 0.1.0.

## Notes for the first release (0.1.0)

**WH3 Lewd Mod Manager 0.1.0 – first public version. 18+ only.**

One place for the lewd mods of Total War: Warhammer III, scattered across LoversLab, the Steam Workshop, Nexus Mods
and Discord: what each mod does, what it needs, what it does not go with, and a list that starts.

**Pick and play**
- *Play*: pick a character or a theme, then how much you want – Essentials, Full campaign (recommended), Extended or
  Everything – and the app walks you through the choices with pictures: her look, the army's look, add-ons, heroes.
  It says what vouches for each size (played by its author, launch-tested) and saves an ordinary profile you can
  change at any time.
- Where options go together (an army pack with a few extra units), you can tick several; where they exclude each
  other, the card says why ("both dress the same units").
- Mods whose look changes as a campaign goes on (Alarielle's eight stages, Lazy's corruption stages) are told apart
  from a look that only lasts until the first stage.
- Lords no mod makes playable (the Sisters of Twilight, Repanse, Neferata, Hellebron, Teclis …) in their own
  campaign: their look, the army's look and the add-ons that work in any campaign. *Good to know* says what a mod
  does when you play one of its ladies yourself.
- *Play with a mod…*: search a mod by name or link and see every setup it belongs to or fits; a mod the game does not
  start with offers the setups without it and the fixes players shared.

**Install and launch**
- Workshop items are subscribed through Steam; LoversLab and Nexus Mods files are downloaded in the app's own window
  with your login (the missing LoversLab files of a profile in one go); the window says which file to take.
- *Files you already have*: packs and archives in your Downloads (or folders you choose) are found and installed
  instead of downloaded again.
- Old copies that would shadow a newer version are moved to a backup folder. The game starts with exactly the
  profile's load order, loading only the version you chose when a mod comes in several.
- Every template and every size Play offers was launch-tested with game version 9.0.5 (2026-11-14/15): all 37 templates
  and 143 of 144 Play profiles (every size plus random choices) reach the main menu. The one that did not carried a mod
  part that no longer starts with the current game (the Miao Ying part of Miaoying(tit) & Katarin(tit)); it is now marked
  and never offered.

**Your own lists**
- Import a list that works for you from the CA launcher or the WH3 Mod Manager: it stays as you played it, the
  *Check* tab says what the catalog would warn about and why, *Ideas* suggests other looks and add-ons that fit.
- Your own mods (packs the catalog does not know) are read and placed in the load order with a reason.
- *Fill this profile*: lewd and general mods that fit, ranked by what ties them to your list; a reskin says which
  look in your list it would replace.

**Community**
- Share a setup that works for you; after a session, one click says whether it worked. The best rated setups show up
  on the character's page.
- Flag any rule you know to be wrong; three players flagging it mark it as disputed, and a maintainer decides.
- Suggest a mod, a correction or a fix for a mod that does not start – no GitHub account needed.
- *Made by*: who made what in each list, with their support pages.

**When something goes wrong**
- After a game session, script errors are shown per mod (known harmless ones apart), with a ready-made report for the
  modder; your user name and folders are removed from it.

The catalog updates itself (at most daily); a new app version is announced in the app, nothing updates by itself.
Windows only. Not code-signed: SmartScreen may ask once (*More info → Run anyway*).
