import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InstalledPack } from '@shared/api'
import { callsWideFind } from '@shared/luafind'
import { cachedPackIndex, readPackFiles } from './pack'
import { buildPack, REPAIR_FOLDER } from './repair'
import { readJson, writeJson } from './store'

/**
 * Game 9.0.6 changed Lua's `string.find` (seen in the main menu without any mod, 2026-12-18): with a fourth argument it leaves
 * the script memory broken – the next functions return nonsense, the game crashes some time later. The game's own scripts never
 * call it that way, mods do. A small script of the app's stands in front of it, for every mod, known or not. It is loaded only
 * when a pack of the list holds such a call.
 */

export const GUARD_FILE = '!!!!wh3lmm_script_guard.pack'
/** The game loads script/_lib/mod/ first, in the main menu, the campaign and battles alike. */
const GUARD_PATH = 'script/_lib/mod/!!!!wh3lmm_script_guard.lua'

/**
 * The fourth argument never reaches the game's function. "true" asks for plain text, which is what the game's function does
 * anyway; without it the words are a pattern, which string.match still understands. Searches with two or three arguments stay
 * the game's own. Once the game finds patterns again, its function is whole and nothing is replaced.
 */
export const GUARD_LUA = `-- WH3 Lewd Mod Manager: game 9.0's string.find breaks the script memory when it gets a fourth argument.
if not WH3LMM_FIND and not string.find("a1", "%d") then
	local find, match, gsub, sub, sel = string.find, string.match, string.gsub, string.sub, select
	WH3LMM_FIND = find
	local function ends(n, from, ...)
		if from == nil then return nil end
		local to = (sel(n, from, ...)) - 1
		if n == 2 then return from, to end
		local o = { from, to }
		for i = 2, n - 1 do o[i + 1] = (sel(i, from, ...)) end
		return unpack(o, 1, n)
	end
	local function found(...) return ends(sel("#", ...), ...) end
	string.find = function(s, p, ...)
		local n = sel("#", ...)
		if n == 0 then return find(s, p) end
		local init, plain = ...
		if n == 1 then return find(s, p, init) end
		if plain then
			local a, b = find(s, p, init or 1)
			if a then return a, b end
			return nil
		end
		-- A capture in front notes where the words start, one behind where they end: "%1" becomes "%2", "^" and "$" stay outside.
		p = gsub(p, "%%(.)", function(c) if match(c, "[1-8]") then return "%" .. (c + 1) end end)
		local head, tail = "()", "()"
		if sub(p, 1, 1) == "^" then head, p = "^()", sub(p, 2) end
		if sub(p, -1) == "$" and #match(p, "(%%*)%$$") % 2 == 0 then tail, p = "()$", sub(p, 1, -2) end
		return found(match(s, head .. p .. tail, init or 1))
	end
end
`

interface Seen { size: number; mtime: number; wide: boolean }
const SEEN = 'script-guard.json'

const isScript = (path: string) => path.toLowerCase().endsWith('.lua')

async function hasWideFind(path: string): Promise<boolean> {
  if (!(await cachedPackIndex(path)).files.some((f) => isScript(f.path))) return false
  return (await readPackFiles(path, isScript)).some((f) => f.data && callsWideFind(f.data.toString('latin1')))
}

/** Does one of these packs call string.find with four arguments? Each file is looked at once (userData/script-guard.json). */
export async function needsGuard(packs: InstalledPack[]): Promise<boolean> {
  const known = await readJson<Record<string, Seen>>(SEEN, {})
  const todo = packs.filter((p) => known[p.path]?.size !== p.size || known[p.path]?.mtime !== p.mtime)
  const next = todo.slice()
  const work = async () => {
    for (let p = next.shift(); p; p = next.shift()) {
      const wide = await hasWideFind(p.path).catch(() => null)
      if (wide !== null) known[p.path] = { size: p.size, mtime: p.mtime, wide } // unreadable: looked at again next time
    }
  }
  await Promise.all([work(), work(), work(), work()])
  if (todo.length) await writeJson(SEEN, known).catch(() => {})
  return packs.some((p) => known[p.path]?.wide)
}

/** Before a start, after the repairs were written: the guard on top when the list needs it. The same bytes on every PC. */
export async function withGuard(packs: InstalledPack[], gamePath: string): Promise<InstalledPack[]> {
  if (!(await needsGuard(packs))) return packs
  const dir = join(gamePath, REPAIR_FOLDER)
  await mkdir(dir, { recursive: true })
  const path = join(dir, GUARD_FILE)
  const pack = buildPack([{ path: GUARD_PATH, data: Buffer.from(GUARD_LUA, 'latin1') }])
  await writeFile(path, pack)
  return [{ file: GUARD_FILE, source: 'workshop', path, size: pack.length, mtime: (await stat(path)).mtimeMs }, ...packs]
}
