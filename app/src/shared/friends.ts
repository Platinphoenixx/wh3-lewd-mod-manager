import type { InstalledPack } from './api'
import type { Catalog, ModRule } from '@catalog/schema'
import type { CatalogIndex } from './match'
import { importPlan, type ImportedMod } from './importlist'
import { EMPTY_ID, type Profile } from './profile'
import { say } from './text'

/**
 * Play with friends: a playset shared by a code (relay/friends.js), not published. The host's app sends the packs it
 * starts the game with, in load order, with what tells their versions apart; a friend's app makes a profile of them that
 * follows the host's, and before each start compares its copies with the host's.
 */

/** One pack of the host's list. Workshop packs carry the item's version (Steam's timeupdated and content manifest), other packs their size. */
export interface FriendEntry {
  pack: string
  steamId?: string
  /** The catalog mod the host's app loads it for (shown by name; the friend's catalog decides where to get it). */
  mod?: string
  /** Workshop: when the installed version was published (s) and its content manifest. */
  t?: number
  m?: string
  /** The file's size (what packs are compared by when a hash is missing on one side). */
  size?: number
  /** SHA-256 of the file: two copies are the same exactly when their hashes are. */
  h?: string
  /** A pack only the host has: not in the catalog and not on the Workshop. */
  own?: boolean
}

export interface FriendMember {
  name: string
  ready: boolean
  missing: number
  rev: number
  differs: FriendDiffer[]
  activity?: string
  at: string
}

export interface FriendDiffer {
  pack: string
  name?: string
  steamId?: string
  /** Whose copy is newer, when it can be told (Workshop items). */
  newer?: 'host' | 'friend'
}

export interface FriendPlayset {
  code: string
  host: string
  name: string
  template?: string
  rev: number
  at: string
  /** Packs the host's own list still misses (0: the host is ready). */
  missing: number
  list: FriendEntry[]
  /** The rules the host starts it with (shared/modrules.ts): friends need the same files in the game. */
  rules?: ModRule[]
  isHost: boolean
  /** A co-op test (shared/coop.ts): the story mods' scripts for two players are loaded on top, and what the mods do is written down. */
  test?: boolean
  /** The other testers, without names. */
  others?: Pick<FriendMember, 'ready' | 'missing' | 'activity' | 'at'>[]
  members?: FriendMember[]
  joined?: boolean
}

/** The friend side of a profile made from a code. */
export interface FriendLink {
  code: string
  host: string
  /** The playset's name at the host. */
  name: string
  rev: number
  /** The host's list as last taken over. */
  list: FriendEntry[]
  rules?: ModRule[]
  /** The list at the last start of the game: the changes since are shown before the next one. */
  played?: FriendEntry[]
  /** The name the player gave themselves for the host's list of friends. */
  me: string
  test?: boolean
}

/** The host side of a profile shared by a code. */
export interface HostLink {
  code: string
  rev: number
  /** What was sent last (JSON of the list and name): unchanged lists are not sent again. */
  sent?: string
  /** The maintainer's co-op test. */
  test?: boolean
}

/** Workshop item → the installed version (appworkshop_1142710.acf). */
export type WorkshopVersions = Record<string, { t: number; m: string }>

/** Steam's appworkshop_<app>.acf: "WorkshopItemsInstalled" { "<id>" { "timeupdated" "…" "manifest" "…" } }. */
export function parseWorkshopState(acf: string): WorkshopVersions {
  const out: WorkshopVersions = {}
  const block = /"WorkshopItemsInstalled"\s*\{([\s\S]*?)\n\t\}/.exec(acf)?.[1] ?? ''
  for (const m of block.matchAll(/"(\d{6,12})"\s*\{([^}]*)\}/g)) {
    const t = Number(/"timeupdated"\s+"(\d+)"/.exec(m[2])?.[1])
    const man = /"manifest"\s+"(\d+)"/.exec(m[2])?.[1]
    if (t && man) out[m[1]] = { t, m: man }
  }
  return out
}

/**
 * The host's list from the packs the game is started with (highest priority first). `keyOf` names the profile entry a pack
 * belongs to: a catalog mod ("mod:x"), or an own one ("steamId:…", "pack:…").
 */
