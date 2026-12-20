import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, net } from 'electron'
import { DEFAULTS, type TranslationFile, type TranslationInfo } from '@shared/api'

/**
 * The app's words in other languages live next to the catalog (translations/index.json, translations/<lang>.json in the
 * catalog repository; players send them in, a maintainer accepts them). The picked language is kept in
 * userData/translations/ so the app starts in it without the network; it is fetched again in the background.
 */
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/

function base(catalogUrl?: string): string {
  return (catalogUrl || DEFAULTS.catalogUrl).replace(/catalog\/catalog\.json(\?.*)?$/, 'translations/')
}
const dir = () => join(app.getPath('userData'), 'translations')

async function cached<T>(name: string): Promise<T | null> {
  try { return JSON.parse(await readFile(join(dir(), name), 'utf8')) as T } catch { return null }
}
async function keep(name: string, data: unknown): Promise<void> {
  await mkdir(dir(), { recursive: true })
  await writeFile(join(dir(), name), JSON.stringify(data), 'utf8')
}
async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await net.fetch(url, { cache: 'no-cache' })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

/** The languages players have translated the app into (fetched; the last list seen when offline). */
export async function translationList(catalogUrl?: string): Promise<TranslationInfo[]> {
  const fresh = await fetchJson<{ languages?: TranslationInfo[] }>(base(catalogUrl) + 'index.json')
  if (fresh?.languages) {
    await keep('index.json', fresh)
    return fresh.languages
  }
  return (await cached<{ languages?: TranslationInfo[] }>('index.json'))?.languages ?? []
}

/** One language's file: the kept copy, or (fresh, or nothing kept yet) the one in the catalog repository. */
export async function translationFile(language: string, catalogUrl?: string, fresh = false): Promise<TranslationFile | null> {
  if (!LANG.test(language)) return null
  const name = `${language}.json`
  const kept = await cached<TranslationFile>(name)
  if (kept && !fresh) return kept
  const got = await fetchJson<TranslationFile>(base(catalogUrl) + name)
  if (got?.strings) {
    await keep(name, got)
    return got
  }
  return kept && { ...kept, offline: true }
}

/** What a player translated but has not sent yet (or sent and keeps working on). */
export async function translationDraft(language: string): Promise<Record<string, string>> {
  if (!LANG.test(language)) return {}
  return (await cached<Record<string, string>>(`draft-${language}.json`)) ?? {}
}
export async function saveTranslationDraft(language: string, strings: Record<string, string>): Promise<void> {
  if (LANG.test(language)) await keep(`draft-${language}.json`, strings)
}
