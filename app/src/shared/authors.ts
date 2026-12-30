import type { AuthorProfile, Catalog, Mod, ModTarget, Preset } from '@catalog/schema'
import { baseKeys, type Profile } from './profile'
import type { AuthorOp } from './api'
import { linkIn, modsOfLink } from './addmods'
import type { CatalogIndex } from './match'
import { say } from './text'

/** Spellings of a name count as one: case, spaces and punctuation do not matter ("Kerberos" = "kerberos "). */
/** A name without case, spaces and punctuation; letters of every script count (two Chinese names must not both become ""). */
export const normName = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** The author page behind a name the catalog shows (null when that author has no key). */
export function authorByName(catalog: Catalog, name: string): AuthorProfile | null {
  const n = normName(name)
  return catalog.authors?.find((a) => a.names.some((x) => normName(x) === n)) ?? null
}

/** Every author name of the catalog with its number of mods, most mods first. */
export function catalogNames(catalog: Catalog): { name: string; mods: number }[] {
  const count = new Map<string, { name: string; mods: number }>()
  for (const m of catalog.mods) {
    for (const a of m.authors ?? []) {
      const k = normName(a)
      if (!k) continue
      const c = count.get(k) ?? { name: a.trim(), mods: 0 }
      c.mods++
      count.set(k, c)
    }
  }
  return [...count.values()].sort((a, b) => b.mods - a.mods || a.name.localeCompare(b.name))
}

/** Other spellings that are probably the same person ("Kerberos" → "Kerberos 2"): same letters, digits aside. */
export function similarNames(all: { name: string; mods: number }[], name: string): { name: string; mods: number }[] {
  const core = normName(name).replace(/\d+$/, '')
  if (core.length < 3) return []
  return all.filter((x) => normName(x.name) !== normName(name) && normName(x.name).replace(/\d+$/, '') === core)
}

