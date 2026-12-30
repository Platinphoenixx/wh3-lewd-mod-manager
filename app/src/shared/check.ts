import type { Catalog, Mod, Preset, Relation, RuleFlag } from '@catalog/schema'
import { parseTargetKey, targetKey, type CatalogIndex } from './match'
import { nameOf, type PacksOf, type Profile, type ResolvedProfile } from './profile'
import { isHeldBack, type LookUntil } from './suggest'
import { updateName } from './health'
import { mark, say, say as sayMarked, sayN } from './text'

/**
 * What the catalog would warn about in a player's list, each point with its reason and where the reason comes from.
 * For an imported list these are hints, not a verdict: the list runs for the player. Every point has a stable rule id, so
 * a player can flag the rule as wrong (relay /flag) and a maintainer's decision comes back through the catalog
 * (Catalog.ruleFlags).
 */
export type CheckKind = 'conflict' | 'stops' | 'outdated' | 'requires' | 'order' | 'avoid' | 'old' | 'looks' | 'onlyfor'

/** In the player's language (read when shown). */
export const CHECK_LABEL: Record<CheckKind, string> = {
  get conflict() { return say('Conflict') },
  get stops() { return say('Does not start for others') },
  get outdated() { return say('Outdated') },
  get requires() { return say('Missing requirement') },
  get order() { return say('Load order') },
  get avoid() { return say('Against this setup') },
  get old() { return say('Older than the last big update') },
  get looks() { return say('Looks by stage') },
  get onlyfor() { return say('Only for one campaign') }
}

const KIND_ORDER: CheckKind[] = ['conflict', 'stops', 'outdated', 'requires', 'order', 'avoid', 'old', 'looks', 'onlyfor']

export interface CheckAction {
  type: 'remove' | 'add' | 'move' | 'fix'
  label: string
  key: string
  /** For 'move': the entry it goes directly above. */
  above?: string
  primary?: boolean
}

export interface CheckPoint {
  rule: string
  kind: CheckKind
  title: string
  /** What the app thinks and why. */
  why: string
  source: string
  sourceUrl?: string
  /** The profile entries it is about. */
  keys: string[]
  actions: CheckAction[]
  /** Only a hint (older than the last update; a pair the template itself plays together). */
  info?: boolean
  /** What players or a maintainer said about the rule. */
  status?: string
  /** Title, reason and source in English: what a flag sends to the maintainers (the fields above are the player's language). */
  en?: { title: string; why: string; source: string }
}

type Vars = Record<string, string | number>
const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s)
/** A text in the player's language and in English (`text` is marked where it is written, so the template finds it). */
interface Said { shown: string; en: string }
const said = (text: string, vars?: Vars): Said => ({ shown: sayMarked(text, vars), en: fill(text, vars) })
/** Catalog data (a curated note, a mod's name): the same in every language. */
const plain = (s: string): Said => ({ shown: s, en: s })
const joined = (...parts: Said[]): Said => ({ shown: parts.map((p) => p.shown).join(' '), en: parts.map((p) => p.en).join(' ') })
/** A point from its texts. */
const point = (p: Omit<CheckPoint, 'title' | 'why' | 'source' | 'en'> & { title: Said; why: Said; source: Said }): CheckPoint => {
  const { title, why, source, ...rest } = p
  return { ...rest, title: title.shown, why: why.shown, source: source.shown, en: { title: title.en, why: why.en, source: source.en } }
}

const SOURCE: Record<Relation['source']['type'], string> = {
  loverslab: mark('LoversLab page'),
  discord: mark('Discord post'),
  wiki: mark('Wiki'),
  steam: mark('Workshop page'),
  nexus: mark('Nexus Mods page'),
  inferred: mark('Worked out by the catalog from the packs and pages'),
  community: mark('Accepted from a player'),
  author: mark('Its author, in the app'),
  user: mark('Your own rule')
}

/** A curated note as a sentence (notes are often written as a clause to follow a mod's name). */
const sentence = (s: string) => `${s[0].toUpperCase()}${s.slice(1).replace(/\.?\s*$/, '.')}`

const pairOf = (a: string, b: string) => [a, b].sort().join('|')
export const conflictRule = (a: string, b: string) => `conflict|${pairOf(a, b)}`
export const oldRule = (key: string, lastMajor: string) => `old|${key}|${lastMajor}`