export function friendList(packs: InstalledPack[], keyOf: (p: InstalledPack) => string | undefined, versions: WorkshopVersions, hashes: Record<string, string> = {}): FriendEntry[] {
  const seen = new Set<string>()
  const out: FriendEntry[] = []
  for (const p of packs) {
    const k = p.file.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    const key = keyOf(p) ?? ''
    // The size too for Workshop packs: a friend whose copy of the pack is not from the Workshop is compared by it.
    const e: FriendEntry = { pack: p.file, size: p.size, ...(hashes[p.path] ? { h: hashes[p.path] } : {}) }
    if (key.startsWith('mod:')) e.mod = key.slice(4)
    if (p.source === 'workshop' && p.steamId) {
      e.steamId = p.steamId
      const v = versions[p.steamId]
      if (v) { e.t = v.t; e.m = v.m }
    } else if (!e.mod) e.own = true
    out.push(e)
  }
  return out
}

/** The list as a mod list to import (importPlan): it keeps its order and exact packs. */
export const importedMods = (list: FriendEntry[]): ImportedMod[] =>
  list.map((e) => ({ pack: e.pack, ...(e.steamId ? { steamId: e.steamId } : {}), ...(e.mod ? { key: `mod:${e.mod}` } : {}) }))

export type CopyState = 'ok' | 'missing' | 'older' | 'newer' | 'differs'

export interface CopyCheck {
  entry: FriendEntry
  state: CopyState
  /** The friend's pack that stands for it (when there is one). */
  have?: InstalledPack
}

/** The friend's packs that could stand for the host's (same file name): the ones whose hashes are needed. */
export function friendCandidates(list: FriendEntry[], packs: InstalledPack[]): InstalledPack[] {
  const names = new Set(list.map((e) => e.pack.toLowerCase()))
  return packs.filter((p) => names.has(p.file.toLowerCase()))
}

/**
 * The friend's copies against the host's. With a hash on both sides the hashes decide: the same hash is the same file; a
 * different one is a different file – for a Workshop item older or newer by its installed version, else "differs" (also a
 * Workshop copy that was changed or damaged on disk while Steam still names the same version). Without a hash on one side
 * a Workshop item is compared by its installed version (another manifest at the same time: differs), any other pack by its
 * size.
 */
export function compareCopies(list: FriendEntry[], packs: InstalledPack[], versions: WorkshopVersions, hashes: Record<string, string> = {}): CopyCheck[] {
  const byFile = new Map<string, InstalledPack[]>()
  for (const p of packs) byFile.set(p.file.toLowerCase(), [...(byFile.get(p.file.toLowerCase()) ?? []), p])
  return list.map((entry) => {
    const all = byFile.get(entry.pack.toLowerCase()) ?? []
    // Of several copies with the name, the one with the host's hash first.
    const same = entry.h ? all.find((p) => hashes[p.path] === entry.h) : undefined
    if (same) return { entry, have: same, state: 'ok' }
    const bySize = (have: InstalledPack): CopyCheck => {
      const mine = hashes[have.path]
      if (entry.h && mine) return { entry, have, state: 'differs' }
      return { entry, have, state: entry.size !== undefined && have.size !== entry.size ? 'differs' : 'ok' }
    }
    if (entry.steamId) {
      const have = all.find((p) => p.source === 'workshop' && p.steamId === entry.steamId)
      if (!have) return all[0] ? bySize(all[0]) : { entry, state: 'missing' }
      const mine = versions[entry.steamId]
      const hashed = !!entry.h && !!hashes[have.path] // both known and (see above) not the same
      if (!entry.t || !mine) return hashed ? { entry, have, state: 'differs' } : { entry, have, state: 'ok' } // no version to compare
      if (mine.t < entry.t) return { entry, have, state: 'older' }
      if (mine.t > entry.t) return { entry, have, state: 'newer' }
      if (mine.m === entry.m && !hashed) return { entry, have, state: 'ok' }
      return { entry, have, state: 'differs' }
    }
    const have = all.find((p) => p.source === 'data') ?? all[0]
    if (!have) return { entry, state: 'missing' }
    return bySize(have)
  })
}

