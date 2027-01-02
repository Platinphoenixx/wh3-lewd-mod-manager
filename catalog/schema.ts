/**
 * Shape of catalog/catalog.json.
 *
 * The catalog is curated from LoversLab, the Lewdhammer wiki and the Discord server
 * (see docs/DEVELOPMENT.md). The app only reads it; everything it knows about mods that it
 * cannot see in the installed .pack files comes from here.
 *
 * Load-order convention (same as the launcher and wh3mm): a mod higher in the list is
 * loaded later and wins conflicts. "above" in this file always means "higher priority".
 */

export interface Catalog {
  schemaVersion: 1;
  generatedAt: string; // ISO timestamp of the last curation run
  sources: SourceRun[];
  mods: Mod[];
  /** Mods referenced by catalog entries but not part of the lewd scene (SFO, MCT, UI mods...). */
  external: ExternalMod[];
  /** Global load-order tiers, lowest priority first. Mods pick one via Mod.tier. */
  tiers: Tier[];
  /** Free-form knowledge that does not belong to one mod (wiki rules, Discord FAQ...). */
  notes: Note[];
  /** Ready-made mod lists from the community, the starting point of the profile wizard. */
  presets: Preset[];
  /**
   * Small collections players shared (a few mods that belong together, for any playset): like a shared setup, but for no
   * character. Kept apart from `presets`, where apps before 0.9 would look for the character they play.
   */
  collections?: Preset[];
  /** Per-character guides (KPW's link lists): required DLC, campaign type, what to get. */
  campaignGuides: CampaignGuide[];
  /** Major game updates, newest first (from the game's Steam announcements; hotfixes excluded). */
  gameUpdates?: { date: string; title: string }[];
  /**
   * Rules players flagged as wrong, by rule id ("conflict|mod:a|mod:b"): only those 3+ players flagged or a maintainer
   * decided (a retired rule is already out of the catalog's relations; the app no longer shows it).
   */
  ruleFlags?: Record<string, RuleFlag>;
  /**
   * Mod authors who are admins of their own mods in the app (curator/authors.json: a key, claimed with a code on their mod
   * page or handed out by a maintainer). Their page in the app: a few words of their own and their links.
   */
  authors?: AuthorProfile[];
  /** What the apps counted anonymously (relay/stats.js → raw/stats.json; numbers from 5 players on, downloads from 3). */
  stats?: CatalogStats;
  /**
   * The scene (curator/scene.py): lewd modders by reach (Workshop subscribers, LoversLab and Nexus downloads of their
   * catalog mods); `big` marks the big names (the most reached and every Exalted author), whose new mods and versions
   * are featured.
   */
  scene?: SceneAuthor[];
  /**
   * Community fixes as recipes (Modding → Recipes; curator/recipes.py): what each is for and how players rate it. The recipe itself is
   * recipes/<id>.json next to the catalog; the app fetches only those for mods the player has.
   */
  recipes?: CommunityRecipe[];
  /** Rules for mods that do not go together as they are (Modding → Recipes; curator/mod_rules.py). They hold only names, so they are here as a whole. */
  rules?: CommunityRule[];
}

/** A mod a rule is about: its key as profiles use it ("mod:…", "external:…", "steamId:…", "pack:…"). */
export interface RuleMod {
  key: string;
  name: string;
  /** Only for this version: packs of it by name and size. Without: any version. */
  packs?: { file: string; size: number }[];
}

export interface RuleRows { file: string; keys: string[] }

/** Other values for one row of a table (by its key), or another text for a key of a .loc file (`{ text: … }`). */
export interface RuleSet { file: string; key: string; values: Record<string, string> }

/** What is taken out of one pack, or changed in it. */
export interface RuleTake {
  pack: string;
  /** Paths as the pack has them, with "/"; one that ends in "/" means everything below it, also what an update adds. */
  files?: string[];
  /** Rows of a table (by their key) or texts of a .loc file. */
  rows?: RuleRows[];
  /** Values of its rows that are to be others: field → value, as the app shows them ("yes"/"no", "" for none). */
  set?: RuleSet[];
  /** Whose version counts instead, where it is not simply the next one: path → a pack's name, or "" for the game's own. */
  use?: Record<string, string>;
  /** Packs it declares as required and shall not any more (the game loads those from its data folder by itself). */
  needs?: string[];
}