/** A Steam, LoversLab or Nexus Mods profile a mod page links (the same person behind several names). */
const profileOf = (url: string): string | null => {
  const m = /steamcommunity\.com\/(profiles\/\d+|id\/[^/?#]+)|loverslab\.com\/profile\/(\d+)|nexusmods\.com\/(?:[a-z0-9]+\/)?users\/(\d+)/i.exec(url)
  return m ? (m[1] ? `steam:${m[1].toLowerCase()}` : m[2] ? `ll:${m[2]}` : `nexus:${m[3]}`) : null
}

/**
 * Other names an author may go by. `variants`: the same name with a number ("Kerberos 2", his LoversLab name) – a key
 * should hold them, so they are taken along. `shared`: names whose mods link the same profile page – only a question
 * ("Same person?"), since a co-author's or a re-uploader's mods link it too (Habu on ATB, a re-upload of Endo's mod).
 */
export function relatedNames(catalog: Catalog, names: string[]): { variants: { name: string; mods: number }[]; shared: { name: string; mods: number }[] } {
  const all = catalogNames(catalog)
  const have = new Set(names.map(normName))
  const variants = names.flatMap((n) => similarNames(all, n)).filter((x, i, l) => !have.has(normName(x.name)) && l.findIndex((y) => y.name === x.name) === i)
  const taken = new Set([...have, ...variants.map((v) => normName(v.name))])
  const theirs = (m: Mod) => (m.authors ?? []).some((a) => taken.has(normName(a)))
  const profiles = new Set(catalog.mods.filter(theirs).flatMap((m) => (m.authorPages ?? []).map((p) => profileOf(p.url)).filter((p): p is string => !!p)))
  const others = new Set<string>()
  for (const m of catalog.mods) {
    if (!(m.authorPages ?? []).some((p) => profiles.has(profileOf(p.url) ?? ''))) continue
    for (const a of m.authors ?? []) if (!taken.has(normName(a))) others.add(normName(a))
  }
  return { variants, shared: all.filter((x) => others.has(normName(x.name))) }
}

/** The catalog mods of an author (by their names or the build's `makers`). */
export function modsOfAuthor(catalog: Catalog, author: { id: string; names: string[] }): Mod[] {
  const names = new Set(author.names.map(normName))
  return catalog.mods.filter((m) => m.makers?.includes(author.id) || (m.authors ?? []).some((a) => names.has(normName(a))))
}

/**
 * The mod an author means by what they typed or pasted: a name of the catalog (a placeholder's too), or a link to the mod's
 * page. A Workshop mod the catalog does not know yet goes by its number; the build takes it into the catalog then.
 */
export function targetOf(catalog: Catalog, index: CatalogIndex, text: string): ModTarget | null {
  const q = text.trim()
  if (!q) return null
  const link = linkIn(q)
  if (link?.steam) return index.bySteamId.get(link.steam) ?? { steamId: link.steam }
  if (link) { const m = modsOfLink(catalog, link)[0]; return m ? { mod: m.id } : null }
  const m = catalog.mods.find((x) => x.name === q)
  if (m) return { mod: m.id }
  const e = catalog.external.find((x) => x.name === q)
  return e ? { external: e.id } : null
}

/** What an author can edit of a mod, as the editor holds it. */
export interface ModForm {
  summary: string
  description: string
  status: string
  knownIssues: string[]
  installNotes: string[]
  packs: { file: string; optional?: boolean; exclusiveGroup?: string; note?: string }[]
  gameSettings: { key: string; min: number; reason: string }[]
  /** Who helped, what they did, and their support page. */
  credits: { name: string; role: string; url?: string }[]
  relations: { kind: string; target: ModTarget; note?: string }[]
  loadOrder: { side: 'above' | 'below'; target: ModTarget }[]
  /** Addresses of its pictures, the first is the cover. */
  images: string[]
  /** Its title and text on the start page, while the page leads with it. */
  headline?: { title: string; text: string }
  /** Only for a campaign as these characters (a play-as overwrite or compat pack). */
  onlyFor: string[]
}

export function formOf(mod: Mod): ModForm {
  return {
    summary: mod.summary ?? '',
    description: mod.description ?? '',
    status: mod.status ?? '',
    knownIssues: [...(mod.knownIssues ?? [])],
    installNotes: [...(mod.installNotes ?? [])],
    packs: mod.packs.map((p) => ({ file: p.file, ...(p.optional ? { optional: true } : {}), ...(p.exclusiveGroup ? { exclusiveGroup: p.exclusiveGroup } : {}), ...(p.note ? { note: p.note } : {}) })),
    gameSettings: (mod.gameSettings ?? []).map((g) => ({ key: g.key, min: g.min, reason: g.reason })),
    credits: (mod.credits ?? []).map((p) => { const url = mod.support?.find((s) => s.owner === p.name)?.url; return { name: p.name, role: p.role, ...(url ? { url } : {}) } }),
    relations: mod.relations.map((r) => ({ kind: r.kind, target: r.target, ...(r.note ? { note: r.note } : {}) })),
    loadOrder: [
      ...(mod.loadOrder?.above ?? []).map((t) => ({ side: 'above' as const, target: t })),
      ...(mod.loadOrder?.below ?? []).map((t) => ({ side: 'below' as const, target: t }))
    ],
    images: (mod.images ?? []).map((i) => i.url),
    onlyFor: [...(mod.onlyFor ?? [])],
    ...(mod.featured?.headline ? { headline: { title: mod.featured.headline.title, text: mod.featured.text ?? mod.summary } } : {})
  }
}

const tkey = (t: ModTarget) => JSON.stringify(t)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The changes between the mod as the catalog has it and the author's form, as the relay takes them. */
export function opsFromForm(mod: Mod, form: ModForm): AuthorOp[] {
  const was = formOf(mod)
  const ops: AuthorOp[] = []
  const set = (field: Extract<AuthorOp, { set: unknown }>['set']['field'], value: unknown, before?: string[]) =>
    ops.push({ set: { field, value, ...(before ? { before } : {}) } })
  if (form.summary.trim() !== was.summary.trim()) set('summary', form.summary.trim())
  if (form.description.trim() !== was.description.trim()) set('description', form.description.trim())
  if (form.status && form.status !== was.status) set('status', form.status)
  const lines = (l: string[]) => l.map((x) => x.trim()).filter(Boolean)
  if (!same(lines(form.knownIssues), was.knownIssues)) set('knownIssues', lines(form.knownIssues), was.knownIssues)
  if (!same(lines(form.installNotes), was.installNotes)) set('installNotes', lines(form.installNotes), was.installNotes)
  if (!same(lines(form.images), was.images)) set('images', lines(form.images))
  if (!same(lines(form.onlyFor), was.onlyFor)) set('onlyFor', lines(form.onlyFor))
  if (form.headline && !same({ title: form.headline.title.trim(), text: form.headline.text.trim() }, was.headline)) set('headline', { title: form.headline.title.trim(), text: form.headline.text.trim() })
  const packs = form.packs.filter((p) => p.file.trim()).map((p) => ({ ...p, file: p.file.trim() }))
  if (!same(packs, was.packs)) set('packs', packs)
  if (!same(form.gameSettings, was.gameSettings)) set('gameSettings', form.gameSettings)
  const credits = form.credits.filter((p) => p.name.trim() && p.role.trim()).map((p) => ({ name: p.name.trim(), role: p.role.trim(), ...(p.url?.trim() ? { url: p.url.trim() } : {}) }))
  if (!same(credits, was.credits)) set('credits', credits)
  const rel = (r: { kind: string; target: ModTarget }) => `${r.kind}|${tkey(r.target)}`
  const before = new Map(was.relations.map((r) => [rel(r), r]))
  const after = new Map(form.relations.map((r) => [rel(r), r]))
  for (const [k, r] of before) if (!after.has(k)) ops.push({ removeRelation: { kind: r.kind, target: r.target as { mod: string } } })
  for (const [k, r] of after) {
    const old = before.get(k)
    if (!old || (r.note ?? '') !== (old.note ?? '')) ops.push({ addRelation: { kind: r.kind, target: r.target as { mod: string }, ...(r.note ? { note: r.note } : {}) } })
  }
  const lo = (x: { side: string; target: ModTarget }) => `${x.side}|${tkey(x.target)}`
  const loWas = new Set(was.loadOrder.map(lo))
  const loNow = new Set(form.loadOrder.map(lo))
  for (const x of was.loadOrder) if (!loNow.has(lo(x))) ops.push({ loadOrder: { side: x.side, target: x.target as { mod: string }, remove: true } })
  for (const x of form.loadOrder) if (!loWas.has(lo(x))) ops.push({ loadOrder: { side: x.side, target: x.target as { mod: string } } })
  return ops
}

/** "New version" cards: mods in the player's profiles whose author entered a version newer than the last one seen. */
export function updateNews(catalog: Catalog, profileMods: Set<string>, seen: Record<string, string>): { news: { text: string; mod: string }[]; seen: Record<string, string> } {
  const next = { ...seen }
  const news: { text: string; mod: string }[] = []
  for (const m of catalog.mods) {
    const u = m.authorUpdate
    if (!u) continue
    const known = seen[m.id]
    next[m.id] = u.date
    if (!profileMods.has(m.id) || !known || known >= u.date) continue // the first sight of a version is no news
    const vars = { name: m.name, version: u.version ?? '', note: u.note ?? '' }
    news.push({
      mod: m.id,
      text: u.note
        ? say(u.version ? 'New version of {name} ({version}) from its author: {note}' : 'New version of {name} from its author: {note}', vars)
        : say(u.version ? 'New version of {name} ({version}) from its author.' : 'New version of {name} from its author.', vars)
    })
  }
  return { news, seen: next }
}

/**
 * The playset as a profile plays it. When its makers changed it after the profile was made (or after the player last
 * decided), the profile keeps the entries from before the first such change until its player takes the change over;
 * a player who kept their list plays it on. `pending` lists what changed, for the question in the editor.
 */
export function presetForProfile(preset: Preset, profile: Pick<Profile, 'createdAt' | 'templateSeen' | 'templateKept'>): {
  preset: Preset; pending: NonNullable<Preset['authorChanges']>
} {
  const seen = profile.templateSeen ?? profile.createdAt.slice(0, 10)
  const pending = (preset.authorChanges ?? []).filter((c) => c.date > seen)
  const entries = profile.templateKept?.entries ?? pending[0]?.before
  return { preset: entries ? { ...preset, entries } : preset, pending }
}

/** The player takes the makers' changes over: the playset as it is now. */
export function takeOver<P extends Pick<Profile, 'createdAt' | 'templateSeen' | 'templateKept'> & Partial<Pick<Profile, 'off' | 'removed' | 'takenOut'>>>(profile: P, preset: Preset): P {
  const { templateKept: _drop, ...rest } = profile
  // A mod the player had added and switched off stays off when the list has it now: there `removed` says so.
  const base = new Set(baseKeys(preset))
  const off = (profile.off ?? []).filter((k) => base.has(k))
  // So does one taken out of the playset.
  const out = (profile.takenOut ?? []).filter((k) => base.has(k) && !profile.removed?.includes(k))
  return { ...rest, ...(off.length ? { off: profile.off!.filter((k) => !base.has(k)) } : {}),
    ...(off.length || out.length ? { removed: [...new Set([...(profile.removed ?? []), ...off, ...out])] } : {}),
    templateSeen: (preset.authorChanges ?? []).at(-1)?.date ?? profile.templateSeen } as P
}

/** The player keeps the list they play: the entries as they were, no question until the makers change it again. */
export function keepMine<P extends Pick<Profile, 'createdAt' | 'templateSeen' | 'templateKept'>>(profile: P, preset: Preset): P {
  const { preset: played } = presetForProfile(preset, profile)
  const last = (preset.authorChanges ?? []).at(-1)?.date ?? profile.templateSeen
  return { ...profile, templateSeen: last, templateKept: { date: last ?? '', entries: played.entries } }
}
