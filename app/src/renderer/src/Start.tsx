import { useEffect, useMemo, useRef, useState } from 'react'
import type { Preset } from '@catalog/schema'
import { matchInstalled } from '@shared/match'
import { resolveProfile, type Profile } from '@shared/profile'
import { sortProfiles, usedLabel } from '@shared/profileSort'
import { communityOf, voteScore, type Subject } from '@shared/setups'
import { useData } from './data'
import { bigImages } from './ModCover'
import { ImportDialog } from './ImportDialog'
import { OtherApps } from './OtherApps'
import { useLook } from './look'
import { t, tn } from './i18n'

/**
 * Pictures chosen for a character by hand, where the automatic choice would take one with writing on it or a strip of
 * small figures: the subject's name → a piece of the picture's address (it must be one of its mods' pictures).
 */
const PORTRAITS: Record<string, string> = {
  Alarielle: 'Alarielle_placeholder_1.png',
  'Miao Ying': 'LKG1YP1CTQG18TY0WI',
  Morathi: 'imgpile.com/images/97eRCS',
  Katarin: 'a1fd0ee81353830ea0f07a557bdcce2e',
  'Valkia the Bloody': 'imgpile.com/images/TvTXTo',
  'Fay Enchantress': '93-1683881951-175562506'
}

const loaded = new Map<string, Promise<{ w: number; h: number } | null>>()
function measure(url: string): Promise<{ w: number; h: number } | null> {
  let p = loaded.get(url)
  if (!p) {
    p = new Promise((done) => {
      const img = new Image()
      img.referrerPolicy = 'no-referrer'
      const timer = setTimeout(() => done(null), 6000)
      img.onload = () => { clearTimeout(timer); done({ w: img.naturalWidth, h: img.naturalHeight }) }
      img.onerror = () => { clearTimeout(timer); done(null) }
      img.src = url
    })
    loaded.set(url, p)
  }
  return p
}

/**
 * A picture in a frame, never shown larger than it is: of the candidates, the first that fills the frame without being
 * enlarged; when none does, the biggest one at its own size on a soft blur of itself. The frame's size comes from CSS.
 */
