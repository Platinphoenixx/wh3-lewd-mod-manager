/**
 * The Community showcase (mocks/cn1–cn3): what is featured, new, updated and liked, what the player subscribed to, and
 * "For you" – ranked on this PC from the player's playsets and subscriptions; nothing of it is sent. Every card says
 * why it is there.
 */
import type { Catalog, Mod, SceneAuthor } from '@catalog/schema'
import { normName } from './authors'
import { FACTIONS } from './suggest'
import { notSuggested } from './install'
import { mark, say } from './text'

export type SubKind = 'author' | 'faction' | 'character' | 'theme'
/** A subscription: `key` is the normalised name (authors, characters) or the tag (factions) or theme id. */
export interface Subscription { kind: SubKind; key: string; name: string }

/** Themes one can subscribe to, by what a mod is. */
export const THEMES: { key: string; name: string; text: string; is(m: Mod): boolean }[] = [
  { key: 'reskins', name: mark('Reskins'), text: mark('looks for lords and units'), is: (m) => m.kind === 'reskin' },
  { key: 'campaigns', name: mark('Campaigns'), text: mark('new lewd campaigns and stages'), is: (m) => m.kind === 'campaign' || m.kind === 'progression' },
  { key: 'translations', name: mark('Translations'), text: mark('English versions of other mods'), is: (m) => m.kind === 'translation' }
]

export type Why = 'pick' | 'new' | 'version' | 'updated' | 'favourite'
export interface FeedItem {
  mod: Mod
  why: Why
  /** Why it is shown, best reason first ("From Endo, you subscribed"). */
  reasons: string[]
  score: number
}

/** What the feed knows about the player, all from this PC. */
export interface FeedContext {
  today: string
  subs: Subscription[]
  /** Catalog mod ids in the player's playsets. */
  playsetMods: Set<string>
  /** Characters the player plays (lower case) and factions (catalog tags). */
  characters: Set<string>
  factions: Set<string>
  /** Authors of mods in the playsets (normName). */
  authorsUsed: Set<string>
  notForMe: Set<string>
  /** Statistics shared: the "played 1 h+" numbers count for Favourites. */
  statsOn?: boolean
}

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000
const isStub = (m: Mod) => (m.curation?.openQuestions ?? []).some((q) => q.includes('Known only from references'))
const lewd = (m: Mod) => !(m.tags ?? []).includes('general')
const gone = (m: Mod) => m.status === 'superseded' || m.status === 'abandoned'
/** Mods worth showing at all: no placeholders known only from references, nothing replaced or gone. */
export const showable = (m: Mod): boolean => !isStub(m) && !gone(m)

export function sceneOf(catalog: Catalog, m: Mod): SceneAuthor | undefined {
  const names = new Set((m.authors ?? []).map(normName))
  return (catalog.scene ?? []).find((a) => a.names.some((n) => names.has(normName(n))))
}
export const isBig = (catalog: Catalog, m: Mod): boolean => !!sceneOf(catalog, m)?.big
const reach = (catalog: Catalog, m: Mod) => sceneOf(catalog, m)?.reach ?? 0

/** The kicker over a featured card: "New from Endo ✦", "New version from a big name", "Picked by the maintainers". */
export function featuredKicker(catalog: Catalog, m: Mod): string {
  const a = sceneOf(catalog, m)
  const who = a ? `${a.name}${a.id ? ' ✦' : ''}` : (m.authors ?? [])[0] ?? ''
  if (m.featured?.why === 'pick') return say('Picked by the maintainers')
  if (m.featured?.why === 'version') return who ? say('New version from {name}', { name: who }) : say('New version')
  if (m.featured?.why === 'new') return who ? say('New from {name}', { name: who }) : say('New')
  // Not featured itself (the row is topped up): what it is, not that it is new.
  return who ? say('From {name}', { name: who }) : ''
}

/** Featured now: maintainers' picks, then the newest of the big names; topped up with the newest lewd mods of big names
 * and the most recommended, so there are always `n`. */
