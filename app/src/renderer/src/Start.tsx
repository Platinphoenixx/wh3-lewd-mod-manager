import { useEffect, useMemo, useRef, useState } from 'react'
import { matchInstalled } from '@shared/match'
import { resolveProfile, templateOf, type Profile } from '@shared/profile'
import { sortProfiles, usedLabel } from '@shared/profileSort'
import { subjectOf, type Subject } from '@shared/setups'
import { useData } from './data'
import { presetForProfile } from '@shared/authors'
import type { LaunchSnapshot } from '@shared/report'
import { useDbStop, useLastStart } from './dbstopStore'
import { bannerMods, headliner } from '@shared/feed'
import { CommunityPlaysets, FeaturedBanner } from './Scene'
import { bigImages, playsetMods } from './ModCover'
import { ImportDialog } from './ImportDialog'
import { JoinDialog } from './Friends'
import { ShareDialog } from './ShareDialog'
import { OtherApps } from './OtherApps'
import { LookBanner, skaven, useLook } from './look'
import { ExaltedBanner } from './Author'
import { t, tn } from './i18n'
import { ChangedSince, loadAnyway, SaveBox, useSaves, type MySave } from './Continue'
import { playNow } from './playnow'
import { openPlace } from './nav'

/**
 * The picture of every start-page subject, picked by the maintainer (2026-12-09) from all pictures of its mods: the
 * subject's name → a piece of the picture's address. It must be a picture of one of its mods or of a mod its lists load
 * or recommend (the Beastmen's own mod has only small icons); a subject not named here takes the first that fits.
 */
const PORTRAITS: Record<string, string> = {
  Alarielle: 'Alarielle_placeholder_1.png.68f02e2befdb95d2',
  'Miao Ying': 'miao_5_alt-min.png.56cb4dac091e47545df475f2d',
  Katarin: 'TkTxYi.png',
  Morathi: 'Tqeroc.png',
  Azazel: '1.png.a1fd0ee81353830ea0f07a557bdcce2e.png',
  'Daemons of Slaanesh': '8.png.e5e03e4f2711811280642e2a50877175.png',
  Sigvald: 'siggy_109213630_1.jpg.838f2bd5a4db5f4b1a36fa',
  "Lin's Corrupted Ascension": 'LKG1YP1CTQG18TY0WI.jpg.c13bf95b0b6d693c37d95',
  Imrik: 'E41B84E987453319B09A4398C363834773F9A708',
  'Valkia the Bloody': 'biSkbr.png',
  Drycha: 'Lin_Corruption_Drycha.png.bd0fa3687749d7db75',
  'Fay Enchantress': 'Lin_Corruption_Fay.png.0c57a77cb43e73a3673a6',
  "Khalida's corruption": 'khalida_corruption.png.30102025c8154b777adb1',
  Beastmen: '2902530AAF770C161377BA33D6DB7AA1A3AFF90D',
  Greenskins: 'emp.thumb.png.36357f627dd8ea86f886e990ee325e',
  'Aranessa Saltspite': '342-1777826926-1626449697.png',
  'Elspeth von Draken': 'F706DA9D20A00490EE9C1CA9883DD8CC9A952FA9',
  Hellebron: '197-1714589760-2126139214.png',
  'Isabella von Carstein': 'CCE624A3A7EB02C64ECDB8E0160C8B597EE942D3',
  'Karl Franz': 'B76A1A1659024C2EB165C3857CF6E95718EF33C3',
  Khalida: '43D0FC80D1BB911EE5AEE2FF79550D035DBA870C',
  Malekith: '196-1712526877-1731118023.png',
  Nagash: 'EC1941D4CFB1E6723D0F4AF1461AFD53E428AB83',
  Neferata: '406-1792273843-1757197256.jpg',
  'Repanse de Lyonesse': '191-1710457577-1937828710.png',
  'Sisters of Twilight': '5F3CA43A8CA0189D1C2188FEEBFBB168BCD7A34F',
  Teclis: 'Screenshot2025-09-01080200.jpg.ad91c5fb96955',
  'Vilitch the Curseling': '107-1687319034-1136118841.png'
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
  // The picture a list's makers chose for it comes before everything else.
  const theirs = s.presets.find((p) => p.picture && p.origin !== 'community')?.picture
  if (theirs) return Object.assign([theirs, ...urls.filter((u) => u !== theirs)], { chosen: true })
  const pick = PORTRAITS[s.name]
  const inLists = () => bigImages([...new Set(s.presets.flatMap((p) => [...p.entries, ...(p.recommends ?? [])].map((e) => (e.target && 'mod' in e.target ? e.target.mod : ''))))]
    .map((id) => data.index.mods.get(id)))
  const hit = pick ? urls.find((u) => u.includes(pick)) ?? inLists().find((u) => u.includes(pick)) : undefined
  return hit ? Object.assign([hit, ...urls.filter((u) => u !== hit)], { chosen: true }) : urls
}