const modOf = (index: CatalogIndex, key: string): Mod | undefined => {
  const t = parseTargetKey(key)
  return 'mod' in t ? index.mods.get(t.mod) : undefined
}

const relationBetween = (index: CatalogIndex, kind: Relation['kind'], a: string, b: string) =>
  modOf(index, a)?.relations.find((r) => r.kind === kind && targetKey(r.target) === b) ??
  modOf(index, b)?.relations.find((r) => r.kind === kind && targetKey(r.target) === a)

const sourceOf = (r?: Relation) => ({ source: said(r ? SOURCE[r.source.type] : mark('Catalog rule')), ...(r?.source.url ? { sourceUrl: r.source.url } : {}) })

/** What players and maintainers said about a rule; null when it is retired. */
export function withFlag(point: CheckPoint, flags?: Record<string, RuleFlag>): CheckPoint | null {
  const f = flags?.[point.rule]
  if (!f) return point
  if (f.decision === 'retired') return null
  if (f.decision === 'changed') return { ...point, ...(f.answer ? { why: f.answer, ...(point.en ? { en: { ...point.en, why: f.answer } } : {}) } : {}) }
  if (f.decision === 'kept') {
    const checked = f.by === 'author'
      ? (f.date ? say('Flagged before and checked by the mod’s author {date}: the rule stays.', { date: f.date }) : say('Flagged before and checked by the mod’s author: the rule stays.'))
      : (f.date ? say('Flagged before and checked {date}: the rule stays.', { date: f.date }) : say('Flagged before and checked: the rule stays.'))
    return { ...point, status: `${checked}${f.answer ? ` ${f.answer}` : ''}` }
  }
  return f.flags ? { ...point, status: sayN(f.flags, '{n} player flagged this as wrong · a maintainer has not looked at it yet', '{n} players flagged this as wrong · a maintainer has not looked at it yet') } : point
}

export function conflictPoint(catalog: Catalog, index: CatalogIndex, c: { a: string; b: string; note?: string }, together = false): CheckPoint {
  const name = (k: string) => nameOf(catalog, index, k)
  // A mod that replaces the other: take out the old one.
  const newer = [c.a, c.b].find((k) => modOf(index, k)?.relations.some((r) => r.kind === 'supersedes' && targetKey(r.target) === (k === c.a ? c.b : c.a)))
  const remove = (k: string, primary = false): CheckAction => ({ type: 'remove', key: k, label: say('Remove {mod}', { mod: name(k) }), ...(primary ? { primary } : {}) })
  const why = c.note ? plain(sentence(c.note)) : said(mark('The catalog marks these two as not working together.'))
  return point({
    rule: conflictRule(c.a, c.b),
    kind: 'conflict',
    title: said(mark('{a} and {b} are both in the list'), { a: name(c.a), b: name(c.b) }),
    why: together ? joined(why, said(mark('The template plays them together.'))) : why,
    ...sourceOf(relationBetween(index, 'incompatible', c.a, c.b)),
    keys: [c.a, c.b],
    actions: newer ? [remove(newer === c.a ? c.b : c.a, true)] : [remove(c.a), remove(c.b)],
    ...(together ? { info: true } : {})
  })
}

/** "{mod} needs {other}" for a requirement the player switched off anyway: to flag the rule when the catalog is wrong. */
export function requiresPoint(catalog: Catalog, index: CatalogIndex, key: string, other: string): CheckPoint {
  const name = (k: string) => nameOf(catalog, index, k)
  const r = modOf(index, key)?.relations.find((x) => x.kind === 'requires' && targetKey(x.target) === other)
  return point({
    rule: `requires|${key}|${other}`, kind: 'requires', title: said(mark('{mod} needs {other}'), { mod: name(key), other: name(other) }),
    why: r?.note ? plain(sentence(r.note)) : said(mark('The catalog has {other} as a requirement of this mod, and it is not in the list.'), { other: name(other) }), ...sourceOf(r), keys: [key],
    actions: [{ type: 'add', key: other, label: say('Add {mod}', { mod: name(other) }), primary: true }]
  })
}

