import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { GameScan, InstalledPack, RelayResult } from '@shared/api'
import type { DbStop } from '@shared/dbstop'
import { isEmpty, ruleProblem, type ModRule, type MyRule, type RuleFiles, type RulePreview, type RuleSide, type RuleTable, type RuleTake, type RuleTest } from '@shared/modrules'
import { openAny } from './anytable'
import { openLoc, readLoc } from './dbtable'
import { launchGame } from './launch'
import { findInGame, makePiece, planRules, Reader, TEST_RULE } from './modrules'
import { cachedPackIndex, readPackFile, readPackFiles } from './pack'
import { readJson, writeJson } from './store'

/** Modding → Recipes → Rules, main's side: what is in the packs of a list, one file next to what counts without it, the test and the player's own rules. */

const low = (s: string) => s.toLowerCase()
const packsOf = (scan: GameScan, paths: string[]): InstalledPack[] => { const by = new Map(scan.packs.map((p) => [p.path, p])); return paths.flatMap((p) => by.get(p) ?? []) }

/** Every file of a pack, with who else in the list has it (above it or below) and whether the game does. RPFM's own notes are left out. */
export async function ruleFiles(scan: GameScan, paths: string[], pack: string): Promise<RuleFiles> {
  const list = packsOf(scan, paths)
  const own = list.find((p) => p.path === pack) ?? scan.packs.find((p) => p.path === pack)
  if (!own) throw new Error('This pack is not installed any more.')
  const index = await cachedPackIndex(own.path)
  const at = list.indexOf(own)
  const others = new Map<string, { pack: string; above: boolean }[]>()
  const mine = new Set(index.files.map((f) => f.path))
  for (const [i, p] of list.entries()) {
    if (p === own) continue
    for (const f of (await cachedPackIndex(p.path).catch(() => null))?.files ?? []) if (mine.has(f.path)) others.set(f.path, [...(others.get(f.path) ?? []), { pack: p.file, above: i < at }])
  }
  const game = await findInGame(scan.dataPath, mine)
  return {
    pack: own.file, size: own.size, needs: index.dependencies, ...(index.type === 'movie' ? { movie: true as const } : {}),
    files: index.files.filter((f) => !f.path.endsWith('.rpfm_reserved')).map((f) => ({ path: f.path, size: f.size, ...(game.has(f.path) ? { game: true as const } : {}), ...(others.has(f.path) ? { others: others.get(f.path) } : {}) }))
  }
}

// ---- rows with their names in the game ------------------------------------------------------------------------------------

let gameNames: Promise<Map<string, string>> | null = null
/** The game's names by their key in the texts: "land_units_onscreen_name_…" → "Jade Warriors". */
async function namesOfGame(dataPath: string | null): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!dataPath || !existsSync(dataPath)) return out
  const all = (await readdir(dataPath)).filter((f) => /^local_[a-z]+\.pack$/i.test(f)).sort((a, b) => Number(/_en\./i.test(b)) - Number(/_en\./i.test(a)))
  if (!all.length) return out
  for (const f of await readPackFiles(join(dataPath, all[0]), (p) => p.endsWith('.loc'))) for (const [k, v] of f.data ? readLoc(f.data) : []) if (v && /_(name|title|localised|onscreen)/.test(k)) out.set(k, v)
  return out
}
const namer = (table: string, texts: Map<string, string>) => {
  const t = table.replace(/_tables$/, '')
  const heads = [`${t}_onscreen_name_`, `${t}_onscreen_name_override_`, `${t}_onscreen_`, `${t}_name_`, `${t}_title_`, `${t}_localised_name_`, `${t}_localised_title_`, `${t}_screen_name_`, 'land_units_onscreen_name_', 'agent_subtypes_onscreen_name_override_', 'factions_screen_name_', 'character_skills_localised_name_', 'building_culture_variants_name_', 'unit_abilities_onscreen_name_', 'technologies_onscreen_name_', 'ancillaries_onscreen_name_', 'effect_bundles_localised_title_']
  return (values: string[]): string | undefined => {
    for (const v of values) if (v) for (const h of heads) { const s = texts.get(low(h + v)) ?? texts.get(h + v); if (s) return s.replace(/\[\[[^\]]*\]\]/g, '').replace(/\{\{[^}]*\}\}/g, '').trim() || undefined }
    return undefined
  }
}

