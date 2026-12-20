import { useMemo, useSyncExternalStore } from 'react'
import { localCopies, stampOf, toCompare, type KeptCopies, type LocalCopy } from '@shared/localcopies'
import type { StaleWarning } from '@shared/match'
import { useData } from './data'
import { usePackHashes } from './Friends'
import { t } from './i18n'

/** What the player keeps ("Keep mine"), on this PC only: their file → the Workshop files it was kept against. */
const KEY = 'keptCopies'
const listeners = new Set<() => void>()
const raw = () => localStorage.getItem(KEY) ?? '{}'
const read = (s: string): KeptCopies => { try { return JSON.parse(s) as KeptCopies } catch { return {} } }
function change(copies: LocalCopy[], keep: boolean): void {
  const all = read(raw())
  for (const c of copies) { if (keep) all[c.pack.path.toLowerCase()] = stampOf(c.twins); else delete all[c.pack.path.toLowerCase()] }
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* full: asked again next time */ }
  listeners.forEach((f) => f())
}
export const keepCopies = (copies: LocalCopy[]) => change(copies, true)
export const askAgain = (copies: LocalCopy[]) => change(copies, false)

/** Packs in the data folder that load instead of a Workshop file, told apart: the same file, kept by the player, or open. */
export function useLocalCopies(warnings: StaleWarning[]): { all: LocalCopy[]; open: LocalCopy[]; comparing: boolean } {
  const data = useData()
  const packs = data.scan?.packs
  const stored = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, raw)
  const compare = useMemo(() => (packs ? toCompare(data.index, warnings, packs) : []), [data.index, warnings, packs])
  const { hashes, pending } = usePackHashes(compare)
  return useMemo(() => {
    const all = packs ? localCopies(data.index, warnings, packs, hashes, pending, read(stored)) : []
    return { all, open: all.filter((c) => c.state === 'open'), comparing: all.some((c) => c.state === 'comparing') }
  }, [data.index, warnings, packs, hashes, pending, stored])
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** "x.pack · yours from 2026-12-01, the Workshop's from 2026-11-17" */
export function copyDates(c: LocalCopy): string {
  const theirs = Math.max(0, ...c.twins.map((x) => x.mtime))
  return theirs ? t("yours from {a}, the Workshop's from {b}", { a: day(c.pack.mtime), b: day(theirs) }) : t('from {a}', { a: day(c.pack.mtime) })
}

/** The files one by one, folded away: a modder can have dozens of them. */
export function CopyList({ copies }: { copies: LocalCopy[] }) {
  return (
    <details className="copy-list">
      <summary>{t('Show them')}</summary>
      <ul>{copies.map((c) => <li key={c.pack.path}><b className="mono">{c.pack.file}</b> <span className="muted">{copyDates(c)}</span></li>)}</ul>
    </details>
  )
}
