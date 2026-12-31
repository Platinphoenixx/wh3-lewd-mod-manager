import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { app, net, safeStorage } from 'electron'
import { LISTED } from '@shared/community'
import type { AuthorKeyInfo, FlagDecision, IdeaDecision, MaintainerStatus, ReviewItem } from '@shared/api'

/**
 * Maintainer access: a GitHub token the maintainer enters in Settings (fine-grained, issues of the catalog repository).
 * It is kept encrypted with the system's own protection (safeStorage; on Linux a keyring) and only ever sent to api.github.com. With it the app
 * lists the contributions and shared setups waiting for review, and accepts (label "accepted" – the repository's
 * workflow does the rest) or rejects them (closed with a comment).
 */
const FILE = () => join(app.getPath('userData'), 'maintainer.bin')
// Feedback on a mod is counted without a maintainer (apply-contribution.yml accepts it; a warning needs 3 players).
const REVIEW_LABELS = ['bug', 'idea', 'flag', 'recipe', 'setup', 'hint', 'fix', 'translation', 'new-mod', 'rule', 'correction']
// Tests point this at a local fake (WH3LMM_GITHUB_API=http://127.0.0.1:…); never set for players.
const API = process.env.WH3LMM_GITHUB_API || 'https://api.github.com'

/**
 * Whether the token can be kept protected: on Windows by the system, on Linux only with a keyring (GNOME Keyring,
 * KWallet); without one Electron falls back to a fixed key ("basic_text"), and the token is not stored.
 */
export function canProtect(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  if (process.platform !== 'linux') return true
  const backend = safeStorage.getSelectedStorageBackend()
  return backend !== 'basic_text' && backend !== 'unknown'
}

/** The maintainer's token, for the relay to check who takes a shared translation out (modtexts.ts). */
export const storedToken = (): Promise<string | null> => token()
async function token(): Promise<string | null> {
  if (!existsSync(FILE()) || !canProtect()) return null
  return safeStorage.decryptString(await readFile(FILE()))
}

async function github(repo: string, path: string, init: { method?: string; body?: object } = {}, t?: string) {
  const tok = t ?? (await token())
  if (!tok) throw new Error('No maintainer token is set.')
  const res = await net.fetch(`${API}/repos/${repo}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${tok}`, accept: 'application/vnd.github+json', 'user-agent': 'wh3lmm-maintainer',
      ...(init.body ? { 'content-type': 'application/json' } : {})
    },
    body: init.body ? JSON.stringify(init.body) : undefined
  })
  if (!res.ok) throw new Error(res.status === 401 ? 'GitHub does not accept the token.' : res.status === 403 || res.status === 404
    ? 'The token may not do this in that repository (it needs "Issues: Read and write").' : `GitHub answered ${res.status}.`)
  return res.status === 204 ? null : res.json()
}

/** Stores the token after GitHub accepted it for reading the repository's issues. */
export async function setToken(repo: string, t: string): Promise<MaintainerStatus> {
  if (!canProtect()) {
    return {
      hasToken: false, ok: false, message: process.platform === 'linux'
        ? 'No keyring (GNOME Keyring or KWallet) to keep it protected on this PC; not stored.'
        : 'Windows cannot encrypt it on this PC; not stored.'
    }
  }
  try {
    await github(repo, '/issues?per_page=1', {}, t.trim())
  } catch (e) {
    return { hasToken: false, ok: false, message: (e as Error).message }
  }
  await writeFile(FILE(), safeStorage.encryptString(t.trim()))
  return status(repo)
}

export async function clearToken(): Promise<MaintainerStatus> {
  await rm(FILE(), { force: true })
  return { hasToken: false, ok: false }
}

export async function status(repo: string): Promise<MaintainerStatus> {
  if (!(await token())) return { hasToken: false, ok: false }
  try {
    await github(repo, '/issues?per_page=1')
    // Who the maintainer is (their name and picture for the Exalted look's preview); the repository's owner if GitHub
    // does not say.
    let login = repo.split('/')[0], avatar = `https://github.com/${encodeURIComponent(login)}.png`
    try {
      const res = await net.fetch(`${API}/user`, { headers: { authorization: `Bearer ${await token()}`, accept: 'application/vnd.github+json', 'user-agent': 'wh3lmm-maintainer' } })
      const u = res.ok ? ((await res.json()) as { login?: string; avatar_url?: string }) : {}
      if (u.login) login = u.login
      if (u.avatar_url?.startsWith('https://')) avatar = u.avatar_url
    } catch { /* keep the owner */ }
    return { hasToken: true, ok: true, login, avatar, message: `Token works for the issues of ${repo}.` }
  } catch (e) {
    return { hasToken: true, ok: false, message: (e as Error).message }
  }
}

