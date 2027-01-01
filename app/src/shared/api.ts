import type { ModTextInfo, MySuggestion, Origin, SourceText, TextDraft, TextLines, TextSuggestion } from './modtexts'
import type { CoopAnswers, CoopPair, CoopSummary } from './coop'
import type { ModRule, MyRule, RuleCheck, RuleFiles, RulePreview, RuleTable, RuleTake, RuleTest } from './modrules'
import type { MyRecipe, RecipeDraft, RecipeInside, RecipeTest } from './recipes'
import type { ModifiedReport, ModifiedSummary } from './modified'
import type { SaveGame } from './saves'
import type { EventDraft, EventReport } from './events'
import type { CompareReport } from './packdiff'
import type { LocalMatch, LocalScan } from './localfiles'
import type { Catalog } from '@catalog/schema'
import type { Contribution, ContributionStatus, NewsSeen, SharedRecord, UserRule } from './community'
import type { ConflictReport } from './conflicts'
import type { FileHint } from './install'
import type { FactsReport } from './own'
import type { ImportSource } from './importlist'
import type { Profile } from './profile'
import type { DbStop } from './dbstop'
import type { RunEnd } from './crash'
import type { LaunchSnapshot } from './report'
import type { SharedSetup } from './setups'
import type { WorkshopQuery, WorkshopResult } from './workshop'

/** A .pack file found in the game's data folder or a Workshop download folder. */
export interface InstalledPack {
  file: string
  source: 'workshop' | 'data'
  /** Workshop item id (folder name) for workshop packs. */
  steamId?: string
  /** Catalog mod this app installed the pack for (from installed.json; data packs only). */
  modId?: string
  /** Installed from a community fix (its id): it is meant to stand in for the Workshop copy of the same name. */
  fix?: string
  /**
   * A copy's name ("x - Kopie.pack", "x (1).pack") whose original is on this PC too: the original's file name when both
   * have the same SHA-256 (the same file). `notCopy` when they differ: then the name says nothing about which mod it is.
   */
  copyOf?: string
  notCopy?: boolean
  /**
   * Stops the game since 9.0 with a data table in the old format (main/repair.ts): "repairable", or "broken" when more is
   * wrong with it. `repaired`: the player had it repaired, the app loads the new table right above it.
   */
  old?: 'repairable' | 'broken'
  repaired?: boolean
  /**
   * There is a tested repair for exactly this version of the mod (main/recipe.ts), checked with this game version. `by`: a community
   * fix and who sent it (Catalog.recipes has the rest). Without `old` the mod starts, and the repair is for a fault in the game.
   */
  recipe?: { id: string; game: string; by?: string }
  /** The app has a repair for this mod, but this file is not the one it was made from: changed on this PC, a copy from elsewhere or not up to date. */
  differs?: true
  path: string
  size: number
  mtime: number
}

/** A pack of a list names units nobody has: the game closes without a word while loading (main/units.ts). Packs by their path. */
export interface UnitGap {
  path: string
  units: string[]
  /** Packs of the list it builds on, from the data folder: one may be an older version. */
  old: string[]
  /** Installed packs outside the list that have them, and the units not even those have. */
  has: string[]
  left: string[]
}

/** An installed pack that brings dilemmas or incidents (Modding → Events). */
export type EventPack = Pick<InstalledPack, 'path' | 'file' | 'source' | 'steamId' | 'modId' | 'mtime' | 'size'> & {
  /** Opened from a folder by the modder, not installed. */
  picked?: boolean
  /** On this PC only (not the Workshop's): its events can be edited. */
  local?: boolean
}

export interface GameScan {
  gamePath: string | null
  dataPath: string | null
  workshopPaths: string[]
  /** Non-vanilla packs only (vanilla = listed in data/manifest.txt). */
  packs: InstalledPack[]
  vanillaPackCount: number
  errors: string[]
  /** When Steam last updated the game (ms), from its app manifest. */
  gameUpdated?: number
  /** Version of Warhammer3.exe ("9.0.4") and Steam's build number. */
  gameVersion?: string
  gameBuild?: string
  /** Installed version of each Workshop item (Steam's appworkshop_1142710.acf): Play with friends compares them. */
  workshopVersions?: Record<string, { t: number; m: string }>
}

/** lua_mod_log.txt of the last game start, with the installed packs each failing script comes from. */
export interface ScriptReport {
  /** When the log was written (ms); null when there is no log yet. */
  written: number | null
  loaded: number
  failed: { line: string; script?: string; packs: string[] }[]
}