/** Buildings have a name per culture, with its key behind the building's: the first of them does. */
const BUILDING = /^(building_culture_variants_name_.+)wh\d?_(?:main|dlc\d+|twa\d+|pro\d+)_[a-z]{3}_[a-z_]+$/
/** Names a row of any table by the texts of the game and of these packs. */
export async function rowNamer(scan: GameScan, packs: string[]): Promise<(table: string, values: string[]) => string | undefined> {
  gameNames ??= namesOfGame(scan.dataPath)
  const texts = new Map(await gameNames)
  for (const pack of packs) for (const f of await readPackFiles(pack, (p) => p.endsWith('.loc')).catch(() => [])) for (const [k, v] of f.data ? readLoc(f.data) : []) if (v) texts.set(k, v)
  for (const [k, v] of texts) { const own = BUILDING.exec(k)?.[1]; if (own && !texts.has(own)) texts.set(own, v) }
  const by = new Map<string, ReturnType<typeof namer>>()
  return (table, values) => { let n = by.get(table); if (!n) by.set(table, (n = namer(table, texts))); return n(values) }
}

const ROWS = 20_000
export async function ruleTable(scan: GameScan, pack: string, file: string): Promise<RuleTable> {
  const none = (error: string): RuleTable => ({ fields: [], keyed: false, rows: [], error })
  const b = await readPackFile(pack, file)
  if (!b) return none('This file could not be read.')
  if (file.endsWith('.loc')) {
    const f = openLoc(file, b)
    if (!f) return none('This file could not be read.')
    return { fields: ['key', 'text'], kinds: 'ss', keys: [0], keyed: true, rows: f.texts.slice(0, ROWS).map((x) => ({ key: x.key, values: [x.key, x.text] })) }
  }
  const table = file.split('/')[1]
  const t = openAny(table, b)
  if (!t) return none('The app cannot read this table by its rows. It can be taken out as a whole.')
  const named = await rowNamer(scan, [pack])
  const name = (values: string[]) => named(table, values)
  const own = `db/${table}/data__`
  const at = (await findInGame(scan.dataPath, new Set([own]))).get(own)
  const g = at && (await readPackFile(at, own))
  const game = g ? openAny(table, g) : null
  const theirs = new Map(game?.rows.map((r) => [r.key, r.values]))
  // The game's row in the order of this file's fields: a table may have changed its format since.
  const place = t.fields.map((f) => game?.fields.indexOf(f) ?? -1)
  return {
    fields: t.fields, kinds: t.kinds, keys: t.keys, keyed: t.keys.length > 0,
    rows: t.rows.slice(0, ROWS).map((r) => {
      const o = theirs.get(r.key)
      const n = name(t.keys.map((k) => r.values[k]))
      return { key: r.key, values: r.values, ...(n ? { name: n } : {}), ...(o ? { game: place.map((i, k) => (i < 0 ? r.values[k] : o[i])) } : {}) }
    })
  }
}

// ---- one file, next to what counts without it -----------------------------------------------------------------------------