export interface ModRule {
  id: string;
  /** "any": one of `mods` is enough. */
  when: { mods: RuleMod[]; any?: boolean; not?: RuleMod[] };
  take: RuleTake[];
  /** With it the mods go together: the catalog's conflicts between them count no more. */
  solves?: boolean;
  /** What it solves, in the words of who made it. */
  what: string;
  by: string;
  /** Made with this mod author's key (AuthorProfile id). */
  author?: string;
  at: string;
  /** Game version it reached the main menu with. */
  game?: string;
  /** Ids of its earlier versions, the newest first: what a player chose for one of them holds for it too. */
  replaced?: string[];
}

/** A rule as the catalog has it. */
export interface CommunityRule extends ModRule {
  issue?: number;
  votes?: { up: number; down: number };
  /** The votes of a rule no mod author stands for: only offered, so apps before 1.6 must not read them as `votes` (curator/mod_rules.py). */
  offerVotes?: { up: number; down: number };
  uses?: number;
}

/** How many files of each kind a recipe changes. Tables and texts cannot run anything; the rest is looked at first. */
export interface RecipeKinds { tables?: number; texts?: number; scripts?: number; ui?: number; other?: number }

export interface CommunityRecipe {
  id: string;
  /** The catalog mod it repairs, when the catalog knows it. */
  mod?: string;
  modName: string;
  /** Who sent it, shown as "Community fix, submitted by …". */
  by: string;
  /** Sent with this mod author's key (AuthorProfile id). */
  author?: string;
  /** What it fixes, in their words. */
  what: string;
  /** Game version it reached the main menu with. */
  game: string;
  /** The packs it is made from, by name and size: it fits exactly this version of the mod. */
  packs: { file: string; size: number }[];
  kinds: RecipeKinds;
  /** Size of the recipe in bytes. */
  size: number;
  at: string;
  /** Without it the game stops while loading the mod; else it repairs something inside the game. */
  stops?: boolean;
  /** It changes more than tables and texts, and a maintainer or the key of a mod author stands for it. */
  checked?: boolean;
  /** Its GitHub issue: open while the fix is offered. */
  issue?: number;
  /** Start of the SHA-256 of recipes/<id>.json. */
  sha: string;
  votes?: { up: number; down: number };
  /** Players who used it. */
  uses?: number;
  /** The mod was updated after it was made. */
  ended?: boolean;
}

export interface SceneAuthor {
  name: string;
  /** Their Exalted author id, when they have a key. */
  id?: string;
  /** Every spelling of the name in the catalog. */
  names: string[];
  reach: number;
  mods: number;
  big?: boolean;
}

/** Players per game version ("9.0.6" → 37). */
export type GameCounts = Record<string, number>;

export interface CatalogStats {
  /** The day counted up to (today when the app fetched the numbers fresh from the relay). */
  day: string;
  /** Installs that used the app today so far, yesterday, and in the 7 and 30 days up to the day. */
  active: { today?: number; yesterday: number; week: number; month: number };
  /** Players per day, the last 90 days (days with 5 players or more). */
  daily?: { day: string; players: number }[];
  /** What the installs of the last 30 days used last (smaller groups as "other"). */
  app: Record<string, number>;
  os: Record<string, number>;
  lang: Record<string, number>;
  game: Record<string, number>;
  /** Players who had it running an hour or more without a crash: mods by id, Play sizes ("<subject>:<size>"), shared setups. */
  played: { mods: Record<string, GameCounts>; tiers: Record<string, GameCounts>; setups: Record<string, GameCounts> };
  /** Downloads that failed for several players in the last 14 days. */
  broken: { mod: string; source: string; kind: string; players: number; last: string }[];
  /** Workshop items the catalog does not know, from 5 installs on, with the templates they load with. */
  gaps: { steamId: string; players: number; presets: Record<string, number> }[];
}