export interface InstallResult {
  ok: boolean
  message: string
  packs: string[]
}

export interface SteamProgress {
  id: string
  status: 'removing' | 'subscribed' | 'downloading' | 'installed' | 'failed'
  current?: number
  total?: number
}

/** A language players translated the app into (translations/index.json). */
export interface TranslationInfo { language: string; name: string; count: number; coverage?: number; updated?: string; /** Who translated, by the names they gave. */ credits?: string[]; /** How its texts were made (Translation Hub): counts of the app's texts by a person, machine translated and checked, machine translated only; the rest is not stated. */ origin?: { person: number; checked: number; machine: number }; /** How many of the app's texts it has (origin counts these). */ texts?: number }
/** One language's texts, English → translated (translations/<language>.json). */
export interface TranslationFile { language: string; name: string; strings: Record<string, string>; updated?: string; /** The kept copy: the newest could not be fetched. */ offline?: boolean }

/** Per-user settings, stored in the app's user-data folder. */
export interface Settings {
  /** Game folder chosen by the user when auto-detection fails (…\Total War WARHAMMER III). */
  gamePath?: string
  /** Where to fetch catalog updates from (an https URL to catalog.json). Empty = default / bundled catalog. */
  catalogUrl?: string
  /** GitHub repository ("owner/name") that receives community contributions as issues. */
  contribRepo?: string
  /** Download all missing LoversLab mods of a profile in one go (on unless false; LoversLab's own wait still applies). */
  autoLoversLab?: boolean
  /** The project's relay (Cloudflare Worker) for reports and contributions without an account. Empty = default. */
  relayUrl?: string
  /** The app's language (a code like "de"); unset = English. Its texts come from translations/<code>.json. */
  language?: string
  /** Mods' texts in this language where players shared a translation (Translation Hub, shared/modtexts.ts): a code, "off", or unset = the app's language. */
  modTexts?: string
  /** Folders with mod files the player already has; the install step looks there first. Unset = this PC's Downloads. */
  sourceFolders?: string[]
  /** Move a found file into the game instead of copying it (only loose packs, or archives the profile uses whole). */
  sourceMove?: boolean
  /** Download the new version when the found copy is older than the catalog's (on unless false). */
  preferNewer?: boolean
  /** Linux: the Proton folder to start the game with. Unset = the one Steam uses for the game. */
  protonPath?: string
  /** Install new app versions by themselves (installed Windows app, AppImage): on unless false. */
  autoUpdate?: boolean
  /** Anonymous statistics (shared/stats.ts): on unless false; who turns them off no longer sees what they show. */
  stats?: boolean
  /** The Modding tab (events of a mod, versions compared): there unless false. */
  modding?: boolean
  /** A script in front of the game's broken text search, for playsets whose mods need it (main/guard.ts): on unless false. */
  scriptGuard?: boolean
}

/** The day's anonymous statistics (relay /ping; shared/stats.ts, main/stats.ts). */
export interface StatsPing {
  app: string
  os: 'win' | 'linux' | 'mac'
  lang: string
  game: string
  /** Sessions of an hour or more without a crash, per game version: catalog mods, Play sizes, shared setups fully in them. */
  played?: { game: string; mods: string[]; tiers?: string[]; setups?: string[] }[]
  /** Downloads that failed because the catalog's source is broken. */
  downloads?: { mod: string; source: string; kind: string }[]
  /** Workshop items installed that the catalog does not know (with a playset template that loads them). */
  gaps?: { steamId: string; preset?: string }[]
}
export type StatsNote = { played?: NonNullable<StatsPing['played']>[number]; download?: NonNullable<StatsPing['downloads']>[number] }
export interface StatsLogEntry { day: string; ping: StatsPing }

/** What a problem report sends to the relay (the app adds a random install id). */
export interface RelayReport {
  app: string
  game?: string
  catalog: string
  modId?: string
  modName: string
  /** Same error, same signature: lets the weekly update count players per error. */
  signature: string
  text: string
}

export interface RelayContribution {
  type: 'new-mod' | 'feedback' | 'rule' | 'correction' | 'fix'
  title: string
  body: string
}

/** A bug of the app itself ("Report a bug"): the player's words, where to ask back, and what the app added (shown to them). */
export interface RelayBug {
  text: string
  contact?: string
  details: string
}

/** An idea for the app, or what the player thinks of it (the app adds its version only). */
export interface RelayFeedback {
  kind: 'idea' | 'opinion'
  text: string
  contact?: string
}
/** What a maintainer says to it: on the list (stays open), built or read, not planned. */
export type IdeaDecision = 'list' | 'done' | 'no'

