/**
 * Relay for the app (Cloudflare Worker): players send problem reports and catalog contributions
 * without any account.
 *
 *   POST /report        problem report (anonymous text the player saw before sending)
 *                       → stored privately in KV for 180 days; only counts ever become public
 *   POST /contribution  new mod / feedback / rule / correction / fix (links to a fix for a mod that does not work)
 *                       → becomes a GitHub issue in the project repo, like contributions made on GitHub
 *   POST /bug           a bug of the app itself, in the player's words with what the app adds (version, where they were, errors)
 *                       → becomes a GitHub issue (label bug)
 *   POST /feedback      an idea for the app, or what a player thinks of it, in their words → GitHub issue (label idea)
 *   GET  /reports       all stored reports, for the weekly catalog update (Authorization: Bearer EXPORT_TOKEN)
 *   POST /setup         a mod list a player shares (load order, the template it builds on, a few words); kind "collection":
 *                       a few mods that belong together, for no character
 *                       → stored in KV; one with packs the catalog does not know also becomes a GitHub issue for review
 *   POST /vote          "this setup worked / did not work for me": one vote per install and setup (the last one counts)
 *   POST /flag          "this rule of the catalog is wrong": one flag per install and rule (the last one counts; `withdraw`
 *                       takes it back). All flags on a rule are one GitHub issue for the maintainers; after a decision a
 *                       new flag opens a new issue with what came after it
 *   POST /setup/edit    the install that shared a setup changes its name, notes or how far it was played
 *   POST /use           a player made a profile from a setup: counted once per install and setup ("N players use it")
 *   POST /hint           a player's hint on a catalog mod (general, load order, a game setting, with another mod) → stored in KV
 *                       and filed as a GitHub issue (label hint) for the maintainers; shown in the app from the next daily update
 *   POST /hint/vote      "helpful" / "not helpful" / "report" on a hint: one per install and hint ("none" takes it back)
 *   POST /hint/edit      the install that wrote a hint changes its text or deletes it
 *   POST /translation    the app's words in another language (all or part of them) → stored in KV and filed as a GitHub
 *                       issue (label translation); a maintainer's accept merges it into translations/<language>.json
 *   GET  /translation?id=…  one sent translation: for the maintainers' Review tab and the run that applies it (public by
 *                       its id, which only its public issue names; it becomes public once accepted anyway)
 *   POST /translation/credit   the install that sent translations into a language says under which name they are credited, later
 *                       too: an issue (label translation) for a maintainer; taking the name away needs nobody's yes
 *   POST /recipe, /recipe/withdraw; GET /recipe?id=…   community fixes as recipes (recipes.js)
 *   POST /mod-rule, /mod-rule/withdraw; GET /mod-rule?id=…   rules for mods that do not go together as they are (modrules.js)
 *   POST /modtext, /modtext/vote, /modtext/withdraw, /modtext/suggest, /modtext/suggestions, /modtext/decide, /modtext/mine; GET /modtext?id=…, /modtext/index   the Translation Hub: mods' texts in other languages (modtexts.js, D1)
 *   GET  /setups, /votes, /flags, /hints  for the daily catalog update (Authorization: Bearer EXPORT_TOKEN); votes and flags as counts only
 *
 *   POST /supporter/redeem, /supporter/check   the supporter look's code (supporter.js), one install at a time
 *   POST /author/…      mod authors as admins of their own mods (authors.js): claim, claim/check, me, edit, profile,
 *                       waiting, decide – all but the claim need the author's key
 *   POST /friends/…     Play with friends (friends.js): a playset shared by a code only – create, update, renew, stop, get,
 *   POST /coop/…        Co-op test (coop.js): players' logs of a test code, read by the app that made the code
 *                       status, leave; kept in D1 (schema.sql), never published
 *   POST /ping, /stats/delete; GET /stats, /stats/public   anonymous statistics in D1 (stats.js): once a day unless the player turned
 *                       it off; deleting everything of an install; counts for the daily job
 *
 * Nothing about the sender is stored: no IP address, no name but one they ask to be shown (a setup's, a translation's); votes and setups keep only a salted hash of the
 * app's random install id (so one install has one vote per setup). Cloudflare's rate limiter counts
 * requests per minute under a salted hash of the IP (kept in memory only, not in KV).
 *
 * Bindings (wrangler.toml): KV namespace REPORTS, rate limiter LIMITER, variable REPO ("owner/name").
 * Secrets: GITHUB_TOKEN (issues: write on REPO only), EXPORT_TOKEN, SALT.
 */

import * as authors from './authors.js'
import * as coop from './coop.js'
import * as friends from './friends.js'
import * as recipes from './recipes.js'
import * as modrules from './modrules.js'
import * as modtexts from './modtexts.js'
import * as stats from './stats.js'
import * as supporter from './supporter.js'

