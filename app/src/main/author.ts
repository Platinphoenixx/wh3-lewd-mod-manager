import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, net, safeStorage } from 'electron'
import { DEFAULTS, type AuthorOp, type AuthorStatus, type AuthorWaiting, type AuthorProfileEdit } from '@shared/api'
import { canProtect } from './maintainer'
import { getSettings } from './store'

/**
 * Mod-author access: the author's key (handed out by a maintainer, or got by claiming with a code on their mod page) is
 * kept encrypted on this PC (safeStorage, userData/author.bin) and only ever sent to the relay, which checks it and turns
 * the author's changes into GitHub issues the catalog applies (relay/authors.js).
 */
const FILE = () => join(app.getPath('userData'), 'author.bin')
const CLAIM = () => join(app.getPath('userData'), 'author-claim.json')

async function key(): Promise<string | null> {
  if (!existsSync(FILE()) || !canProtect()) return null
  return safeStorage.decryptString(await readFile(FILE()))
}
/** The stored key, for the relay only (a setup shared as the author's, changing its words from another PC). */
export const storedAuthorKey = key

type Answer = { ok?: boolean; message?: string; [k: string]: unknown }
async function call(path: string, body: object): Promise<Answer> {
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  try {
    const res = await net.fetch(`${base}/author/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const r = (await res.json().catch(() => ({}))) as Answer
    return { ...r, ok: res.ok && r.ok !== false && !!r.ok, message: r.message ?? (res.ok ? '' : `The relay answered ${res.status}.`) }
  } catch (e) {
    return { ok: false, message: `Could not reach the relay: ${(e as Error).message}` }
  }
}
async function withKey(path: string, body: object): Promise<Answer> {
  const k = await key()
  if (!k) return { ok: false, message: 'No author key is stored on this PC.' }
  return call(path, { ...body, key: k })
}

export async function authorStatus(): Promise<AuthorStatus> {
  const claim = existsSync(CLAIM()) ? (JSON.parse(await readFile(CLAIM(), 'utf8')) as AuthorStatus['claim']) : undefined
  const k = await key()
  if (!k) return { hasKey: false, ok: false, claim }
  const r = await call('me', { key: k })
  if (!r.ok) return { hasKey: true, ok: false, message: r.message }
  return { hasKey: true, ok: true, author: r.author as AuthorStatus['author'], mods: r.mods as string[] }
}

async function store(k: string): Promise<AuthorStatus> {
  if (!canProtect()) {
    return { hasKey: false, ok: false, message: process.platform === 'linux'
      ? 'No keyring (GNOME Keyring or KWallet) to keep it protected on this PC; not stored.'
      : 'Windows cannot encrypt it on this PC; not stored.' }
  }
  await writeFile(FILE(), safeStorage.encryptString(k))
  await rm(CLAIM(), { force: true })
  return authorStatus()
}

/** A key the author typed in: kept only when the relay knows it. */
export async function setAuthorKey(k: string): Promise<AuthorStatus> {
  const r = await call('me', { key: k.trim() })
  if (!r.ok) return { hasKey: false, ok: false, message: r.message || 'This key is not known.' }
  return store(k.trim())
}

export async function clearAuthorKey(): Promise<AuthorStatus> {
  await rm(FILE(), { force: true })
  return { hasKey: false, ok: false }
}

/** Starts a claim: the code to put on one of the author's pages (kept until it is found or replaced). */
export async function authorClaim(names: string[]): Promise<AuthorStatus> {
  const r = await call('claim', { names })
  if (!r.ok) return { hasKey: false, ok: false, message: r.message }
  await writeFile(CLAIM(), JSON.stringify({ code: r.code, names }))
  return authorStatus()
}

export async function authorClaimCheck(): Promise<AuthorStatus & { pages?: string[] }> {
  if (!existsSync(CLAIM())) return { hasKey: false, ok: false, message: 'Ask for a code first.' }
  const claim = JSON.parse(await readFile(CLAIM(), 'utf8')) as { code: string; names: string[] }
  const r = await call('claim/check', { code: claim.code })
  if (r.found && typeof r.key === 'string') return { ...(await store(r.key)), newKey: r.key, message: r.message }
  return { hasKey: false, ok: false, claim, message: r.message, pages: r.pages as string[] | undefined }
}

export async function authorEdit(mod: string, ops: AuthorOp[], note?: string): Promise<{ ok: boolean; message: string; url?: string }> {
  const r = await withKey('edit', { mod, ops, ...(note?.trim() ? { note: note.trim() } : {}) })
  return { ok: !!r.ok, message: r.message ?? '', url: r.url as string | undefined }
}

export async function authorProfile(profile: AuthorProfileEdit): Promise<{ ok: boolean; message: string }> {
  const r = await withKey('profile', { profile })
  return { ok: !!r.ok, message: r.message ?? '' }
}

export async function authorPlayset(preset: string, ops: object[], note?: string): Promise<{ ok: boolean; message: string; url?: string }> {
  const r = await withKey('playset', { preset, ops, ...(note?.trim() ? { note: note.trim() } : {}) })
  return { ok: !!r.ok, message: r.message ?? '', url: r.url as string | undefined }
}

export async function authorWaiting(): Promise<{ ok: boolean; message?: string; items: AuthorWaiting[] }> {
  const r = await withKey('waiting', {})
  return { ok: !!r.ok, message: r.message, items: (r.items as AuthorWaiting[]) ?? [] }
}

export async function authorDecide(issue: number, action: string, answer?: string): Promise<{ ok: boolean; message: string }> {
  const r = await withKey('decide', { issue, action, ...(answer?.trim() ? { answer: answer.trim() } : {}) })
  return { ok: !!r.ok, message: r.message ?? '' }
}