const readStored = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T } catch { return fallback }
}

/** The names of the start page's depths (setups.ts `depthOf`); translated where shown. */
export const DEPTH_TITLE = {
  full: 'Full Lewd Campaigns', story: 'Lewd Stories', faction: 'Lewd Factions', looks: 'Looks & Add-ons'
}
export const DEPTH_ONE = {
  full: 'Full lewd campaign', story: 'Lewd story', faction: 'Lewd faction', looks: 'Looks & add-ons', none: 'No adult content yet'
}

/**
 * The start page: the playset played last with ▶ PLAY, Import Modlist, the characters by how much lewd content their
 * lists bring – full campaigns as large tiles, single stories smaller, factions and the game's own lords as the two
 * halves of a wall leading to pages of their own –, and on the right the player's playsets. On top: featured mods and
 * beside them the players' playsets with Share yours (mocks/cp1).
 */
export function StartPage({ subjects, query, search, onSelect, onGroup }: {
  subjects: Subject[]; query: string; search: React.ReactNode; onSelect(key: string): void; onGroup(g: 'faction' | 'looks'): void
}) {
  const data = useData()
  const look = useLook()
  const slaanesh = look === 'slaanesh'
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [importing, setImporting] = useState(false)
  const [joining, setJoining] = useState(false)
  const [sharing, setSharing] = useState(false)
  useEffect(() => { void window.api.listProfiles().then(setProfiles) }, [])
  const used = readStored<Record<string, string>>('profileUsed', {})
  const mine = useMemo(() => sortProfiles(profiles, 'used', used, []), [profiles])
  // Featured mods of the scene (mocks/cn2), shown between Continue and "Who will you play?".
  const feat = useMemo(() => bannerMods(data.catalog, new Date().toISOString().slice(0, 10)), [data.catalog])
  const lead = headliner(feat)?.featured?.headline
  const lastId = localStorage.getItem('lastProfile')
  // Another campaign picked in the card's list of saves brings its own playset.
  const saves = useSaves(mine)
  const [picked, setPicked] = useState<MySave | null>(null)
  const last = mine.find((p) => p.id === picked?.profile?.id) ?? mine.find((p) => p.id === lastId) ?? mine[0]
  // Typing in the search narrows the tiles to the characters it names (it also finds mods to play with); the two
  // halves of the wall then give way to the lords and factions it found.
  const q = query.trim().toLowerCase()
  const hit = (s: Subject) => !q || s.name.toLowerCase().includes(q) || s.characters.some((c) => c.toLowerCase().includes(q)) || (s.alsoAs ?? []).some((c) => c.toLowerCase().includes(q))
  const of = (d: Subject['depth']) => subjects.filter((s) => s.depth === d)
  const found = q ? subjects.filter((s) => ['faction', 'looks', 'none'].includes(s.depth) && hit(s)) : []
  // Every tile its own picture: one an earlier tile shows (Lin's Ascension and Miao Ying share her mod's) gives way.
  const pics = useMemo(() => {
    // The same picture in another size has another address (LoversLab's ".thumb" with its own hash, Steam's ?imw=,
    // Nexus's thumbnails/): its folder and file name without extensions count ("monthly_2024_04/1").
    const same = (u: string) => {
      const parts = u.replace(/[?#].*$/, '').split('/').filter(Boolean)
      const file = (parts.pop() ?? u).split('.')[0]
      return `${parts.pop() ?? ''}/${file}`
    }
    const used = new Set<string>()
    const out = new Map<string, { urls: string[]; chosen?: boolean }>()
    // Hand-picked pictures (PORTRAITS) first: Katarin keeps hers though Azazel's Realm shows the same one.
    const order = ['full', 'story', 'faction', 'looks', 'none'].flatMap((d) => subjects.filter((x) => x.depth === d))
    for (const s of [...order.filter((x) => subjectPictures(data, x).chosen), ...order.filter((x) => !subjectPictures(data, x).chosen)]) {
      const all = subjectPictures(data, s)
      const rest = all.filter((u) => !used.has(same(u)))
      const urls = rest.length ? rest : all
      out.set(s.key, { urls, chosen: urls[0] === all[0] && all.chosen })
      if (urls[0]) used.add(same(urls[0]))
    }
    return out
  }, [subjects, data])
  const picOf = (s: Subject, letter?: string) => <Pic key={s.key} urls={pics.get(s.key)?.urls ?? []} first={pics.get(s.key)?.chosen} letter={letter} />
  const sub = (s: Subject) => s.kind === 'character' ? tn(s.presets.length, '{n} playset', '{n} playsets')
    : t('as {who}', { who: s.characters.slice(0, 3).join(', ') + (s.characters.length > 3 ? ' …' : '') })
  const tile = (s: Subject, small?: string) => (
    <div key={s.key} className={`who${s.name === lead?.character ? ' fresh' : ''}`} onClick={() => onSelect(s.key)}>
      {s.name === lead?.character
        ? <div className="fresh-box">{picOf(s, s.name.slice(0, 1))}<span className="fresh-in"><em>{t('New')}</em></span></div>
        : picOf(s, s.name.slice(0, 1))}
      <b>{s.name}</b>
      <small>{small ?? sub(s)}</small>
    </div>
  )
  const tier = (d: 'full' | 'story') => {
    // Whom the start page leads with stands first in the row.
    const list = of(d).filter(hit).sort((a, b) => Number(b.name === lead?.character) - Number(a.name === lead?.character))
    return list.length > 0 && (
      <>
        <h3 className="fd tier-head">{t(DEPTH_TITLE[d])}</h3>
        <div className={`who-grid ${d}`}>{list.map((s) => tile(s, s.name === lead?.character ? t('New campaign') : undefined))}</div>
      </>
    )
  }
  const half = (g: 'faction' | 'looks') => {
    const list = of(g)
    const names = g === 'faction' ? list.map((s) => s.name).join(' · ') : tn(list.length, '{n} lord', '{n} lords')
    return list.length > 0 && (
      <div className={`half ${g}`} onClick={() => onGroup(g)}>
        <div className="tiles">{list.slice(0, g === 'faction' ? 3 : 6).map((s) => picOf(s))}</div>
        <div className="tx">
          <h3 className="fd">{t(DEPTH_TITLE[g])}</h3>
          <p>{names}<span className="go">{t('Show all')} ›</span></p>
        </div>
      </div>
    )
  }
  return (
    <div className="start">
      <div className="start-main">
        {!q && (
          <div className={`top-row${feat.length ? '' : ' one'}`}>
            {feat.length > 0 && <FeaturedBanner mods={feat} />}
            <CommunityPlaysets subjects={subjects} onShare={() => setSharing(true)} />
          </div>
        )}
        <div className="start-head">
          <h2 className="fd">{slaanesh ? t('Who will you indulge as?') : look === 'warpstone' ? t('Who-who to play?') : t('Who will you play?')}</h2>
          <button className="btn import" title={t('CA launcher, WH3 Mod Manager, .twmods')} onClick={() => setImporting(true)}><span className="ico">⇪</span>{t('Import Modlist')}</button>
          <button className="btn import" title={t('Play with friends: enter the code a friend gave you')} onClick={() => setJoining(true)}><span className="ico">⚔</span>{t('Join with a code')}</button>
          <div className="start-search">{search}</div>
        </div>
        {tier('full')}
        {tier('story')}
        {q ? found.length > 0 && <div className="who-grid story found">{found.map((s) => tile(s, t(DEPTH_ONE[s.depth])))}</div>
          : <div className="wall">{half('faction')}<div className="wall-mid"><i /></div>{half('looks')}</div>}
      </div>
      {slaanesh && <LookBanner />}
      <aside className="start-side">
        {/* Continue stands level with the featured banner; the author's own banner (Exalted) follows below it. */}
        {last && <ContinueCard profile={last} subjects={subjects} used={used[last.id]} saves={saves} picked={picked?.file} onPick={setPicked} />}
        {data.exalted && (
          <div className="start-exalted">
            <ExaltedBanner author={data.exalted} width={72} />
            <div className="tx">
              <b>{data.exalted.name}</b>
              <small>{t('Exalted')}</small>
              {data.exalted.id && <a onClick={() => data.openAuthor(data.exalted!.id!)}>{t('Your page')} ›</a>}
            </div>
          </div>
        )}
        {mine.length > 1 && (
          <section>
            <h3 className="fd">{t('Your playsets')}</h3>
            {mine.filter((p) => p.id !== last?.id).slice(0, 3).map((p) => {
              const s = subjectOf(subjects, p)
              return (
                <div key={p.id} className="start-row" onClick={() => data.openProfile({ profile: p.id }, 'order')}>
                  <Pic urls={s ? subjectPictures(data, s) : ownPictures(data, p)} first={s ? subjectPictures(data, s).chosen : false} letter={p.name.slice(0, 1)} />
                  <div className="tx"><b>{p.name}</b><small>{used[p.id] ? usedLabel(used[p.id]) : tn(p.extras.length, '{n} extra', '{n} extras')}</small></div>
                  <span className="go">›</span>
                </div>
              )
            })}
            {mine.length > 4 && <a className="all" onClick={() => data.goTab('profiles')}>{t('All {n} playsets', { n: mine.length })} ›</a>}
          </section>
        )}
        <OtherApps />
      </aside>
      {sharing && <ShareDialog onClose={() => setSharing(false)} />}
      {joining && (
        <JoinDialog
          onClose={() => setJoining(false)}
          onCreate={(p, existing) => {
            setJoining(false)
            if (existing) return data.openProfile({ profile: p.id }, 'order')
            void window.api.saveProfile(p).then(() => data.openProfile({ profile: p.id }, 'install'))
          }}
        />
      )}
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

/** A playset of no character shows its own mods' pictures. */
function ownPictures(data: ReturnType<typeof useData>, profile: Profile): string[] {
  const preset = templateOf(data.catalog, profile.presetId)
  return preset ? bigImages(playsetMods(data.index.mods, preset, profile)) : []
}

/**
 * The playset played last, with what one wants to know before playing: whether everything is installed, mods that got
 * a new version and the makers' changes since it was last played, how its last start went and whether the game had a
 * big update since. A line shows only when it has something to say; ▶ PLAY opens the playset and starts.
 * With a campaign saved in it, ▶ Continue campaign loads that save right away (Continue.tsx).
 */
function ContinueCard({ profile, subjects, used, saves, picked, onPick }: { profile: Profile; subjects: Subject[]; used?: string; saves: MySave[]; picked?: string; onPick(s: MySave): void }) {
  const data = useData()
  const base = templateOf(data.catalog, profile.presetId)
  const preset = base && presetForProfile(base, profile).preset
  const pending = base ? presetForProfile(base, profile).pending : []
  const s = subjectOf(subjects, profile)
  const stop = useDbStop(profile.id)
  // This playset's own last start (kept per playset when it starts and when the game closes); before 0.6 only the app's
  // very last start was kept, which counts when it was this playset's.
  const own = useLastStart(profile.id)
  const [older, setOlder] = useState<LaunchSnapshot | null>(null)
  useEffect(() => { void window.api.lastLaunch().then((l) => setOlder(l?.profile.id === profile.id ? l : null), () => {}) }, [profile.id])
  const last = own ?? (older ? { at: older.at } : undefined)
  const status = useMemo(() => {
    if (!preset) return null
    const r = resolveProfile(data.catalog, data.index, preset, profile)
    const known = data.scan ? matchInstalled(data.index, data.scan.packs).known : null
    const missing = known ? r.entries.filter((e) => !known.has(e.key) && !e.key.startsWith('own:')).length : null
    // New versions (on the mod's page or from its maker) since the playset was last started (else last opened).
    const since = (last ? new Date(last.at).toISOString() : used ?? profile.updatedAt).slice(0, 10)
    const fresh = r.entries.flatMap((e) => {
      const m = e.key.startsWith('mod:') ? data.index.mods.get(e.key.slice(4)) : undefined
      const day = [m?.newVersion?.date ?? '', m?.authorUpdate?.date ?? ''].sort().pop()
      return m && day && day > since ? [m] : []
    })
    return { n: r.entries.length, missing, fresh }
  }, [data.catalog, data.index, data.scan, preset, profile, used, last])
  const gameUpdate = (data.catalog.gameUpdates ?? []).find((u) => last && u.date > new Date(last.at).toISOString().slice(0, 10))
  const save = saves.find((x) => x.file === picked && x.profile?.id === profile.id) ?? saves.find((x) => x.profile?.id === profile.id)
  const play = (load?: string) => {
    playNow(profile.id, undefined, load)
    data.openProfile({ profile: profile.id }, 'order')
  }
  // Always the same four lines, each in its good or its warning state, short enough for one line (no "…").
  const day = (at: number | string) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const openIt = (step: 'order' | 'install') => () => data.openProfile({ profile: profile.id }, step)
  const news = (status?.fresh.length ?? 0) + (pending.length ? 1 : 0)
  const lines: { icon: string; text: string; tone?: 'ok' | 'warn'; go?: () => void; title?: string }[] = [
    status?.n === 0 ? { icon: '–', text: t('Nothing in it yet') }
      : status?.missing
      ? { icon: '!', text: tn(status.missing, '{n} mod to install', '{n} mods to install'), tone: 'warn', go: openIt('install') }
      : { icon: '✓', text: skaven(t('Everything installed'), t('All here, yes-yes!')), tone: 'ok' },
    news
      ? {
          icon: '↻', go: openIt('order'),
          text: status?.fresh.length && pending.length ? t('New versions and changes by its makers')
            : status?.fresh.length ? tn(status.fresh.length, '{n} mod has a new version', '{n} mods have a new version')
            : t('Changed by its makers on {date}', { date: day(pending[0].date) }),
          title: (status?.fresh ?? []).map((m) => m.name).join(', ')
        }
      : { icon: '✓', text: last ? t('No new versions since your last start') : t('No new versions known'), tone: 'ok' },
    !last ? { icon: '–', text: t('Game updates: checked at its first start') }
      : gameUpdate ? { icon: '!', text: t('Big game update since your last start'), tone: 'warn', title: gameUpdate.title }
      : { icon: '✓', text: t('No big game update since your last start'), tone: 'ok' },
    stop ? { icon: '!', text: t('Last start stopped while loading'), tone: 'warn', go: openIt('order') }
      : last ? { icon: '▸', text: last.menu ? t('Last start {date}: main menu reached', { date: day(last.at) }) : t('Last start {date}', { date: day(last.at) }) }
      : { icon: '–', text: t('Not started from the app yet') }
  ]
  return (
    <div className={`cont-card side-cont${save ? ' with-save' : ''}`}>
      <Pic urls={s ? subjectPictures(data, s) : ownPictures(data, profile)} first={s ? subjectPictures(data, s).chosen : false} letter={profile.name.slice(0, 1)} />
      <div className="tx">
        <div className="kicker">{t('Continue')}</div>
        <h2 className="fd">{profile.name}</h2>
        <div className="facts">
          {status && <span>{tn(status.n, '{n} mod', '{n} mods')}</span>}
          {used && <span>{usedLabel(used)}</span>}
        </div>
      </div>
      {save && <SaveBox save={save} saves={saves} onPick={onPick} />}
      <ul className="cont-lines">
        {save?.fit && <ChangedSince key={save.file} fit={save.fit} />}
        {/* Next to a save only what is to do or went wrong, and that everything is there. */}
        {lines.filter((l, i) => !save || i === 0 || l.tone === 'warn' || (l.go && news > 0 && i === 1)).map((l, i) => (
          <li key={i} className={`${l.tone ?? ''}${l.go ? ' link' : ''}`} onClick={l.go} title={l.title || undefined}><span className="ic">{l.icon}</span><span>{l.text}</span></li>
        ))}
      </ul>
      <div className="acts">
        {status?.n === 0 ? (
          <button className="btn primary big" onClick={() => data.openProfile({ profile: profile.id }, 'choices')}>{t('Add mods')}</button>
        ) : status?.missing ? (
          <button className="btn primary big play" onClick={() => data.openProfile({ profile: profile.id }, 'install')}>{t('Install')}</button>
        ) : (
          save ? <><button className="btn primary big play go" onClick={() => { if (loadAnyway(data, save)) play(save.file) }}>▶ {t('Continue campaign')}</button><button className="btn" onClick={() => play()}>{t('Main menu')}</button></>
            : <button className="btn primary big play" onClick={() => play()}>▶ {t('Play')}</button>
        )}
        <button className="btn" onClick={() => data.openProfile({ profile: profile.id }, 'order')}>{t('Open playset')}</button>
      </div>
    </div>
  )
}

/** The factions, or the lords of the game's own campaign: the same tiles as the start page. */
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
