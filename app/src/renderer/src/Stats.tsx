import { useEffect, useMemo, useState } from 'react'
import type { Settings, StatsLogEntry } from '@shared/api'
import { brokenDownloads, modPlayers, statsOn } from '@shared/stats'
import { isResource } from '@shared/install'
import { isShared, subjectsOf, voteScore } from '@shared/setups'
import { templateOf } from '@shared/profile'
import { catalogNames } from '@shared/authors'
import { showable } from '@shared/feed'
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
  const broken = isResource(data.index.mods.get(mod)) ? [] : brokenDownloads(stats, mod)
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
  const broken = s.broken.filter((b) => !isResource(data.index.mods.get(b.mod)))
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
  // Players who had it running an hour or more without a crash (the highest count of any game version), best first.
  const top = (rec: Record<string, Record<string, number>>) => Object.entries(rec).map(([k, g]) => [k, Math.max(...Object.values(g))] as const).sort((a, b) => b[1] - a[1]).slice(0, 10)
  const setupName = (id: string) => templateOf(data.catalog, id)?.name ?? id
  const columns: { title: string; rows: (readonly [string, number])[]; name(k: string): React.ReactNode }[] = [
    { title: t('Mods'), rows: top(s.played.mods), name: (k) => <a onClick={() => data.openMod(k)}>{data.index.mods.get(k)?.name ?? k}</a> },
    { title: t('Playset sizes'), rows: top(s.played.tiers), name: tierName },
    { title: t('Shared setups'), rows: top(s.played.setups), name: setupName }
  ]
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
      <h3 className="stats-sec">{t('Played most')}</h3>
      <p className="small muted">{t('Players who had it running for an hour or more without a crash.')}</p>
      <div className="stats-cols">
        {columns.map((c) => (
          <div key={c.title}>
            <h4>{c.title}</h4>
            {c.rows.length
              ? <table className="tbl"><tbody>{c.rows.map(([k, n], i) => <tr key={k}><td><span className="rank">{i + 1}</span>{c.name(k)}</td><td className="n">{n}</td></tr>)}</tbody></table>
              : <p className="small muted">{t('Shown once 5 players had one running for an hour.')}</p>}
          </div>
        ))}
      </div>
      {/* For maintainers only, folded: the lists can be long. */}
      {data.maintainer && <details className="maint-fold">
        <summary>
          <span className="forme">{t('Only for maintainers')}</span>
          <span className="small muted">{tn(broken.length, '{n} broken download', '{n} broken downloads')} · {tn(s.gaps.length, '{n} Workshop mod the catalog does not know', '{n} Workshop mods the catalog does not know')}</span>
        </summary>
        <h3>{t('Broken downloads')}</h3>
        {broken.length ? (
          <table className="tbl"><tbody>{broken.map((b) => (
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
      </details>}
    </div>
  )
}

const SIZE_NAME: Record<string, string> = { essentials: 'Essentials', full: 'Full campaign', extended: 'Extended', everything: 'Everything', community: 'Community favourite' }

const SOURCE_LABEL: Record<string, string> = { steam: 'Steam Workshop', loverslab: 'LoversLab', nexus: 'Nexus Mods', discord: 'Discord', downloads: 'Other downloads' }
const KIND_LABEL: Record<string, string> = { reskin: 'Reskins', units: 'Units, lords and heroes', utility: 'Tools and UI', submod: 'Submods', translation: 'Translations', campaign: 'Campaigns', progression: 'Progressions', patch: 'Patches', assets: 'Asset packs', framework: 'Frameworks' }

/** The catalog itself in numbers: what it holds, where from, by whom, and how many playsets. Not statistics of the
 * players, so it shows with statistics off too. */
export function CatalogNumbers() {
  const data = useData()
  const n = useMemo(() => {
    const mods = data.catalog.mods.filter(showable)
    const count = (f: (m: typeof mods[number]) => string[]) => {
      const out: Record<string, number> = {}
      for (const m of mods) for (const k of f(m)) out[k] = (out[k] ?? 0) + 1
      return out
    }
    const day = Date.now() - 30 * 86400000
    return {
      mods: mods.length,
      lewd: mods.filter((m) => !(m.tags ?? []).includes('general')).length,
      fresh: mods.filter((m) => m.added && Date.parse(m.added) > day).length,
      authors: catalogNames(data.catalog).length,
      exalted: data.catalog.authors?.length ?? 0,
      playsets: data.catalog.presets.length,
      shared: data.catalog.presets.filter(isShared).length,
      sources: count((m) => Object.keys(m.sources ?? {}).filter((k) => SOURCE_LABEL[k])),
      kinds: count((m) => (KIND_LABEL[m.kind] ? [m.kind] : []))
    }
  }, [data.catalog])
  const list = (title: string, rec: Record<string, number>, name: (k: string) => string) => {
    const max = Math.max(1, ...Object.values(rec))
    return (
      <div>
        <h4>{title}</h4>
        {Object.entries(rec).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
          <div key={k} className="bar"><span>{name(k)}</span><span><i style={{ width: `${Math.round((100 * v) / max)}%` }} /></span><span>{v}</span></div>
        ))}
      </div>
    )
  }
  return (
    <div className="stats-numbers">
      <h3 className="stats-sec">{t('The catalog in numbers')}</h3>
      <div className="kpis six">
        <div className="kpi"><b>{n.mods}</b><small>{t('mods, {n} of them lewd', { n: n.lewd })}</small></div>
        <div className="kpi"><b>{n.fresh}</b><small>{t('new in the last 30 days')}</small></div>
        <div className="kpi"><b>{n.authors}</b><small>{tn(n.exalted, 'authors, {n} of them Exalted', 'authors, {n} of them Exalted')}</small></div>
        <div className="kpi"><b>{n.playsets}</b><small>{tn(n.shared, 'playsets, {n} shared by players', 'playsets, {n} shared by players')}</small></div>
      </div>
      <div className="stats-cols two">
        {list(t('Where they come from'), n.sources, (k) => t(SOURCE_LABEL[k]))}
        {list(t('What they are'), n.kinds, (k) => t(KIND_LABEL[k]))}
      </div>
    </div>
  )
}

/** What players add: shared setups, "it worked" votes, hints, hearts – and the best rated lists and most recommended
 * mods. Public anyway (on every list and mod page), so it shows with statistics off too. */
export function CommunityNumbers() {
  const data = useData()
  const n = useMemo(() => {
    const voted = data.catalog.presets.filter((p) => p.votes && p.votes.up + p.votes.down > 0)
    const mods = data.catalog.mods.filter(showable)
    return {
      shared: data.catalog.presets.filter(isShared).length,
      up: voted.reduce((a, p) => a + p.votes!.up, 0),
      down: voted.reduce((a, p) => a + p.votes!.down, 0),
      lists: voted.length,
      hints: mods.reduce((a, m) => a + (m.hints?.length ?? 0), 0),
      hearts: mods.reduce((a, m) => a + (m.hearts ?? 0), 0),
      best: [...voted].sort((a, b) => voteScore(b.votes) - voteScore(a.votes)).slice(0, 8),
      loved: mods.filter((m) => m.hearts).sort((a, b) => (b.hearts ?? 0) - (a.hearts ?? 0)).slice(0, 8)
    }
  }, [data.catalog])
  return (
    <div className="stats-numbers">
      <h3 className="stats-sec">{t('Community')}</h3>
      <p className="small muted">{t('What players shared and said; nobody sees who.')}</p>
      <div className="kpis">
        <div className="kpi"><b>{n.shared}</b><small>{t('playsets shared by players')}</small></div>
        <div className="kpi"><b>{n.up}</b><small>{tn(n.lists, '“It worked” for {n} list', '“It worked” for {n} lists')}{n.down ? ' · ' + t('{n} didn’t', { n: n.down }) : ''}</small></div>
        <div className="kpi"><b>{n.hints || '–'}</b><small>{n.hints ? t('hints from players on mods') : t('hints from players: none yet')}</small></div>
        <div className="kpi"><b>{n.hearts || '–'}</b><small>{n.hearts ? t('recommendations (♥) for mods') : t('recommendations (♥): none yet')}</small></div>
      </div>
      <div className="stats-cols two">
        <div>
          <h4>{t('Best rated playsets')}</h4>
          <table className="tbl"><tbody>{n.best.map((p, i) => (
            <tr key={p.id}><td><span className="rank">{i + 1}</span>{p.name}</td><td className="n">▲ {p.votes!.up} · ▼ {p.votes!.down}</td></tr>
          ))}</tbody></table>
        </div>
        <div>
          <h4>{t('Most recommended mods')}</h4>
          {n.loved.length
            ? <table className="tbl"><tbody>{n.loved.map((m, i) => <tr key={m.id}><td><span className="rank">{i + 1}</span><a onClick={() => data.openMod(m.id)}>{m.name}</a></td><td className="n">♥ {m.hearts}</td></tr>)}</tbody></table>
            : <p className="small muted">{t('Nobody has recommended a mod yet. Open a mod you like and press ♥ Recommend.')}</p>}
        </div>
      </div>
    </div>
  )
}

/** A small bar chart of one series over time: thin bars with rounded tops on a baseline, the highest value and the
 * first and last day as labels, every bar's value on hover. */
function Bars({ points, label }: { points: { x: string; y: number }[]; label(p: { x: string; y: number }): string }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 600, H = 150, top = 14, bottom = 22
  const max = Math.max(1, ...points.map((p) => p.y))
  const step = W / points.length
  const bw = Math.max(2, Math.min(22, step - 2))
  const h = (y: number) => ((H - top - bottom) * y) / max
  return (
    <div className="ts-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H - bottom} y2={H - bottom} className="ts-base" />
        {points.map((p, i) => {
          const x = i * step + (step - bw) / 2, bh = h(p.y), y = H - bottom - bh
          return (
            <g key={p.x} onMouseEnter={() => setHover(i)}>
              <rect x={i * step} y={0} width={step} height={H} fill="transparent" />
              {bh > 0 && <path className={`ts-bar${hover === i ? ' on' : ''}`} d={`M${x},${H - bottom} V${y + Math.min(4, bh)} Q${x},${y} ${x + Math.min(4, bw / 2)},${y} H${x + bw - Math.min(4, bw / 2)} Q${x + bw},${y} ${x + bw},${y + Math.min(4, bh)} V${H - bottom} Z`} />}
            </g>
          )
        })}
      </svg>
      <div className="ts-axis"><span>{points[0]?.x}</span><span className="ts-max">{t('up to {n}', { n: max.toLocaleString() })}</span><span>{points[points.length - 1]?.x}</span></div>
      <div className="ts-tip">{hover !== null ? label(points[hover]) : ' '}</div>
    </div>
  )
}

/** Over time: players per day (statistics, from 5 players a day on) and new catalog mods per week. */
export function HistoryNumbers() {
  const data = useData()
  const s = data.catalog.stats
  const today = new Date().toISOString().slice(0, 10)
  const days = (s?.daily ?? []).filter((d) => d.day < today).map((d) => ({ x: d.day.slice(5), y: d.players }))
  const weeks = useMemo(() => {
    // Weeks (from Monday) since the catalog's first days, when it was built from all at once.
    const start = '2026-11-03'
    const monday = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10) }
    const out = new Map<string, number>()
    for (let d = new Date(monday(start) + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= today; d.setUTCDate(d.getUTCDate() + 7)) out.set(d.toISOString().slice(0, 10), 0)
    for (const m of data.catalog.mods) if (m.added && m.added >= start && showable(m)) { const w = monday(m.added); if (out.has(w)) out.set(w, out.get(w)! + 1) }
    return [...out].map(([x, y]) => ({ x: x.slice(5), y }))
  }, [data.catalog, today])
  return (
    <div className="stats-numbers">
      <h3 className="stats-sec">{t('Over time')}</h3>
      <div className="stats-cols two">
        <div>
          <h4>{t('Players per day')}</h4>
          {!statsOn(data.settings) ? <p className="small muted"><Locked>{t('For the players who share statistics')}</Locked></p>
            : days.length >= 2 ? <Bars points={days} label={(p) => t('{day}: {n} players', { day: p.x, n: p.y })} />
            : <p className="small muted">{t('Shown once there are a few days with 5 players or more.')}</p>}
        </div>
        <div>
          <h4>{t('New mods in the catalog per week')}</h4>
          <Bars points={weeks} label={(p) => t('Week of {day}: {n} new mods', { day: p.x, n: p.y })} />
        </div>
      </div>
    </div>
  )
}
