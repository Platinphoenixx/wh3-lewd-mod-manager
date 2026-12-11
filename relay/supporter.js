/**
 * The supporter look (Astrolabe): a code the app's maker sends to someone who supported the app on Ko-fi.
 *
 * Like author keys, the relay never stores codes: it knows them by their SHA-256 from an open GitHub issue labelled
 * `supporter-code` that the repository's owner opened (the maintainer's app does that when it makes a code). Closing the
 * issue revokes the code. A code is active in one app at a time: the relay keeps which install (as its salted hash) uses it.
 *
 *   POST /supporter/redeem {code, installId, takeOver?}  binds the code to this install; when another install has it,
 *                                                         answers `elsewhere` (with the day) unless takeOver is true
 *   POST /supporter/check  {code, installId}             whether the code is still active in this install
 */

export const CODE = /^wh3lmm-supporter-[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/
const CACHE = 600 // seconds a looked-up code is trusted before its issue is read again

export class SupporterError extends Error {}

const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('')
const owner = (env) => (env.MAINTAINER || env.REPO.split('/')[0]).toLowerCase()
const block = (body) => {
  const m = /```json\s*(\{[\s\S]*?\})\s*```/.exec(body ?? '')
  try { return m ? JSON.parse(m[1]) : null } catch { return null }
}

/** Whether a code was handed out by the repository's owner and not revoked (its issue is open). */
async function valid(env, github, hash) {
  const cached = JSON.parse((await env.REPORTS.get(`supcode:${hash}`)) ?? 'null')
  if (cached && Date.now() - cached.checked < CACHE * 1000) return cached.ok
  let ok = false
  const res = await github(env, '/issues?labels=supporter-code&state=all&per_page=100')
  const list = res.ok ? await res.json() : []
  for (const i of Array.isArray(list) ? list : []) {
    const b = block(i.body)
    if (b?.type !== 'supporter-code' || b.codeHash !== hash) continue
    if ((i.user?.login ?? '').toLowerCase() !== owner(env)) continue // only the owner hands out codes
    ok = i.state === 'open'
    break
  }
  await env.REPORTS.put(`supcode:${hash}`, JSON.stringify({ ok, checked: Date.now() }), { expirationTtl: 86400 })
  return ok
}

async function code(b) {
  const c = typeof b?.code === 'string' ? b.code.trim() : ''
  if (!CODE.test(c)) throw new SupporterError('This is not a supporter code.')
  return sha256(c)
}

export async function redeem(request, env, { github, hash, str }) {
  const b = await request.json()
  const h = await code(b)
  if (!(await valid(env, github, h))) throw new SupporterError('This code is not known or no longer valid.')
  const me = await hash(env, str(b.installId, 64, 'installId'))
  const bound = JSON.parse((await env.REPORTS.get(`supbind:${h}`)) ?? 'null')
  if (bound && bound.who !== me && b.takeOver !== true) return { ok: false, elsewhere: true, since: bound.since, message: 'This code is active on another PC.' }
  if (!bound || bound.who !== me) await env.REPORTS.put(`supbind:${h}`, JSON.stringify({ who: me, since: new Date().toISOString().slice(0, 10) }))
  return { ok: true, message: 'Unlocked – thank you!' }
}

export async function check(request, env, { github, hash, str }) {
  const b = await request.json()
  const h = await code(b)
  if (!(await valid(env, github, h))) return { ok: true, active: false, revoked: true }
  const me = await hash(env, str(b.installId, 64, 'installId'))
  const bound = JSON.parse((await env.REPORTS.get(`supbind:${h}`)) ?? 'null')
  return bound?.who === me ? { ok: true, active: true } : { ok: true, active: false, elsewhere: !!bound }
}