export function featured(catalog: Catalog, today: string, n = 3): Mod[] {
  const live = catalog.mods.filter((m) => m.featured && m.featured.until >= today && showable(m))
  const order = (m: Mod) => (m.featured?.headline ? 0 : m.featured?.why === 'pick' ? 1 : 2)
  const out = live.sort((a, b) => order(a) - order(b) || b.featured!.since.localeCompare(a.featured!.since) || reach(catalog, b) - reach(catalog, a))
  const have = new Set(out.map((m) => m.id))
  const more = catalog.mods
    .filter((m) => !have.has(m.id) && showable(m) && lewd(m) && isBig(catalog, m) && hasPicture(m))
    .sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '') || (b.hearts ?? 0) - (a.hearts ?? 0))
  return [...out, ...more].slice(0, Math.max(n, out.length))
}
/** The mod that leads the start page (a pick with a headline), while it lasts. */
export const headliner = (mods: Mod[]): Mod | undefined => mods.find((m) => m.featured?.headline)
/** What turns in the start page's banner: the featured mods, or – while something big leads – it and the mods it names alone. */
export function bannerMods(catalog: Catalog, today: string, n = 5): Mod[] {
  const list = featured(catalog, today, n)
  const lead = headliner(list)
  const more = lead?.featured?.headline?.with
  return lead && more ? [lead, ...more.flatMap((id) => catalog.mods.find((m) => m.id === id && showable(m)) ?? [])] : list
}
const hasPicture = (m: Mod) => (m.images ?? []).length > 0

/** In the catalog for `within` days, newest first. */
export function newMods(catalog: Catalog, today: string, within = 30): Mod[] {
  return catalog.mods
    .filter((m) => showable(m) && m.added && days(m.added, today) < within)
    .sort((a, b) => b.added!.localeCompare(a.added!) || reach(catalog, b) - reach(catalog, a))
}

/** Changed in the last `within` days (any source's newest file, or a new version), not new ones; newest first. */
export function updatedMods(catalog: Catalog, today: string, within = 30): Mod[] {
  const when = (m: Mod) => [m.newVersion?.date ?? '', (m.updated ?? '').slice(0, 10)].sort().pop()!
  return catalog.mods
    .filter((m) => showable(m) && when(m) && days(when(m), today) < within && !(m.added && days(m.added, today) < within && m.added >= when(m)))
    .sort((a, b) => when(b).localeCompare(when(a)))
}
export const updatedOn = (m: Mod): string => [m.newVersion?.date ?? '', (m.updated ?? '').slice(0, 10)].sort().pop()!

/** Most recommended (♥), with what players had running an hour or more when they share statistics; few hearts count
 * for less than they would alone (a mod needs several before it leads). */
export function favourites(catalog: Catalog, statsOn = false): Mod[] {
  const played = (m: Mod) => (statsOn ? Object.values(catalog.stats?.played?.mods?.[m.id] ?? {}).reduce((a, b) => a + b, 0) : 0)
  const score = (m: Mod) => {
    const h = m.hearts ?? 0
    return h * (h / (h + 2)) + played(m) * 0.3
  }
  return catalog.mods.filter((m) => showable(m) && score(m) > 0).sort((a, b) => score(b) - score(a))
}

/** Whether a mod falls under a subscription. */
export function matches(m: Mod, s: Subscription): boolean {
  const tags = (m.tags ?? []).map((t) => t.toLowerCase())
  if (s.kind === 'author') return (m.authors ?? []).some((a) => normName(a) === s.key) || (m.makers ?? []).includes(s.key)
  if (s.kind === 'faction') return tags.includes(s.key) || (m.factionLook ?? []).includes(s.key)
  if (s.kind === 'character') return tags.some((t) => normName(t) === s.key) || (m.playAs ?? []).some((p) => normName(p.character) === s.key)
  return THEMES.find((t) => t.key === s.key)?.is(m) ?? false
}

/** "Endo", "Wood Elves", "Alarielle", "Reskins": what a subscription is called. */
export const subName = (s: Subscription): string => (s.kind === 'theme' ? say(THEMES.find((t) => t.key === s.key)?.name ?? s.name) : s.name)

export const subKey = (s: Pick<Subscription, 'kind' | 'key'>): string => `${s.kind}:${s.key}`
export const authorSub = (name: string, id?: string): Subscription => ({ kind: 'author', key: id ?? normName(name), name })
export const factionSub = (tag: string): Subscription => ({ kind: 'faction', key: tag.toLowerCase(), name: FACTIONS[tag.toLowerCase()] ?? tag })
export const characterSub = (name: string): Subscription => ({ kind: 'character', key: normName(name), name })