export interface AuthorProfile {
  id: string;
  /** The name shown; `names` are all spellings of it in the catalog (LoversLab, Steam …). */
  name: string;
  names: string[];
  since?: string;
  /** How many catalog mods are theirs. */
  mods: number;
  bio?: string;
  links?: { label: string; url: string }[];
  /** Their support pages as they title them: they stand for the links found on their mods' pages. */
  support?: { platform: string; url: string }[];
  /** Their picture: their own choice, else their public Steam or LoversLab profile picture (raw/author_pictures.json). */
  picture?: string;
  /** Their banner's colour in the Exalted look (#rrggbb): their own choice, else one picked by their id. */
  color: string;
  /** Pictures of their works for the banner and the background of the Exalted look. */
  images?: string[];
}

/** A small question the catalog asks a mod's author (answered yes, no or "I don't know"; Your mods tab). */
export interface AuthorQuestion {
  id: string;
  kind: "requires" | "version" | "compatible";
  text: string;
  /** Why the catalog asks. */
  why: string;
  target: ModTarget;
  pack?: string;
}

export interface StageLook {
  character: string;
  stages?: number;
  /** Its own model from the first turn: a reskin of the character never shows, so none is offered. */
  fromStart?: boolean;
  /** Mods that also replace the stage models, or that are no look of hers: they get no "until her first stage". */
  exempt?: string[];
  /** Mods that also change some textures the stages use. */
  partly?: string[];
  /** A picture of the stages. */
  image?: string;
}

export interface RuleFlag {
  /** Players who flagged it (one per install); set from 3 on. */
  flags?: number;
  /** retired = the rule is gone; kept = it stays, `answer` says why; changed = it stays, `answer` is its new reason. */
  decision?: "retired" | "kept" | "changed";
  answer?: string;
  date?: string;
  /**
   * "players": retired without a maintainer – enough flags, and the voted lists that go against the rule mostly worked.
   * "author": decided by the mod's author (Your mods tab).
   */
  by?: "players" | "author";
  /** The templates whose votes counted for `by: "players"`. */
  lists?: string[];
}

export interface CampaignGuide {
  character: string;
  campaigns?: ("IE" | "IEE" | "RoC")[];
  dlc: { name: string; why?: string; required: boolean }[];
  notes: string[];
  /** Mods the guide lists, in its order. */
  /** url: download location outside Steam/LL (Discord message, MEGA...). */
  entries: { name: string; target?: ModTarget; optional?: boolean; note?: string; url?: string }[];
  source: { type: "discord"; url: string; author?: string };
}

/**
 * A complete, ordered mod list someone in the community tested for one campaign,
 * e.g. Readman's .twmods lists from #many-modlist-methods.
 */
