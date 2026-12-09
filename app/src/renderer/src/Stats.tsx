import { useEffect, useMemo, useState } from 'react'
import type { Settings, StatsLogEntry } from '@shared/api'
import { brokenDownloads, modPlayers, statsOn } from '@shared/stats'
import { subjectsOf } from '@shared/setups'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'

/**
 * Anonymous statistics in the app (mocks/stats1–7): Settings → Statistics, what they show and – fair share – a lock in
 * their place for a player who turned them off.
 */

/** Settings → Statistics: the switch, what is counted and what never, what was sent, deleting it. */
export function StatsSetting({ settings, save }: { settings: Settings; save(s: Settings): Promise<void> }) {
  const on = statsOn(settings)
  const [asking, setAsking] = useState(false)
  const [log, setLog] = useState<StatsLogEntry[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => { void window.api.statsLog().then(setLog) }, [])
  const turnOff = async () => {
    setAsking(false)
    await window.api.statsDrop()
    await save({ ...settings, stats: false })
  }
  return (
    <section className="stats-set">
      <h2>{t('Anonymous statistics')}</h2>
      <p className="small muted">{t('Helps every player: how many played a list for an hour without a crash, downloads that broke, Workshop mods the catalog is missing. Counted once a day, without anything that tells who you are.')}</p>
      <div className="ms-row">
        <button className={`switch${on ? ' on' : ''}`} role="switch" aria-checked={on} onClick={() => (on ? setAsking(true) : void save({ ...settings, stats: true }))} />
        <b>{t('Share anonymous statistics')}</b>
      </div>
      <p className="small fair"><b>{t('Fair share:')}</b> {t('what the statistics show – players without a crash, how many use a setup, the app in numbers, broken downloads – is for the players who share them.')}</p>
      <div className="ms-cols">
        <div>
          <h3>{t('What is counted')}</h3>
          <ul>
            <li>{t('That this app was used today: its version, Windows or Linux, language, game version')}</li>
            <li>{t('Lists you played for an hour or more without a crash: the catalog mods in them and the game version')}</li>
            <li>{t('Downloads that failed: which mod, where from, what went wrong')}</li>
            <li>{t('Workshop mods you have installed that the catalog does not know: their Workshop numbers')}</li>
          </ul>
        </div>
        <div>
          <h3>{t('Never sent')}</h3>
          <ul>
            <li>{t('Your name, Steam account or any login')}</li>
            <li>{t('Folders and the names of your own mod files')}</li>
            <li>{t('Your IP address (not stored)')}</li>
            <li>{t('What you click or look at in the app')}</li>
          </ul>
        </div>
      </div>
      <p className="small muted">{t('Numbers are only shown from 5 players on. A random install number stands for this PC; the server keeps only a scrambled form of it and throws away what is older than 90 days.')}</p>
      <div className="ms-btns">
        <button className="btn" onClick={() => void window.api.statsForget().then((r) => { setMsg(r.message); if (r.ok) setLog([]) })}>{t('Delete my data')}</button>
        {msg && <span className="small muted">{msg}</span>}
      </div>
      <div className="ms-log">
        <h3>{t('Sent from this PC')}</h3>
        {log?.length ? (
          <table>
            <tbody>
              {log.map((e) => (
                <tr key={e.day}>
                  <td>{e.day}</td>
                  <td>
                    <code>active</code> {t('app {v}', { v: e.ping.app })} · {e.ping.os === 'win' ? 'Windows' : e.ping.os === 'linux' ? 'Linux' : e.ping.os} · {e.ping.lang}{e.ping.game ? ' · ' + t('game {v}', { v: e.ping.game }) : ''}
                    {(e.ping.played ?? []).map((p) => (
                      <div key={p.game}><code>played 1 h+</code> {tn(p.mods.length, '{n} catalog mod', '{n} catalog mods')}{p.tiers?.length ? ' · ' + p.tiers.join(', ') : ''}{p.game ? ' · ' + t('game {v}', { v: p.game }) : ''}</div>
                    ))}
                    {(e.ping.downloads ?? []).map((d) => <div key={d.mod + d.kind}><code>download failed</code> {d.mod} · {d.source} · {d.kind}</div>)}
                    {e.ping.gaps?.length ? <div><code>not in the catalog</code> {t('Workshop {ids}', { ids: e.ping.gaps.map((g) => g.steamId).join(', ') })}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="small muted">{on ? t('Nothing sent yet – the first send comes with the next start of the app.') : t('Nothing is sent while statistics are off.')}</p>}
      </div>
      {asking && <TurnOffDialog onKeep={() => setAsking(false)} onOff={() => void turnOff()} />}
    </section>
  )
}

function TurnOffDialog({ onKeep, onOff }: { onKeep(): void; onOff(): void }) {
  useEscape(onKeep)
  return (
    <div className="modal-backdrop" onClick={onKeep}>
      <div className="modal stats-off" onClick={(e) => e.stopPropagation()}>
        <h2>{t('Turn statistics off?')}</h2>
        <p>{t('Then this PC sends nothing more – and you also no longer see what the statistics of the others show:')}</p>
        <ul>
          <li>{t('how many players had a list or mod running 1 h+ without a crash')}</li>
          <li>{t('how many players use a shared setup')}</li>
          <li>{t('warnings when a download is broken for other players')}</li>
          <li>{t('the app in numbers (Community)')}</li>
        </ul>
        <p className="small muted">{t('Your votes, shared setups and hints work as before. You can turn it on again any time; the numbers show again right away.')}</p>
        <div className="form-actions">
          <button className="primary" onClick={onKeep}>{t('Keep sharing')}</button>
          <button onClick={onOff}>{t('Turn off')}</button>
        </div>
      </div>
    </div>
  )
}

/** Where a number from the statistics would stand while they are off. */
export function Locked({ children }: { children?: React.ReactNode }) {
  const data = useData()
  return <span className="locked">🔒 {children ?? t('Player numbers hidden – you don’t share statistics')} · <a onClick={(e) => { e.stopPropagation(); sessionStorage.setItem('settingsAt', 'stats'); data.goTab('settings') }}>{t('Turn on')}</a></span>
}

/** A mod's page: players who had it running an hour or more without a crash, and downloads that broke for others. */
export function ModStats({ mod }: { mod: string }) {
  const data = useData()
  const stats = data.catalog.stats
  if (!stats) return null
  const played = modPlayers(stats, mod)
  const broken = brokenDownloads(stats, mod)
  if (!played && !broken.length) return null
  if (!statsOn(data.settings)) return <div className="played-off"><Locked /></div>
  const more = played && Object.entries(stats.played.mods[mod] ?? {}).filter(([g]) => g !== played.game && g !== '?')
    .sort((a, b) => b[0].localeCompare(a[0], undefined, { numeric: true }))[0]
  return (
    <>
      {played && (
        <div className="played">
          <b>✓ {tn(played.players, '{n} player had it running 1 h+ without a crash', '{n} players had it running 1 h+ without a crash')}</b>
          <small>{t('with game {v}', { v: played.game })}{more ? ' · ' + t('{n} more with {v}', { n: more[1], v: more[0] }) : ''} · {t('counted anonymously')}</small>
        </div>
      )}
      {broken.map((b) => (
        <div key={b.source + b.kind} className="dlbroken">
          <b>⚠ {t('Download from {source} failed for {n} players lately', { source: SOURCE_NAME[b.source] ?? b.source, n: b.players })}</b><br />
          <span className="muted">{t(KIND_TEXT[b.kind in KIND_TEXT ? b.kind : 'failed'])}</span>
        </div>
      ))}
    </>
  )
}

const SOURCE_NAME: Record<string, string> = { steam: 'the Workshop', loverslab: 'LoversLab', nexus: 'Nexus Mods', discord: 'Discord', other: 'its page' }
const KIND_TEXT: Record<string, string> = {
  'not-on-page': 'The file the catalog names was not on the page – it may have been renamed. The maintainers have been told.',
  'page-gone': 'The page is gone. The maintainers have been told.',
  'item-gone': 'The Workshop no longer has the item. The maintainers have been told.',
  'pack-missing': 'The download no longer holds the pack the catalog names. The maintainers have been told.',
  failed: 'The maintainers have been told.'
}

/** Community → The app in numbers (mocks/stats5); downloads and missing Workshop mods only for maintainers. */
export function StatsNumbers() {
  const data = useData()
  const s = data.catalog.stats
  const subjects = useMemo(() => subjectsOf(data.catalog, data.index), [data.catalog, data.index])
  if (!statsOn(data.settings)) {
    return (
      <div className="stats-numbers">
        <h2>{t('The app in numbers')}</h2>
        <p><Locked>{t('The app in numbers is for the players who share statistics')}</Locked></p>
      </div>
    )
  }
  if (!s) return <div className="stats-numbers"><h2>{t('The app in numbers')}</h2><p className="muted">{t('No numbers yet – they come with the daily catalog update.')}</p></div>
  const bars = (title: string, rec: Record<string, number>, label: (k: string) => string = (k) => k) => {
    const total = Object.values(rec).reduce((a, b) => a + b, 0) || 1
    return (
      <div>
        <h3>{title}</h3>
        {Object.entries(rec).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => (
          <div key={k} className="bar"><span>{label(k)}</span><span><i style={{ width: `${Math.round((100 * n) / total)}%` }} /></span><span>{Math.round((100 * n) / total)} %</span></div>
        ))}
      </div>
    )
  }
  const OS: Record<string, string> = { win: 'Windows', linux: 'Linux', mac: 'macOS' }
  // A Play size by its key ("character:alarielle:full"): the subject's name and the size's.
  const tierName = (key: string) => {
    const at = key.lastIndexOf(':')
    const sub = subjects.find((x) => x.key === key.slice(0, at))
    const size = key.slice(at + 1)
    return `${sub?.name ?? key.slice(0, at)} – ${SIZE_NAME[size] ? t(SIZE_NAME[size]) : size}`
  }
  const most = Object.entries(s.played.tiers).map(([k, g]) => [k, Math.max(...Object.values(g))] as const).sort((a, b) => b[1] - a[1]).slice(0, 6)
  return (
    <div className="stats-numbers">
      <h2>{t('The app in numbers')}</h2>
      <p className="small muted">{t('Counted anonymously by the apps that share statistics, from app 0.5.0 on; updated every few hours. Numbers under 5 players are not shown.')}</p>
      <div className="kpis">
        {s.active.today !== undefined
          ? <div className="kpi"><b>{s.active.today.toLocaleString()}</b><small>{t('players today')}</small></div>
          : <div className="kpi"><b>{s.active.yesterday.toLocaleString()}</b><small>{t('players on {day}', { day: s.day })}</small></div>}
        <div className="kpi"><b>{s.active.week.toLocaleString()}</b><small>{t('in the last 7 days')}</small></div>
        <div className="kpi"><b>{s.active.month.toLocaleString()}</b><small>{t('in the last 30 days')}</small></div>
      </div>
      <div className="bars">
        {bars(t('App version'), s.app, (k) => (k === 'other' ? t('other') : k))}
        {bars(t('System'), s.os, (k) => OS[k] ?? (k === 'other' ? t('other') : k))}
        {bars(t('Game version'), s.game, (k) => (k === 'other' ? t('other') : k))}
        {bars(t('Language'), s.lang, (k) => { try { return k === 'other' ? t('other') : new Intl.DisplayNames(['en'], { type: 'language' }).of(k) ?? k } catch { return k } })}
      </div>
      {most.length > 0 && <>
        <h3>{t('Played most – 1 h+ without a crash')}</h3>
        <table className="tbl"><tbody>{most.map(([k, n]) => <tr key={k}><td>{tierName(k)}</td><td className="n">{n}</td></tr>)}</tbody></table>
      </>}
      {data.maintainer && <>
        <div className="forme">{t('Only for maintainers')}</div>
        <h3>{t('Broken downloads')}</h3>
        {s.broken.length ? (
          <table className="tbl"><tbody>{s.broken.map((b) => (
            <tr key={b.mod + b.source + b.kind}><td><a onClick={() => data.openMod(b.mod)}>{data.index.mods.get(b.mod)?.name ?? b.mod}</a> · {SOURCE_NAME[b.source] ?? b.source} · {b.kind}</td><td className="n">{b.players}</td></tr>
          ))}</tbody></table>
        ) : <p className="small muted">{t('None.')}</p>}
        <h3>{t('Workshop mods the catalog does not know')}</h3>
        {s.gaps.length ? (
          <table className="tbl"><tbody>{s.gaps.map((g) => {
            const top = Object.entries(g.presets).sort((a, b) => b[1] - a[1])[0]?.[0]
            const name = top ? data.catalog.presets.find((p) => p.id === top)?.name : undefined
            return (
              <tr key={g.steamId}><td><a onClick={() => void window.api.openExternal(`https://steamcommunity.com/sharedfiles/filedetails/?id=${g.steamId}`)}>{t('Workshop {id}', { id: g.steamId })}</a>{name ? ' · ' + t('mostly with {list}', { list: name }) : ''}</td><td className="n">{g.players}</td></tr>
            )
          })}</tbody></table>
        ) : <p className="small muted">{t('None.')}</p>}
      </>}
    </div>
  )
}

const SIZE_NAME: Record<string, string> = { essentials: 'Essentials', full: 'Full campaign', extended: 'Extended', everything: 'Everything', community: 'Community favourite' }