const MAX_TEXT = 30000
const TYPES = ['new-mod', 'feedback', 'rule', 'correction', 'fix']

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    try {
      if (request.method === 'POST' && url.pathname === '/report') return await report(request, env)
      if (request.method === 'POST' && url.pathname === '/contribution') return await contribution(request, env)
      if (request.method === 'POST' && url.pathname === '/bug') return await bug(request, env)
      if (request.method === 'POST' && url.pathname === '/feedback') return await feedback(request, env)
      if (request.method === 'GET' && url.pathname === '/reports') return await exportReports(request, env, url)
      if (request.method === 'POST' && url.pathname === '/setup') return await setup(request, env)
      if (request.method === 'POST' && url.pathname === '/setup/edit') return await editSetup(request, env)
      if (request.method === 'POST' && url.pathname === '/use') return await use(request, env)
      if (request.method === 'POST' && url.pathname === '/vote') return await vote(request, env)
      if (request.method === 'POST' && url.pathname === '/mod/vote') return await modVote(request, env)
      if (request.method === 'POST' && url.pathname === '/flag') return await flag(request, env)
      if (request.method === 'GET' && url.pathname === '/setups') return await exportSetups(request, env)
      if (request.method === 'GET' && url.pathname === '/votes') return await exportVotes(request, env)
      if (request.method === 'GET' && url.pathname === '/flags') return await exportFlags(request, env)
      if (request.method === 'POST' && url.pathname === '/hint') return await hint(request, env)
      if (request.method === 'POST' && url.pathname === '/hint/vote') return await hintVote(request, env)
      if (request.method === 'POST' && url.pathname === '/hint/edit') return await editHint(request, env)
      if (request.method === 'GET' && url.pathname === '/hints') return await exportHints(request, env)
      if (request.method === 'POST' && url.pathname === '/translation') return await translation(request, env)
      if (request.method === 'POST' && url.pathname === '/translation/credit') return await translationCredit(request, env)
      if (request.method === 'GET' && url.pathname === '/translation') return await exportTranslation(request, env, url)
      if (request.method === 'POST' && url.pathname === '/recipe') return await recipeCall(request, env, recipes.send)
      if (request.method === 'POST' && url.pathname === '/recipe/withdraw') return await recipeCall(request, env, recipes.withdraw)
      if (request.method === 'GET' && url.pathname === '/recipe') { const { status, ...r } = await recipes.get(env, url); return json(r, status ?? 200) }
      if (request.method === 'POST' && url.pathname === '/mod-rule') return await recipeCall(request, env, modrules.send)
      if (request.method === 'POST' && url.pathname === '/mod-rule/withdraw') return await recipeCall(request, env, modrules.withdraw)
      if (request.method === 'GET' && url.pathname === '/mod-rule') { const { status, ...r } = await modrules.get(env, url); return json(r, status ?? 200) }
      if (request.method === 'POST' && url.pathname === '/modtext') return await textCall(request, env, modtexts.send)
      if (request.method === 'POST' && url.pathname === '/modtext/vote') return json(await modtexts.vote(request, env, { hash, str }))
      if (request.method === 'POST' && url.pathname === '/modtext/withdraw') return await textCall(request, env, modtexts.withdraw)
      if (request.method === 'POST' && url.pathname === '/modtext/suggest') return await textCall(request, env, modtexts.suggest)
      if (request.method === 'POST' && url.pathname === '/modtext/suggestions') return json(await modtexts.suggestions(request, env, { hash, str, plain, githubUser }))
      if (request.method === 'POST' && url.pathname === '/modtext/decide') return json(await modtexts.decide(request, env, { hash, str, plain, githubUser }))
      if (request.method === 'POST' && url.pathname === '/modtext/mine') return json(await modtexts.mine(request, env, { hash, str }))
      if (request.method === 'GET' && url.pathname === '/modtext/index') return json(await modtexts.index(env))
      if (request.method === 'GET' && url.pathname === '/modtext') { const { status, ...r } = await modtexts.get(env, url); return json(r, status ?? 200) }
      if (request.method === 'POST' && url.pathname.startsWith('/author/')) return await author(request, env, url.pathname.slice(8))
      if (request.method === 'POST' && url.pathname === '/supporter/redeem') return await supporterCall(request, env, supporter.redeem)
      if (request.method === 'POST' && url.pathname === '/supporter/check') return await supporterCall(request, env, supporter.check)
      if (request.method === 'POST' && url.pathname.startsWith('/friends/')) return await friendsCall(request, env, url.pathname.slice(9))
      if (request.method === 'POST' && url.pathname.startsWith('/coop/')) return await friendsCall(request, env, url.pathname.slice(1))
      if (request.method === 'POST' && url.pathname === '/ping') return await statsPing(request, env)
      if (request.method === 'POST' && url.pathname === '/stats/delete') return await statsDelete(request, env)
      if (request.method === 'GET' && url.pathname === '/stats/public') return await stats.publicStats(env, request)
      if (request.method === 'GET' && url.pathname === '/stats') return allowed(request, env) ? json(await dailyExport(env)) : json({ ok: false, message: 'Not allowed' }, 401)
      return json({ ok: false, message: 'Not found' }, 404)
    } catch (e) {
      const user = e instanceof UserError || e instanceof authors.AuthorError || e instanceof stats.StatsError || e instanceof supporter.SupporterError || e instanceof friends.FriendsError || e instanceof recipes.RecipeError || e instanceof modrules.RuleError || e instanceof modtexts.TextError
      if (!user) console.error(e)
      return json({ ok: false, message: user ? e.message : 'Something went wrong; please try again later.' }, user ? 400 : 500)
    }
  }
}

class UserError extends Error {}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const str = (v, max, name) => {
  if (typeof v !== 'string' || !v.trim()) throw new UserError(`${name} is missing.`)
  if (v.length > max) throw new UserError(`${name} is too long.`)
  return v
}
const optStr = (v, max) => (typeof v === 'string' && v.length <= max ? v : undefined)

async function limited(request, env) {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.SALT + ip))
  const key = 'rl:' + [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')
  const { success } = await env.LIMITER.limit({ key })
  return !success
}

async function report(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many reports from here; please wait a minute.' }, 429)
  const b = await request.json()
  const entry = {
    at: new Date().toISOString(),
    // Random id the app made once on this PC; it only lets the update count players instead of reports.
    installId: str(b.installId, 64, 'installId'),
    app: optStr(b.app, 20),
    game: optStr(b.game, 20),
    catalog: optStr(b.catalog, 20),
    modId: optStr(b.modId, 80),
    modName: str(b.modName, 200, 'modName'),
    signature: str(b.signature, 500, 'signature'),
    text: str(b.text, MAX_TEXT, 'text')
  }
  const id = `report:${entry.at}:${crypto.randomUUID().slice(0, 8)}`
  await env.REPORTS.put(id, JSON.stringify(entry), { expirationTtl: 180 * 86400 })
  return json({ ok: true, message: 'Thank you – the report was sent.' })
}