export interface Preset {
  id: string;                 // e.g. "readman-alarielle-early"
  name: string;
  /** Mod authors (AuthorProfile ids) who made the list or whose mod it is built around: "Managed by". */
  managedBy?: string[];
  playAs: string[];
  /** Campaigns are played in phases; "late" lists must only be switched to mid-campaign. */
  phase: "early" | "late" | "any";
  /**
   * tested  = a complete list someone played with (load order tested),
   * guide   = a community guide's list (e.g. KPW's per-character docs; order as in the guide),
   * derived = generated from a mod's own page: the mod plus everything it requires, ordered by tier,
   * community = a list a player shared from the app (see `community`),
   * vanilla = a legendary lord played in the game's own campaign: no mod is needed, the list is what fits the lord.
   */
  origin: "tested" | "guide" | "derived" | "community" | "vanilla";
  /** A small collection (Catalog.collections), not a character's playset. */
  kind?: "collection";
  /** The factions (catalog tags, e.g. "wood elves") the lord leads; mods for them fit the list. */
  factions?: string[];
  /** The DLC the lord comes with, if any. */
  dlc?: string;
  phaseNote?: string;         // e.g. "switch only from corruption stage 5 on"
  /** English Markdown: what this campaign is about, what the list contains, how to play it. */
  description?: string;
  /** One line for its size card in Play, when the size is more than "a bigger list" (work/preset-desc.json). */
  pitch?: string;
  /** Its author asks to play the list as it is before adding to it: no choice in Play is selected at first. */
  asIs?: boolean;
  /**
   * The list of the author whose campaign the character plays, shared with their key: one of the sizes Play offers, marked
   * as theirs, no community list (the build decides it). `recommended`: they want it recommended instead of the app's own size.
   */
  official?: true;
  recommended?: boolean;
  /** The picture its makers chose for it (an https address); a character's tile and page show it first. */
  picture?: string;
  highlights?: string[];
  /** Mod ids whose images represent this preset (the app shows their covers). */
  coverMods?: string[];
  source: { type: "discord" | "loverslab" | "wiki" | "steam" | "derived" | "community"; url?: string; file?: string; author?: string; date?: string };
  /** In load order as given by the source: first entry = highest priority. */
  entries: PresetEntry[];
  /**
   * Changes the curator made to the source list because packs got newer versions since it was made
   * (moved to Steam, merged into one pack, fixed re-uploads). to = new pack file, or "removed".
   */
  modernized?: { from: string; to: string; note?: string }[];
  /**
   * A list about a group or subject rather than one character (e.g. "Daemons of Slaanesh"): the app shows it by
   * its name on the start page, at its depth. Lists without it belong to their first playAs character.
   */
  theme?: string;
  /**
   * How much lewd content the list brings, where the app's own rule (setups.ts `depthOf`: campaign and progression mods
   * in its lists) would say otherwise; from preset-desc.json. "none": no adult content (yet) – not on the start page,
   * only found by searching.
   */
  depth?: "full" | "story" | "faction" | "looks" | "none";
  /** A template that was a mistake but may be what a playset builds on: kept for those, offered nowhere (manual.json `retiredTemplates`). */
  retired?: boolean;
  /** Whom the playsets on a retired template play (`playAs` stays empty, so older apps do not offer it). */
  retiredAs?: string[];
  /**
   * curator/launch_test.py started the game with exactly this list's packs (only kept while the list still has
   * the same packs): "main menu" = the game loaded every mod.
   */
  launchTest?: { result: string; game: string; date: string };
  /**
   * A community setup's own understanding of its mod, from the community's channel: what it recommends with it (the
   * app adds these first) and what runs against the setup's point (never suggested), each with the reason.
   */
  recommends?: { target: ModTarget; note?: string }[];
  avoid?: { target: ModTarget; note: string }[];
  /** What a mod does in this setup that a player should know before choosing it ("Good to know"): a lady you play yourself counting as won over. */
  tips?: { target: ModTarget; text: string; by?: string }[];
  /**
   * Changes the playset's makers (or a mod's author, for their own entries) made in the app, newest last (at most 5): when,
   * who, what changed in a few words, and the entries before. A profile older than a change keeps playing the entries
   * before it until its player takes the change over or keeps their list (Profile.templateSeen / templateKept).
   */
  authorChanges?: { date: string; by: string; summary: string[]; before: PresetEntry[] }[];
  /** Players who played it with the app: "it worked" / "it didn't" (one vote per install; counted daily) and why it did not. */
  votes?: { up: number; down: number; reasons?: Record<string, number> };
  /** Players who made a profile from it in Play (one per install; counted daily). */
  uses?: number;
  /**
   * A shared setup: the template it was built on, how far the sharer played, the game version, own packs by name.
   * `reviewed: false`: it has packs the catalog does not know and no maintainer has looked at it yet (shown anyway).
   * `corrected`: a maintainer changed its shown name or character (community.json setupEdits).
   */
  community?: { base?: string; far?: string; game?: string; own?: string[]; reviewed?: false; corrected?: true };
}

export interface PresetEntry {
  pack: string;
  steamId?: string;
  /** Catalog mod or external this pack belongs to, when known. */
  target?: ModTarget;
  from: "steam" | "download";
}

export interface SourceRun {
  source: "loverslab" | "steam" | "wiki" | "discord";
  fetchedAt: string;
  detail?: string; // e.g. which Discord channels were read
}

export type ModKind =
  | "framework"    // shared base others build on (Lazy's Corruption Framework, Generic framework)
  | "campaign"     // adds a playable story / "play as X"
  | "progression"  // corruption stages for a character, usable in several campaigns
  | "reskin"       // model/texture replacement, usually variant-selector based
  | "units"        // new units / lords / heroes
  | "submod"       // extends or tweaks another mod
  | "patch"        // compatibility or bug fix between mods
  | "translation"
  | "assets"       // shared asset packs without gameplay
  | "utility"      // console, MCT, debug tools...
  | "collection";  // a Steam collection; its items are "requires" relations