export function Pic({ urls, className, letter, first }: { urls: string[]; className?: string; letter?: string; first?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pick, setPick] = useState<{ url: string; small: boolean } | null>(null)
  const [none, setNone] = useState(false)
  const key = urls.join('|')
  useEffect(() => {
    let live = true
    setPick(null)
    setNone(false)
    const el = ref.current
    const list = urls.slice(0, 6)
    if (!el || !list.length) { setNone(true); return }
    const w = el.clientWidth * 0.9, h = el.clientHeight * 0.9
    void Promise.all(list.map(measure)).then((sizes) => {
      if (!live) return
      const ok = list.map((url, i) => ({ url, s: sizes[i] })).filter((x): x is { url: string; s: { w: number; h: number } } => !!x.s && x.s.w > 40)
      if (!ok.length) return setNone(true)
      // A picture chosen by hand stays, at its own size when it is smaller than the frame.
      if (first) return setPick({ url: ok[0].url, small: !(ok[0].s.w >= w && ok[0].s.h >= h) })
      const fills = ok.find((x) => x.s.w >= w && x.s.h >= h)
      if (fills) return setPick({ url: fills.url, small: false })
      const biggest = [...ok].sort((a, b) => Math.min(b.s.w / w, b.s.h / h) - Math.min(a.s.w / w, a.s.h / h))[0]
      setPick({ url: biggest.url, small: true })
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return (
    <div ref={ref} className={`pic${pick?.small ? ' small' : ''}${className ? ' ' + className : ''}`}>
      {pick && <div className="pic-blur" style={{ backgroundImage: `url("${pick.url}")` }} />}
      {pick && <img src={pick.url} referrerPolicy="no-referrer" alt="" />}
      {none && letter && <span className="pic-letter">{letter}</span>}
    </div>
  )
}

/** The pictures that stand for a subject, the hand-picked one first (`chosen`: show that one, see Pic's `first`). */
export function subjectPictures(data: ReturnType<typeof useData>, s: Subject): string[] & { chosen?: boolean } {
  const urls = bigImages(s.coverMods.map((id) => data.index.mods.get(id)))
  const pick = PORTRAITS[s.name]
  const hit = pick ? urls.find((u) => u.includes(pick)) : undefined
  return hit ? Object.assign([hit, ...urls.filter((u) => u !== hit)], { chosen: true }) : urls
}

const readStored = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T } catch { return fallback }
}

/**
 * The start page: the playset played last with ▶ PLAY, every character to start a new campaign with (themes, the
 * game's own campaign and bringing a list along in the same grid), and on the right the player's playsets, what the
 * community plays and the search.
 */
export function StartPage({ subjects, query, search, onSelect, onGroup }: {
  subjects: Subject[]; query: string; search: React.ReactNode; onSelect(key: string): void; onGroup(g: 'themes' | 'vanilla'): void
}) {
  const data = useData()
  const slaanesh = useLook() === 'slaanesh'
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [importing, setImporting] = useState(false)
  useEffect(() => { void window.api.listProfiles().then(setProfiles) }, [])
  const used = readStored<Record<string, string>>('profileUsed', {})
  const mine = useMemo(() => sortProfiles(profiles, 'used', used, []), [profiles])
  const lastId = localStorage.getItem('lastProfile')
  const last = mine.find((p) => p.id === lastId) ?? mine[0]
  // Typing in the search narrows the tiles to the characters it names (it also finds mods to play with).
  const q = query.trim().toLowerCase()
  const hit = (s: Subject) => !q || s.name.toLowerCase().includes(q) || s.characters.some((c) => c.toLowerCase().includes(q)) || (s.alsoAs ?? []).some((c) => c.toLowerCase().includes(q))
  const chars = subjects.filter((s) => s.kind === 'character' && !s.vanilla && hit(s))
  const found = q ? subjects.filter((s) => (s.kind === 'theme' || s.vanilla) && hit(s)) : []
  const themes = subjects.filter((s) => s.kind === 'theme')
  const vanilla = subjects.filter((s) => s.vanilla)
  const community = useMemo(() => subjects.flatMap((s) => communityOf(s).slice(0, 3)).filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i)
    .sort((a, b) => voteScore(b.votes) - voteScore(a.votes)).slice(0, 4), [subjects])
  const subjectOf = (p: Preset) => subjects.find((s) => s.presets.includes(p))
  return (
    <div className="start">
      <div className="start-main">
        {last && <ContinueCard profile={last} subjects={subjects} used={used[last.id]} />}
        <div className="start-head">
          <h2 className="fd">{t('Start a new campaign')}</h2>
          <span className="muted">{slaanesh ? t('Who will you indulge as?') : t('Who will you play?')}</span>
          <div className="start-search">{search}</div>
        </div>
        <div className="who-grid">
          {chars.map((s) => (
            <div key={s.key} className="who" onClick={() => onSelect(s.key)}>
              <Pic urls={subjectPictures(data, s)} first={subjectPictures(data, s).chosen} letter={s.name.slice(0, 1)} />
              <b>{s.name}</b>
              <small>{tn(s.presets.length, '{n} playset', '{n} playsets')}</small>
            </div>
          ))}
          {found.map((s) => (
            <div key={s.key} className="who" onClick={() => onSelect(s.key)}>
              <Pic urls={subjectPictures(data, s)} first={subjectPictures(data, s).chosen} letter={s.name.slice(0, 1)} />
              <b>{s.name}</b>
              <small>{s.vanilla ? t("The game's own campaign") : t('Theme')}</small>
            </div>
          ))}
          {!q && themes.length > 0 && (
            <div className="who" onClick={() => onGroup('themes')}>
              <Pic urls={subjectPictures(data, themes[0])} first={subjectPictures(data, themes[0]).chosen} letter="T" />
              <b>{t('Themes')}</b>
              <small>{themes.map((s) => s.name).slice(0, 3).join(', ')}{themes.length > 3 ? ' …' : ''}</small>
            </div>
          )}
          {!q && vanilla.length > 0 && (
            <div className="who" onClick={() => onGroup('vanilla')}>
              <Pic urls={subjectPictures(data, vanilla[0])} first={subjectPictures(data, vanilla[0]).chosen} letter="G" />
              <b>{t("The game's own campaign")}</b>
              <small>{tn(vanilla.length, '{n} lord', '{n} lords')}</small>
            </div>
          )}
          {!q && <div className="who alt" onClick={() => setImporting(true)}>
            <div className="pic"><span className="pic-letter">⇪</span></div>
            <b>{t('Bring your own list')}</b>
            <small>{t('CA launcher, WH3 Mod Manager, .twmods')}</small>
          </div>}
        </div>
      </div>
      <aside className="start-side">
        {mine.length > 0 && (
          <section>
            <h3 className="fd">{t('Your playsets')}</h3>
            {mine.slice(0, 4).map((p) => {
              const s = subjects.find((x) => x.presets.some((y) => y.id === p.presetId))
              return (
                <div key={p.id} className="start-row" onClick={() => data.openProfile({ profile: p.id }, 'order')}>
                  <Pic urls={s ? subjectPictures(data, s) : []} first={s ? subjectPictures(data, s).chosen : false} letter={p.name.slice(0, 1)} />
                  <div className="tx"><b>{p.name}</b><small>{used[p.id] ? usedLabel(used[p.id]) : tn(p.extras.length, '{n} extra', '{n} extras')}</small></div>
                  <span className="go">›</span>
                </div>
              )
            })}
            {mine.length > 4 && <a className="all" onClick={() => data.goTab('profiles')}>{t('All {n} playsets', { n: mine.length })} ›</a>}
          </section>
        )}
        <section>
          <h3 className="fd">{t('From the community')}</h3>
          {community.length ? community.map((p) => {
            const s = subjectOf(p)
            return (
              <div key={p.id} className="start-row" onClick={() => s && onSelect(s.key)}>
                <Pic urls={s ? subjectPictures(data, s) : []} first={s ? subjectPictures(data, s).chosen : false} letter={p.name.slice(0, 1)} />
                <div className="tx">
                  <b>{p.name}</b>
                  <small>{tn(p.entries.length, '{n} mod', '{n} mods')}{p.uses ? ' · ' + tn(p.uses, '{n} player uses it', '{n} players use it') : ''}{p.community?.far ? ' · ' + t('played to {far}', { far: p.community.far }) : ''}{p.launchTest?.result === 'main menu' ? ' · ' + t('launch-tested') : ''}</small>
                </div>
                <span className="v">{p.votes ? `▲ ${p.votes.up} · ▼ ${p.votes.down}` : t('new')}</span>
              </div>
            )
          }) : <p className="muted small">{t('No shared setups yet.')}</p>}
        </section>
        <OtherApps />
      </aside>
      {importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onCreate={(p) => {
            setImporting(false)
            void window.api.saveProfile(p).then(() => data.openProfile({ profile: p.id }, 'install'))
          }}
        />
      )}
    </div>
  )
}

