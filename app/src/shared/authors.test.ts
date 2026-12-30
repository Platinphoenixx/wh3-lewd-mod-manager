import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import type { Preset } from '@catalog/schema'
import { authorByName, catalogNames, formOf, keepMine, modsOfAuthor, opsFromForm, presetForProfile, relatedNames, similarNames, takeOver, targetOf, updateNews } from './authors'
import { buildIndex } from './match'

const mod = (id: string, extra: Partial<Mod> = {}) =>
  ({ id, name: id, authors: [], kind: 'reskin', summary: 'A summary text.', tags: [], sources: {}, packs: [{ file: `${id}.pack`, from: 'download' }],
    relations: [], curation: { lastChecked: '', confidence: 'high' }, ...extra }) as Mod
const catalog = (mods: Mod[], extra: Partial<Catalog> = {}) => ({ mods, presets: [], authors: [], ...extra }) as unknown as Catalog

describe('mod authors', () => {
  const cat = catalog([
    mod('a', { authors: ['Kerberos'] }), mod('b', { authors: ['kerberos '] }), mod('c', { authors: ['Kerberos 2'] }),
    mod('d', { authors: ['Habu', 'Kerberos'] }), mod('e', { authors: ['Someone'], makers: ['kerberos'] })
  ], { authors: [{ id: 'kerberos', name: 'Kerberos', names: ['Kerberos', 'Kerberos 2'], mods: 4, color: '#8e1f3a' }] })

  it('takes a name or a link for the mod an author means, also one the catalog does not know', () => {
    const c = catalog([mod('a', { name: 'Alpha', sources: { steam: [{ id: '11111111', title: 'A' }] } as Mod['sources'] }), mod('b', { sources: { loverslab: { fileId: '77' } } as Mod['sources'] })],
      { external: [{ id: 'ext-x', name: 'Mixer', steamId: '22222222' }] as Catalog['external'] })
    const of = (q: string) => targetOf(c, buildIndex(c), q)
    const steam = (id: string) => `https://steamcommunity.com/workshop/filedetails/?id=${id}`
    expect(of('Alpha')).toEqual({ mod: 'a' })
    expect(of(steam('11111111'))).toEqual({ mod: 'a' })
    expect(of('Mixer')).toEqual({ external: 'ext-x' })
    expect(of(steam('22222222'))).toEqual({ external: 'ext-x' })
    expect(of(` ${steam('2950121489')} `)).toEqual({ steamId: '2950121489' })
    expect(of('https://www.loverslab.com/files/file/77-b/')).toEqual({ mod: 'b' })
    expect(of('https://www.loverslab.com/files/file/78-c/')).toBeNull()
    expect(of('Alph')).toBeNull()
    expect(of('')).toBeNull()
  })

  it('counts spellings of a name as one and finds similar ones', () => {
    const names = catalogNames(cat)
    expect(names[0]).toEqual({ name: 'Kerberos', mods: 3 })
    expect(similarNames(names, 'Kerberos').map((n) => n.name)).toEqual(['Kerberos 2'])
    expect(authorByName(cat, 'KERBEROS 2')?.id).toBe('kerberos')
    expect(authorByName(cat, 'Habu')).toBeNull()
  })

  it('finds the other names of an author: the same name with a number, and names that share a profile page', () => {
    const ll = (id: string) => [{ site: 'loverslab' as const, url: `https://www.loverslab.com/profile/${id}-x/` }]
    const c = catalog([
      mod('atb', { authors: ['Kerberos 2', 'Habu'], authorPages: [...ll('1140051'), ...ll('77')] }), mod('cl', { authors: ['Kerberos 2'], authorPages: ll('1140051') }),
      mod('ue', { authors: ['Kerberos'] }), mod('h', { authors: ['Habu'], authorPages: ll('77') }), mod('o', { authors: ['Other'], authorPages: ll('5') })
    ] as Mod[])
    const r = relatedNames(c, ['Kerberos'])
    expect(r.variants.map((x) => x.name)).toEqual(['Kerberos 2'])
    expect(r.shared.map((x) => x.name)).toEqual(['Habu'])
    expect(relatedNames(c, ['Kerberos', 'Kerberos 2', 'Habu'])).toEqual({ variants: [], shared: [] })
  })

  it('keeps names in other scripts apart', () => {
    const c = catalog([mod('a', { authors: ['混沌破龍斩'] }), mod('b', { authors: ['워령'] }), mod('c', { authors: ['워령'] })],
      { authors: [{ id: 'author-1', name: '混沌破龍斩', names: ['混沌破龍斩'], mods: 1, color: '#8e1f3a' }] })
    expect(catalogNames(c).map((n) => n.name).sort()).toEqual(['混沌破龍斩', '워령'].sort())
    expect(authorByName(c, '워령')).toBeNull()
    expect(modsOfAuthor(c, { id: 'author-1', names: ['混沌破龍斩'] }).map((m) => m.id)).toEqual(['a'])
  })

  it('finds an author’s mods by name or by the build’s makers', () => {
    expect(modsOfAuthor(cat, { id: 'kerberos', names: ['Kerberos', 'Kerberos 2'] }).map((m) => m.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('turns the edited form into the changes, nothing for what stayed', () => {
    const m = mod('x', {
      knownIssues: ['Old warning.', 'From players.'],
      relations: [{ kind: 'requires', target: { mod: 'y' }, source: { type: 'steam' } }, { kind: 'incompatible', target: { mod: 'z' }, note: 'n', source: { type: 'discord' } }],
      loadOrder: { below: [{ mod: 'y' }] }
    })
    const f = formOf(m)
    expect(opsFromForm(m, f)).toEqual([])
    // Pictures and, only while the start page leads with the mod, its title and text there.
    expect(formOf(m).headline).toBeUndefined()
    const led = { ...m, images: [{ url: 'https://i/1.png' }, { url: 'https://i/2.png' }], featured: { why: 'pick', since: '', until: '2027-01-20', text: 'Old text.', headline: { title: 'Old', character: 'P' } } } as unknown as Mod
    const g = formOf(led)
    expect(opsFromForm(led, g)).toEqual([])
    g.images = [' https://i/2.png ', 'https://i/1.png', '']
    g.headline = { title: ' New ', text: 'New text.' }
    expect(opsFromForm(led, g)).toEqual([{ set: { field: 'images', value: ['https://i/2.png', 'https://i/1.png'] } }, { set: { field: 'headline', value: { title: 'New', text: 'New text.' } } }])
    // A play-as pack of theirs: only for a campaign as these characters, and an empty field takes the mark away.
    const pack = { ...m, onlyFor: ['Miao Ying'] } as Mod
    const h = formOf(pack)
    expect(opsFromForm(pack, h)).toEqual([])
    h.onlyFor = [' Pulvis Libinde ', '']
    expect(opsFromForm(pack, h)).toEqual([{ set: { field: 'onlyFor', value: ['Pulvis Libinde'] } }])
    h.onlyFor = []
    expect(opsFromForm(pack, h)).toEqual([{ set: { field: 'onlyFor', value: [] } }])
    f.status = 'beta'
    f.knownIssues = ['From players.', '  ']
    f.relations = f.relations.filter((r) => r.kind !== 'requires').map((r) => ({ ...r, note: 'Both change Avelorn.' }))
    f.relations.push({ kind: 'recommends', target: { mod: 'w' } })
    f.loadOrder = [{ side: 'above', target: { mod: 'y' } }]
    f.packs.push({ file: 'x_assets.pack', optional: true })
    expect(opsFromForm(m, f)).toEqual([
      { set: { field: 'status', value: 'beta' } },
      { set: { field: 'knownIssues', value: ['From players.'], before: ['Old warning.', 'From players.'] } },
      { set: { field: 'packs', value: [{ file: 'x.pack' }, { file: 'x_assets.pack', optional: true }] } },
      { removeRelation: { kind: 'requires', target: { mod: 'y' } } },
      { addRelation: { kind: 'incompatible', target: { mod: 'z' }, note: 'Both change Avelorn.' } },
      { addRelation: { kind: 'recommends', target: { mod: 'w' } } },
      { loadOrder: { side: 'below', target: { mod: 'y' }, remove: true } },
      { loadOrder: { side: 'above', target: { mod: 'y' } } }
    ])
  })

  it('tells players about a new version of a mod in their profiles, once', () => {
    const c = catalog([mod('a', { authorUpdate: { date: '2026-12-08', link: 'https://x', version: '3.2', note: 'Fixes the rite UI.' } }), mod('b', { authorUpdate: { date: '2026-12-08', link: 'https://x' } })])
    // The first time the app sees a version it only remembers it.
    let r = updateNews(c, new Set(['a']), {})
    expect(r.news).toEqual([])
    r = updateNews(c, new Set(['a']), { a: '2026-12-01', b: '2026-12-01' })
    expect(r.news).toEqual([{ mod: 'a', text: 'New version of a (3.2) from its author: Fixes the rite UI.' }])
    expect(updateNews(c, new Set(['a']), r.seen).news).toEqual([])
  })

  it('keeps a mod off that the player had switched off before the list got it', () => {
    const preset = { id: 'p', entries: [{ pack: 'a.pack', target: { mod: 'a' } }, { pack: 'b.pack', target: { mod: 'b' } }], authorChanges: [{ date: '2026-12-22', by: 'x', summary: [], before: [] }] } as unknown as Preset
    expect(takeOver({ createdAt: '2026-12-01', off: ['mod:b', 'mod:c'], removed: ['mod:a'] }, preset)).toMatchObject({ off: ['mod:c'], removed: ['mod:a', 'mod:b'], templateSeen: '2026-12-22' })
    // one taken out of the playset stays out when the list has it now
    expect(takeOver({ createdAt: '2026-12-01', takenOut: ['mod:b', 'mod:c'], removed: [] }, preset)).toMatchObject({ takenOut: ['mod:b', 'mod:c'], removed: ['mod:b'] })
  })

  it('asks before a profile takes over a change of its playset, and keeps the old list until then', () => {
    const e = (pack: string) => ({ pack, from: 'download' as const })
    const preset = { id: 'p', entries: [e('new.pack'), e('b.pack')],
      authorChanges: [{ date: '2026-12-08', by: 'kerberos', summary: ['Added new'], before: [e('a.pack'), e('b.pack')] },
        { date: '2026-12-10', by: 'kerberos', summary: ['A new load order'], before: [e('a2.pack'), e('b.pack')] }] } as unknown as Preset
    // Made before both changes: plays the list from before the first one, both are pending.
    const old = { createdAt: '2026-12-01T10:00:00Z' }
    let r = presetForProfile(preset, old)
    expect(r.preset.entries.map((x) => x.pack)).toEqual(['a.pack', 'b.pack'])
    expect(r.pending.length).toBe(2)
    // Made after them: nothing to ask.
    expect(presetForProfile(preset, { createdAt: '2026-12-11T10:00:00Z' }).pending).toEqual([])
    // Taken over: the playset as it is now.
    const taken = takeOver(old, preset)
    r = presetForProfile(preset, { ...old, ...taken })
    expect(r.preset.entries.map((x) => x.pack)).toEqual(['new.pack', 'b.pack'])
    expect(r.pending).toEqual([])
    // Kept: the old list stays, without a question – until the makers change it again.
    const kept = keepMine(old, preset)
    r = presetForProfile(preset, kept)
    expect(r.preset.entries.map((x) => x.pack)).toEqual(['a.pack', 'b.pack'])
    expect(r.pending).toEqual([])
    const later = { ...preset, authorChanges: [...preset.authorChanges!, { date: '2026-12-12', by: 'kerberos', summary: ['x'], before: preset.entries }] }
    r = presetForProfile(later, kept)
    expect(r.pending.length).toBe(1)
    expect(r.preset.entries.map((x) => x.pack)).toEqual(['a.pack', 'b.pack'])
  })
})