async function contribution(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many contributions from here; please wait a minute.' }, 429)
  const b = await request.json()
  const type = TYPES.includes(b.type) ? b.type : null
  if (!type) throw new UserError('Unknown contribution type.')
  const title = str(b.title, 200, 'title')
  const body = str(b.body, MAX_TEXT, 'body') + '\n\n---\n*Sent from the app without a GitHub account.*'
  const res = await fetch(`https://api.github.com/repos/${env.REPO}/issues`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'wh3lmm-relay',
      'content-type': 'application/json'
    },
    body: JSON.stringify({ title, body, labels: [type] })
  })
  if (!res.ok) return json({ ok: false, message: 'The catalog repository did not accept it; please try again later.' }, 502)
  const issue = await res.json()
  return json({ ok: true, message: 'Thank you – sent to the catalog maintainers.', url: issue.html_url })
}

// An "@name" in an issue would notify whoever has that name on GitHub: a zero-width space after the @ keeps it text.
const noPing = (s) => s.replace(/@(?=[\w-])/g, '@\u200b')

/** "Report a bug" in the app's menu bar: a public issue; the player saw the details before sending. */
async function bug(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const text = str(b.text, 4000, 'text').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim()
  if (text.length < 10) throw new UserError('Please describe the bug in a few words.')
  const contact = plain(b.contact, 80)
  const details = (optStr(b.details, 6000) ?? '').replace(/`{3,}/g, "'''")
  const title = plain(text.split('\n')[0], 4000).slice(0, 90) || 'without a title'
  const body = [noPing(text), ...(contact ? ['', `**Ask back:** ${noPing(contact)}`] : []), ...(details ? ['', '```text', details, '```'] : []),
    '', '---', '*Sent from the app without a GitHub account.*'].join('\n')
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: noPing(`Bug: ${title}`), body, labels: ['bug'] }) })
  if (!res.ok) return json({ ok: false, message: 'GitHub did not accept it; please try again later.' }, 502)
  return json({ ok: true, message: 'Thank you – the report was sent.', url: (await res.json()).html_url })
}

/** An idea for the app or what a player thinks of it: a public issue labelled `idea` (`feedback` is what players say about a mod). */
async function feedback(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const kind = b.kind === 'opinion' ? 'Opinion' : 'Idea'
  const text = str(b.text, 4000, 'text').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim()
  if (text.length < 10) throw new UserError('Please write a few words more.')
  const contact = plain(b.contact, 80), app = plain(b.app, 20)
  const title = plain(text.split('\n')[0], 4000).slice(0, 90) || 'without a title'
  const body = [noPing(text), ...(contact ? ['', `**Ask back:** ${noPing(contact)}`] : []), '', '---', `*Sent from the app${app ? ` ${noPing(app)}` : ''} without a GitHub account.*`].join('\n')
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: noPing(`${kind}: ${title}`), body, labels: ['idea'] }) })
  if (!res.ok) return json({ ok: false, message: 'GitHub did not accept it; please try again later.' }, 502)
  return json({ ok: true, message: 'Thank you – it was sent.', url: (await res.json()).html_url })
}

async function exportReports(request, env, url) {
  if (request.headers.get('authorization') !== `Bearer ${env.EXPORT_TOKEN}`) return json({ ok: false, message: 'Not allowed' }, 401)
  const page = await env.REPORTS.list({ prefix: 'report:', cursor: url.searchParams.get('cursor') ?? undefined, limit: 200 })
  const reports = []
  for (const k of page.keys) {
    const v = await env.REPORTS.get(k.name)
    if (v) reports.push(JSON.parse(v))
  }
  return json({ ok: true, reports, cursor: page.list_complete ? null : page.cursor })
}

const allowed = (request, env) => request.headers.get('authorization') === `Bearer ${env.EXPORT_TOKEN}`
const hash = async (env, s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.SALT + s)))]
  .slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')
// Free text other players see: no links (spam) and no control characters.
const plain = (v, max) => (optStr(v, max) ?? '').replace(/https?:\/\/\S+|www\.\S+/gi, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim()
const ID = /^[a-z0-9][a-z0-9-]{1,79}$/

/** Every KV key under a prefix (KV lists 1000 per page), with its metadata. */
async function listAll(env, prefix) {
  const keys = []
  let cursor
  do {
    const page = await env.REPORTS.list({ prefix, cursor })
    keys.push(...page.keys)
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return keys
}

async function setup(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const entries = Array.isArray(b.entries) ? b.entries : []
  if (entries.length < 1 || entries.length > 500) throw new UserError('The mod list is empty or too long.')
  const clean = entries.map((e) => ({
    pack: str(e?.pack, 200, 'pack'),
    ...(typeof e.mod === 'string' && ID.test(e.mod) ? { mod: e.mod } : {}),
    ...(/^\d{6,12}$/.test(e?.steamId ?? '') ? { steamId: e.steamId } : {})
  }))
  const own = (Array.isArray(b.own) ? b.own : []).slice(0, 200).map((p) => str(p, 200, 'own pack'))
  // Where each of them stands in the list: how many entries are above it, from top to bottom (apps before 1.1.5 do not say).
  const ownAt = Array.isArray(b.ownAt) && own.length && b.ownAt.slice(0, 200).length === own.length
    && b.ownAt.slice(0, 200).every((n, i, all) => Number.isInteger(n) && n >= (i ? all[i - 1] : 0) && n <= clean.length) ? b.ownAt.slice(0, 200) : undefined
  const name = plain(b.name, 120)
  if (!name) throw new UserError('name is missing.')
  // Sent by a mod author's app with their key: the setup is theirs (featured in Play, theirs to edit). A key that no
  // longer stands shares it as anyone's.
  const by = typeof b.key === 'string' && b.key ? await authors.resolveKey(env, github, b.key) : null
  const kind = b.kind === 'collection' ? 'collection' : undefined
  const entry = {
    id: crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    kind,
    at: new Date().toISOString(),
    by: await hash(env, str(b.installId, 64, 'installId')),
    name,
    shownAs: plain(b.shownAs, 40) || undefined,
    far: plain(b.far, 120) || undefined,
    notes: plain(b.notes, 1000) || undefined,
    base: !kind && typeof b.base === 'string' && ID.test(b.base) ? b.base : undefined,
    playAs: (Array.isArray(b.playAs) && !kind ? b.playAs : []).slice(0, 8).map((c) => plain(c, 60)).filter(Boolean),
    theme: (!kind && plain(b.theme, 60)) || undefined,
    game: optStr(b.game, 20), app: optStr(b.app, 20), catalog: optStr(b.catalog, 20),
    entries: clean, own, ownAt,
    ...(by ? { author: by.id } : {}),
    // A list of catalog mods only is shown after the next daily update; anything else waits for a maintainer.
    review: own.length > 0 || clean.some((e) => !e.mod)
  }
  await env.REPORTS.put(`setup:${entry.id}`, JSON.stringify(entry))
  if (!entry.review) return json({ ok: true, id: entry.id, message: `Thank you – your ${kind ?? 'setup'} will appear in the app within a day.` })
  const unknown = [...own, ...clean.filter((e) => !e.mod).map((e) => e.pack)]
  const body = [
    `**Shared ${kind ?? 'setup'}:** ${entry.name}`, ...(by ? [`**Shared by the mod author:** ${by.names[0]}`] : []), '', `Packs the catalog does not know (${unknown.length}):`, ...unknown.slice(0, 50).map((p) => `- \`${p}\``),
    '', `Label this issue \`accepted\` to mark the ${kind ?? 'setup'} as reviewed.`, '',
    // The whole list for the maintainer (the app's Review tab shows it against the catalog); public anyway once accepted.
    '```json', JSON.stringify({
      type: 'setup', setupId: entry.id, name: entry.name,
      setup: { kind, base: entry.base, playAs: entry.playAs, theme: entry.theme, shownAs: entry.shownAs, far: entry.far, notes: entry.notes, game: entry.game, own, ownAt, entries: clean.slice(0, 400) }
    }), '```', '', '---', '*Sent from the app without a GitHub account.*'
  ].join('\n')
  const res = await fetch(`https://api.github.com/repos/${env.REPO}/issues`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'wh3lmm-relay', 'content-type': 'application/json' },
    body: JSON.stringify({ title: `${kind ? 'Collection' : 'Setup'}: ${entry.name}`, body, labels: ['setup'] })
  })
  return json({
    ok: true, id: entry.id, url: res.ok ? (await res.json()).html_url : undefined,
    message: `Thank you – your ${kind ?? 'setup'} appears in the app within a day, marked as not reviewed until a maintainer has looked at the packs the catalog does not know.`
  })
}