/** The start page's lead for a featured mod: what is new in a few words, who one plays and who else can be played. */
export interface Headline {
  title: string;
  /** Whose page in Play its button opens (a playAs name). */
  character: string;
  /** What to pick in the game, one line each ("Pulvis Libinde": "Libinde's Rebels, Dark Elves"). */
  also?: { name: string; note: string }[];
  /** Mods (ids, its maker's other work) that alone turn with it in the start page's banner while it leads. */
  with?: string[];
}

export interface Mod {
  /**
   * Stable id derived from where the mod lives: "ll-<LL file id>" (e.g. "ll-42028"),
   * "steam-<workshop id>" for mods that exist only on Steam, "dc-<slug>" for Discord-only.
   */
  id: string;
  name: string;
  authors: string[];
  kind: ModKind;
  summary: string;            // 1-3 sentences, English, written by the curator (list views)
  /**
   * Detail-view text, English Markdown, a few short paragraphs: what the mod does, how it plays,
   * what changes in a campaign, when it makes sense. Written by the curator, not copied.
   */
  description?: string;
  features?: string[];        // short English bullet points
  /** For optional add-ons: who should add it and what it brings to a profile. */
  recommendedFor?: string;
  tags: string[];
  /** Image URLs (hotlinked; the app caches them). Order = display order, first is the cover. */
  images?: ModImage[];

  sources: {
    loverslab?: {
      fileId: string; url: string; version?: string; updated?: string; category: string
      /** Download count on LoversLab (from the weekly crawl). */
      downloads?: number
      /** The page offers exactly one file; value is its type ("pack?", "7z", "rar", "zip", "text/link"). */
      singleFile?: string
      /** The download leads off LoversLab (Steam, Mega, Nexus…). */
      externalDownload?: boolean
      /** The page was removed from LoversLab (the weekly crawl no longer finds it). */
      removed?: boolean
    };
    /** The mod's Nexus Mods page (read by hand; numbers as of that reading). */
    nexus?: { modId: string; url: string; uploaded?: string; endorsements?: number; downloads?: number; adult?: boolean; version?: string; updated?: string };
    /** Workshop items that belong to this mod. Many are unlisted and only linked from LL. */
    steam?: SteamItem[];
    /** Files that are only distributed on LL / Discord as downloads. */
    downloads?: DownloadFile[];
    discord?: DiscordRef[];
    wiki?: string[];
  };

  /** Support links found on the mod's own pages (Patreon, Ko-fi, …); a page may also credit collaborators. */
  /** owner = the creator the link belongs to, when that is not this mod's author (credited on their page). */
  support?: { platform: string; url: string; owner?: string }[];
  /** Who helped with it and what they did ("art", "writing"): named on its page and under Made by, with their support links (`support[].owner`). */
  credits?: { name: string; role: string }[];
  /** The uploader's pages: LoversLab profile, Steam Workshop files. */
  authorPages?: { site: "loverslab" | "steam"; name?: string; url: string }[];

  /** .pack filenames this mod installs. Used to recognise it in the data/workshop folders. */
  packs: PackRef[];
  /** Its pick-one files by group, named for the player. */
  fileGroups?: FileGroup[];

  /** Set for campaign/progression mods: what you can play as. Drives the profile wizard. */
  playAs?: PlayAs[];

  relations: Relation[];
  loadOrder?: LoadOrderRule;
  tier?: string;              // Tier.id

  /**
   * Leftovers that break this mod. Typical case: the mod moved from LoversLab to Steam, and an old
   * .pack with the same name in the data folder takes priority over the Workshop copy and crashes.
   * The app warns and offers to move matching files to a backup folder (never deletes silently).
   */
  cleanup?: {
    staleDataPacks?: string[];      // file names or glob patterns inside <game>/data
    unsubscribeSteamIds?: string[]; // superseded Workshop items
    note: string;
  };

