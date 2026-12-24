import { copyFile, link, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DbStop } from '@shared/dbstop'
import type { GameScan, InstalledPack, RelayResult } from '@shared/api'
import { kindsOf, type MyRecipe, type RecipeDraft, type RecipeInside, type RecipeTest } from '@shared/recipes'
import { launchGame } from './launch'
import { withPicked } from './modified'
import { cachedPackIndex } from './pack'
import { applyRecipe, fetchKnown, knownRecipe, learnRecipe, packsFor, recipeInfo, validRecipe, type Recipe } from './recipe'
import { lookInside, makeRecipe, type Made } from './recipeMake'
import { buildPack } from './repair'
import { readJson, writeJson } from './store'

/** Modding → Recipes, main's side: the recipe being made, its test in the game, sending it, and looking into any of them. */
const DRAFT = 'draft'
const MINE = 'my-recipes.json'
let draft: (Made & { tested?: boolean }) | null = null

export interface Picks { ids: string[]; updated?: number; base?: string }
let asked = 0
/** From the ticked changes of the modder's copy (main/modified.ts). Asked again before it is done: the last one counts. */
export async function draftRecipe(originals: string[], fixed: string, scan: GameScan, picks: Picks): Promise<RecipeDraft> {
  const mine = ++asked
  draft = null
  const made = await withPicked(originals, fixed, picks.updated, picks.base, picks.ids, scan, (pack) => makeRecipe(originals, pack, scan.gameVersion ?? ''))
  const inside = await lookInside(made.recipe, scan, packsFor(made.recipe, scan.packs) ?? undefined, false)
  if (mine === asked) {
    draft = made
    learnRecipe({ ...made.recipe, id: DRAFT })
  }
  return { inside, stops: made.stops }
}

/**
 * The modder's own copy lies in the data folder under the same name, and the game takes that one first: for the test the original is loaded under
 * another name (a link, no second file). `asked`: a pack of the list that asks for the mod by its file name brings the copy along all the same.
 */
const TEST_FOLDER = 'wh3lmm_test'
async function besideCopies(own: InstalledPack[], list: InstalledPack[], scan: GameScan): Promise<{ rename: Map<string, InstalledPack>; asked?: string }> {
  const rename = new Map<string, InstalledPack>()
  const dir = join(scan.gamePath!, TEST_FOLDER)
  await rm(dir, { recursive: true, force: true }).catch(() => {})
  let asked: string | undefined
  for (const p of own) {
    const name = p.file.toLowerCase()
    if (p.source !== 'workshop' || !scan.packs.some((q) => q.source === 'data' && q.file.toLowerCase() === name)) continue
    await mkdir(dir, { recursive: true })
    const file = `wh3lmm_test_${p.file}`
    const path = join(dir, file)
    await link(p.path, path).catch(() => copyFile(p.path, path))
    rename.set(p.path, { ...p, file, path })
    for (const q of list) if (!asked && q !== p && (await cachedPackIndex(q.path).catch(() => null))?.dependencies.some((d) => d.toLowerCase() === name)) asked = q.file
  }
  return { rename, asked }
}

/**
 * Starts the game with these packs and the draft's repair, and waits until it closes: it worked when the main menu was reached – the
 * script log was written, or the game ran a while and was quit normally. Nothing of it counts as a playset's start.
 */