/** The install that shared a setup changes its words; nobody else can (the setup keeps a hash of that install). */
async function editSetup(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const id = str(b.id, 40, 'id')
  if (!/^[a-f0-9]{12}$/.test(id)) throw new UserError('Unknown setup.')
  const raw = await env.REPORTS.get(`setup:${id}`)
  if (!raw) throw new UserError('This setup is not known (any more).')
  const entry = JSON.parse(raw)
  const mine = entry.by === (await hash(env, str(b.installId, 64, 'installId')))
  const theirs = !mine && entry.author && typeof b.key === 'string' && b.key && (await authors.resolveKey(env, github, b.key))?.id === entry.author
  if (!mine && !theirs) throw new UserError('Only the app that shared this setup can change it.')
  const name = plain(b.name, 120)
  if (!name) throw new UserError('name is missing.')
  Object.assign(entry, { name, shownAs: plain(b.shownAs, 40) || undefined, far: plain(b.far, 120) || undefined, notes: plain(b.notes, 1000) || undefined, edited: new Date().toISOString() })
  await env.REPORTS.put(`setup:${id}`, JSON.stringify(entry))
  return json({ ok: true, message: 'Saved – the app shows the change within a day.' })
}

/** The app's daily anonymous statistics (stats.js); the install only as a salted hash. */
async function statsPing(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  return json(await stats.ping(env, await hash(env, str(b.installId, 64, 'installId')), b))
}
async function statsDelete(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const who = await hash(env, str(b.installId, 64, 'installId'))
  // The hearts this install gave go too (votes and uses count for others' setups and stay, as before).
  for (const k of await listAll(env, `heart:${who}:`)) await env.REPORTS.delete(k.name)
  return json(await stats.forget(env, who))
}

/** A player made a profile from a setup (Play): one count per install and setup, no matter how often. */
async function use(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const setupId = str(b.setup, 80, 'setup')
  if (!ID.test(setupId)) throw new UserError('Unknown setup.')
  await env.REPORTS.put(`use:${setupId}:${await hash(env, str(b.installId, 64, 'installId'))}`, '', { metadata: { d: new Date().toISOString().slice(0, 10) } })
  return json({ ok: true })
}

async function vote(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const setupId = str(b.setup, 80, 'setup')
  if (!ID.test(setupId)) throw new UserError('Unknown setup.')
  if (typeof b.worked !== 'boolean') throw new UserError('worked is missing.')
  const reason = ['start', 'campaign', 'content', 'other'].includes(b.reason) ? b.reason : undefined
  // One vote per install and setup (a new one replaces the old), kept as metadata so counting needs no reads.
  const key = `vote:${setupId}:${await hash(env, str(b.installId, 64, 'installId'))}`
  await env.REPORTS.put(key, '', { metadata: { w: b.worked ? 1 : 0, ...(reason ? { r: reason } : {}), d: new Date().toISOString().slice(0, 10) } })
  return json({ ok: true, message: 'Thank you – counted.' })
}