export function oldPoint(catalog: Catalog, index: CatalogIndex, key: string, updated: string | undefined, major: { date: string; title?: string }): CheckPoint {
  const vars = { mod: nameOf(catalog, index, key), updated: updated ?? '', major: major.date, update: major.title ?? '' }
  return point({
    rule: oldRule(key, major.date),
    kind: 'old',
    title: updated ? said(mark('{mod} (updated {updated}, last big game update {major})'), vars) : said(mark('{mod} (last big game update {major})'), vars),
    why: major.title
      ? said(mark('It changes game data and was not updated since “{update}”. Such mods can stop the game after a patch; many still work.'), vars)
      : said(mark('It changes game data and was not updated since that update. Such mods can stop the game after a patch; many still work.')),
    source: said(mark('Update date · last major game update')),
    keys: [key],
    actions: [],
    info: true
  })
}

/** What the app says about a character's looks by stage, as something a player can flag. */
export function lookPoint(s: LookUntil): CheckPoint {
  return point({
    rule: `looks|${s.key}|${s.character}`,
    kind: 'looks',
    title: said(mark('{by} changes how {character} looks by stage'), { by: s.by, character: s.character }),
    why: s.stages
      ? said(mark('It has its own model for each of {n} corruption stages and swaps it as she falls. Other looks for her only hold until her first stage.'), { n: s.stages })
      : said(mark('It has its own model for her corruption stages and swaps it as she falls. Other looks for her only hold until her first stage.')),
    source: said(mark('From the mod’s own files')),
    keys: [s.key],
    actions: []
  })
}

/** That a play-as pack is only for a campaign as its character (Mod.onlyFor), as something a player can flag. */
export function onlyForPoint(catalog: Catalog, index: CatalogIndex, key: string, character: string): CheckPoint {
  return point({
    rule: `onlyfor|${key}`,
    kind: 'onlyfor',
    title: said(mark('{mod} is only for a campaign as {character}'), { mod: nameOf(catalog, index, key), character }),
    why: said(mark('It replaces scripts of the story mods for that start; in another campaign it does nothing good, and with another play-as pack it replaces the same files.')),
    source: said(mark('From the mod’s own files and its makers’ words')),
    keys: [key],
    actions: []
  })
}