export async function testDraft(paths: string[], scan: GameScan, protonPath: string | undefined, stopSince: (t: number) => Promise<DbStop | undefined>): Promise<RecipeTest> {
  if (!draft) return { ok: false, menu: false, message: 'Make the recipe first.' }
  const now = draft
  const own = packsFor(now.recipe, scan.packs.filter((p) => paths.includes(p.path)))
  if (!own) return { ok: false, menu: false, message: 'The mod is not in the list.' }
  const packs = scan.packs.map((p): InstalledPack => (own.includes(p) ? { ...p, old: 'repairable', repaired: true, recipe: { id: DRAFT, game: now.recipe.game } } : p))
  const { rename, asked: asks } = scan.gamePath ? await besideCopies(own, scan.packs.filter((p) => paths.includes(p.path)), scan) : { rename: new Map<string, InstalledPack>(), asked: undefined }
  const clean = () => (rename.size ? rm(join(scan.gamePath!, TEST_FOLDER), { recursive: true, force: true }).catch(() => {}) : undefined)
  const startedAt = Date.now()
  return new Promise((resolve) => {
    void launchGame({ ...scan, packs }, paths, protonPath, true, (ranMs, code) => void (async () => {
      await clean()
      const stop = await stopSince(startedAt)
      const log = scan.gamePath ? join(scan.gamePath, 'lua_mod_log.txt') : ''
      const written = log && existsSync(log) ? (await stat(log)).mtimeMs : 0
      const menu = !stop && (written >= startedAt || (code === 0 && ranMs > 60_000))
      if (menu && draft === now) now.tested = true
      resolve({ ok: true, menu, message: '', ...(asks ? { asks } : {}), ...(stop ? { stop: { pack: stop.pack, table: stop.table } } : {}) })
    })(), [], rename).then(async (r) => { if (!r.ok) await clean(); if (!r.ok) resolve({ ok: false, menu: false, message: r.message }) })
  })
}

type Send = (path: string, body: object) => Promise<RelayResult & { waiting?: boolean }>
export interface RecipeWords { mod?: string; modName: string; by: string; what: string; stops: boolean; original?: string; fixed?: string }
export async function shareDraft(w: RecipeWords, send: Send, extra: object): Promise<RelayResult & { waiting?: boolean }> {
  if (!draft?.tested) return { ok: false, message: 'Test it in the game first.' }
  const { recipe } = draft
  const r = await send('/recipe', { ...extra, mod: w.mod, modName: w.modName, by: w.by, what: w.what, stops: w.stops, game: recipe.game, packs: recipe.packs, files: recipe.files, data: recipe.data })
  if (!r.ok || !r.id) return r
  const entry: MyRecipe = { id: r.id, mod: w.mod, modName: w.modName, what: w.what, at: new Date().toISOString(), url: r.url, kinds: kindsOf(recipe.files.map((f) => String(f[0]))), ...(r.waiting ? { waiting: true } : {}), original: w.original, fixed: w.fixed }
  learnRecipe({ ...recipe, id: r.id })
  await writeJson(MINE, [entry, ...(await myRecipes()).filter((x) => x.id !== r.id && !(x.modName === w.modName && x.mod === w.mod && (x.waiting || !r.waiting)))])
  draft = null
  return r
}
export const myRecipes = (): Promise<MyRecipe[]> => readJson<MyRecipe[]>(MINE, [])
export const forgetMine = async (id: string): Promise<void> => writeJson(MINE, (await myRecipes()).filter((x) => x.id !== id))

/** Any recipe the app has or the catalog names; one waiting for review comes from the relay (`ask`). */
export async function insideOf(id: string, scan: GameScan, catalogUrl: string | undefined, ask: (id: string) => Promise<unknown>): Promise<RecipeInside | { error: string }> {
  let r: Recipe | null = (id === DRAFT ? draft?.recipe : null) ?? (await fetchKnown(id, catalogUrl))
  if (!r && !recipeInfo(id)) {
    const got = await ask(id).catch(() => null)
    if (validRecipe(got) && got.id === id) { learnRecipe(got); r = got }
  }
  return r ? lookInside(r, scan) : { error: 'This recipe could not be loaded. Try again when you are online.' }
}

/** The repaired files as a pack of their own, for RPFM or to build on. */
export async function saveRepaired(id: string, scan: GameScan, to: string): Promise<{ error?: string }> {
  const r = id === DRAFT ? draft?.recipe : knownRecipe(id)
  const own = r && packsFor(r, scan.packs)
  const files = own && (await applyRecipe(r, own.map((p) => p.path)).catch(() => null))
  if (!files) return { error: 'The mod is not on this PC in the version the recipe is for.' }
  await writeFile(to, buildPack(files))
  return {}
}