/** ♥ Recommend: one heart per install and mod, taken back with on: false; the export counts them, no install ids.
 * Keyed by the install's hash first, so "Delete my data" can take them away; a heart that is already there costs no write
 * (KV's free writes are shared with every other send). */
async function modVote(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const mod = str(b.mod, 80, 'mod')
  if (!ID.test(mod)) throw new UserError('Unknown mod.')
  if (typeof b.on !== 'boolean') throw new UserError('on is missing.')
  const key = `heart:${await hash(env, str(b.installId, 64, 'installId'))}:${mod}`
  const there = (await env.REPORTS.get(key)) !== null
  if (b.on && !there) await env.REPORTS.put(key, '', { metadata: { d: new Date().toISOString().slice(0, 10) } })
  else if (!b.on && there) await env.REPORTS.delete(key)
  return json({ ok: true, message: b.on ? 'Thank you – counted.' : 'Taken back.' })
}

const RULE = /^(conflict|requires|load|outdated|stops|avoid|old|looks|onlyfor)\|[^\r\n]{1,280}$/
const WHY = { works: 'They work together', outdated: 'It is out of date', reason: 'The reason or source is wrong', other: 'Something else' }
const FAR = ['Main menu only', 'A few turns', 'A long campaign']
// Text that becomes part of a public issue: no mentions that would notify someone, nothing that breaks the JSON block.
const safe = (s) => s.replace(/`/g, "'").replace(/@/g, '@​')

const github = (env, path, init = {}) => fetch(`https://api.github.com/repos/${env.REPO}${path}`, {
  ...init,
  headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'wh3lmm-relay', ...(init.body ? { 'content-type': 'application/json' } : {}) }
})

async function flag(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const rule = str(b.rule, 300, 'rule')
  if (!RULE.test(rule)) throw new UserError('Unknown rule.')
  const key = `flag:${rule}:${await hash(env, str(b.installId, 64, 'installId'))}`
  if (b.withdraw) {
    await env.REPORTS.delete(key)
    await syncFlagIssue(env, rule).catch((e) => console.error(e))
    return json({ ok: true, message: 'Your flag was taken back.' })
  }
  if (!WHY[b.why]) throw new UserError('What is wrong about it? is missing.')
  const text = safe(plain(b.text, 1000))
  if (!text) throw new UserError('What do you know? is missing.')
  const report = {
    at: new Date().toISOString(), why: b.why, text,
    link: /^https?:\/\/\S{1,300}$/.test(b.link ?? '') ? safe(b.link) : undefined,
    far: FAR.includes(b.far) ? b.far : undefined,
    order: safe(plain(b.order, 300)) || undefined,
    game: optStr(b.game, 20)
  }
  await env.REPORTS.put(key, JSON.stringify(report), { metadata: { d: report.at.slice(0, 10) } })
  await env.REPORTS.put(`flaginfo:${rule}`, JSON.stringify({
    title: safe(plain(b.title, 200)) || rule, says: safe(plain(b.says, 1500)), source: safe(plain(b.source, 200))
  }))
  // The flag counts either way; GitHub being away only delays the maintainers' view until the next flag on the rule.
  const url = await syncFlagIssue(env, rule).catch((e) => { console.error(e); return undefined })
  return json({ ok: true, url, message: 'Thank you – sent to the catalog maintainers.' })
}