/** What a friend's app reports to the host. */
export function friendStatus(checks: CopyCheck[], nameOf: (e: FriendEntry) => string, rev: number) {
  const missing = checks.filter((c) => c.state === 'missing').length
  const differs: FriendDiffer[] = checks.filter((c) => c.state !== 'ok' && c.state !== 'missing').map((c) => ({
    pack: c.entry.pack, name: nameOf(c.entry), ...(c.entry.steamId ? { steamId: c.entry.steamId } : {}),
    ...(c.state === 'newer' ? { newer: 'friend' as const } : c.state === 'older' ? { newer: 'host' as const } : {})
  }))
  return { ready: !missing && !differs.length, missing, differs, rev }
}

export type ListChange =
  | { kind: 'added'; entry: FriendEntry }
  | { kind: 'removed'; entry: FriendEntry }
  | { kind: 'moved'; entry: FriendEntry; above?: FriendEntry }
  | { kind: 'version'; entry: FriendEntry }

/**
 * What changed from one list to the next: packs added and taken out, packs whose version changed, and packs that now stand
 * elsewhere (those outside the longest run both lists keep in the same order), each with the pack it now stands above.
 */
export function listChanges(before: FriendEntry[], after: FriendEntry[]): ListChange[] {
  const k = (e: FriendEntry) => e.pack.toLowerCase()
  const old = new Map(before.map((e) => [k(e), e]))
  const now = new Map(after.map((e) => [k(e), e]))
  const out: ListChange[] = []
  for (const e of after) if (!old.has(k(e))) out.push({ kind: 'added', entry: e })
  for (const e of before) if (!now.has(k(e))) out.push({ kind: 'removed', entry: e })
  // Kept packs: the longest common subsequence stays where it was, the rest moved.
  const a = before.filter((e) => now.has(k(e))).map(k)
  const b = after.filter((e) => old.has(k(e))).map(k)
  const len: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
  const stay = new Set<string>()
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { stay.add(a[i]); i++; j++ } else if (len[i + 1][j] >= len[i][j + 1]) i++; else j++
  }
  after.forEach((e, i) => {
    if (!old.has(k(e))) return
    if (!stay.has(k(e))) out.push({ kind: 'moved', entry: e, above: after[i + 1] })
    const o = old.get(k(e))!
    if ((o.m ?? '') !== (e.m ?? '') || (o.size ?? -1) !== (e.size ?? -1) || (o.h && e.h && o.h !== e.h)) out.push({ kind: 'version', entry: e })
  })
  return out
}

/** "K7PQM2XD" / "k7pq m2xd" → "K7PQ-M2XD"; null when it cannot be a code (relay/friends.js has the same rule). */
export function normFriendCode(v: string): string | null {
  const c = v.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return /^[A-HJ-NP-Z2-9]{8}$/.test(c) ? `${c.slice(0, 4)}-${c.slice(4)}` : null
}

/**
 * The profile for a friend's playset: their list as an imported one (its order and exact packs, nothing pulled in), linked to
 * the code. `keep` is the profile it replaces when the host changed the list: its id, its last start and the player's name stay.
 */
export function friendProfile(catalog: Catalog, index: CatalogIndex, s: Pick<FriendPlayset, 'code' | 'host' | 'name' | 'rev' | 'list' | 'template' | 'rules' | 'test'>, me: string, id: string, keep?: Profile, at = new Date().toISOString()): Profile {
  const host = s.host || say('your friend')
  const plan = importPlan(catalog, index, { label: say("{host}'s playset", { host }), mods: importedMods(s.list) }, at, s.template === EMPTY_ID)
  return {
    id,
    name: s.name,
    ...plan,
    friend: { code: s.code, host, name: s.name, rev: s.rev, list: s.list, ...(s.rules?.length ? { rules: s.rules } : {}), played: keep?.friend?.played ?? s.list, me, ...(s.test ? { test: true } : {}) },
    createdAt: keep?.createdAt ?? at,
    updatedAt: at
  }
}