  requiresDlc?: string[];     // e.g. "Shadows of Change"
  campaigns?: ("IE" | "IEE" | "RoC")[]; // Immortal Empires, IE Expanded, Realm of Chaos
  status?: "stable" | "beta" | "wip" | "abandoned" | "superseded";
  knownIssues?: string[];
  /**
   * The mod changes a character's model by itself as a campaign goes on (read from its packs and scripts). A reskin of that
   * character usually only changes how she looks before her first stage; the app says so.
   */
  stageLooks?: StageLook[];
  /**
   * A reskin that replaces the units of these factions (catalog tags, e.g. "wood elves") wholesale. Two such reskins of the
   * same faction overwrite the same files (read from their packs), so a list takes one: the app offers them as the army's look.
   */
  factionLook?: string[];
  /**
   * The base game's unit models (variant mesh definitions, e.g. "cth_dragon_guard_halberd") a reskin replaces, read from its
   * packs. Two reskins that share one dress the same units and go into one choice; reskins of other units of the same army
   * (one Sexiest Grand Cathay pack per unit) can be picked together.
   */
  units?: string[];
  /**
   * Characters whose look the mod changes without being a reskin of theirs: an army pack that also replaces the faction's
   * lords (read from its pack). With it in a list, "no look" for such a character means this mod's look, not the game's.
   */
  alsoLooks?: string[];
  /** Mods whose files are all in this one with the same content (read from the packs): next to it they add nothing. */
  contains?: string[];
  /**
   * Characters whose look it changes by replacing the game's own model files, not the model definitions. Any other look of
   * hers (a reskin, an army pack's `alsoLooks`) points her to other models, so this one is then not visible.
   */
  baseModels?: string[];
  /** Offered among the editor's suggestions only, never part of a Play size (gameplay changes a player adds by choice); the reason. */
  suggestOnly?: string;
  /**
   * Only for a campaign as one of these characters (a play-as overwrite or compat pack: MrDustV's Miao Ying and Pulvis packs).
   * In a playset for anyone else it is never suggested, cannot be added, its row says so and ▶ Play asks first.
   */
  onlyFor?: string[];
  /**
   * A play-as pack that brings another character's story into a list that has only files of its campaign (shared/story.ts): what to call
   * that campaign, and what to know before choosing it.
   */
  story?: { short: string; text: string; warn?: string };
  /** The game does not start with it (the catalog's own launch test, manual.json "noTemplate"); it is never suggested. */
  stopsGame?: string;
  /** It stops the game only for a table in the format from before game 9.0, and it started in the launch test once the app had written that table again (raw/old_tables.json). */
  repair?: boolean;
  /** The app's recipe that repairs it (app/src/main/recipe.ts). An app that has it offers the repair (sets `repair`); an older one says it does not start. */
  recipe?: string;
  /** Newest date any of its sources gives (YYYY-MM-DD; a Discord post by its message id). Set by the build. */
  updated?: string;
  /** It changes game data (database tables or scripts), from the pack analyses or its kind. Set by the build. */
  changesData?: boolean;
  /** Date of a launch test after the last big game update with this mod in the list (main menu reached). Set by the build. */
  confirmed?: string;
  /** Script errors of the mod that are known and do no harm (script path + a text of the message); shown, not counted as errors. */
  harmlessScriptErrors?: { /** a script, or with a trailing * every script of a folder */ script: string; match: string; note: string }[];
  /** Fixes players shared for it (links and what to do), each accepted by a maintainer (community.json, type "fix"). */
  fixes?: CommunityFix[];
  /**
   * Game settings it needs (Total Warmaidens III: Unit Detail on Ultra): from its author, or from a players' hint a maintainer
   * accepted or that enough players found helpful. The app checks the game's preferences file before a profile is played.
   */
  gameSettings?: GameSettingNeed[];
  /** What players wrote about it (Leave a hint…): shown at once as not checked, until a maintainer accepts or rejects it. */
  hints?: PlayerHint[];
  /** Authors with an author key who made it (AuthorProfile ids): their changes are the last word on it. */
  makers?: string[];
  /** What the catalog still wants to know from its makers. */
  questions?: AuthorQuestion[];
  /** The newest version its maker entered in the app (link, version, what changed, the game version it works with). */
  authorUpdate?: { date: string; link: string; version?: string; note?: string; works?: string };
  /** The day it first was in the catalog (curator/raw/first_seen.json). */
  added?: string;
  /** The day a new version (on its LoversLab or Nexus page, or entered by its maker) was first seen. */
  newVersion?: { date: string; version?: string };
  /**
   * Featured in Community and on the start page: a big name's new mod (21 days) or new version (14 days), or a
   * maintainer's pick (manual.json "featured", with its own words). A pick with a `headline` is something big – a new
   * campaign: it leads the start page with its own title and a button that plays `character`.
   */
  featured?: { why: 'new' | 'version' | 'pick'; since: string; until: string; text?: string; headline?: Headline };
  /** Players who recommend it (♥, one per install; relay /mod/vote → raw/mod_votes.json). */
  hearts?: number;
  installNotes?: string[];    // things a human must know (MCT settings, start a new campaign...)