/** The rule's issue, written anew from all its flags; closed after a decision, then a new one with what came later. */
async function syncFlagIssue(env, rule) {
  const prefix = `flag:${rule}:`
  const all = []
  for (const k of await listAll(env, prefix)) {
    const v = await env.REPORTS.get(k.name)
    if (v) all.push(JSON.parse(v))
  }
  all.sort((x, y) => x.at.localeCompare(y.at))
  const known = JSON.parse((await env.REPORTS.get(`flagissue:${rule}`)) ?? 'null')
  let open = null
  let since = known?.since ?? ''
  if (known) {
    const res = await github(env, `/issues/${known.number}`)
    const issue = res.ok ? await res.json() : null
    if (issue?.state === 'open') open = known.number
    else if (issue?.closed_at) since = issue.closed_at
  }
  const reports = all.filter((r) => r.at > since)
  if (!reports.length) {
    if (open) await github(env, `/issues/${open}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'not_planned' }) })
    return undefined
  }
  const info = JSON.parse((await env.REPORTS.get(`flaginfo:${rule}`)) ?? '{}')
  const body = [
    `**Flagged rule:** ${info.title}`, `**What the catalog says:** ${info.says}`, `**Source:** ${info.source}`, '',
    `**Players (${reports.length}):**`,
    ...reports.slice(0, 50).map((r) => `- ${WHY[r.why]}${r.far ? ` · ${r.far}` : ''}${r.game ? ` · game ${r.game}` : ''}${r.order ? ` · ${r.order}` : ''}: ${r.text}${r.link ? ` ${r.link}` : ''}`),
    '', '```json', JSON.stringify({ type: 'flag', rule, title: info.title, says: info.says, source: info.source, reports: reports.slice(0, 50) }), '```',
    '', '---', '*Sent from the app without a GitHub account.*'
  ].join('\n')
  const title = `Flag: ${info.title}`.slice(0, 200)
  const res = open
    ? await github(env, `/issues/${open}`, { method: 'PATCH', body: JSON.stringify({ title, body }) })
    : await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title, body, labels: ['flag'] }) })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const issue = await res.json()
  await env.REPORTS.put(`flagissue:${rule}`, JSON.stringify({ number: issue.number ?? open, since }))
  return issue.html_url
}

async function exportFlags(request, env) {
  if (!allowed(request, env)) return json({ ok: false, message: 'Not allowed' }, 401)
  const flags = {}
  for (const k of await listAll(env, 'flag:')) {
    const rule = k.name.slice(5, k.name.lastIndexOf(':'))
    flags[rule] = (flags[rule] ?? 0) + 1
  }
  return json({ ok: true, flags })
}

async function exportSetups(request, env) {
  if (!allowed(request, env)) return json({ ok: false, message: 'Not allowed' }, 401)
  const setups = []
  for (const k of await listAll(env, 'setup:')) {
    const v = await env.REPORTS.get(k.name)
    if (v) setups.push(JSON.parse(v))
  }
  return json({ ok: true, setups })
}

async function exportVotes(request, env) {
  if (!allowed(request, env)) return json({ ok: false, message: 'Not allowed' }, 401)
  const votes = {}
  for (const k of await listAll(env, 'vote:')) {
    const v = (votes[k.name.split(':')[1]] ??= { up: 0, down: 0, reasons: {} })
    if (k.metadata?.w) v.up++
    else {
      v.down++
      if (k.metadata?.r) v.reasons[k.metadata.r] = (v.reasons[k.metadata.r] ?? 0) + 1
    }
  }
  // Installs that made a profile from a setup, per setup (counts only, like the votes).
  const uses = {}
  for (const k of await listAll(env, 'use:')) {
    const id = k.name.split(':')[1]
    uses[id] = (uses[id] ?? 0) + 1
  }
  // Hearts per mod (♥ Recommend), counts only.
  const hearts = {}
  for (const k of await listAll(env, 'heart:')) {
    const id = k.name.split(':')[2]
    hearts[id] = (hearts[id] ?? 0) + 1
  }
  return json({ ok: true, votes, uses, hearts })
}

const HINT_KINDS = ['general', 'load', 'setting', 'with']
const HINT_KIND_TEXT = { general: 'General', load: 'Load order', setting: 'Game setting', with: 'With another mod' }
// The game settings a hint may name (the app's shared/gamesettings.ts) and their highest level.
const HINT_SETTINGS = { gfx_unit_quality: 3, gfx_unit_size: 3, gfx_texture_quality: 3 }
const HINT_ID = /^[a-f0-9]{12}$/

async function hint(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const mod = str(b.mod, 80, 'mod')
  if (!ID.test(mod)) throw new UserError('Unknown mod.')
  if (!HINT_KINDS.includes(b.kind)) throw new UserError('What is it about? is missing.')
  const text = safe(plain(b.text, 1000))
  if (text.length < 10) throw new UserError('Your hint is too short.')
  let setting
  if (b.kind === 'setting') {
    const key = b.setting?.key
    if (!(key in HINT_SETTINGS) || !Number.isInteger(b.setting?.min) || b.setting.min < 0 || b.setting.min > HINT_SETTINGS[key]) throw new UserError('Which setting? is missing.')
    setting = { key, min: b.setting.min }
  }
  const other = b.kind === 'with' && typeof b.other === 'string' && ID.test(b.other) ? b.other : undefined
  const entry = {
    id: crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    at: new Date().toISOString(),
    by: await hash(env, str(b.installId, 64, 'installId')),
    mod, kind: b.kind, text, ...(setting ? { setting } : {}), ...(other ? { other } : {}),
    game: optStr(b.game, 20), app: optStr(b.app, 20)
  }
  const body = [
    `**Hint on** \`${mod}\` (${HINT_KIND_TEXT[entry.kind]}${setting ? `: ${setting.key} ≥ ${setting.min}` : ''}${other ? ` – with \`${other}\`` : ''})`, '',
    text, '',
    'It is shown in the app as not checked. Label this issue `accepted` to mark it checked (a game setting hint then becomes a check before Play); close it as not planned to hide it.', '',
    '```json', JSON.stringify({ type: 'hint', hintId: entry.id, modId: mod, kind: entry.kind, text, ...(setting ? { setting } : {}), ...(other ? { other } : {}) }), '```',
    '', '---', '*Sent from the app without a GitHub account.*'
  ].join('\n')
  // The hint counts either way; without GitHub the maintainers only miss its issue.
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Hint: ${text.slice(0, 80)}`, body, labels: ['hint'] }) }).catch(() => null)
  const issue = res?.ok ? await res.json() : null
  if (issue) entry.issue = issue.number
  await env.REPORTS.put(`hint:${entry.id}`, JSON.stringify(entry))
  return json({ ok: true, id: entry.id, url: issue?.html_url, message: 'Thank you – your hint shows on the mod’s page within a day, marked as not checked until a maintainer has looked at it.' })
}

async function hintVote(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const id = str(b.hint, 40, 'hint')
  if (!HINT_ID.test(id)) throw new UserError('Unknown hint.')
  const key = `hintvote:${id}:${await hash(env, str(b.installId, 64, 'installId'))}`
  if (b.vote === 'none') {
    await env.REPORTS.delete(key)
    return json({ ok: true, message: 'Taken back.' })
  }
  const v = { up: 'u', down: 'd', report: 'r' }[b.vote]
  if (!v) throw new UserError('Unknown vote.')
  await env.REPORTS.put(key, '', { metadata: { v, d: new Date().toISOString().slice(0, 10) } })
  return json({ ok: true, message: v === 'r' ? 'Thank you – reported to the maintainers.' : 'Thank you – counted.' })
}

