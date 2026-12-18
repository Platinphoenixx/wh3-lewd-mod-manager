/**
 * Community fixes as recipes (Modding → Recipes). A recipe holds only what a repair changes in a mod; the player's app puts the repair
 * together from their own copy.
 *
 *   POST /recipe            {mod?, modName, by, what, stops, game, packs, files, data, installId, key?}
 *                           → kept in KV and filed as a GitHub issue (label `recipe`). One that changes only tables and texts, or that comes
 *                             with a mod author's key, is accepted at once; anything else (scripts, user interface) waits for a maintainer.
 *                             The issue stays open while the fix is offered: closing it takes the fix out of the app
 *   POST /recipe/withdraw   {id, installId, key?}   the one who sent it takes it back
 *   GET  /recipe?id=…       the recipe: for the run that applies it and the maintainers' Review tab
 *
 * Whether it is only data is read here from the paths, never taken from the app that sent it. The same rule is in app/src/shared/recipes.ts and
 * curator/recipes.py.
 */

export class RecipeError extends Error {}

const LIMITS = { data: 600_000, files: 1500, packs: 6 }
const RECIPE_ID = /^[a-f0-9]{12}$/
const MOD_ID = /^[a-z0-9][a-z0-9-]{1,79}$/

export function fileKind(path) {
  const p = path.toLowerCase()
  if (p.endsWith('.lua')) return 'scripts'
  if (/^db\/[a-z0-9_]+_tables\/[^/]+$/.test(p)) return 'tables'
  if (/^text\/.+\.loc$/.test(p)) return 'texts'
  return p.startsWith('ui/') && /\.(xml|twui\.xml|layout)$/.test(p) ? 'ui' : 'other'
}