/** A player flags a rule of the catalog as wrong (the app adds its version and a random install id). One per install and rule. */
export interface RelayFlag {
  rule: string
  /** Takes the player's flag back; everything else is then left out. */
  withdraw?: boolean
  title?: string
  says?: string
  source?: string
  why?: 'works' | 'outdated' | 'reason' | 'other'
  text?: string
  link?: string
  far?: string
  /** "A above B": the order of the mods it is about in the player's list. */
  order?: string
  game?: string
  catalog?: string
}

export type FlagDecision = 'retire' | 'change' | 'keep'

/** A player's hint on a catalog mod, as sent to the relay. */
export interface RelayHint {
  mod: string
  kind: 'general' | 'load' | 'setting' | 'with'
  text: string
  setting?: { key: string; min: number }
  other?: string
  game?: string
}

/** A hint this install sent (so it can be changed or deleted, and its own hint shows before the next catalog update). */
export interface OwnHint extends RelayHint {
  id: string
  date: string
  url?: string
  removed?: boolean
}

export interface RelayResult {
  ok: boolean
  message: string
  /** GitHub issue of a sent contribution. */
  url?: string
  /** A shared setup's id (relay /setup). */
  id?: string
}

/** Maintainer access (Settings): whether a GitHub token is stored and works. */
export interface MaintainerStatus {
  hasToken: boolean
  ok: boolean
  message?: string
  /** The maintainer's GitHub name and picture (the Exalted look's preview shows them as themselves). */
  login?: string
  avatar?: string
}

/**
 * Mod-author access (Settings → Mod author; main/author.ts): whether a key is stored and whose it is, and a claim in progress
 * (the code to put on one of the author's pages).
 */
export interface AuthorStatus {
  hasKey: boolean
  ok: boolean
  message?: string
  author?: { id: string; names: string[] }
  /** Catalog mods that are theirs (the relay's view, current even before the next catalog update). */
  mods?: string[]
  claim?: { code: string; names: string[] }
  /** A key just got by a claim: shown once. */
  newKey?: string
}

/** A change an author makes to one of their mods (checked again by the relay and the build). */
export type AuthorOp =
  | { set: { field: 'summary' | 'description' | 'status' | 'knownIssues' | 'installNotes' | 'gameSettings' | 'support' | 'credits' | 'packs' | 'images' | 'headline' | 'onlyFor'; value: unknown; before?: string[] } }
  | { addRelation: { kind: string; target: { mod: string } | { external: string } | { steamId: string }; note?: string; pack?: string } }
  | { removeRelation: { kind: string; target: { mod: string } | { external: string } | { steamId: string } } }
  | { loadOrder: { side: 'above' | 'below'; target: { mod: string } | { external: string } | { steamId: string }; remove?: boolean; note?: string } }
  | { update: { link: string; version?: string; note?: string; works?: string } }
  | { answer: { question: string; value: 'yes' | 'no' | 'unknown' } }
  | { currentPacks: true }

export interface AuthorProfileEdit {
  bio: string
  /** Their support pages with their titles, for all their mods. */
  support?: { platform: string; url: string }[]
  links: { label: string; url: string }[]
  /** Their look (Exalted): a picture link, the banner's colour, pictures of their works. */
  picture?: string
  color?: string
  images?: string[]
}

/** An open flag, hint or fix about one of the author's mods. */
export interface AuthorWaiting {
  issue: number
  url: string
  kind: 'flag' | 'hint' | 'fix'
  mod: string
  rule?: string
  title?: string
  says?: string
  reports?: number
  text?: string
}

/** An author key a maintainer can see (Settings → Maintainer): its GitHub issue, open while the key is valid. */
export interface AuthorKeyInfo {
  issue: number
  id: string
  names: string[]
  how: string
  since: string
  open: boolean
  url: string
}

/** A contribution or shared setup waiting for a maintainer (an open GitHub issue of the catalog repository). */
export interface ReviewItem {
  number: number
  title: string
  body: string
  created: string
  url: string
  /** Its label: flag, setup, hint, fix, translation, new-mod, feedback, rule, correction, bug or idea. */
  kind: string
  /** An idea that was answered and is kept for later. */
  listed?: boolean
}

export interface LoversLabJob {
  modId: string
  name: string
  url: string
  archives?: string[]
  /** What the window says about the page's files (the one the profile uses, what the others are). */
  hints?: FileHint[]
}

export interface LoversLabProgress {
  modId: string
  index: number
  total: number
  status: 'downloading' | 'choose' | 'installed' | 'failed' | 'skipped'
  message?: string
}