/** The install that wrote a hint changes its text (it counts as not checked again) or deletes it. */
async function editHint(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const id = str(b.id, 40, 'id')
  if (!HINT_ID.test(id)) throw new UserError('Unknown hint.')
  const raw = await env.REPORTS.get(`hint:${id}`)
  if (!raw) throw new UserError('This hint is not known (any more).')
  const entry = JSON.parse(raw)
  if (entry.by !== (await hash(env, str(b.installId, 64, 'installId')))) throw new UserError('Only the app that wrote this hint can change it.')
  if (b.remove) {
    await env.REPORTS.delete(`hint:${id}`)
    if (entry.issue) await github(env, `/issues/${entry.issue}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'not_planned' }) }).catch(() => null)
    return json({ ok: true, message: 'Deleted – it leaves the app with the next update.' })
  }
  const text = safe(plain(b.text, 1000))
  if (text.length < 10) throw new UserError('Your hint is too short.')
  Object.assign(entry, { text, edited: new Date().toISOString() })
  await env.REPORTS.put(`hint:${id}`, JSON.stringify(entry))
  if (entry.issue) await github(env, `/issues/${entry.issue}/comments`, { method: 'POST', body: JSON.stringify({ body: `Changed by its writer:\n\n${text}` }) }).catch(() => null)
  return json({ ok: true, message: 'Saved – the app shows the change within a day.' })
}

async function exportHints(request, env) {
  if (!allowed(request, env)) return json({ ok: false, message: 'Not allowed' }, 401)
  const counts = {}
  for (const k of await listAll(env, 'hintvote:')) {
    const c = (counts[k.name.split(':')[1]] ??= { up: 0, down: 0, reports: 0 })
    if (k.metadata?.v === 'u') c.up++
    else if (k.metadata?.v === 'd') c.down++
    else if (k.metadata?.v === 'r') c.reports++
  }
  const hints = []
  for (const k of await listAll(env, 'hint:')) {
    const v = await env.REPORTS.get(k.name)
    if (!v) continue
    const { by, ...t } = JSON.parse(v)
    hints.push({ ...t, ...(counts[t.id] ?? { up: 0, down: 0, reports: 0 }) })
  }
  return json({ ok: true, hints })
}

// Translations: a language code like de, pt-BR or zh-Hans; at most this many texts, each this long.
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/
const TR_MAX = 6000
const TR_ID = /^[a-f0-9]{12}$/
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

/** The name a translator wants to be credited by: one line, no links. */
const creditName = (v) => plain(v, 60).replace(/\s+/g, ' ').slice(0, 40).trim()

/** The ids of the translations an install sent into a language (those from before 2026-12 have no metadata yet). */
async function translationsBy(env, by, language) {
  const ids = []
  for (const k of await listAll(env, 'translation:')) {
    const t = k.metadata?.by ? k.metadata : JSON.parse((await env.REPORTS.get(k.name)) ?? '{}')
    if (t.by === by && t.language === language) ids.push(k.name.slice('translation:'.length))
  }
  return ids
}

/**
 * Under which name an install's translations into a language are credited, set, changed or taken away after sending. The
 * name goes to a maintainer like the texts did; an empty one takes it away without anybody's yes (the issue is accepted
 * as it is filed). The issue names the translations, so the language file knows whose earlier name it replaces.
 */
async function translationCredit(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const language = str(b.language, 20, 'language')
  if (!LANG.test(language)) throw new UserError('Unknown language code.')
  const credit = creditName(b.credit)
  if (!credit && typeof b.credit === 'string' && b.credit.trim()) throw new UserError('Please use a short name without links.')
  const translations = await translationsBy(env, await hash(env, str(b.installId, 64, 'installId')), language)
  if (!translations.length) throw new UserError('This PC has not sent a translation into this language.')
  const body = [
    credit ? `**Credit** for the translation into \`${language}\`: ${safe(credit)}` : `The translator into \`${language}\` no longer wants to be named.`, '',
    credit ? 'Sent by the install that sent the translation. Label this issue `accepted` to show the name in the app; close it as not planned to leave it out.' : 'Applied without a maintainer.', '',
    '```json', JSON.stringify({ type: 'translation-credit', language, credit: credit.replace(/`/g, "'"), translations }), '```',
    '', '---', '*Sent from the app without a GitHub account.*'
  ].join('\n')
  const title = credit ? `Translation credit: ${language} – ${safe(credit)}` : `Translation credit: ${language}, name taken away`
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title, body, labels: credit ? ['translation'] : ['translation', 'accepted'] }) })
  if (!res.ok) return json({ ok: false, message: 'The catalog repository did not accept it; please try again later.' }, 502)
  return json({ ok: true, url: (await res.json()).html_url, message: credit ? 'Thank you – a maintainer looks at the name, then every player sees it.' : 'Your name goes from the app with the next update of the catalog.' })
}

/**
 * A translation of the app's words. Only texts whose {placeholders} match the English are kept; markup is not
 * needed (the app shows them as plain text). The issue shows a sample; the whole list stays in KV for the apply run.
 */
