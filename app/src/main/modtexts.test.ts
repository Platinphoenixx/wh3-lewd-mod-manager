import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'
import { sourceHash, type ModTextInfo, type TextLines } from '@shared/modtexts'

const root = mkdtempSync(join(tmpdir(), 'wh3lmm-texts-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
// The relay: its list and one translation's lines.
const relay: { list: ModTextInfo[]; data: Record<string, TextLines>; asked: string[] } = { list: [], data: {}, asked: [] }
vi.mock('electron', () => ({
  app: { getPath: () => root },
  net: {
    fetch: async (url: string) => {
      relay.asked.push(url)
      const u = new URL(url)
      if (u.pathname === '/modtext/index') return new Response(JSON.stringify({ ok: true, list: relay.list }))
      const id = u.searchParams.get('id') ?? ''
      const l = relay.data[id]
      return l ? new Response(JSON.stringify({ ok: true, at: '2026-12-31T10:00:00Z', data: gzipSync(JSON.stringify(l)).toString('base64') })) : new Response('{}', { status: 404 })
    }
  }
}))
vi.mock('./store', () => ({
  readJson: async (name: string, f: unknown) => { const p = join(root, name); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : f },
  writeJson: async (name: string, v: unknown) => { const p = join(root, name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v)) }
}))
import { newLoc, openLoc, writeLoc } from './dbtable'
import { withRules } from './modrules'
import { drafts, exportPack, saveDraft, chooseText, textRules } from './modtexts'
import { readPackFile } from './pack'
import { buildPack } from './repair'

const game = join(root, 'game'), data = join(game, 'data')
mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'manifest.txt'), '')
const loc = (t: Record<string, string>) => writeLoc({ ...newLoc('x'), texts: Object.entries(t).map(([key, text]) => ({ key, text, mark: 0 })) })
function pack(file: string, files: Record<string, Buffer | string>): InstalledPack {
  mkdirSync(join(root, 'ws'), { recursive: true })
  writeFileSync(join(root, 'ws', file), buildPack(Object.entries(files).map(([path, d]) => ({ path, data: Buffer.from(d as string) }))))
  const s = statSync(join(root, 'ws', file))
  return { file, source: 'workshop', path: join(root, 'ws', file), size: s.size, mtime: s.mtimeMs }
}
const atb = pack('ATB.pack', { 'text/db/alar_dilemmas.loc': loc({ title_k: 'Rite of Awakening', desc_k: 'Kerberos changed this one' }), 'script/x.lua': 'x()' })
const ctx = { relayBase: async () => 'http://relay.test', installId: async () => 'pc' }
const info = (id: string, more: Partial<ModTextInfo> = {}): ModTextInfo => ({ id, mod: 'mod:ll-42028', modName: 'ATB', lang: 'de', by: 'Lena', at: '2026-12-31T10:00:00Z', lines: 2, total: 2, origin: { person: 2, checked: 0, machine: 0 }, packs: ['atb.pack'], votes: { good: 0, mistakes: 0, machine: 0 }, ...more })
const textOf = async (list: InstalledPack[], key: string) => { for (const p of list) { const b = await readPackFile(p.path, 'text/db/alar_dilemmas.loc'); const f = b && openLoc('x', b); const t = f?.texts.find((x) => x.key === key); if (t) return t.text } return null }

relay.list = [info('aaaaaaaaaaaa'), info('bbbbbbbbbbbb', { by: 'Jo', votes: { good: 0, mistakes: 0, machine: 5 } })]
relay.data.aaaaaaaaaaaa = { 'atb.pack': { title_k: ['Ritus des Erwachens', 1, sourceHash('Rite of Awakening')], desc_k: ['Alter Text', 1, sourceHash('the text before the update')] } }
relay.data.bbbbbbbbbbbb = { 'atb.pack': { title_k: ['Ritual des Aufwachens', 3, sourceHash('Rite of Awakening')] } }

describe('the Translation Hub at a start', () => {
  it('gives the game the best translation in the player\'s language, only for texts whose original is still the same', async () => {
    const rules = await textRules(ctx, [atb], 'de')
    expect(rules.map((r) => [r.id, r.what])).toEqual([['text-aaaaaaaaaaaa', 'German texts of ATB']])
    const list = await withRules([atb], rules, game, data)
    expect(await textOf(list, 'title_k')).toBe('Ritus des Erwachens')
    expect(await textOf(list, 'desc_k')).toBe('Kerberos changed this one') // made from an older original: left out
    expect(await textRules(ctx, [atb], 'ru')).toEqual([])
    expect(await textRules(ctx, [atb], '')).toEqual([])
    // Into the mod's own language only when the player picks it.
    expect(await textRules(ctx, [atb], 'de', () => 'de')).toEqual([])
  })
  it('takes the one the player picked, or none', async () => {
    await chooseText('mod:ll-42028', 'de', 'bbbbbbbbbbbb')
    expect((await textRules(ctx, [atb], 'de')).map((r) => r.id)).toEqual(['text-bbbbbbbbbbbb'])
    await chooseText('mod:ll-42028', 'de', 'off')
    expect(await textRules(ctx, [atb], 'de')).toEqual([])
    await chooseText('mod:ll-42028', 'de', null)
  })
  it('plays the translator\'s own draft when they want to, and saves it as a pack of its own', async () => {
    const d = { mod: 'mod:ll-42028', modName: 'ATB', lang: 'de', lines: { 'ATB.pack': { title_k: ['Mein Ritus', 0, sourceHash('Rite of Awakening')] } } as TextLines, use: true, updated: '' }
    await saveDraft(d)
    const rules = await textRules(ctx, [atb], 'de')
    expect(rules.map((r) => r.id)).toEqual(['text-draft-mod_ll-42028'])
    expect(await textOf(await withRules([atb], rules, game, data), 'title_k')).toBe('Mein Ritus')
    const to = join(root, 'out.pack')
    expect((await exportPack([atb], d, to)).ok).toBe(true)
    expect(await textOf([{ ...atb, path: to }], 'title_k')).toBe('Mein Ritus')
    expect(await textOf([{ ...atb, path: to }], 'desc_k')).toBe('Kerberos changed this one') // the rest of the file as the mod has it
    expect(await readPackFile(to, 'script/x.lua')).toBeNull()
  })
  it('keeps no draft without text (all typed away, or only a box ticked)', async () => {
    await saveDraft({ mod: 'mod:x', modName: 'X', lang: 'ko', lines: { 'x.pack': { a: ['Text', 0, '00000000'] } }, updated: '' })
    expect((await drafts()).some((d) => d.mod === 'mod:x')).toBe(true)
    await saveDraft({ mod: 'mod:x', modName: 'X', lang: 'ko', lines: { 'x.pack': { a: ['  ', 0, '00000000'] } }, use: true, updated: '' })
    expect((await drafts()).some((d) => d.mod === 'mod:x')).toBe(false)
  })
})