/** The playset played last: what it is, whether everything is installed, ▶ PLAY (it opens the playset and starts). */
function ContinueCard({ profile, subjects, used }: { profile: Profile; subjects: Subject[]; used?: string }) {
  const data = useData()
  const preset = data.catalog.presets.find((p) => p.id === profile.presetId)
  const s = subjects.find((x) => x.presets.some((y) => y.id === profile.presetId))
  const status = useMemo(() => {
    if (!preset) return null
    const r = resolveProfile(data.catalog, data.index, preset, profile)
    const known = data.scan ? matchInstalled(data.index, data.scan.packs).known : null
    const missing = known ? r.entries.filter((e) => !known.has(e.key) && !e.key.startsWith('own:')).length : null
    return { n: r.entries.length, missing }
  }, [data.catalog, data.index, data.scan, preset, profile])
  const play = () => {
    sessionStorage.setItem('playNow', profile.id)
    data.openProfile({ profile: profile.id }, 'order')
  }
  return (
    <>
      <div className="kicker">{t('Continue')}</div>
      <div className="cont-card">
        <Pic urls={s ? subjectPictures(data, s) : []} first={s ? subjectPictures(data, s).chosen : false} letter={profile.name.slice(0, 1)} />
        <div className="tx">
          <h2 className="fd">{profile.name}</h2>
          <div className="facts">
            {status && <span>{tn(status.n, '{n} mod', '{n} mods')}</span>}
            {status?.missing === 0 && <span className="ok-text">✓ {t('Everything installed')}</span>}
            {!!status?.missing && <span className="warn-text">{tn(status.missing, '{n} to install', '{n} to install')}</span>}
            {used && <span>{usedLabel(used)}</span>}
          </div>
        </div>
        <div className="acts">
          {status?.missing ? (
            <button className="btn primary big play" onClick={() => data.openProfile({ profile: profile.id }, 'install')}>{t('Install')}</button>
          ) : (
            <button className="btn primary big play" onClick={play}>▶ {t('Play')}</button>
          )}
          <button className="btn" onClick={() => data.openProfile({ profile: profile.id }, 'order')}>{t('Open playset')}</button>
        </div>
      </div>
    </>
  )
}

/** Themes, or the lords of the game's own campaign: the same tiles as the start page. */
export function SubjectGrid({ title, subjects, onSelect, onBack }: { title: string; subjects: Subject[]; onSelect(key: string): void; onBack(): void }) {
  const data = useData()
  return (
    <div className="start one">
      <div className="start-main">
        <div className="crumb"><a onClick={onBack}>← {t('Start')}</a></div>
        <div className="start-head"><h2 className="fd">{title}</h2></div>
        <div className="who-grid">
          {subjects.map((s) => (
            <div key={s.key} className="who" onClick={() => onSelect(s.key)}>
              <Pic urls={subjectPictures(data, s)} first={subjectPictures(data, s).chosen} letter={s.name.slice(0, 1)} />
              <b>{s.name}</b>
              <small>{s.vanilla ? (s.factions ?? []).join(', ') : s.characters.slice(0, 3).join(', ') + (s.characters.length > 3 ? ' …' : '')}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