/** Why a mod fits this player (several reasons, the strongest first), empty when nothing ties it to them. */
export function reasonsFor(catalog: Catalog, m: Mod, ctx: FeedContext): { reasons: string[]; score: number } {
  const out: { text: string; w: number }[] = []
  for (const s of ctx.subs) if (matches(m, s)) out.push({ text: s.kind === 'author' ? say('From {name}, you subscribed', { name: subName(s) }) : say('{name}, you subscribed', { name: subName(s) }), w: 60 })
  const tags = (m.tags ?? []).map((t) => t.toLowerCase())
  const char = [...ctx.characters].find((c) => tags.some((t) => normName(t) === normName(c)) || (m.playAs ?? []).some((p) => normName(p.character) === normName(c)))
  if (char) out.push({ text: say('For {name}, whom you play', { name: cap(char) }), w: 30 })
  const fac = tags.find((t) => ctx.factions.has(t))
  if (fac && !char) out.push({ text: say('For {name}, which you play', { name: FACTIONS[fac] ?? cap(fac) }), w: 20 })
  const on = (m.relations ?? []).find((r) => ['extends', 'requires', 'recommends'].includes(r.kind) && 'mod' in r.target && ctx.playsetMods.has(r.target.mod))
  if (on && 'mod' in on.target) out.push({ text: say('Builds on {name} in your playsets', { name: catalog.mods.find((x) => x.id === (on.target as { mod: string }).mod)?.name ?? '' }), w: 25 })
  if ((m.authors ?? []).some((a) => ctx.authorsUsed.has(normName(a))) && !out.some((o) => o.w === 60)) out.push({ text: say('By {name}, whose mods you use', { name: (m.authors ?? [])[0] }), w: 15 })
  out.sort((a, b) => b.w - a.w)
  return { reasons: out.map((o) => o.text), score: out.reduce((a, o) => a + o.w, 0) }
}
const cap = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase())

/**
 * "For you": featured first, then new and updated mods that fit the player (subscriptions, their characters and
 * factions, built on their mods, authors they use), then favourites; what does not fit comes further down, never
 * hidden – except what they marked "Not for me" and what is already in all their playsets.
 */
export function forYou(catalog: Catalog, ctx: FeedContext, limit = 40): FeedItem[] {
  const items = new Map<string, FeedItem>()
  // What the app recommends nowhere, and its translations; "New" and a subscription list them all the same.
  const aside = new Set(catalog.mods.filter(notSuggested).map((m) => m.id))
  const ofAside = (m: Mod) => aside.has(m.id) || (m.kind === 'translation' && m.relations.some((r) => r.kind === 'extends' && 'mod' in r.target && aside.has(r.target.mod)))
  const add = (m: Mod, why: Why, base: string, weight: number) => {
    if (ofAside(m)) return
    if (ctx.notForMe.has(m.id) || ctx.playsetMods.has(m.id) || !showable(m)) return
    const r = reasonsFor(catalog, m, ctx)
    const score = weight + r.score
    const was = items.get(m.id)
    if (!was || was.score < score) items.set(m.id, { mod: m, why, reasons: [...r.reasons, base].filter(Boolean), score })
  }
  for (const m of featured(catalog, ctx.today)) add(m, m.featured?.why === 'pick' ? 'pick' : m.featured?.why === 'version' ? 'version' : 'new', featuredKicker(catalog, m), 100)
  for (const m of newMods(catalog, ctx.today)) add(m, 'new', say('New in the catalog'), lewd(m) ? 12 : 4)
  for (const m of updatedMods(catalog, ctx.today)) add(m, m.newVersion && days(m.newVersion.date, ctx.today) < 30 ? 'version' : 'updated', m.newVersion ? say('New version') : say('Updated'), lewd(m) ? 8 : 2)
  favourites(catalog, ctx.statsOn).slice(0, 30).forEach((m, i) => add(m, 'favourite', say('Players recommend it'), 10 - i * 0.2))
  return [...items.values()].sort((a, b) => b.score - a.score).slice(0, limit)
}