  /** Accepted community feedback ("how does it work for you"), counted per verdict. */
  communityReports?: { works: number; issues: number; broken: number; lastReport?: string };
  /** Accepted community corrections and hints, shown as-is next to the curated text. */
  communityNotes?: { text: string; url?: string; date: string }[];

  curation: {
    lastChecked: string;      // ISO date
    confidence: "high" | "medium" | "low"; // low = guessed from vague text, verify before trusting
    openQuestions?: string[];
  };
}

export interface ModImage {
  url: string;
  thumb?: string;
  /** cover = title image, screenshot = in-game, loadorder = mod-manager screenshot, other = diagrams etc. */
  kind: "cover" | "screenshot" | "loadorder" | "other";
  caption?: string;           // English
  source: "loverslab" | "steam" | "discord" | "wiki" | "nexus" | "author";
}

export interface SteamItem {
  id: string;
  title?: string;
  unlisted?: boolean;
  /** Last Workshop update (YYYY-MM-DD), refreshed on every catalog build. */
  updated?: string;
  /** Variant of the mod this item is for, when one mod ships several Steam items. */
  role?: string;
  /** Current Workshop subscribers (refreshed weekly). */
  subscribers?: number;
  /** Removed from the Workshop; the app installs from the mod's other source instead. */
  removed?: boolean;
}

export interface DownloadFile {
  name: string;               // file name as offered on LL / Discord
  url: string;                // LL download page or Discord message link
  /** What the file is for, e.g. "Cultist voice + less heel clipping", or its size. */
  description?: string;
  /** Files in the same group are alternatives: install exactly one. */
  exclusiveGroup?: string;
  optional?: boolean;
  note?: string;
}

export interface DiscordRef {
  channel: string;            // channel name, e.g. "#kerberos-projects"
  messageUrl?: string;
  note?: string;
}

/** A fix a player shared for a mod that does not work as published; shown after a maintainer accepted it. */
export interface CommunityFix {
  id: string;                 // "fix-<issue number>"
  links: string[];
  steps: string;              // what a player has to do
  far?: string;               // how far the sharer got ("Played 20+ turns")
  game?: string;
  date: string;
  /** "It worked / it didn't" of players who used it. */
  votes?: { up: number; down: number };
}

/** A setting of the game's preferences file (shared/gamesettings.ts names the ones the app knows) and its lowest level. */
export interface GameSettingNeed {
  key: string;                // "gfx_unit_quality"
  min: number;                // 3 = Ultra
  reason: string;             // what goes wrong below it
  /** "author": the mod's own page; "players": a hint (its id) a maintainer accepted or players found helpful. */
  from: "author" | "players";
  hint?: string;
  url?: string;
}

export interface PlayerHint {
  id: string;
  kind: "general" | "load" | "setting" | "with";
  text: string;
  date: string;               // ISO date it was written
  /** A maintainer accepted it. */
  checked?: boolean;
  /** "Helpful" / "Not helpful" of players. */
  up: number;
  down: number;
  /** kind "setting": the setting it is about. */
  setting?: { key: string; min: number };
  /** kind "with": the other catalog mod. */
  other?: string;
}