/** Every point for a list in its load order (`order`: highest priority first). */
export function checkProfile(
  catalog: Catalog, index: CatalogIndex, preset: Preset, profile: Pick<Profile, 'fixes'>, resolved: ResolvedProfile, order: string[], packsOf?: PacksOf,
  /** Mods whose last pack loads away from their row (apart.ts): key → the key it loads above (null = bottom). */
  ends: Map<string, string | null> = new Map()
): CheckPoint[] {
  const name = (k: string) => nameOf(catalog, index, k)
  const have = new Set(order)
  const points: CheckPoint[] = [
    ...resolved.conflicts.map((c) => conflictPoint(catalog, index, c)),
    ...resolved.notes.map((c) => conflictPoint(catalog, index, c, true))
  ]
  const clashing = new Set([...resolved.conflicts, ...resolved.notes].map((c) => pairOf(c.a, c.b)))
  const major = [...(catalog.gameUpdates ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0]
  const lastMajor = major?.date.slice(0, 10) ?? ''
  const pos = new Map(order.map((k, i) => [k, i]))
  // The place under which nothing of a mod loads: a rule only counts as broken when no pack of the lower one is below the higher one.
  const endOf = (k: string) => { const above = ends.get(k); return above === undefined ? pos.get(k)! : above === null ? order.length : pos.get(above)! - 0.5 }
  const avoid = new Map((preset.avoid ?? []).map((x) => [targetKey(x.target), x.note]))
  const orderSeen = new Set<string>()

  for (const key of order) {
    const m = modOf(index, key)
    if (!m) continue
    if (m.stopsGame && !profile.fixes?.[m.id]) {
      points.push(point({
        rule: `stops|${key}`, kind: 'stops', title: plain(m.name),
        why: joined(plain(sentence(m.stopsGame)), m.repair ? said(mark('The app can repair it: ▶ Play asks before the game starts.')) : said(mark('If yours runs, you may have a fix; sharing it helps everyone.'))),
        source: said(mark('The catalog’s launch test')), keys: [key],
        actions: [{ type: 'fix', key, label: say('Share the fix you use…') }]
      }))
    }
    if (['superseded', 'abandoned'].includes(m.status ?? '')) {
      points.push(point({
        rule: `outdated|${key}`, kind: 'outdated', title: plain(m.name),
        why: m.status === 'abandoned' ? said(mark('Its author stopped working on it.')) : said(mark('A newer mod replaces it.')),
        source: said(mark('Catalog status')), keys: [key], actions: [{ type: 'remove', key, label: say('Remove it'), primary: true }]
      }))
    }
    for (const r of m.relations) {
      const other = targetKey(r.target)
      if (r.kind === 'supersedes' && have.has(other) && !clashing.has(pairOf(key, other))) {
        points.push(point({
          rule: `outdated|${other}|${key}`, kind: 'outdated', title: said(mark('{mod} replaces {other}'), { mod: m.name, other: name(other) }),
          why: r.note ? plain(sentence(r.note)) : said(mark('{mod} replaces it, and both are in the list.'), { mod: m.name }), ...sourceOf(r), keys: [other, key],
          actions: [{ type: 'remove', key: other, label: say('Remove {mod}', { mod: name(other) }), primary: true }]
        }))
      }
      if (r.kind === 'requires' && !have.has(other)) {
        if (r.condition && !(r.whenPack && packsOf?.(key)?.some((p) => p.toLowerCase() === r.whenPack!.toLowerCase()))) continue
        // A mod in the list that replaces the required one does its job.
        if (order.some((k) => modOf(index, k)?.relations.some((x) => x.kind === 'supersedes' && targetKey(x.target) === other))) continue
        points.push(point({
          rule: `requires|${key}|${other}`, kind: 'requires', title: said(mark('{mod} needs {other}'), { mod: m.name, other: name(other) }),
          why: r.note ? plain(sentence(r.note)) : said(mark('The catalog has {other} as a requirement of this mod, and it is not in the list.'), { other: name(other) }), ...sourceOf(r), keys: [key],
          actions: [{ type: 'add', key: other, label: say('Add {mod}', { mod: name(other) }), primary: true }]
        }))
      }
    }
    const rules = [
      ...(m.loadOrder?.above ?? []).map((t) => [key, targetKey(t)]),
      ...(m.loadOrder?.below ?? []).map((t) => [targetKey(t), key])
    ]
    for (const [hi, lo] of rules) {
      const rule = `load|${hi}|${lo}`
      if (!have.has(hi) || !have.has(lo) || pos.get(hi)! < endOf(lo) || orderSeen.has(rule)) continue
      orderSeen.add(rule)
      const why = said(mark('The catalog has {hi} above {lo}, so its files win where the two overlap. Your order is the other way round; if it works in game, keep it.'), { hi: name(hi), lo: name(lo) })
      points.push(point({
        rule, kind: 'order', title: said(mark('{hi} loads below {lo}'), { hi: name(hi), lo: name(lo) }),
        why: m.loadOrder?.note ? joined(plain(m.loadOrder.note), why) : why,
        source: said(mark('Catalog load-order rule')), keys: [hi, lo],
        actions: [{ type: 'move', key: hi, above: lo, label: say('Move it above {mod}', { mod: name(lo) }) }]
      }))
    }
    if (avoid.has(key)) {
      points.push(point({
        rule: `avoid|${preset.id}|${key}`, kind: 'avoid', title: said(mark('{mod} runs against “{setup}”'), { mod: m.name, setup: preset.name }),
        why: plain(sentence(avoid.get(key)!)), source: said(mark('The setup’s community channel')), keys: [key],
        actions: [{ type: 'remove', key, label: say('Remove it') }]
      }))
    }
    if (isHeldBack(m, lastMajor)) points.push(oldPoint(catalog, index, key, m.updated, { date: lastMajor, title: major?.title && updateName(major.title) }))
  }

  const seen = new Set<string>()
  return points
    .filter((p) => !seen.has(p.rule) && !!seen.add(p.rule))
    .flatMap((p) => withFlag(p, catalog.ruleFlags) ?? [])
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || Number(!!a.info) - Number(!!b.info))
}

/** The list's order with a mod placed directly above another (for an imported list). */
export function moveAbove(order: string[], key: string, above: string): string[] {
  const rest = order.filter((k) => k !== key)
  const at = rest.indexOf(above)
  return at < 0 ? order : [...rest.slice(0, at), key, ...rest.slice(at)]
}