/** Mods of the player's subscriptions that are new or have a new version: the cards on the Community tab. */
export function fromSubscriptions(catalog: Catalog, subs: Subscription[], today: string, within = 30): FeedItem[] {
  if (!subs.length) return []
  const recent = new Map<string, Why>()
  for (const m of newMods(catalog, today, within)) recent.set(m.id, 'new')
  for (const m of updatedMods(catalog, today, within)) if (!recent.has(m.id)) recent.set(m.id, m.newVersion ? 'version' : 'updated')
  const out: FeedItem[] = []
  for (const m of catalog.mods) {
    const why = recent.get(m.id)
    // Every subscription it belongs to (the first names it on the card; filtering by any of them finds it).
    const hit = why ? subs.filter((x) => matches(m, x)) : []
    if (why && hit.length) out.push({ mod: m, why, reasons: hit.map(subName), score: Date.parse(why === 'new' ? m.added! : updatedOn(m)) })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** What the player was told about their subscriptions: the subscriptions known then and, per mod, the news told. */
export interface SubNewsSeen { subs: string[]; mods: Record<string, string> }

/**
 * News cards for the player's subscriptions: a new mod or a new version, once each. What a subscription already had
 * when the player took it out is only remembered (a new subscription brings no pile of cards for old news), and so is
 * everything on the very first run (`seen` null).
 */
export function subscriptionNews(catalog: Catalog, subs: Subscription[], today: string, seen: SubNewsSeen | null): { news: { text: string; mod: string }[]; seen: SubNewsSeen } {
  const known = new Set(seen?.subs ?? [])
  const next: SubNewsSeen = { subs: subs.map(subKey), mods: { ...(seen?.mods ?? {}) } }
  const news: { text: string; mod: string }[] = []
  for (const m of catalog.mods) {
    if (!showable(m)) continue
    const s = subs.find((x) => matches(m, x))
    if (!s) continue
    const isNew = m.added && days(m.added, today) < 14
    const day = isNew ? `added:${m.added}` : m.newVersion && days(m.newVersion.date, today) < 14 ? `version:${m.newVersion.date}` : ''
    if (!day || next.mods[m.id] === day) continue
    next.mods[m.id] = day
    if (seen === null || !subs.some((x) => known.has(subKey(x)) && matches(m, x))) continue
    const who = subName(s)
    news.push({
      text: isNew
        ? (s.kind === 'author' ? say('New from {name}, you subscribed: {mod}', { name: who, mod: m.name }) : say('New for {name}, you subscribed: {mod}', { name: who, mod: m.name }))
        : say('New version of {mod} ({name}, you subscribed)', { mod: m.name, name: who }),
      mod: m.id
    })
  }
  return { news, seen: next }
}

/** Subscriptions to suggest in the dialog: authors of the playsets' mods (most mods first), characters played, factions. */
export function suggestedSubs(catalog: Catalog, ctx: Pick<FeedContext, 'playsetMods' | 'characters' | 'factions'>): Subscription[] {
  const count = new Map<string, { name: string; n: number; id?: string }>()
  for (const id of ctx.playsetMods) {
    const m = catalog.mods.find((x) => x.id === id)
    for (const a of m?.authors ?? []) {
      const sc = sceneOf(catalog, { ...m!, authors: [a] })
      const key = sc?.id ?? normName(a)
      const e = count.get(key) ?? { name: sc?.name ?? a, n: 0, id: sc?.id }
      e.n++
      count.set(key, e)
    }
  }
  const authors = [...count.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 6).map(([k, e]) => ({ kind: 'author' as const, key: k, name: e.name }))
  return [
    ...authors,
    ...[...ctx.characters].map((c) => characterSub(cap(c))),
    ...[...ctx.factions].filter((f) => FACTIONS[f]).map(factionSub)
  ]
}

/** How many catalog mods a subscription covers, and how many of them are new in the last 30 days. */
export function subCounts(catalog: Catalog, s: Subscription, today: string): { mods: number; fresh: number } {
  const ms = catalog.mods.filter((m) => showable(m) && matches(m, s))
  return { mods: ms.length, fresh: ms.filter((m) => (m.added && days(m.added, today) < 30) || (m.newVersion && days(m.newVersion.date, today) < 30)).length }
}