/** Open issues the app and players created that wait for a decision (not yet accepted). */
export async function listReview(repo: string): Promise<ReviewItem[]> {
  const out: ReviewItem[] = []
  for (let page = 1; page <= 5; page++) {
    const issues = (await github(repo, `/issues?state=open&per_page=100&page=${page}`)) as {
      number: number; title: string; body: string | null; created_at: string; html_url: string; labels: { name: string }[]; pull_request?: object
    }[]
    for (const i of issues) {
      const labels = i.labels.map((l) => l.name)
      const kind = REVIEW_LABELS.find((l) => labels.includes(l))
      if (i.pull_request || !kind || labels.includes('accepted')) continue
      out.push({ number: i.number, title: i.title, body: i.body ?? '', created: i.created_at, url: i.html_url, kind, ...(labels.includes(LISTED) ? { listed: true } : {}) })
    }
    if (issues.length < 100) break
  }
  return out
}

export async function accept(repo: string, n: number): Promise<void> {
  await github(repo, `/issues/${n}/labels`, { method: 'POST', body: { labels: ['accepted'] } })
}

/**
 * A flagged rule: writes the decision into the issue's JSON block, then labels it "accepted". The repository's workflow
 * reads the block (curator/apply_contribution.py), rebuilds the catalog and closes the issue.
 */
export async function decideFlag(repo: string, n: number, decision: FlagDecision, answer?: string): Promise<void> {
  const issue = (await github(repo, `/issues/${n}`)) as { body: string | null }
  const body = issue.body ?? ''
  const m = /```json\s*(\{[\s\S]*?\})\s*```/.exec(body)
  if (!m) throw new Error('This issue has no JSON block to record the decision in.')
  const block = { ...JSON.parse(m[1]), decision, ...(answer?.trim() ? { answer: answer.trim() } : {}) }
  await github(repo, `/issues/${n}`, { method: 'PATCH', body: { body: body.replace(m[0], `\`\`\`json\n${JSON.stringify(block)}\n\`\`\``) } })
  await accept(repo, n)
}