/** Defaults for the community build: the public repository publishes the catalog and receives contributions. */
export const DEFAULTS: Required<Pick<Settings, 'catalogUrl' | 'contribRepo' | 'relayUrl'>> = {
  catalogUrl: 'https://raw.githubusercontent.com/Platinphoenixx/wh3-lewd-mod-manager/main/catalog/catalog.json',
  contribRepo: 'Platinphoenixx/wh3-lewd-mod-manager',
  // The project's relay (relay/README.md); empty would fall back to GitHub / clipboard.
  relayUrl: 'https://wh3lmm-relay.noita.workers.dev'
}

/** The app's own support page, linked quietly in the title bar. */
export const SUPPORT_URL = 'https://ko-fi.com/platinphoenix31043'

/** The maintainer's other apps, each shown once as a small banner on Play until the player hides it (`OtherApps.tsx`). */
export const OTHER_APPS: { id: string; name: string; pitch: string; url: string }[] = [
  {
    id: 'stellaris', name: 'Stellaris Lewd Playset Builder', pitch: 'The same for Stellaris: one playset around Lustful Void.',
    url: 'https://www.loverslab.com/files/file/52934-stellaris-lewd-playset-builder-alpha/'
  }
]

/** What the renderer may call in the main process (exposed by the preload script). */
export interface Api {
  getCatalog(): Promise<Catalog>
  /** A newer catalog than the one of this date, when the two-hourly check found one; else null. */
  refreshCatalog(generatedAt: string): Promise<Catalog | null>
  scanGame(): Promise<GameScan>
  openExternal(url: string): Promise<void>
  /** The app's own title bar (the window has no system frame). */
  winMinimize(): Promise<void>
  winToggleMax(): Promise<void>
  winClose(): Promise<void>
  winIsMax(): Promise<boolean>
  onWinMax(cb: (maximized: boolean) => void): () => void
  listProfiles(): Promise<Profile[]>
  saveProfile(profile: Profile): Promise<Profile[]>
  deleteProfile(id: string): Promise<Profile[]>
  getSettings(): Promise<Settings>
  saveSettings(settings: Settings): Promise<void>
  /** Languages players translated the app into; one language's texts (kept copy unless fresh); a translation in progress. */
  translations(): Promise<TranslationInfo[]>
  translation(language: string, fresh?: boolean): Promise<TranslationFile | null>
  translationDraft(language: string): Promise<Record<string, string>>
  saveTranslationDraft(language: string, strings: Record<string, string>): Promise<void>
  /** Sends a translation (all or part of the texts) to the maintainers through the relay. */
  sendTranslation(t: { language: string; name: string; strings: Record<string, string>; credit?: string; origin?: 1 | 2 | 3 }): Promise<RelayResult>
  /** The name this install's translations into a language are credited by, also after sending; empty takes it away. */
  creditTranslation(t: { language: string; credit: string }): Promise<RelayResult>
  /** A sent translation as the relay keeps it (for the Review tab); null when it cannot be read. */
  sentTranslation(id: string): Promise<TranslationFile | null>
  /** Opens a folder picker; returns the chosen path or null. */
  pickFolder(title?: string): Promise<string | null>
  /** The player points at the game's folder (or one in or above it); `found` is null when the game is not there. */
  pickGame(): Promise<{ picked: string; found: string | null } | null>
  /** The files in the player's source folders (cached; force = look again). */
  localFiles(force?: boolean): Promise<LocalScan>
  installLocal(items: LocalMatch[]): Promise<InstallResult>
  listRules(): Promise<UserRule[]>
  saveRules(rules: UserRule[]): Promise<void>
  listContributions(): Promise<Contribution[]>
  addContribution(c: Contribution): Promise<Contribution[]>
  /** Lets the user pick a downloaded .pack/.7z/.zip/.rar and installs its packs into the data folder. */
  installFromFile(modId?: string, fix?: string): Promise<InstallResult>
  /** Opens a LoversLab file page; the file the user downloads there is installed. */
  installFromLoversLab(url: string, modId?: string, hints?: FileHint[]): Promise<InstallResult>
  /** The same for a Nexus Mods file page (own window and login). */
  installFromNexus(url: string, modId?: string, hints?: FileHint[]): Promise<InstallResult>
  /** Moves data-folder packs into a dated backup folder. */
  backupPacks(paths: string[]): Promise<{ moved: string[]; folder: string }>
  /** Repairs these packs' old table at every start from now on (`on`), or loads them as they are again; the app scans again after it. */
  repairPacks(paths: string[], on: boolean, recipe?: string): Promise<void>
  /** Units the list (in load order) names that nobody has; empty when all is fine or it cannot be told. */
  /** `rules`: ids of the rules the start would use. */
  unitGaps(paths: string[], rules?: (string | ModRule)[]): Promise<UnitGap[]>
  /** Modding → Recipes: a changed copy against the mod's packs (the one it is of first). `updated`: when the original was (ms); `base`: the version the copy was made from. */
  modifiedSummary(originals: string[], copy: string, updated?: number): Promise<ModifiedSummary | { error: string }>
  modifiedReport(originals: string[], copy: string, updated?: number, base?: string): Promise<ModifiedReport | { error: string }>
  /** Makes a recipe from the ticked changes of the copy (kept as the draft, "draft" below). */
  makeRecipe(originals: string[], fixed: string, picks: { ids: string[]; updated?: number; base?: string; stamp: string }): Promise<RecipeDraft | { error: string }>
  /** Starts the game with these packs and the draft; answers when the game has closed. */
  testRecipe(paths: string[]): Promise<RecipeTest>
  shareRecipe(w: { mod?: string; modName: string; by: string; what: string; stops: boolean; original?: string; fixed?: string }, asAuthor?: boolean): Promise<RelayResult & { waiting?: boolean }>
  withdrawRecipe(id: string): Promise<RelayResult>
  myRecipes(): Promise<MyRecipe[]>
  recipeInside(id: string): Promise<RecipeInside | { error: string }>
  /** Asks where to, and writes the repaired files there as a pack; null when the player did not choose. */
  saveRepaired(id: string, name: string): Promise<{ path?: string; error?: string } | null>
  /** Modding: the installed packs with events; a pack picked from a folder; the events of one (`also`: the mod's other packs). */
  eventPacks(): Promise<EventPack[]>
  pickPack(): Promise<string | null>
  readEvents(path: string, also: string[]): Promise<EventReport | { error: string }>
  /** Writes an event into a local pack (`stamp`: the size and date it was read with), takes one out, or takes the last save back. */
  comparePacks(oldPath: string, newPath: string): Promise<CompareReport | { error: string }>
  saveEvent(path: string, stamp: string, draft: EventDraft): Promise<{ error?: string }>
  removeEvent(path: string, stamp: string, kind: EventDraft['kind'], key: string): Promise<{ error?: string }>
  undoEvent(path: string): Promise<{ error?: string }>
  /** Lets the modder pick a picture; `preview` is a small copy to show. */
  pickPicture(): Promise<{ file: string; preview: string } | { error: string } | null>
  /** Size and date of an opened pack, to read it again once it was saved anew; null when it is gone. */
  packStamp(path: string): Promise<string | null>
  /** The game stopped on these packs although they were repaired: no more repair for this version of them. */
  repairFailed(paths: string[]): Promise<void>
  /** Subscribes to Workshop items via Steam and waits for their downloads. */
  subscribeWorkshop(ids: string[]): Promise<{ ok: boolean; message?: string; results: { id: string; status: string; error?: string }[] }>
  /** Unsubscribes from Workshop items and subscribes again, so Steam downloads them afresh (an old copy that stays). */
  /** SHA-256 of installed packs (path → hash), kept between starts (Play with friends). */
  hashPacks(paths: string[]): Promise<Record<string, string>>
  redownloadWorkshop(ids: string[]): Promise<{ ok: boolean; message?: string; results: { id: string; status: string; error?: string }[] }>
  /** Play with friends (relay/friends.js): create, update, renew, stop, get, status, leave; the install id is added by the app. */
  friends(action: 'create' | 'update' | 'renew' | 'stop' | 'get' | 'status' | 'leave', body: object): Promise<{ ok: boolean; message: string; [k: string]: unknown }>
  /** Co-op test (main/coop.ts): the pack for a list (its fingerprint must be the same on both PCs), what was played with a code, sending it, a test's results. */
  coopPrepare(paths: string[]): Promise<{ sha: string; scripts: number; places: number } | { error: string }>
  coopPlayed(code: string): Promise<CoopSummary | null>
  coopSend(code: string, answers: CoopAnswers): Promise<{ ok: boolean; message: string }>
  /** The log as it would be sent. */
  coopRaw(code: string): Promise<string>
  /** Saves one PC's log of a result where the maintainer wants it. */
  coopSaveLog(id: number, pair: CoopPair): Promise<void>
  coopResults(code: string): Promise<{ ok: boolean; message: string; pairs: CoopPair[] }>
  /** Progress of running subscriptions; returns a function that stops listening. */
  onSteamProgress(cb: (p: SteamProgress) => void): () => void
  /** Writes the mod list for these installed packs (load order) and starts the game; the snapshot is kept for problem reports. */
  /** Modding → Recipes → Rules (main/ruleDesk.ts). `paths`: the list the rule is made for, in load order. */
  ruleFiles(paths: string[], pack: string): Promise<RuleFiles | { error: string }>
  ruleTable(pack: string, file: string): Promise<RuleTable | { error: string }>
  rulePreview(paths: string[], pack: string, file: string, use?: string): Promise<RulePreview | { error: string }>
  checkRule(paths: string[], take: RuleTake[]): Promise<RuleCheck | { error: string }>
  testRule(paths: string[], take: RuleTake[], withIt: boolean): Promise<RuleTest>
  myRules(): Promise<MyRule[]>
  /** Translation Hub (shared/modtexts.ts, main/modtexts.ts). */
  textIndex(fresh?: boolean): Promise<ModTextInfo[]>
  textSource(paths: string[]): Promise<SourceText[]>
  textCounts(mods: { key: string; paths: string[] }[]): Promise<Record<string, number>>
  textDrafts(): Promise<TextDraft[]>
  textDraft(mod: string, lang: string, to?: string): Promise<TextDraft | null>
  saveTextDraft(d: TextDraft): Promise<void>
  dropTextDraft(mod: string, lang: string, to?: string): Promise<void>
  textLines(id: string): Promise<TextLines | null>
  suggestText(mod: string, lang: string, to: string, by: string, fill: Origin | null): Promise<RelayResult>
  textSuggestions(id: string, asMaintainer?: boolean): Promise<{ ok: boolean; message?: string; list?: TextSuggestion[] }>
  decideSuggestion(s: TextSuggestion, take: boolean, own: { mod: string; lang: string } | null, asMaintainer?: boolean): Promise<RelayResult>
  mySuggestions(): Promise<MySuggestion[]>
  shareText(mod: string, lang: string, by: string, fill: Origin | null, total: number): Promise<RelayResult>
  withdrawText(id: string, asMaintainer?: boolean): Promise<RelayResult>
  voteText(id: string, verdict: 'good' | 'mistakes' | 'machine' | 'none'): Promise<RelayResult>
  textChoices(): Promise<Record<string, string>>
  chooseText(mod: string, lang: string, id: string | null): Promise<void>
  myTextVotes(): Promise<Record<string, string>>
  exportText(paths: string[], mod: string, lang: string): Promise<RelayResult>
  saveMyRule(r: MyRule): Promise<MyRule[]>
  dropMyRule(id: string): Promise<MyRule[]>
  shareRule(id: string): Promise<RelayResult>
  withdrawRule(id: string): Promise<RelayResult>
  /** `rules`: the rules this start uses, by id (the player's own or the catalog's), or as a whole (a friend's host's). */
  /** The newest campaign saves of the game with what they were made with (main/saves.ts). */
  listSaves(): Promise<SaveGame[]>
  /** `save`: a campaign save's file name to load right away. */
  launchGame(paths: string[], snapshot?: LaunchSnapshot, rules?: (string | ModRule)[], save?: string, coop?: string): Promise<{ ok: boolean; message: string; modListPath?: string; mods?: number; rulesFailed?: { id: string; what: string; why: string }[] }>
  /** What the app started last (load order, template, versions). */
  lastLaunch(): Promise<LaunchSnapshot | null>
  /** Linux: the Proton the game would start with, or what is missing. Null on Windows (no Proton there). */
  protonInfo(): Promise<{ proton?: string; error?: string } | null>
  /** Called when a game the app started has closed; returns a function that stops listening. */
  /**
   * `code`: the game's exit code (0 = the player quit it; null when it was ended by a signal). `dbStop`: the game's own
   * report when it stopped while loading its database (written during this start).
   */
  onGameExited(cb: (e: { startedAt: number; ranMs: number; code?: number | null; dbStop?: DbStop; end?: RunEnd; coop?: string }) => void): () => void
  appVersion(): Promise<string>
  /** When this build was made (local time) and from which commit; set by electron.vite.config.ts. */
  appBuild(): Promise<{ date: string; commit: string }>
  /** Save dialog for a text file; returns the chosen path or null. */
  saveTextFile(defaultName: string, text: string): Promise<string | null>
  /** The player's home folder (to keep it out of reports). */
  homeDir(): Promise<string>
  /** Sends a problem report to the project's relay (nothing else is sent). */
  sendReport(report: RelayReport): Promise<RelayResult>
  /** Sends a contribution to the project's relay, which files it as a GitHub issue. */
  sendContribution(c: RelayContribution): Promise<RelayResult>
  /** "Report a bug": what main knows about this app (version, how it runs, system, a crash it wrote down), and sending it. */
  bugInfo(): Promise<{ app: string; kind: string; os: string; crash?: string }>
  sendBug(b: RelayBug): Promise<RelayResult>
  sendFeedback(f: RelayFeedback): Promise<RelayResult>
  /** Maintainer access: store / check / remove the GitHub token, list what waits for review, decide. */
  maintainerStatus(): Promise<MaintainerStatus>
  setMaintainerToken(token: string): Promise<MaintainerStatus>
  clearMaintainerToken(): Promise<MaintainerStatus>
  reviewList(): Promise<ReviewItem[]>
  reviewAccept(issue: number): Promise<void>
  reviewReject(issue: number, reason: string): Promise<void>
  /** A bug report: fixed, or closed for a reason; the words are shown to the player who sent it. */
  reviewIdea(issue: number, decision: IdeaDecision, words?: string): Promise<void>
  reviewBug(issue: number, fixed: boolean, words?: string): Promise<void>
  /** A flagged rule: retire it, change its reason (`answer` = the new text) or keep it (`answer` = why). */
  reviewFlag(issue: number, decision: FlagDecision, answer?: string): Promise<void>
  /** Mod authors: invite one (the key is returned once), list the keys, revoke one (maintainer token needed). */
  inviteAuthor(names: string[]): Promise<{ key: string; id: string }>
  /** Maintainers: a new code for the supporter look (shown once; its issue holds only the hash), and the codes so far. */
  makeSupporterCode(): Promise<{ code: string; issue: number }>
  supporterCodes(): Promise<{ issue: number; since: string; open: boolean; url: string }[]>
  /** The supporter look on this PC: active, since when, and whether another PC took it over. */
  supporterStatus(): Promise<{ active: boolean; since?: string; movedAway?: boolean }>
  redeemSupporter(code: string, takeOver?: boolean): Promise<{ ok: boolean; message: string; elsewhere?: boolean; since?: string }>
  listAuthorKeys(): Promise<AuthorKeyInfo[]>
  revokeAuthor(issue: number): Promise<void>
  /** Adds another spelling to an author's key (same key). */
  addAuthorNames(issue: number, names: string[]): Promise<void>
  /** The mod-author key on this PC, a claim with a code on the author's page, and what an author does (relay /author/…). */
  authorStatus(): Promise<AuthorStatus>
  setAuthorKey(key: string): Promise<AuthorStatus>
  clearAuthorKey(): Promise<AuthorStatus>
  authorClaim(names: string[]): Promise<AuthorStatus>
  authorClaimCheck(): Promise<AuthorStatus & { pages?: string[] }>
  authorEdit(mod: string, ops: AuthorOp[], note?: string): Promise<{ ok: boolean; message: string; url?: string }>
  authorProfile(profile: AuthorProfileEdit): Promise<{ ok: boolean; message: string }>
  /** A change to a playset (all of one they manage; their own mods' entries in anyone else's). */
  authorPlayset(preset: string, ops: object[], note?: string): Promise<{ ok: boolean; message: string; url?: string }>
  authorWaiting(): Promise<{ ok: boolean; message?: string; items: AuthorWaiting[] }>
  authorDecide(issue: number, action: string, answer?: string): Promise<{ ok: boolean; message: string }>
  /** Flags a rule of the catalog as wrong (relay /flag), or takes the flag back. */
  sendFlag(f: RelayFlag): Promise<RelayResult>
  /**
   * Shares a profile as a setup other players can install (relay /setup; shown after the daily catalog update).
   * `asAuthor`: a mod author shares it as theirs – main sends their key along, the relay checks it.
   */
  sendSetup(s: SharedSetup, opts?: { asAuthor?: boolean }): Promise<RelayResult>
  /** Changes the name and words of a setup this install shared (relay /setup/edit; only that install may). */
  editSetup(s: { id: string; name: string; shownAs?: string; far?: string; notes?: string }): Promise<RelayResult>
  /** A profile was made from a shared setup (relay /use; counted once per install and setup). */
  sendUse(setup: string): Promise<RelayResult>
  /** Anonymous statistics: a note for the next daily send, the daily send itself, what was sent, deleting everything. */
  statsNote(n: StatsNote): Promise<void>
  statsDaily(info: Pick<StatsPing, 'game' | 'lang' | 'gaps'>): Promise<boolean>
  statsLog(): Promise<StatsLogEntry[]>
  statsForget(): Promise<{ ok: boolean; message: string }>
  statsDrop(): Promise<void>
  /** The public numbers fresh from the relay (at most every two hours); null with statistics off or offline. */
  statsPublic(): Promise<import('@catalog/schema').CatalogStats | null>
  /** Setups this install shared, and saving that list. */
  listShared(): Promise<SharedRecord[]>
  saveShared(list: SharedRecord[]): Promise<void>
  /** What became of contributions the relay filed (their GitHub issues; looked up at most daily per issue). */
  contributionStatus(urls: string[]): Promise<Record<string, ContributionStatus>>
  /** What the player was last told about their setups, contributions and flags. */
  newsSeen(): Promise<NewsSeen>
  saveNewsSeen(seen: NewsSeen): Promise<void>
  /** "It worked" / "it didn't" for the template or setup a played profile is based on (one vote per install and setup). */
  sendVote(v: { setup: string; worked: boolean; reason?: 'start' | 'campaign' | 'content' | 'other' }): Promise<RelayResult>
  /** ♥ Recommend a catalog mod, or take it back (relay /mod/vote): one per install and mod. */
  modVote(v: { mod: string; on: boolean }): Promise<RelayResult>
  /** The game's numeric settings (preferences.script.txt), or null with the reason. */
  gameSettings(): Promise<{ values: Record<string, number> | null; error?: string }>
  /** Raises settings the profile needs in the game's file (only while the game is closed, never lowers one). */
  setGameSettings(changes: Record<string, number>): Promise<{ ok: boolean; message: string }>
  /** A hint on a catalog mod (relay /hint): shown to everyone at the next catalog update, marked as not checked. */
  sendHint(t: RelayHint): Promise<RelayResult & { id?: string }>
  /** "Helpful", "Not helpful", "Report" (or "none" to take it back) on a hint: one per install and hint. */
  voteHint(v: { hint: string; vote: 'up' | 'down' | 'report' | 'none' }): Promise<RelayResult>
  /** Changes or deletes a hint this install wrote. */
  editHint(t: { id: string; text?: string; remove?: boolean }): Promise<RelayResult>
  /** Hints this install wrote, and saving that list (userData/my-hints.json). */
  listHints(): Promise<OwnHint[]>
  saveHints(list: OwnHint[]): Promise<void>
  /** A newer release of the app on GitHub (checked at most daily), or null. */
  appUpdate(): Promise<{ version: string; url: string } | null>
  /** Starts automatic updates unless turned off; false where the app does not update itself (portable, from source). */
  autoUpdate(): Promise<boolean>
  /** A new version was downloaded: install it now (the app restarts). */
  installUpdate(): Promise<void>
  onUpdateReady(cb: (u: { version: string }) => void): () => void
  /** File overlaps between installed packs; `paths` in load order, highest priority first. */
  packConflicts(paths: string[]): Promise<ConflictReport & { unreadable: string[] }>
  /** Dependencies, file counts, tables and shared files of installed packs (to place own mods). */
  packFacts(paths: string[]): Promise<FactsReport>
  /** Installs files dropped onto the window (.pack/.7z/.zip/.rar). */
  installPaths(paths: string[]): Promise<InstallResult>
  /** Local path of a dropped file (Electron no longer exposes File.path). */
  pathForFile(file: File): string
  /** Downloads LoversLab mods one after another in one window and installs them (setting autoLoversLab). */
  installQueueFromLoversLab(jobs: LoversLabJob[]): Promise<{ modId: string; ok: boolean; message: string }[]>
  /** Progress of the LoversLab queue; returns a function that stops listening. */
  onQueueProgress(cb: (p: LoversLabProgress) => void): () => void
  /** Mod lists found on this PC (CA launcher, WH3 Mod Manager) to import as a profile. */
  importSources(): Promise<ImportSource[]>
  /** Lets the player pick a .twmods file exported by the CA launcher. */
  importTwmods(): Promise<ImportSource | null>
  /** Script errors of the last game start (lua_mod_log.txt). */
  scriptReport(): Promise<ScriptReport>
  /** One page of a Workshop search, from the player's Steam client; nothing is subscribed. */
  searchWorkshop(q: WorkshopQuery): Promise<WorkshopResult>
  /** Titles of Workshop items from the player's Steam client, cached; by item id. */
  workshopDetails(ids: string[]): Promise<Record<string, { title: string; updated: number; preview?: string }>>
}