async function translation(request, env) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  const b = await request.json()
  const language = str(b.language, 20, 'language')
  if (!LANG.test(language)) throw new UserError('Unknown language code.')
  const name = plain(str(b.name, 40, 'name'), 40)
  if (!name) throw new UserError('name is missing.')
  if (!b.strings || typeof b.strings !== 'object' || Array.isArray(b.strings)) throw new UserError('Nothing to send.')
  const credit = creditName(b.credit)
  const strings = {}
  let skipped = 0
  for (const [en, tr] of Object.entries(b.strings)) {
    if (Object.keys(strings).length >= TR_MAX) break
    if (typeof tr !== 'string' || !tr.trim() || en.length > 1000 || tr.length > 1500) { skipped++; continue }
    const clean = tr.replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim()
    if (placeholders(en) !== placeholders(clean)) { skipped++; continue }
    strings[en] = clean
  }
  const count = Object.keys(strings).length
  if (!count) throw new UserError('None of the texts can be used (each must keep the {words in braces} of the English).')
  // How the texts were made (1 by a person, 2 machine translated and checked by a person, 3 machine translated only); apps before 1.6 do not say.
  const origin = [1, 2, 3].includes(b.origin) ? b.origin : undefined
  const entry = {
    id: crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    at: new Date().toISOString(),
    by: await hash(env, str(b.installId, 64, 'installId')),
    language, name, strings, count, app: optStr(b.app, 20), ...(origin ? { origin } : {})
  }
  // With a name, what this install sent into the language before is credited by it too.
  const credited = credit ? { credit: credit.replace(/`/g, "'"), translations: [...await translationsBy(env, entry.by, language), entry.id] } : {}
  const cell = (s, max) => safe(s).replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, max)
  const sample = Object.entries(strings).slice(0, 25).map(([en, tr]) => `| ${cell(en, 120)} | ${cell(tr, 160)} |`)
  const body = [
    `**Translation** into ${safe(name)} (\`${language}\`): ${count} texts${skipped ? ` (${skipped} left out: empty, too long or with other {placeholders})` : ''}.`,
    `Made: ${origin === 1 ? 'by a person' : origin === 2 ? 'machine translated, checked by a person' : origin === 3 ? 'machine translated' : 'not stated'}.`, ...(credit ? ['', `**Credit**: ${safe(credit)} (shown in the app once accepted)`] : []), '',
    '| English | Translation |', '|---|---|', ...sample, count > 25 ? `| … | ${count - 25} more |` : '', '',
    'Label this issue `accepted` to merge it into the language file (texts already there are replaced); close it as not planned to drop it.', '',
    '```json', JSON.stringify({ type: 'translation', translationId: entry.id, language, name, count, ...(origin ? { origin } : {}), ...credited }), '```',
    '', '---', '*Sent from the app without a GitHub account.*'
  ].join('\n')
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Translation: ${name} (${count} texts)`, body, labels: ['translation'] }) })
  if (!res.ok) return json({ ok: false, message: 'The catalog repository did not accept it; please try again later.' }, 502)
  const issue = await res.json()
  entry.issue = issue.number
  await env.REPORTS.put(`translation:${entry.id}`, JSON.stringify(entry), { expirationTtl: 365 * 86400, metadata: { by: entry.by, language } })
  return json({ ok: true, id: entry.id, url: issue.html_url, message: 'Thank you – a maintainer looks at it, then every player can pick it.' })
}

async function exportTranslation(request, env, url) {
  const id = url.searchParams.get('id') ?? ''
  if (!TR_ID.test(id)) throw new UserError('Unknown translation.')
  const raw = await env.REPORTS.get(`translation:${id}`)
  if (!raw) return json({ ok: false, message: 'Not found' }, 404)
  const { by, ...t } = JSON.parse(raw)
  return json({ ok: true, translation: t })
}

/** Community fixes (recipes.js) and rules (modrules.js). */
async function recipeCall(request, env, run) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  return json(await run(request, env, { github, hash, str, plain, safe, listAll, resolveKey: authors.resolveKey }))
}

/** The Translation Hub (modtexts.js): sharing and taking back count against the sender's limit. */
async function textCall(request, env, run) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many sends from here; please wait a minute.' }, 429)
  if (!env.STATS) return json({ ok: false, message: 'Translations cannot be shared right now.' }, 503)
  return json(await run(request, env, { hash, str, plain, githubUser }))
}
/** The login a GitHub token belongs to (a maintainer's, for taking a translation out). */
const githubUser = async (token) => {
  const res = await fetch('https://api.github.com/user', { headers: { authorization: `Bearer ${token}`, 'user-agent': 'wh3lmm-relay', accept: 'application/vnd.github+json' } })
  return res.ok ? (await res.json()).login : null
}

/** The supporter look (supporter.js): redeeming counts against the sender's limit (codes cannot be guessed in a row). */
async function supporterCall(request, env, run) {
  if (await limited(request, env)) return json({ ok: false, message: 'Too many tries from here; please wait a minute.' }, 429)
  return json(await run(request, env, { github, hash, str }))
}

/** The daily job's export: the statistics' counts; codes of Play with friends unused for 60 days go on the way (a failure there
 *  must not cost the statistics). */
async function dailyExport(env) {
  try { await friends.cleanup(env) } catch (e) { console.error(e) }
  return stats.exportStats(env)
}

/** Play with friends (friends.js): making codes and using a code nobody has (any action) count against the sender's limit. */
async function friendsCall(request, env, action) {
  const run = { create: friends.create, update: friends.update, renew: friends.renew, stop: friends.stop, get: friends.get, status: friends.status, leave: friends.leave,
    'coop/send': coop.send, 'coop/results': coop.results, 'coop/log': coop.log }[action]
  if (!run) return json({ ok: false, message: 'Not found' }, 404)
  if (['create', 'renew', 'coop/send'].includes(action) && (await limited(request, env))) return json({ ok: false, message: 'Too many tries from here; please wait a minute.' }, 429)
  const tooMany = () => json({ ok: false, message: 'Too many tries from here; please wait a minute.' }, 429)
  let r
  try {
    r = await run(request, env, { hash, str })
  } catch (e) {
    if (e instanceof friends.UnknownCode && (await limited(request, env))) return tooMany()
    throw e
  }
  if (r.found === false && (await limited(request, env))) return tooMany()
  return json(r)
}

/** The author endpoints (authors.js). A wrong key counts against the sender's limit; a right one does not. */
async function author(request, env, action) {
  const run = { claim: authors.claim, 'claim/check': authors.claimCheck, me: authors.me, edit: authors.edit, playset: authors.playset, profile: authors.profile,
    waiting: authors.waiting, decide: authors.decide }[action]
  if (!run) return json({ ok: false, message: 'Not found' }, 404)
  if (action.startsWith('claim') && (await limited(request, env))) return json({ ok: false, message: 'Too many tries from here; please wait a minute.' }, 429)
  try {
    const r = await run(request, env, github)
    const { status, ...body } = r
    return json(body, status ?? (r.ok || r.found === false ? 200 : 400))
  } catch (e) {
    if (e instanceof authors.AuthorError && /key is not known/.test(e.message) && (await limited(request, env))) {
      return json({ ok: false, message: 'Too many tries from here; please wait a minute.' }, 429)
    }
    throw e
  }
}
