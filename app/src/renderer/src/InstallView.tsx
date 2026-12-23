import { useEffect, useMemo, useState } from 'react'
import { t, tn } from './i18n'
import { harmlessNote, lastMajorUpdate } from '@shared/health'
import { matchInstalled, parseTargetKey, staleDataPacks } from '@shared/match'
import { resolveTarget, useData } from './data'
import { askAgain, copyDates, keepCopies, useLocalCopies } from './LocalCopies'
import type { LocalCopy } from '@shared/localcopies'
import { packOwner } from './ReportDialog'
import { freshText, ranText, shortDay } from './CrashReport'
import { useLastRun } from './dbstopStore'
import { offAndPlayNow } from './playnow'
import { groupFailures } from '@shared/report'
import { ConflictList } from './ConflictList'

export function InstallView() {
  const data = useData()
  const scan = data.scan
  const result = useMemo(() => (scan ? matchInstalled(data.index, scan.packs) : null), [scan, data.index])
  const copies = useMemo(() => (scan ? staleDataPacks(data.index, scan.packs) : []), [scan, data.index])
  const { all: allCopies, open: stale, comparing } = useLocalCopies(copies)
  const kept = allCopies.filter((c) => c.state === 'kept')
  const same = allCopies.filter((c) => c.state === 'same').length
  const moveAway = async (list: LocalCopy[]) => {
    const r = await window.api.backupPacks(list.map((c) => c.pack.path))
    data.notify({ kind: r.moved.length ? 'done' : 'error', text: r.moved.length ? `${tn(r.moved.length, 'Moved {n} pack to:', 'Moved {n} packs to:')} ${r.folder}` : t('Nothing was moved.') })
    data.rescan()
  }
  const scripts = data.scripts
  const run = useLastRun()
  // A friend's playset keeps its host's list; a playset that is gone has nothing to switch.
  const [canSwitch, setCanSwitch] = useState(false)
  useEffect(() => {
    if (run) void window.api.listProfiles().then((l) => setCanSwitch(l.some((p) => p.id === run.profile.id && !p.friend)), () => setCanSwitch(false))
  }, [run])
  // Messages the catalog knows as harmless are listed apart and not counted as errors, also where a mod has both
  // (DCH's own loader writes dozens of them): first told apart, then one entry per mod, its lines counted.
  const [failures, quiet] = useMemo(() => {
    const all = scripts?.failed ?? []
    return [all.filter((f) => !harmlessNote(data.catalog, f)), all.filter((f) => harmlessNote(data.catalog, f))]
  }, [scripts, data.catalog])
  const errors = useMemo(() => groupFailures(failures), [failures])
  const harmless = useMemo(() => groupFailures(quiet), [quiet])
  const real = failures.length
  const major = lastMajorUpdate(data.catalog.gameUpdates, scan?.gameUpdated)
  const [at, setAt] = useState<'run' | 'stale' | 'scripts' | 'overlaps' | 'known' | 'unknown' | null>(null)
  if (!scan || !result) return <p className="content">{t('Scanning…')}</p>
  const points = [
    ...(run ? [{ id: 'run' as const, title: t('Last start'), sub: run.end ? t('Crashed after {time}', { time: ranText(run) }) : run.stop ? t('Stopped while loading') : t('Closed normally after {time}', { time: ranText(run) }), state: run.end || run.stop ? 'w' : 'ok' }] : []),
    { id: 'stale' as const, title: t('Copies in the data folder'), sub: comparing ? t('Comparing…') : stale.length ? tn(stale.length, '{n} pack in the data folder', '{n} packs in the data folder') : t('None'), state: stale.length ? 'w' : 'ok' },
    { id: 'scripts' as const, title: t('Script errors'), sub: !scripts?.written ? t('No game start yet') : real ? tn(real, '{n} in the last start', '{n} in the last start') : t('None in the last start'), state: real ? 'w' : 'ok' },
    { id: 'overlaps' as const, title: t('Overlaps'), sub: t('Between installed mods'), state: 'i' },
    { id: 'known' as const, title: t('Recognised mods'), sub: tn(result.known.size, '{n} mod', '{n} mods'), state: 'i' },
    { id: 'unknown' as const, title: t('Not in the catalog'), sub: tn(result.unknown.length, '{n} pack', '{n} packs'), state: 'i' }
  ]
  const added = (run?.fresh ?? []).filter((f) => f.what === 'added').map((f) => f.key)
  const open = at ?? points.find((x) => x.state === 'w')?.id ?? 'stale'
  const icon = { ok: '✓', w: '!', i: '≡' } as Record<string, string>
  return (
    <div className="camp check">
      <aside className="roster">
        <div className="roster-head"><h2>{t('Game check')}</h2></div>
        <div className="roster-list">
          {points.map((x) => (
            <div key={x.id} className={`check-item${open === x.id ? ' on' : ''}`} onClick={() => setAt(x.id)}>
              <span className={`ic ${x.state}`}>{icon[x.state]}</span>
              <span className="tx"><b>{x.title}</b><small>{x.sub}</small></span>
            </div>
          ))}
        </div>
      </aside>
      <div className="content check-main">
        {open === 'run' && run && (
          <section>
            <h1 className="question">{t('Last start')}</h1>
            <p className="lead">{run.profile.name} · {new Date(run.at).toLocaleString()}</p>
            {run.end || run.stop ? (
              <div className="issue">
                <div className="h">
                  <b>{run.end === 'ended' ? t('The game did not close normally after {time}', { time: ranText(run) }) : run.stop ? t('The game stopped while loading') : t('The game crashed after {time}', { time: ranText(run) })}</b>
                  <button className="btn primary" onClick={() => data.openCrash(run)}>{t('Crash report…')}</button>
                </div>
                {run.stop ? <div className="why mono">{run.stop}</div>
                  : <p>{run.scriptErrors ? tn(run.scriptErrors, 'The script log shows errors in {n} mod.', 'The script log shows errors in {n} mods.') : t('It left no hint which mod it was. The script log shows no error.')}</p>}
              </div>
            ) : <p className="ok-text">✓ {t('The game closed normally after {time}.', { time: ranText(run) })}</p>}
            {(run.end || run.stop) && run.since && run.fresh && (
              <>
                <h3>{t('New since it last ran without a crash ({day})', { day: shortDay(run.since) })}</h3>
                {!run.fresh.length && <p className="muted">{t('Nothing.')}</p>}
                {run.fresh.map((f) => <div key={f.key} className="issue quiet"><div className="h"><b>{f.name}</b><span className="why">{[f.source, freshText(f)].filter(Boolean).join(' · ')}</span></div></div>)}
                {added.length > 0 && canSwitch && (
                  <div className="row" style={{ marginTop: 14 }}>
                    <button className="btn" onClick={() => { data.openProfile({ profile: run.profile.id }, 'order'); offAndPlayNow(run.profile.id, added) }}>{tn(added.length, 'Switch the added one off and play', 'Switch the {n} added ones off and play')}</button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
        {open === 'stale' && (
          <section>
            <h1 className="question">{t('Copies in the data folder')}</h1>
            <p className="lead">{t('These files load instead of the Workshop version. Old ones can stop the game; your own changed ones you can keep.')}</p>
            {stale.length ? (
              <>
                {stale.map((c) => (
                  <div key={c.pack.path} className="issue">
                    <div className="h"><b className="mono">{c.pack.file}</b><span className="muted small">{copyDates(c)}</span></div>
                    <p>{c.stops ? t('The game stops on it since 9.0. The Workshop has a current version.') : c.newer ? t('Younger than the Workshop version: probably a changed file rather than a forgotten one.') : c.reason}</p>
                    <div className="row small"><a onClick={() => void moveAway([c])}>{t('Move to a backup folder')}</a>{!c.stops && <> · <a onClick={() => keepCopies([c])}>{t('Keep mine')}</a></>}</div>
                  </div>
                ))}
                <div className="row">
                  <button className="btn primary" onClick={() => void moveAway(stale)}>{t('Move all to a backup folder')}</button>
                  {stale.some((c) => !c.stops) && <button className="btn" onClick={() => keepCopies(stale.filter((c) => !c.stops))}>{t('Keep all mine')}</button>}
                </div>
                <p className="hint">{t('Nothing is deleted.')} {t('What you keep is asked about again only when the Workshop version is updated.')}</p>
              </>
            ) : <p className="ok-text">✓ {t('None.')}</p>}
            {same > 0 && <p className="muted small">{tn(same, '{n} more is the very same file as on the Workshop: nothing to do.', '{n} more are the very same files as on the Workshop: nothing to do.')}</p>}
            {kept.length > 0 && (
              <>
                <h3>{tn(kept.length, 'Kept by you: {n}', 'Kept by you: {n}')} <a className="small" onClick={() => askAgain(kept)}>{t('Ask again')}</a></h3>
                {kept.map((c) => <div key={c.pack.path} className="small"><b className="mono">{c.pack.file}</b> <span className="muted">{copyDates(c)}</span></div>)}
              </>
            )}
          </section>
        )}
        {open === 'scripts' && (
          <section>
            <h1 className="question">{t('Script errors')}</h1>
            {!scripts?.written ? <p className="lead">{t('No script log yet: the game writes one when it starts.')}</p> : (
              <>
                <p className="lead">{t('Last start {when}: {n} mod scripts loaded.', { when: new Date(scripts.written).toLocaleString(), n: scripts.loaded })}</p>
                {!errors.length && <p className="ok-text">✓ {t('No problems.')}</p>}
                {errors.map(({ index, lines }) => {
                  const f = failures[index]
                  return (
                    <div key={index} className="issue">
                      <div className="h">
                        <b>{f.packs.length ? f.packs.map((pk) => packOwner(data, pk).name).join(', ') : f.script ? t('Base game script') : t('Unknown source')}</b>
                        <button className="btn primary" onClick={() => data.openReport(scripts.failed.indexOf(f))}>{t('Report to the modder…')}</button>
                      </div>
                      {f.packs.length > 0 && <div className="why">{f.packs.map((pk) => pk.replace(/^.*[\\/]/, '')).join(', ')}</div>}
                      {lines.slice(0, 3).map((l) => <div key={l.line} className="why mono">{l.line}{l.count > 1 && ` · ${l.count}×`}</div>)}
                      {lines.length > 3 && <div className="why">{t('… and {n} more lines (all in the report)', { n: lines.length - 3 })}</div>}
                    </div>
                  )
                })}
                {harmless.map(({ index, lines }) => {
                  const k = harmlessNote(data.catalog, quiet[index])!
                  return (
                    <div key={index} className="issue quiet">
                      <div className="h"><b>{k.mod.name}</b><span className="why">{t('known and harmless')}</span></div>
                      <div className="why mono">{lines[0].line}</div>
                      <p>{k.note}</p>
                    </div>
                  )
                })}
              </>
            )}
          </section>
        )}
        {open === 'overlaps' && (
          <section>
            <h1 className="question">{t('Overlaps')}</h1>
            <p className="lead">{t('Compared in alphabetical order. In a playset, its load order decides.')}</p>
            <ConflictList paths={[...scan.packs].sort((a, b) => a.file.localeCompare(b.file)).map((pk) => pk.path)} orderNote="" />
          </section>
        )}
        {open === 'known' && (
          <section>
            <h1 className="question">{t('Recognised mods')}</h1>
            <table className="entries plain">
              <tbody>
                {[...result.known.entries()].map(([key, packs]) => {
                  const tg = resolveTarget(data, parseTargetKey(key))
                  return (
                    <tr key={key}>
                      <td>{tg.kind === 'mod' ? <a onClick={() => data.openMod(tg.mod.id)}>{tg.mod.name}</a> : tg.kind === 'external' ? tg.ext.name : tg.label}</td>
                      <td className="small muted">{packs.map((pk) => `${pk.file} (${pk.steamId ?? t('data')})`).join(', ')}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        )}
        {open === 'unknown' && (
          <section>
            <h1 className="question">{t('Not in the catalog')}</h1>
            <p className="lead">{t('Regular mods unrelated to the lewd scene show up here too.')}</p>
            <ul className="small plain-list">
              {result.unknown.map((pk) => <li key={pk.path}>{pk.file} <span className="muted">{pk.steamId ? t('Workshop {id}', { id: pk.steamId }) : t('data')}</span></li>)}
            </ul>
          </section>
        )}
      </div>
      <aside className="side">
        <div className="pad">
          <h3 className="fd side-title">{t('Your game')}</h3>
          <div className="kv">
            <span>{t('Folder')}</span><span>{scan.gamePath ?? t('Not found')}</span>
            {scan.gameVersion && <><span>{t('Version')}</span><span>{scan.gameVersion}{scan.gameBuild ? ` · Steam ${scan.gameBuild}` : ''}</span></>}
            {major && <><span>{t('Last big update')}</span><span>{major.title}, {new Date(major.date).toISOString().slice(0, 10)}</span></>}
            <span>{t('Packs')}</span><span>{t('{a} game · {b} in data · {c} Workshop', { a: scan.vanillaPackCount, b: scan.packs.filter((pk) => pk.source === 'data').length, c: scan.packs.filter((pk) => pk.source === 'workshop').length })}</span>
          </div>
          {scan.errors.map((e) => <p key={e} className="warn-text small">{e}</p>)}
          <button className="btn" onClick={data.rescan}>{t('Rescan')}</button>
          <p className="hint" style={{ marginTop: 'auto' }}>{t('The check runs again after every game start.')}</p>
        </div>
      </aside>
    </div>
  )
}