export interface PackRef {
  file: string;               // e.g. "kerberos_mod_assets.pack"
  from: "steam" | "download";
  steamId?: string;
  optional?: boolean;
  exclusiveGroup?: string;
  /** LoversLab download that contains this pack, without extension (e.g. "@female_unit_cards_nsfw_1_5"); from the pack analysis. */
  archive?: string;
  /** Where this pack is downloaded when the mod's own page does not have it (e.g. a fixed version posted on Discord). */
  url?: string;
  note?: string;
  /** For the choice of files (shared/modfiles.ts; written in curator/work/pack-texts.json): its short name and what it is in one line. */
  label?: string;
  about?: string;
  /** Known trouble with it, said before the player takes it. */
  warn?: string;
  /** Ticked at first (its author advises it, or the mod is little use without). */
  recommended?: boolean;
  /** Other files of the mod: works only with one of these / not together with these. */
  onlyWith?: string[];
  notWith?: string[];
  /** Loads below the mod's main files; any other optional file loads above them, or it would change nothing. */
  below?: boolean;
  /** Characters whose campaign it is not for. */
  notFor?: string[];
  /** Never offered: broken, outdated, or part of another of the mod's files. */
  hidden?: boolean;
}

/** What a mod's pick-one files are about (`PackRef.exclusiveGroup`): "Skin", "Version". `none`: what taking none of them means, where that has a name. */
export interface FileGroup {
  group: string;
  label: string;
  none?: string;
  noneAbout?: string;
}

export interface PlayAs {
  character: string;          // "Alarielle", "Miao Ying", "N'Kari"...
  faction?: string;
  campaigns?: ("IE" | "IEE" | "RoC")[];
  note?: string;              // e.g. "requires Lazy's Morathi progression"
}

/** Target of a relation: another catalog mod, an external mod, or a raw pack/steam id. */
export type ModTarget =
  | { mod: string }
  | { external: string }
  | { steamId: string }
  | { pack: string };

export type RelationKind =
  | "requires"      // will not work without it
  | "recommends"    // optional, the author suggests it (offered as a checkbox)
  | "optional"      // optional add-on that hooks into this mod
  | "incompatible"  // must not be active together
  | "extends"       // this is a submod/patch/translation of the target
  | "supersedes";   // replaces an older mod; do not use both

export interface Relation {
  kind: RelationKind;
  target: ModTarget;
  note?: string;
  /** Only relevant with some option, e.g. "only when playing as Morathi". */
  condition?: string;
  /** For "requires": the pack of the target mod that is needed, when the target has versions (Community Beastmen full vs. light). */
  pack?: string;
  /**
   * For "requires": all it needs of the target is these files (Azazel's Realm: Kerberos' assets, which the catalog has as a pack of ATB).
   * The target still loads whole, so no playset changes; it only does not count for suggestions when nobody it is for is played, and the
   * player can have only these files loaded (Profile.filesOnly).
   */
  files?: string[];
  /** With `files`: characters beyond the target's own `playAs` who get story of their own from all of it. */
  wholeFor?: string[];
  /** With `files`: mods that do not say they build on the target, but name things only all of it has (a patch for ATB's units in SFO). */
  wholeWith?: string[];
  /** For a conditional "requires": it holds whenever this pack of the mod itself is loaded (from the condition text). */
  whenPack?: string;
  /** Alternatives: of all "recommends"/"optional" relations sharing a group, pick at most one. */
  exclusiveGroup?: string;
  /** "community" = accepted community contribution, "user" = the local user's own rule (never in catalog.json). */
  source: { type: "loverslab" | "discord" | "wiki" | "steam" | "nexus" | "inferred" | "community" | "user" | "author"; url?: string; date?: string };
}

export interface LoadOrderRule {
  above?: ModTarget[];        // must have higher priority than these
  below?: ModTarget[];        // must have lower priority than these
  note?: string;
}

export interface Tier {
  id: string;                 // e.g. "framework", "progression", "reskin", "visual-submod"
  label: string;
  note?: string;
}

export interface ExternalMod {
  id: string;
  name: string;
  steamId?: string;
  url?: string;
  note?: string;
  /** Workshop uploader and their support links, like Mod.authors / authorPages / support. */
  authors?: string[];
  authorPages?: Mod["authorPages"];
  support?: Mod["support"];
}

export interface Note {
  topic: string;
  text: string;
  source: { type: "loverslab" | "discord" | "wiki"; url?: string };
}
