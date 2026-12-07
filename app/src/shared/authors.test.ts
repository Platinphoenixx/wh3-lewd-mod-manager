import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import { authorByName, catalogNames, formOf, modsOfAuthor, opsFromForm, similarNames, updateNews } from './authors'

const mod = (id: string, extra: Partial<Mod> = {}) =>
  ({ id, name: id, authors: [], kind: 'reskin', summary: 'A summary text.', tags: [], sources: {}, packs: [{ file: `${id}.pack`, from: 'download' }],
    relations: [], curation: { lastChecked: '', confidence: 'high' }, ...extra }) as Mod
const catalog = (mods: Mod[], extra: Partial<Catalog> = {}) => ({ mods, presets: [], authors: [], ...extra }) as unknown as Catalog

describe('mod authors', () => {
  const cat = catalog([
    mod('a', { authors: ['Kerberos'] }), mod('b', { authors: ['kerberos '] }), mod('c', { authors: ['Kerberos 2'] }),
    mod('d', { authors: ['Habu', 'Kerberos'] }), mod('e', { authors: ['Someone'], makers: ['kerberos'] })
  ], { authors: [{ id: 'kerberos', name: 'Kerberos', names: ['Kerberos', 'Kerberos 2'], mods: 4, color: '#8e1f3a' }] })

  it('counts spellings of a name as one and finds similar ones', () => {
    const names = catalogNames(cat)
    expect(names[0]).toEqual({ name: 'Kerberos', mods: 3 })
    expect(similarNames(names, 'Kerberos').map((n) => n.name)).toEqual(['Kerberos 2'])
    expect(authorByName(cat, 'KERBEROS 2')?.id).toBe('kerberos')
    expect(authorByName(cat, 'Habu')).toBeNull()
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
})
