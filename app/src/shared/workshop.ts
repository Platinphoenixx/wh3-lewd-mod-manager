import { targetKey, type CatalogIndex } from './match'
import type { Profile } from './profile'
import { say } from './text'

/**
 * Searching the Steam Workshop from the Mods tab (only when the player switches it on): what is asked (main/steamWorker.ts asks the
 * player's own Steam client) and how a mod nobody has put into the catalog is shown.
 */
export interface WorkshopItem {
  id: string
  title: string
  description: string
  /** YYYY-MM-DD */
  updated: string
  subscribers: number
  up: number
  down: number
  /** How many Workshop items Steam lists as required; which ones it does not say here. */
  needs: number
  tags: string[]
  picture?: string
}
export type WorkshopKind = 'graphical' | 'units' | 'campaign' | 'battle' | 'overhaul' | 'ui'
export type WorkshopOrder = 'match' | 'subscribers' | 'updated'
export interface WorkshopQuery { text: string; order: WorkshopOrder; kind?: WorkshopKind; page: number }
export interface WorkshopResult { ok: boolean; message?: string; total: number; items: WorkshopItem[]; /** Steam has no further page. */ last: boolean }

export const WORKSHOP_PAGE = 50

const CLOSED = 'Steam is not running. Start Steam, then try again.'
export const STEAM_SILENT = 'Steam did not answer. Try again in a moment.'
const STOPPED = /^The Steam helper stopped unexpectedly \(code (.*)\)\.$/
export const steamStopped = (code: number): string => `The Steam helper stopped unexpectedly (code ${code}).`
/** What went wrong with Steam, from the words its library gives main. */
export function steamProblem(raw: string | undefined): string {
  if (/IPC pipe|not running/i.test(raw ?? '')) return CLOSED
  return `Steam: ${(raw ?? 'no answer').replace(/[.\s]+$/, '')}. Is Steam running and does this account own the game?`
}
/** Steam did not remove the files although the item was unsubscribed (main/steam.ts). */
export const STEAM_KEPT = 'steam-kept-the-files'
/** The same in the player's language where it has words for it. */
export function steamWords(message: string | undefined): string | undefined {
  if (message === CLOSED) return say('Steam is not running. Start Steam, then try again.')
  if (message === STEAM_SILENT) return say('Steam did not answer. Try again in a moment.')
  if (message === STEAM_KEPT) return say('Steam kept the old files. Close the app, unsubscribe on Steam, wait until the folder is gone, then subscribe again.')
  const code = STOPPED.exec(message ?? '')?.[1]
  return code === undefined ? message : say('The Steam helper stopped unexpectedly (code {code}).', { code })
}
/** Steam's own tags for the game, in the words the app uses. */
export const WORKSHOP_KINDS: Record<WorkshopKind, string> = {
  graphical: 'Looks', units: 'Units', campaign: 'Campaign', battle: 'Battle', overhaul: 'Gameplay', ui: 'Interface'
}
export const WORKSHOP_ORDERS: Record<WorkshopOrder, string> = { match: 'Best match', subscribers: 'Most subscribers', updated: 'Newest' }

/** A query as main lets it through to Steam, or null: the window's words are never trusted. */
export function validQuery(q: unknown): WorkshopQuery | null {
  const x = q as Partial<WorkshopQuery> | null
  if (!x || typeof x.text !== 'string' || !Object.hasOwn(WORKSHOP_ORDERS, x.order ?? '')) return null
  if (x.kind !== undefined && !Object.hasOwn(WORKSHOP_KINDS, x.kind)) return null
  if (!Number.isInteger(x.page) || x.page! < 1 || x.page! > 200) return null
  return { text: x.text.trim().slice(0, 120), order: x.order!, page: x.page!, ...(x.kind ? { kind: x.kind } : {}) }
}

export const kindOf = (i: Pick<WorkshopItem, 'tags'>): WorkshopKind | undefined =>
  i.tags.map((t) => t.toLowerCase()).find((t): t is WorkshopKind => Object.hasOwn(WORKSHOP_KINDS, t))

/** The last big game update: its day, and its number as its title ("Update 9.0") or the installed game (9.0.6) has it, else its day. */
export function majorUpdate(updates: { date: string; title: string }[] | undefined, gameVersion?: string): { date: string; name: string } {
  const last = [...(updates ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0]
  const date = last?.date.slice(0, 10) ?? ''
  return { date, name: /\b\d+\.\d+(?:\.\d+)?\b/.exec(last?.title ?? '')?.[0] ?? /^\d+\.\d+/.exec(gameVersion ?? '')?.[0] ?? date }
}

/** The catalog's mod for an item, if it has a page of its own there. */
export function catalogMod(index: CatalogIndex, id: string): string | undefined {
  const all = [index.bySteamId.get(id), ...(index.steamOwners?.get(id) ?? [])]
  for (const t of all) if (t && 'mod' in t && index.mods.has(t.mod)) return t.mod
  return undefined
}

/** How a playset names the item: as what the catalog knows it as, else by its number. */
export function workshopKey(index: CatalogIndex, id: string): string {
  const t = index.bySteamId.get(id)
  return t ? targetKey(t) : `steamId:${id}`
}

export type ItemState = 'in' | 'off' | 'new'
/** Whether a playset has the item: added by the player, or in the list it was made from (`base`). */
export function stateIn(p: Pick<Profile, 'extras' | 'off' | 'removed' | 'takenOut'>, key: string, base: string[] = []): ItemState {
  if (p.extras.includes(key)) return p.off?.includes(key) ? 'off' : 'in'
  return !base.includes(key) || p.takenOut?.includes(key) ? 'new' : p.removed.includes(key) ? 'off' : 'in'
}

/** An item's description without Steam's markup: pictures and videos go, links keep their words. */
export function plainText(s: string): string {
  return s.replace(/\r/g, '')
    .replace(/\[img\][\s\S]*?\[\/img\]|\[previewyoutube=[^\]]*\](?:\[\/previewyoutube\])?/gi, '')
    .replace(/\[\*\]\s*/g, '• ').replace(/\[hr\](?:\[\/hr\])?/gi, '\n')
    .replace(/\[\/?(?:h[1-6]|b|u|i|strike|spoiler|noparse|list|olist|quote|code|table|tr|th|td|url)(?:=[^\]]*)?\]/gi, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Of the ratings, how many are good (percent); nothing with fewer than 10. */
export const goodShare = (i: Pick<WorkshopItem, 'up' | 'down'>): number | undefined => (i.up + i.down >= 10 ? Math.round((100 * i.up) / (i.up + i.down)) : undefined)

/** The next page behind what is shown: Steam moves items between pages while the player reads, so one can come twice. */
export const joined = (a: WorkshopItem[], b: WorkshopItem[]): WorkshopItem[] => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))]