export async function reject(repo: string, n: number, reason: string): Promise<void> {
  await github(repo, `/issues/${n}/comments`, { method: 'POST', body: { body: `Not added to the catalog: ${reason}` } })
  await github(repo, `/issues/${n}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'not_planned' } })
}

/**
 * A bug report (label bug): closed as fixed or, for a reason, as not planned. What the maintainer writes is a comment the
 * reporter's app shows with the result (contribStatus.ts reads the same first words).
 */
export async function closeBug(repo: string, n: number, fixed: boolean, words?: string): Promise<void> {
  if (words?.trim()) await github(repo, `/issues/${n}/comments`, { method: 'POST', body: { body: `About this bug: ${words.trim()}` } })
  await github(repo, `/issues/${n}`, { method: 'PATCH', body: { state: 'closed', state_reason: fixed ? 'completed' : 'not_planned' } })
}

/**
 * An idea or an opinion (label idea): answered and kept open on the list, or closed as built / read or as not planned. The
 * words go to the player's app like those about a bug.
 */
export async function answerIdea(repo: string, n: number, decision: IdeaDecision, words?: string): Promise<void> {
  if (words?.trim()) await github(repo, `/issues/${n}/comments`, { method: 'POST', body: { body: `About this idea: ${words.trim()}` } })
  if (decision === 'list') await github(repo, `/issues/${n}/labels`, { method: 'POST', body: { labels: [LISTED] } })
  else await github(repo, `/issues/${n}`, { method: 'PATCH', body: { state: 'closed', state_reason: decision === 'done' ? 'completed' : 'not_planned' } })
}

/**
 * Mod authors (relay/authors.js): a maintainer invites one by opening an `author-key` issue that holds the hash of a new
 * key. The key itself is shown once here and sent to the author by the maintainer; it is never written down anywhere.
 * Closing the issue revokes it.
 */
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function newAuthorKey(): string {
  const chars = [...randomBytes(20)].map((b) => KEY_ALPHABET[b % KEY_ALPHABET.length]).join('')
  return `wh3lmm-author-${chars.match(/.{4}/g)!.join('-')}`
}
const fnv = (s: string) => { let h = 0x811c9dc5; for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0 } return h.toString(16) }
/** An author's id: their first name in plain letters, or (a name without any) a hash of it – the same as the relay's slug. */
export const authorSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || `author-${fnv(s.trim().toLowerCase())}`

export async function inviteAuthor(repo: string, names: string[]): Promise<{ key: string; id: string }> {
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))].slice(0, 5)
  if (!clean.length) throw new Error('Choose the author first.')
  const key = newAuthorKey()
  const id = authorSlug(clean[0])
  const keyHash = createHash('sha256').update(key).digest('hex')
  const body = [
    `**Mod author:** ${clean.join(' / ')}`, '**How:** invited by a maintainer', '',
    'This issue holds the author key (as a hash). Close it to revoke the key; the app then shows their changes as before, but they cannot make new ones.', '',
    '```json', JSON.stringify({ type: 'author-key', authorId: id, names: clean, keyHash, how: 'invited' }), '```'
  ].join('\n')
  await github(repo, '/issues', { method: 'POST', body: { title: `Mod author: ${clean[0]}`, body, labels: ['author-key'] } })
  return { key, id }
}

/**
 * A code for the supporter look (Astrolabe), for someone who supported the app on Ko-fi: an issue labelled `supporter-code`
 * holds only its hash (no name); the relay unlocks the look with it, in one app at a time. Closing the issue revokes it.
 */
export function newSupporterCode(): string {
  const chars = [...randomBytes(12)].map((b) => KEY_ALPHABET[b % KEY_ALPHABET.length]).join('')
  return `wh3lmm-supporter-${chars.match(/.{4}/g)!.join('-')}`
}
export async function makeSupporterCode(repo: string): Promise<{ code: string; issue: number }> {
  const code = newSupporterCode()
  const codeHash = createHash('sha256').update(code).digest('hex')
  const body = ['A code for the supporter look (as a hash). Close this issue to revoke it.', '',
    '```json', JSON.stringify({ type: 'supporter-code', codeHash }), '```'].join('\n')
  const r = (await github(repo, '/issues', { method: 'POST', body: { title: 'Supporter code', body, labels: ['supporter-code'] } })) as { number: number }
  return { code, issue: r.number }
}
export async function listSupporterCodes(repo: string): Promise<{ issue: number; since: string; open: boolean; url: string }[]> {
  const issues = (await github(repo, '/issues?labels=supporter-code&state=all&per_page=100')) as { number: number; state: string; created_at: string; html_url: string }[]
  return issues.map((i) => ({ issue: i.number, since: i.created_at.slice(0, 10), open: i.state === 'open', url: i.html_url }))
}

export async function listAuthorKeys(repo: string): Promise<AuthorKeyInfo[]> {
  const issues = (await github(repo, '/issues?labels=author-key&state=all&per_page=100')) as
    { number: number; state: string; created_at: string; body: string | null; html_url: string }[]
  const out: AuthorKeyInfo[] = []
  for (const i of issues) {
    const m = /```json\s*(\{[\s\S]*?\})\s*```/.exec(i.body ?? '')
    if (!m) continue
    const b = JSON.parse(m[1]) as { authorId: string; names: string[]; how?: string }
    out.push({ issue: i.number, id: b.authorId, names: b.names, how: b.how ?? 'invited', since: i.created_at.slice(0, 10), open: i.state === 'open', url: i.html_url })
  }
  return out
}

/**
 * Adds names to an author's key (another spelling, e.g. their LoversLab name): the key's issue gets them; the key stays
 * the same. The relay reads the names from the issue (within ten minutes), the next apply run puts them into the catalog.
 */
export async function addAuthorNames(repo: string, n: number, add: string[]): Promise<void> {
  const i = (await github(repo, `/issues/${n}`)) as { body: string | null; state: string }
  const body = i.body ?? ''
  const m = /```json\s*(\{[\s\S]*?\})\s*```/.exec(body)
  if (!m || i.state !== 'open') throw new Error('This key is not open any more.')
  const b = JSON.parse(m[1]) as { type: string; names: string[] }
  if (b.type !== 'author-key') throw new Error('This is no author key.')
  const names = [...new Set([...b.names, ...add.map((x) => x.trim()).filter(Boolean)])].slice(0, 8)
  const next = body.replace(m[1], () => JSON.stringify({ ...b, names })).replace(/^\*\*Mod author:\*\*.*$/m, `**Mod author:** ${names.join(' / ')}`)
  await github(repo, `/issues/${n}`, { method: 'PATCH', body: { body: next } })
  await github(repo, `/issues/${n}/comments`, { method: 'POST', body: { body: `Name${add.length === 1 ? '' : 's'} added by a maintainer: ${add.join(', ')} (same key).` } })
}

export async function revokeAuthor(repo: string, n: number): Promise<void> {
  await github(repo, `/issues/${n}/comments`, { method: 'POST', body: { body: 'Key revoked by a maintainer.' } })
  await github(repo, `/issues/${n}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } })
}
