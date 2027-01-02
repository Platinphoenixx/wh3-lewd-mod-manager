import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import { authorSub, bannerMods, characterSub, factionSub, favourites, featured, featuredKicker, forYou, headliner, fromSubscriptions, matches, newMods, subscriptionNews, suggestedSubs, updatedMods, type FeedContext } from './feed'

const mod = (id: string, extra: Partial<Mod> = {}) =>
  ({ id, name: id, authors: [], kind: 'reskin', summary: 'A summary text.', tags: [], sources: {}, packs: [], images: [{ url: 'x' }],
    relations: [], curation: { lastChecked: '', confidence: 'high' }, added: '2026-10-31', ...extra }) as Mod
const today = '2026-12-09'
const cat = {
  mods: [
    mod('endo-new', { authors: ['Endo'], tags: ['slaanesh', 'endo'], added: '2026-12-09', featured: { why: 'new', since: '2026-12-09', until: '2026-12-30' } }),
    mod('lazy-old', { authors: ['LazyIcarus'], tags: ['archaon'], added: '2026-11-19', featured: { why: 'new', since: '2026-11-19', until: '2026-12-10' } }),
    mod('expired', { authors: ['LazyIcarus'], featured: { why: 'new', since: '2026-11-01', until: '2026-11-22' } }),
    mod('picked', { authors: ['Nobody'], featured: { why: 'pick', since: '2026-12-01', until: '2026-12-31', text: 'A pick' } }),
    mod('kerb-update', { authors: ['Kerberos 2'], tags: ['alarielle'], kind: 'progression', updated: '2026-12-07', newVersion: { date: '2026-12-08', version: '3.2' } }),
    mod('we-new', { authors: ['Dwjliel'], tags: ['wood elves', 'units'], kind: 'units', added: '2026-12-01' }),
    mod('general-new', { authors: ['Hannerator'], tags: ['general', 'morathi'], kind: 'campaign', added: '2026-12-09' }),
    mod('stub', { authors: ['X'], added: '2026-12-09', curation: { lastChecked: '', confidence: 'low', openQuestions: ['Known only from references; kind unchecked.'] } }),
    mod('liked', { authors: ['Someone'], hearts: 12 }),
    mod('liked-few', { authors: ['Someone'], hearts: 1 }),
    mod('addon', { authors: ['Someone'], added: '2026-12-05', relations: [{ kind: 'extends', target: { mod: 'atb' }, source: { type: 'steam' } }] }),
    mod('atb', { authors: ['Kerberos'], kind: 'campaign' })
  ],
  presets: [],
  scene: [
    { name: 'LazyIcarus', names: ['LazyIcarus'], reach: 1000, mods: 3, big: true },
    { name: 'Endo', id: 'endo', names: ['Endo'], reach: 500, mods: 2, big: true },
    { name: 'Kerberos', id: 'kerberos', names: ['Kerberos', 'Kerberos 2'], reach: 400, mods: 2, big: true },
    { name: 'Dwjliel', names: ['Dwjliel'], reach: 10, mods: 1 }
  ]
} as unknown as Catalog
const ctx = (extra: Partial<FeedContext> = {}): FeedContext => ({
  today, subs: [], playsetMods: new Set(), characters: new Set(), factions: new Set(), authorsUsed: new Set(), notForMe: new Set(), ...extra
})

