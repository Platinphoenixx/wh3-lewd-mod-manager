import { useEffect, useState } from 'react'
import { crashReport, ranMinutes, type CrashReportOptions, type Fresh, type LastRun } from '@shared/crash'
import { anonymize } from '@shared/report'
import { useData, type AppData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'

const WHERE = ['Battle', 'Campaign map', 'Between turns', 'Loading a campaign or a battle', 'Main menu / loading', 'Other']

export const ranText = (r: LastRun): string => (ranMinutes(r) < 1 ? t('less than a minute') : tn(ranMinutes(r), '{n} minute', '{n} minutes'))
export const shortDay = (ms: number): string => new Date(ms).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short' })
export const freshText = (f: Fresh): string => (f.what === 'added' ? t('added') : f.at ? t('updated {day}', { day: shortDay(f.at) }) : t('updated'))

/** The report without user names and folders (the names of own mods can hold a path). */
export async function crashText(data: Pick<AppData, 'catalog' | 'scan'>, run: LastRun, o: Omit<CrashReportOptions, 'app' | 'catalog'> = {}): Promise<string> {
  const [app, home] = await Promise.all([window.api.appVersion().catch(() => ''), window.api.homeDir().catch(() => '')])
  return anonymize(crashReport(run, { ...o, app, catalog: data.catalog.generatedAt.slice(0, 10) }), { home, gamePath: data.scan?.gamePath, workshopPaths: data.scan?.workshopPaths })
}

/** What to hand on after a crash (mocks/cr2_report.png): the player says where, the app adds the rest and shows it in full. */
export function CrashReportDialog({ run, onClose }: { run: LastRun; onClose(): void }) {
  useEscape(onClose)
  const data = useData()
  const [where, setWhere] = useState('')
  const [detail, setDetail] = useState('')
  const [on, setOn] = useState({ versions: true, fresh: true, order: true })
  const [text, setText] = useState('')
  const [done, setDone] = useState('')
  useEffect(() => {
    let live = true
    void crashText(data, run, { ...on, where, detail }).then((x) => { if (live) { setText(x); setDone('') } })
    return () => { live = false }
  }, [data.catalog, data.scan, run, on, where, detail])
  const known = !!run.since && !!run.fresh
  const check = (k: keyof typeof on, label: string, hint?: string, disabled = false) => (
    <label className="check">
      <input type="checkbox" checked={on[k] && !disabled} disabled={disabled} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />
      <span>{label}{hint && <span className="muted small"> ({hint})</span>}</span>
    </label>
  )
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal crash-report" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>✕</button>
        <h2 style={{ margin: 0 }}>{t('Crash report')}</h2>
        <div className="small muted">{t('To ask for help on Discord. User names and folders are removed. Nothing is sent by the app.')}</div>
        <div className="report-grid">
          <div>
            <h3 style={{ marginTop: 0 }}>{t('Where did it happen?')}</h3>
            <select style={{ width: '100%' }} value={where} onChange={(e) => setWhere(e.target.value)}>
              <option value="">{t('Choose…')}</option>
              {WHERE.map((w) => <option key={w} value={w}>{t(w)}</option>)}
            </select>
            <textarea rows={2} maxLength={400} placeholder={t('What did you do last? e.g. selected a lord')} value={detail} onChange={(e) => setDetail(e.target.value)} />
            <h3>{t('Include')}</h3>
            {check('versions', t('Game, app and catalog version'))}
            {check('fresh', t('What is new since it last ran'), known ? `${run.fresh!.length}` : t('not known yet'), !known)}
            {check('order', t('Full load order'), tn(run.mods.length, '{n} mod', '{n} mods'))}
            <div className="report-actions">
              <button className="primary" style={{ margin: 0 }} onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(t('Copied')), () => setDone(''))}>{t('Copy for Discord')}</button>
              <button onClick={async () => { if (await window.api.saveTextFile('crash report.md', text)) setDone(t('Saved')) }}>{t('Save as file…')}</button>
            </div>
            {done && <p className="small" style={{ color: 'var(--ok)' }}>✓ {done}</p>}
            {text.length > 2000 && <p className="hint">{t('Too long for one Discord message: if Discord does not make a file of it by itself, save it as a file and attach that.')}</p>}
          </div>
          <pre className="report-text">{text}</pre>
        </div>
      </div>
    </div>
  )
}
