import { useEffect, useState } from 'react'
import type { ConflictReport } from '@shared/conflicts'
import { t, tn } from './i18n'

const kindLabel = (k: string): string => ({
  db: t('database'), text: t('texts'), script: t('scripts'), ui: t('UI images'), audio: t('audio'), texture: t('textures'), model: t('models'), other: t('other')
} as Record<string, string>)[k] ?? k

type Report = ConflictReport & { unreadable: string[] }

/** Reads the given packs (highest priority first) and lists which ones override files of others. */
export function ConflictList({ paths, orderNote }: { paths: string[]; orderNote: string }) {
  const [report, setReport] = useState<Report | null>(null)
  const key = paths.join('|')
  useEffect(() => {
    let alive = true
    setReport(null)
    if (paths.length > 1) window.api.packConflicts(paths).then((r) => alive && setReport(r))
    return () => {
      alive = false
    }
  }, [key])

  if (paths.length < 2) return <p className="small muted">{t('Fewer than two packs installed. Nothing to compare.')}</p>
  if (!report) return <p className="small muted">{t('Reading {n} packs…', { n: paths.length })}</p>

  return (
    <div className="conflicts">
      {orderNote && <p className="small muted">{orderNote}</p>}
      {report.overlaps.length === 0 ? (
        <p className="ok-text">{t('No two packs contain the same file.')}</p>
      ) : (
        <ul>
          {report.overlaps.map((o) => (
            <li key={o.winner + o.loser}>
              <details>
                <summary>
                  <strong>{o.winner}</strong> {t('overrides')} <strong>{o.loser}</strong> {tn(o.count, 'in {n} file', 'in {n} files')}{' '}
                  <span className="muted small">
                    ({Object.entries(o.byKind).map(([k, n]) => `${n} ${kindLabel(k)}`).join(', ')})
                  </span>
                </summary>
                <ul className="small muted">{o.samples.map((s) => <li key={s}><code>{s}</code></li>)}</ul>
                {o.count > o.samples.length && <p className="small muted">{t('…and {n} more', { n: o.count - o.samples.length })}</p>}
              </details>
            </li>
          ))}
        </ul>
      )}
      {report.sharedTables.length > 0 && (
        <details>
          <summary className="small">
            {tn(report.sharedTables.length, '{n} pair adds rows to the same database tables (possible conflict)', '{n} pairs add rows to the same database tables (possible conflicts)')}
          </summary>
          <ul className="small">
            {report.sharedTables.map((s) => (
              <li key={s.a + s.b}>{s.a} & {s.b}: <span className="muted">{s.tables.join(', ')}</span></li>
            ))}
          </ul>
        </details>
      )}
      {report.unreadable.length > 0 && <p className="small warn-text">{t('Could not read: {files}', { files: report.unreadable.join(', ') })}</p>}
    </div>
  )
}