describe('community feed', () => {
  it('features picks first, then the newest of the big names, never an expired one', () => {
    expect(featured(cat, today).map((m) => m.id).slice(0, 3)).toEqual(['picked', 'endo-new', 'lazy-old'])
    expect(featured(cat, today).map((m) => m.id)).not.toContain('expired')
    expect(headliner(featured(cat, today))).toBeUndefined()
    expect(featuredKicker(cat, cat.mods[0])).toBe('New from Endo ✦')
    expect(featuredKicker(cat, cat.mods[3])).toBe('Picked by the maintainers')
    expect(featuredKicker(cat, cat.mods.find((m) => m.id === 'kerb-update')!)).toBe('From Kerberos ✦')
  })

  it('puts something big first – a pick with a headline – while it lasts', () => {
    const headline = { title: "Libinde's Rebels", character: 'Pulvis Libinde' }
    const big = { ...cat, mods: [...cat.mods, mod('dch', { authors: ['MrDustV'], kind: 'campaign', featured: { why: 'pick', since: '2026-11-30', until: '2026-12-20', headline } })] } as Catalog
    expect(featured(big, today)[0].id).toBe('dch')
    expect(headliner(featured(big, today))?.id).toBe('dch')
    expect(bannerMods(big, today).map((m) => m.id).slice(0, 2)).toEqual(['dch', 'picked'])
    // With its maker's other mods named, only those turn with it, until it ends.
    const alone = { ...big, mods: big.mods.map((m) => (m.id === 'dch' ? { ...m, featured: { ...m.featured!, headline: { ...headline, with: ['liked', 'gone'] } } } : m)) } as Catalog
    expect(bannerMods(alone, today).map((m) => m.id)).toEqual(['dch', 'liked'])
    expect(bannerMods(alone, '2026-12-21').map((m) => m.id)).toContain('picked')
    expect(headliner(featured(big, '2026-12-21'))).toBeUndefined()
  })

  it('lists new and updated mods without placeholders, new ones not again as updated', () => {
    const fresh = newMods(cat, today).map((m) => m.id)
    expect(fresh).toContain('we-new')
    expect(fresh).not.toContain('stub')
    expect(fresh).not.toContain('liked')
    expect(updatedMods(cat, today).map((m) => m.id)).toEqual(['kerb-update'])
  })

  it('ranks favourites by hearts, few hearts counting for less', () => {
    expect(favourites(cat).map((m) => m.id)).toEqual(['liked', 'liked-few'])
  })

  it('matches subscriptions to authors (any spelling, maker id), factions, characters and themes', () => {
    const kerb = cat.mods.find((m) => m.id === 'kerb-update')!
    expect(matches(kerb, authorSub('Kerberos 2'))).toBe(true)
    expect(matches(kerb, characterSub('Alarielle'))).toBe(true)
    expect(matches(cat.mods.find((m) => m.id === 'we-new')!, factionSub('wood elves'))).toBe(true)
    expect(matches(kerb, { kind: 'theme', key: 'campaigns', name: 'Campaigns' })).toBe(true)
    expect(matches({ ...kerb, authors: ['Other'], makers: ['kerberos'] } as Mod, { kind: 'author', key: 'kerberos', name: 'Kerberos' })).toBe(true)
  })

  it('puts what fits the player first and says why; Not for me and mods already in their playsets stay out', () => {
    const feed = forYou(cat, ctx({ subs: [factionSub('wood elves')], playsetMods: new Set(['atb']), notForMe: new Set(['lazy-old']) }))
    const ids = feed.map((f) => f.mod.id)
    expect(ids.slice(0, 2)).toEqual(['picked', 'endo-new'])
    expect(ids).not.toContain('lazy-old')
    expect(ids).not.toContain('atb')
    expect(ids.indexOf('we-new')).toBeLessThan(ids.indexOf('general-new'))
    expect(feed.find((f) => f.mod.id === 'we-new')!.reasons[0]).toBe('Wood Elves, you subscribed')
    expect(feed.find((f) => f.mod.id === 'addon')!.reasons[0]).toBe('Builds on atb in your playsets')
  })

  it('recommends nothing the catalog keeps out of suggestions, nor its translation; New lists both', () => {
    const quiet = { ...cat.mods.find((m) => m.id === 'we-new')!, id: 'quiet', tags: ['not suggested'] }
    const en = { ...quiet, id: 'quiet-en', kind: 'translation' as const, tags: [], relations: [{ kind: 'extends' as const, target: { mod: 'quiet' }, source: { type: 'steam' as const } }] }
    const c = { ...cat, mods: [...cat.mods, quiet, en] }
    const ids = forYou(c, ctx()).map((f) => f.mod.id)
    expect(ids).toContain('we-new')
    expect(ids).not.toContain('quiet')
    expect(ids).not.toContain('quiet-en')
    expect(newMods(c, today).map((m) => m.id)).toEqual(expect.arrayContaining(['quiet', 'quiet-en']))
  })

  it('shows subscriptions’ new mods and versions, and tells each once, nothing on the first run', () => {
    const subs = [authorSub('Endo', 'endo'), characterSub('Alarielle')]
    expect(fromSubscriptions(cat, subs, today).map((f) => [f.mod.id, f.why])).toEqual([['endo-new', 'new'], ['kerb-update', 'version']])
    const first = subscriptionNews(cat, subs, today, null)
    expect(first.news).toEqual([])
    const more = { ...cat, mods: [...cat.mods, { ...cat.mods[0], id: 'endo-2', name: 'Endo 2' }] } as Catalog
    const later = subscriptionNews(more, subs, today, first.seen)
    expect(later.news.map((n) => n.text)).toEqual(['New from Endo, you subscribed: Endo 2'])
    expect(subscriptionNews(more, subs, today, later.seen).news).toEqual([])
    // A subscription taken out later only remembers what it already had.
    const withWe = subscriptionNews(more, [...subs, factionSub('wood elves')], today, later.seen)
    expect(withWe.news).toEqual([])
    expect(withWe.seen.mods['we-new']).toBe('added:2026-12-01')
  })

  it('suggests the authors of the playsets’ mods, the characters played and their factions', () => {
    const s = suggestedSubs(cat, { playsetMods: new Set(['kerb-update', 'atb', 'endo-new']), characters: new Set(['alarielle']), factions: new Set(['wood elves']) })
    expect(s.map((x) => `${x.kind}:${x.name}`)).toEqual(['author:Kerberos', 'author:Endo', 'character:Alarielle', 'faction:Wood Elves'])
  })
})
