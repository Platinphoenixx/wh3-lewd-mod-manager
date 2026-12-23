import type { LastRun } from '@shared/crash'
import { createContext, useContext } from 'react'
import type { Catalog, ExternalMod, Mod, ModTarget } from '@catalog/schema'
import type { AuthorStatus, GameScan, ScriptReport, Settings } from '@shared/api'
import type { UserRule } from '@shared/community'
import type { CatalogIndex } from '@shared/match'
import type { ContributeRequest } from './ContributeDialog'
import type { NoticeInput } from './Notices'

export interface AppData {
  /** Catalog with the user's own rules merged in. */
  catalog: Catalog
  index: CatalogIndex
  scan: GameScan | null
  rescan(): void
  openMod(id: string): void
  blurImages: boolean
  /** Settings → Look: blur the mods' pictures (screenshots, streams). */
  setBlurImages(on: boolean): void
  rules: UserRule[]
  saveRules(rules: UserRule[]): void
  /** Opens the contribution dialog. */
  contribute(req: ContributeRequest): void
  /** "owner/name" of the GitHub repository for contributions, or "" when none is set. */
  contribRepo: string
  /** The project's relay for sending without an account, or "" when none is set up. */
  relayUrl: string
  settings: Settings
  /** Asks for the game's folder and looks again (when Steam's own entries did not lead to it). */
  chooseGame(): Promise<void>
  /** Titles of installed Workshop items the catalog does not know (from the player's Steam client). */
  workshopDetails: Record<string, { title: string; updated: number; preview?: string }>
  /** Shows a message card; returns its id. */
  notify(n: NoticeInput): string
  /** A counter on a tab (e.g. missing mods of the open profile); null removes it. */
  setTabCount(tab: 'profiles' | 'install' | 'review', count: { n: number; error?: boolean; title: string } | null): void
  /** Script errors of the last game start (lua_mod_log.txt). */
  scripts: ScriptReport | null
  /** Opens the problem report for one failing script (index into scripts.failed). */
  openReport(failure: number): void
  /** Opens the crash report for a run (CrashReport.tsx). */
  openCrash(run: LastRun): void
  /** Opens a profile (or a template) in the full editor on the Profiles tab, at one of its steps. */
  openProfile(target: { profile: string } | { preset: string }, view?: 'choices' | 'install' | 'order'): void
  /** What openProfile asked for last; the Profiles tab selects it. */
  focus: { profile?: string; preset?: string; at: number } | null
  /** Opens a recipe in Modding → Recipes. */
  openRecipe(id: string): void
  /** Switches to another tab. */
  goTab(tab: 'play' | 'profiles' | 'catalog' | 'install' | 'community' | 'settings' | 'review' | 'yours' | 'modding'): void
  /** The mod-author key on this PC and whose it is (Settings → Mod author); null while unknown. */
  author: AuthorStatus | null
  /** A working maintainer token on this PC (Settings → Maintainer): Review tab, and the Exalted look as a preview. */
  maintainer: boolean
  /** The supporter look (Astrolabe) is unlocked on this PC by a code (supporter.ts); null while unknown. */
  supporter: boolean | null
  /** Asks main again (after redeeming a code). */
  refreshSupporter(): void
  /** The maintainer's GitHub name and picture (null without a working token). */
  maintainerUser: { login: string; avatar?: string } | null
  /** The mod author whose Exalted look is on (their own, or the one a maintainer previews); null in other looks. */
  exalted: { id?: string; name: string; picture?: string; color: string; images?: string[] } | null
  /** Opens an author's page (Author.tsx). */
  openAuthor(id: string): void
}

export const DataContext = createContext<AppData | null>(null)

export function useData(): AppData {
  const d = useContext(DataContext)
  if (!d) throw new Error('DataContext missing')
  return d
}

export type Resolved = { kind: 'mod'; mod: Mod } | { kind: 'external'; ext: ExternalMod } | { kind: 'raw'; label: string }

export function resolveTarget(data: AppData, t: ModTarget): Resolved {
  if ('mod' in t) {
    const mod = data.index.mods.get(t.mod)
    return mod ? { kind: 'mod', mod } : { kind: 'raw', label: t.mod }
  }
  if ('external' in t) {
    const ext = data.catalog.external.find((e) => e.id === t.external)
    return ext ? { kind: 'external', ext } : { kind: 'raw', label: t.external }
  }
  if ('steamId' in t) return { kind: 'raw', label: `Steam ${t.steamId}` }
  return { kind: 'raw', label: t.pack }
}

export function steamUrl(id: string): string {
  return `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`
}

export function coverOf(mod: Mod): string | undefined {
  const img = mod.images?.find((i) => i.kind === 'cover') ?? mod.images?.[0]
  return img?.thumb ?? img?.url
}

export const KIND_LABEL: Record<Mod['kind'], string> = {
  framework: 'Framework',
  campaign: 'Campaign',
  progression: 'Progression',
  reskin: 'Reskin',
  units: 'Units',
  submod: 'Submod',
  patch: 'Patch',
  translation: 'Translation',
  assets: 'Assets',
  utility: 'Utility',
  collection: 'Collection'
}