const TEXT = /\.(xml|material|wsmodel|variantmeshdefinition|lua|txt|json|csv|tsv|environment|bmd\.xml|twui\.xml|meta\.xml)$/i
/** A picture small enough to look at: of a texture with smaller versions of itself in it, the first below 600 pixels. */
function lookAt(path: string, b: Buffer | null): RuleSide['shown'] {
  if (!b) return undefined
  if (/\.(png|jpg)$/i.test(path)) return { png: new Uint8Array(b) }
  if (TEXT.test(path)) return b.length < 400_000 ? { text: (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le', 2) : b.toString('utf8')).replace(/^\ufeff/, '') } : undefined
  if (!/\.dds$/i.test(path) || b.length < 148 || b.toString('latin1', 0, 4) !== 'DDS ') return undefined
  let h = b.readUInt32LE(12), w = b.readUInt32LE(16)
  const size = { w, h }
  const mips = Math.max(1, b.readUInt32LE(28)), four = b.toString('latin1', 84, 88), dx10 = four === 'DX10'
  const f = dx10 ? b.readUInt32LE(128) : ({ DXT1: 71, DXT3: 74, DXT5: 77, ATI1: 80, BC4U: 80, ATI2: 83, BC5U: 83 } as Record<string, number>)[four]
  const block = f !== undefined && ((f >= 70 && f <= 72) || (f >= 79 && f <= 81)) ? 8 : f !== undefined && ((f >= 73 && f <= 78) || (f >= 82 && f <= 84) || (f >= 97 && f <= 99)) ? 16 : 0
  if (!block) return { dds: null, ...size }
  let at = dx10 ? 148 : 128
  const bytes = () => Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * block
  for (let m = 1; m < mips && Math.max(w, h) > 600; m++) { at += bytes(); w = Math.max(1, w >> 1); h = Math.max(1, h >> 1) }
  if (at + bytes() > b.length || Math.max(w, h) > 4096) return { dds: null, ...size }
  return { dds: { format: f!, w, h, data: new Uint8Array(b.subarray(at, at + bytes())) }, ...size }
}
export async function rulePreview(scan: GameScan, paths: string[], pack: string, file: string, use?: string): Promise<RulePreview> {
  const list = packsOf(scan, paths)
  const own = scan.packs.find((p) => p.path === pack)
  if (!own) throw new Error('This pack is not installed any more.')
  const mine = await readPackFile(pack, file)
  const plan = await planRules(list.includes(own) ? list : [own, ...list], [{ take: [{ pack: own.file, files: [file], ...(use !== undefined ? { use: { [file]: use } } : {}) }] }], scan.dataPath)
  const piece = plan.pieces[0]
  const by = plan.idle[0]?.by
  const other = piece ? (piece.kind === 'empty' ? null : await makePiece(piece, new Reader(new Set([file])))) : by ? await readPackFile(list.find((p) => p.file === by)!.path, file) : null
  return {
    mine: { size: mine?.length ?? 0, shown: lookAt(file, mine) },
    instead: { from: by ?? (piece?.kind === 'empty' ? '-' : piece ? (scan.packs.find((p) => p.path === piece.from)?.file ?? '') : '-'), size: other?.length ?? 0, shown: lookAt(file, other) },
    ...(by ? { idle: true } : {}), ...(mine && other && mine.equals(other) ? { same: true } : {})
  }
}

// ---- the test, and the player's own rules ----------------------------------------------------------------------------------

/** Starts the game with these packs, with or without the rule, and waits until it closes (as a recipe's test, recipeDesk.ts). */
export async function testRule(paths: string[], take: RuleTake[], withIt: boolean, scan: GameScan, protonPath: string | undefined, stopSince: (t: number) => Promise<DbStop | undefined>): Promise<RuleTest> {
  const startedAt = Date.now()
  const rule: ModRule = { id: TEST_RULE, when: { mods: [] }, take, what: '', by: '', at: '' }
  return new Promise((resolve) => {
    void launchGame(scan, paths, protonPath, true, (ranMs, code) => void (async () => {
      const stop = await stopSince(startedAt)
      const log = scan.gamePath ? join(scan.gamePath, 'lua_mod_log.txt') : ''
      const written = log && existsSync(log) ? (await stat(log)).mtimeMs : 0
      resolve({ ok: true, menu: !stop && (written >= startedAt || (code === 0 && ranMs > 60_000)), message: '', ranMs, ...(stop ? { stop: { pack: stop.pack, table: stop.table } } : {}) })
    })(), withIt && !isEmpty(take) ? [rule] : []).then((r) => { if (!r.ok) resolve({ ok: false, menu: false, message: r.message }) })
  })
}

const MINE = 'my-rules.json'
export const myRules = (): Promise<MyRule[]> => readJson<MyRule[]>(MINE, [])
export async function saveMyRule(r: MyRule): Promise<MyRule[]> {
  const all = await myRules()
  const next = all.some((x) => x.id === r.id) ? all.map((x) => (x.id === r.id ? r : x)) : [r, ...all]
  await writeJson(MINE, next)
  return next
}
export async function dropMyRule(id: string): Promise<MyRule[]> {
  const next = (await myRules()).filter((x) => x.id !== id)
  await writeJson(MINE, next)
  return next
}
type Send = (path: string, body: object) => Promise<RelayResult>
export async function shareRule(id: string, send: Send, extra: object): Promise<RelayResult> {
  const r = (await myRules()).find((x) => x.id === id)
  if (!r) return { ok: false, message: 'Save the rule first.' }
  if (!r.tested) return { ok: false, message: 'Test it in the game first.' }
  const got = await send('/mod-rule', { ...extra, when: r.when, take: r.take, ...(r.solves ? { solves: true } : {}), what: r.what, by: r.by, game: r.game, local: r.id, ...(r.shared ? { replaces: r.shared } : {}) })
  if (got.ok && got.id) await saveMyRule({ ...r, shared: got.id, url: got.url })
  return got
}
/** The rules a start uses, by id: the player's own first, else the catalog's; a host's come as a whole. */
export async function rulesById(ids: (string | ModRule)[], shared: ModRule[]): Promise<ModRule[]> {
  const mine = await myRules()
  return ids.flatMap((id) => typeof id !== 'string' ? (ruleProblem(id) ? [] : id) : mine.find((r) => r.id === id) ?? shared.find((r) => r.id === id) ?? [])
}