/** The parts of a recipe the apps use, checked; everything else that was sent is dropped. */
export function cleanRecipe(b) {
  const bad = (m) => { throw new RecipeError(m) }
  if (typeof b.data !== 'string' || !b.data || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) bad('The recipe is not readable.')
  if (b.data.length > LIMITS.data) bad('The recipe is too large: it is made for small repairs.')
  if (typeof b.game !== 'string' || !/^\d{1,2}(\.\d{1,5}){1,3}$/.test(b.game)) bad('The game version is missing.')
  if (!Array.isArray(b.packs) || !b.packs.length || b.packs.length > LIMITS.packs) bad('The mod’s packs are missing.')
  const packs = b.packs.map((p) => {
    if (typeof p?.file !== 'string' || !/^[^\\/\u0000-\u001f`]{1,150}\.pack$/i.test(p.file) || !Number.isSafeInteger(p.size) || p.size < 1) bad('The mod’s packs are missing.')
    return { file: p.file, size: p.size }
  })
  if (!Array.isArray(b.files) || !b.files.length || b.files.length > LIMITS.files) bad('The recipe has no files, or too many.')
  const seen = new Set()
  const files = b.files.map((f) => {
    const [path, from, sha] = Array.isArray(f) ? f : []
    if (typeof path !== 'string' || path.length > 250 || /[\\\u0000-\u001f`]|(^|\/)\.\.?(\/|$)|^\//.test(path) || !Number.isInteger(from) || from < -1 || from >= packs.length || !/^[0-9a-f]{32}$/.test(sha ?? '')) bad('The recipe is not readable.')
    if (seen.has(path.toLowerCase())) bad('The recipe names a file twice.')
    seen.add(path.toLowerCase())
    return [path, from, sha]
  })
  const kinds = {}
  for (const [p] of files) { const k = fileKind(p); kinds[k] = (kinds[k] ?? 0) + 1 }
  return { game: b.game, packs, files, data: b.data, kinds, safe: !kinds.scripts && !kinds.ui && !kinds.other }
}

const KIND = { tables: 'tables', texts: 'text files', scripts: 'scripts', ui: 'user interface files', other: 'other files' }

export async function send(request, env, { github, hash, str, plain, safe, listAll, resolveKey }) {
  const b = await request.json()
  const r = cleanRecipe(b)
  const by = plain(b.by, 40), what = plain(b.what, 600), modName = plain(b.modName, 160)
  if (!modName) throw new RecipeError('The mod’s name is missing.')
  if (!by) throw new RecipeError('Your name is missing (without links).')
  if (what.length < 8) throw new RecipeError('Please say in a few words what you fixed.')
  const author = typeof b.key === 'string' && b.key ? await resolveKey(env, github, b.key) : null
  const install = await hash(env, str(b.installId, 64, 'installId'))
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12)
  const entry = {
    id, at: new Date().toISOString(), install, by: author ? author.names[0] : by, what, modName, stops: b.stops === true,
    ...(typeof b.mod === 'string' && MOD_ID.test(b.mod) ? { mod: b.mod } : {}), ...(author ? { author: author.id } : {}),
    safe: r.safe, kinds: r.kinds, recipe: { id, game: r.game, packs: r.packs, files: r.files, data: r.data }
  }
  const now = r.safe || !!author // a maintainer looks at what could run, unless a mod author stands for it
  const count = Object.entries(r.kinds).map(([k, n]) => `${n} ${KIND[k]}`).join(', ')
  const names = r.files.map(([p, from]) => `${from < 0 ? '+' : '~'} ${p}`)
  const body = [
    `**Community fix** for ${safe(modName)}, by ${safe(entry.by)}${author ? ' (mod author)' : ''}`, '', safe(what), '',
    `Changes ${count} of ${r.packs.map((p) => `\`${p.file}\``).join(', ')} · tested with game ${r.game}`, '',
    '```text', ...names.slice(0, 120), ...(names.length > 120 ? [`… ${names.length - 120} more`] : []), '```', '',
    now ? 'It is offered in the app. This issue stays open as long as it is: close it to take the fix out.'
      : 'It changes more than tables and texts: look at it in the app (Review), then label this issue `accepted` to offer it. Close it to leave it out.', '',
    '```json', JSON.stringify({ type: 'recipe', recipeId: id, mod: entry.mod, modName: safe(modName), by: safe(entry.by) }), '```', '', '---', '*Sent from the app without a GitHub account.*'
  ].join('\n')
  // The recipe has to be there before the issue starts the run that reads it.
  await env.REPORTS.put(`recipe:${id}`, JSON.stringify(entry), { metadata: { by: install, pack: `${r.packs[0].file}|${r.packs[0].size}`.slice(0, 200) } })
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Fix: ${safe(modName)}`.slice(0, 200), body, labels: now ? ['recipe', 'accepted'] : ['recipe'] }) })
  if (!res.ok) { await env.REPORTS.delete(`recipe:${id}`); throw new RecipeError('The catalog repository did not accept it; please try again later.') }
  const issue = await res.json()
  await env.REPORTS.put(`recipe:${id}`, JSON.stringify({ ...entry, issue: issue.number }), { metadata: { by: install, pack: `${r.packs[0].file}|${r.packs[0].size}`.slice(0, 200), issue: issue.number, ...(now ? {} : { waiting: 1 }) } })
  // A newer fix of the same sender for the same file takes the place of the one before. One that waits for review leaves the one that is
  // offered alone: players would be without any until then.
  for (const k of await listAll(env, 'recipe:')) {
    if (k.name !== `recipe:${id}` && k.metadata?.by === install && k.metadata?.pack === `${r.packs[0].file}|${r.packs[0].size}`.slice(0, 200) && (now || k.metadata.waiting)) await close(env, github, k.name, k.metadata.issue)
  }
  return { ok: true, id, url: issue.html_url, ...(now ? {} : { waiting: true }), message: now ? 'Thank you – every player with this mod can use your fix in a few minutes.' : 'Thank you – it changes scripts or the user interface, so a maintainer looks at it first.' }
}

async function close(env, github, key, issue) {
  if (issue) {
    const res = await github(env, `/issues/${issue}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'not_planned' }) })
    if (!res.ok) throw new RecipeError('GitHub did not answer; please try again later.')
  }
  await env.REPORTS.delete(key)
}

export async function withdraw(request, env, { github, hash, str, resolveKey }) {
  const b = await request.json()
  if (!RECIPE_ID.test(b.id ?? '')) throw new RecipeError('Unknown recipe.')
  const raw = await env.REPORTS.get(`recipe:${b.id}`)
  if (!raw) return { ok: true, message: 'It was taken back before.' }
  const entry = JSON.parse(raw)
  const mine = entry.install === (await hash(env, str(b.installId, 64, 'installId')))
  const theirs = !mine && entry.author && typeof b.key === 'string' && b.key && (await resolveKey(env, github, b.key))?.id === entry.author
  if (!mine && !theirs) throw new RecipeError('Only the app that shared this fix can take it back.')
  await close(env, github, `recipe:${b.id}`, entry.issue)
  return { ok: true, message: 'Taken back – it goes from the app within a few hours.' }
}

/** Public by its id, which only its public issue names; without who sent it but the name they gave. */
export async function get(env, url) {
  const id = url.searchParams.get('id') ?? ''
  if (!RECIPE_ID.test(id)) throw new RecipeError('Unknown recipe.')
  const raw = await env.REPORTS.get(`recipe:${id}`)
  if (!raw) return { ok: false, status: 404, message: 'Not found' }
  const { install, ...entry } = JSON.parse(raw)
  return { ok: true, ...entry }
}
