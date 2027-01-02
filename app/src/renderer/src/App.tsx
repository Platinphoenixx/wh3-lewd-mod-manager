import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { Catalog, CommunityRecipe } from '@catalog/schema'
import { withoutSolved } from '@shared/modrules'
import { rateRecipe, rateRule, ruleVoteOf, voteOf } from './Recipes'
import { DEFAULTS, SUPPORT_URL, type AuthorStatus, type GameScan, type ScriptReport, type Settings } from '@shared/api'
import { newsFor, withUserRules, type SharedRecord, type UserRule } from '@shared/community'
import { catalogNames, updateNews } from '@shared/authors'
import { subscriptionNews, type SubNewsSeen, type Subscription } from '@shared/feed'
import { buildIndex, staleDataPacks, type CatalogIndex } from '@shared/match'
import { localCopies, toCompare } from '@shared/localcopies'
import { DataContext, type AppData } from './data'
import { ProfilesView } from './ProfilesView'
import { PlayView } from './PlayView'
import { PageGuard } from './PageGuard'
import { CoopAfter } from './Coop'
import { ReviewView } from './ReviewView'
import { AuthorPage, AuthorView, ExaltedGallery, ExaltedTitle, previewAuthor, shade, useExaltedPreview } from './Author'
import { CatalogView } from './CatalogView'
import { InstallView } from './InstallView'
import { SettingsView } from './SettingsView'
import { CommunityView } from './CommunityView'
import { ModDetail } from './ModDetail'
import { ContributeDialog, type ContributeRequest } from './ContributeDialog'
import { announceInstalled } from './OwnMods'
import { EMPTY_ID, templateOf } from '@shared/profile'
import { NoticeStack, useNotices } from './Notices'
import { uncredited } from './Translate'
import { namelessShares, ShareNameDialog } from './PlayerPlaysets'
import { ReportDialog } from './ReportDialog'
import { groupFailures } from '@shared/report'
import { harmlessNote } from '@shared/health'
import { ModdingView } from './Modding'
import { openPlace, useBackForwardKeys, useNavState } from './nav'
import { PLAYSETS_CHANGED } from './ModActions'
import { BugDialog } from './BugDialog'
import { FeedbackDialog } from './FeedbackDialog'
import { noteError, OPEN_BUG_EVENT, reportBug } from './bugs'
import { freshSince, GOOD_RUN_MS, runMods, type LastRun } from '@shared/crash'
import { dbStopLine, markFor } from '@shared/dbstop'
import { repairedName } from '@shared/repair'
import { supportAsked, supportDue, type SupportAsk, type SupportState } from '@shared/support'
import { CrashReportDialog, crashText, freshText, ranText } from './CrashReport'
import { clearDbStop, goodRun, lastGoodStart, saveDbStop, saveGoodRun, saveGoodStart, saveLastRun, saveLastStart } from './dbstopStore'
import { Greeting, greetingIsDue } from './Greeting'
import { LookCorner, LookOffer, lookOffered, readLook, setLook, skaven, useLook } from './look'
import { unseenChanges, WhatsNew } from './Changelog'
import { warp } from './warp'
import { t, tn } from './i18n'
import { playNow } from './playnow'
import { rememberCampaigns } from './Continue'
import { TitleBar } from './TitleBar'
import { gapsFrom, playedFrom, PLAYED_MS, statsOn } from '@shared/stats'

const STATS_TOLD = 'statsTold'
/** The day a version before 1.0.1 asked, promising "only once"; since then SUPPORT_STATE keeps it. */
const SUPPORT_ASKED = 'supportAsked'
const SUPPORT_STATE = 'supportState'
const readSupport = (): SupportState => { try { return (JSON.parse(localStorage.getItem(SUPPORT_STATE) ?? '{}') as SupportState | null) ?? {} } catch { return {} } }
const playedFor = (ms: number): string => {
  const min = Math.round(ms / 60000)
  return min < 60 ? t('{n} min', { n: min }) : t('{h} h {n} min', { h: Math.floor(min / 60), n: min % 60 })
}

/** The request for a tip over "♥ Support" in the menu (shared/support.ts says when; mocks/dn2_after_game.png). */
function SupportBubble({ ask, ranMs, onClose }: { ask: SupportAsk; ranMs: number; onClose(never?: boolean): void }) {
  const [at, setAt] = useState<{ bottom: number; right: number; arrow: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const r = document.querySelector('.menu .support')?.getBoundingClientRect()
      const right = r ? Math.max(8, window.innerWidth - r.right - 40) : 16
      // The arrow points at the middle of the button.
      setAt({ bottom: r ? window.innerHeight - r.top + 12 : 72, right, arrow: r ? window.innerWidth - right - (r.left + r.right) / 2 - 6 : 28 })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [])
  if (!at) return null
  return (
    <div className="support-bubble" role="dialog" aria-label={t('Support this app')} style={{ bottom: at.bottom, right: at.right }}>
      <div className="support-bubble-arrow" style={{ right: at.arrow }} />
      <b>{ask.kind === 'ran' ? t('Glad your game ran well!') : ask.mods.length === 1 ? t('{mod} runs again', { mod: ask.mods[0] }) : t('{n} repaired mods run again', { n: ask.mods.length })}</b>
      <p className="small">
        {ask.kind === 'ran' ? t('If the app saved you hours of building a mod list, a small tip on Ko-fi helps keep the catalog current.')
          : ask.mods.length === 1 ? t('You played {time} without a crash, with the mod this app repaired for game 9.0.', { time: playedFor(ranMs) })
            : t('You played {time} without a crash, with the mods this app repaired for game 9.0.', { time: playedFor(ranMs) })}
      </p>
      <p className="small">{ask.kind === 'repaired' && <>{t('If that was worth something to you, a tip on Ko-fi keeps the repairs coming.')} </>}{t('Supporters also get the Astrolabe look.')}</p>
      <div className="support-bubble-actions">
        <button className="primary" onClick={() => { void window.api.openExternal(SUPPORT_URL); onClose(true) }}>♥ {t('Support on Ko-fi')}</button>
        <button className="link" onClick={() => onClose()}>{t('Not now')}</button>
        <span className="spacer" />
        <button className="link" onClick={() => onClose(true)}>{t('Don’t ask again')}</button>
      </div>
    </div>
  )
}

const TABS = ['play', 'profiles', 'catalog', 'install', 'community', 'settings', 'yours', 'review', 'modding'] as const
type Tab = (typeof TABS)[number]
// The bottom menu: named by what you do there (the ids stay as they were: links and saved places use them).
const TAB_LABEL: Record<Tab, string> = { play: 'Start', profiles: 'Playsets', catalog: 'Mods', install: 'Game check', community: 'Community', settings: 'Settings', yours: 'Your mods', review: 'Review', modding: 'Modding' }
const TAB_ICON: Record<Tab, string> = { play: '⌂', profiles: '❖', catalog: '▦', install: '⚑', community: '✶', settings: '⚙', yours: '✦', review: '⚖', modding: '⚒' }
const MENU_ORDER: Tab[] = ['play', 'profiles', 'catalog', 'install', 'community', 'yours', 'review', 'modding', 'settings']

/** "Continue": the playset played or opened last (ProfilesView keeps it in localStorage). */
function ContinueButton({ onOpen }: { onOpen(id: string): void }) {
  const [last, setLast] = useState<{ id: string; name: string } | null>(null)
  useEffect(() => {
    const read = () => {
      const id = localStorage.getItem('lastProfile')
      if (!id) return setLast(null)
      void window.api.listProfiles().then((ps) => { const p = ps.find((x) => x.id === id); setLast(p ? { id: p.id, name: p.name } : null) }, () => {})
    }
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [])
  if (!last) return null
  // The name opens the playset; ▶ Play opens it and starts the game (sessionStorage playNow, like the start page).
  return (
    <div className="cont">
      <div className="cont-name" title={`${last.name} – ${t('Open this playset')}`} onClick={() => onOpen(last.id)}><small>{t('Continue')}</small><b>{last.name}</b></div>
      <button className="btn primary play" title={t('Start the game with this playset')} onClick={() => { playNow(last.id); onOpen(last.id) }}>▶ {t('Play')}</button>
    </div>
  )
}

/**
 * The menu bar's entries differ from player to player (Your mods, Review, Modding) and from look to look: what does not fit
 * goes step by step (`data-fit`): the playset's name, the words of Bug and Support, the words of the tabs.
 */
function menuFit(nav: HTMLElement | null) {
  if (!nav) return
  const over = () => {
    const right = nav.getBoundingClientRect().right + 1
    return [...nav.querySelectorAll('.right > *, .right .play')].some((e) => e.getBoundingClientRect().right > right)
  }
  const fit = () => { for (let level = 0; level <= 3; level++) { nav.dataset.fit = String(level); if (!over()) return } }
  const sizes = new ResizeObserver(fit)
  sizes.observe(nav)
  const entries = new MutationObserver(fit) // a tab or the playset's name came or went
  entries.observe(nav, { childList: true, subtree: true, characterData: true })
  const look = new MutationObserver(fit)
  look.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  void document.fonts.ready.then(fit)
  return () => { sizes.disconnect(); entries.disconnect(); look.disconnect() }
}

export function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [scan, setScan] = useState<GameScan | null>(null)
  const [rules, setRules] = useState<UserRule[]>([])
  const [settings, setSettings] = useState<Settings>({})
  // Statistics go out only once the real settings are read (a player who turned them off sends nothing, not even once).
  const [settingsRead, setSettingsRead] = useState(false)
  const settingsRef = useRef<Settings>({})
  settingsRef.current = settings
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useNavState<Tab>('tab', () => {
    const h = location.hash.slice(1).split('-')[0] // e.g. #profiles-order
    return (TABS as readonly string[]).includes(h) ? (h as Tab) : 'play'
  })
  const [focus, setFocus] = useState<AppData['focus']>(null)
  // Maintainers (a working GitHub token in Settings) get the Review tab with what waits for a decision.
  const [maintainer, setMaintainer] = useState<boolean | null>(null) // null while unknown
  const [maintainerUser, setMaintainerUser] = useState<AppData['maintainerUser']>(null)
  const [exaltedPreview] = useExaltedPreview()
  // Mod authors (an author key in Settings) get the "Your mods" tab.
  const [author, setAuthor] = useState<AuthorStatus | null>(null)
  const [openAuthorId, setOpenAuthorId] = useNavState<string | null>('author', null)
  const look = useLook()
  const openProfile = useCallback<AppData['openProfile']>((target, view) => {
    // The editor opens at the step named in the address (#profiles-install).
    location.hash = view ? `profiles-${view}` : 'profiles'
    setFocus({ ...target, at: Date.now() })
    setTab('profiles')
  }, [])
  const [openModId, setOpenModId] = useNavState<string | null>('mod', null)
  useBackForwardKeys()
  const [contributing, setContributing] = useState<ContributeRequest | null>(null)
  const [blurImages, setBlurImages] = useState(() => localStorage.getItem('blurImages') === '1')
  const { notices, notify, dismiss } = useNotices()
  // News comes with a rat in the Warpstone look.
  const news = notices.filter((n) => n.kind === 'news').length
  const newsBefore = useRef(0)
  useEffect(() => { if (news > newsBefore.current) warp('news'); newsBefore.current = news }, [news])
  // The request for a tip, after a clean game session (see the game-exit handler below).
  const [supportAsk, setSupportAsk] = useState<{ ask: SupportAsk; ranMs: number } | null>(null)
  const [bugOpen, setBugOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [nameless, setNameless] = useState<SharedRecord[] | null>(null)
  useEffect(() => {
    const open = () => setBugOpen(true)
    window.addEventListener(OPEN_BUG_EVENT, open)
    return () => window.removeEventListener(OPEN_BUG_EVENT, open)
  }, [])
  // The new look is offered once (look.tsx, mocks/g6_look_popup.png).
  const [offerLook, setOfferLook] = useState(() => !lookOffered())
  const [greeting, setGreeting] = useState(greetingIsDue)
  const supporterRef = useRef<boolean | null>(null)
  const askSupport = useCallback((ranMs: number, repaired: string[]) => {
    const state = readSupport()
    const ask = supportDue(Date.now(), state, supporterRef.current, repaired, !!localStorage.getItem(SUPPORT_ASKED))
    if (!ask) return
    try { localStorage.setItem(SUPPORT_STATE, JSON.stringify(supportAsked(Date.now(), state, ask))) } catch { return } // without storage it could come again and again: better not at all
    setSupportAsk({ ask, ranMs })
  }, [])
  const [tabCounts, setTabCounts] = useState<Partial<Record<Tab, { n: number; error?: boolean; title: string }>>>({})
  const setTabCount = useCallback<AppData['setTabCount']>((tb, c) => setTabCounts((m) => {
    if (!c && !m[tb]) return m
    if (c && m[tb]?.n === c.n && m[tb]?.error === c.error && m[tb]?.title === c.title) return m
    const next = { ...m }
    if (c) next[tb] = c
    else delete next[tb]
    return next
  }), [])
  const [scripts, setScripts] = useState<ScriptReport | null>(null)
  const [reportFor, setReportFor] = useState<number | null>(null)
  const [crashFor, setCrashFor] = useState<LastRun | null>(null)

  useEffect(() => {
    const check = () => window.api.maintainerStatus().then((s) => {
      setMaintainer(s.ok)
      setMaintainerUser(s.ok && s.login ? { login: s.login, avatar: s.avatar } : null)
      if (s.ok) window.api.reviewList().then((all) => all.filter((i) => !i.listed)).then((l) => setTabCount('review', l.length ? { n: l.length, title: t('{n} waiting for review', { n: l.length }) } : null), () => {})
      else setTabCount('review', null)
    }, () => setMaintainer(false))
    void check()
    window.addEventListener('maintainer-changed', check)
    return () => window.removeEventListener('maintainer-changed', check)
  }, [setTabCount])
  // The supporter look: unlocked by a code (Settings → Look → Redeem a code), checked at start and every six hours. When
  // the code moved to another PC, the look goes back to the default here and says why.
  const [supporter, setSupporter] = useState<boolean | null>(null)
  supporterRef.current = supporter
  const refreshSupporter = useCallback(() => {
    window.api.supporterStatus().then((s) => {
      setSupporter(s.active)
      if (s.movedAway && readLook() === 'astrolabe') notify({ id: 'supporter-moved', kind: 'info', text: t('The Astrolabe look is now active on another PC; this one is back to Steel & Ember.') })
    }, () => setSupporter(false))
  }, [notify])
  useEffect(() => {
    refreshSupporter()
    const timer = setInterval(refreshSupporter, 6 * 3600 * 1000)
    return () => clearInterval(timer)
  }, [refreshSupporter])
  useEffect(() => {
    if (look === 'astrolabe' && supporter === false && maintainer === false) setLook('bronze')
  }, [look, supporter, maintainer])
  useEffect(() => {
    // Without an author key, the look stays only for a maintainer (as a preview); wait until both are known.
    if (look === 'exalted' && author && !author.ok && !author.hasKey && maintainer === false) setLook('bronze')
  }, [look, author, maintainer])
  useEffect(() => {
    const check = () => window.api.authorStatus().then(setAuthor, () => setAuthor(null))
    void check()
    window.addEventListener('author-changed', check)
    return () => window.removeEventListener('author-changed', check)
  }, [])

  const rescan = useCallback(() => {
    window.api.scanGame().then(setScan, (e) => setError(String(e)))
  }, [])

  useEffect(() => {
    window.api.getCatalog().then(setCatalog, (e) => setError(String(e)))
    window.api.listRules().then(setRules)
    window.api.getSettings().then((s) => { setSettings(s); setSettingsRead(true) })
    rescan()
  }, [rescan])

  // Players keep Steam anywhere: when the game is not found by itself, they point at it, here or where mods are installed.
  const chooseGame = useCallback(async () => {
    const r = await window.api.pickGame()
    if (!r) return
    if (!r.found) { notify({ id: 'no-game', kind: 'error', timeout: 0, text: t('There is no Total War: WARHAMMER III in that folder.'), actions: [{ label: t('Choose another folder…'), run: () => void chooseGameRef.current() }] }); return }
    const next = { ...(await window.api.getSettings()), gamePath: r.found }
    await window.api.saveSettings(next)
    setSettings(next)
    dismiss('no-game')
    rescan()
  }, [notify, dismiss, rescan])
  const chooseGameRef = useRef(chooseGame)
  chooseGameRef.current = chooseGame
  const noGame = !!scan && !scan.gamePath
  useEffect(() => {
    if (noGame) notify({ id: 'no-game', kind: 'info', timeout: 0, text: t('The app did not find your game, so it cannot see which mods you have.'), actions: [{ label: t('Choose the game folder…'), run: () => void chooseGameRef.current() }] })
    else dismiss('no-game')
  }, [noGame, notify, dismiss])

  // The catalog is asked for again every two hours while the app stays open (main decides when it is due); a newer one
  // replaces the current one quietly.
  const generatedAt = catalog?.generatedAt
  useEffect(() => {
    if (!generatedAt) return
    const look = () => void window.api.refreshCatalog(generatedAt).then((c) => c && setCatalog(c), () => {})
    const timer = setInterval(look, 10 * 60 * 1000)
    window.addEventListener('focus', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', look)
    }
  }, [generatedAt])

  useEffect(() => localStorage.setItem('blurImages', blurImages ? '1' : '0'), [blurImages])

  // Script errors of the last game start: counted on the Installation tab, read again when a game the app started closes.
  useEffect(() => {
    window.api.scriptReport().then(setScripts, () => setScripts(null))
  }, [scan])
  // Errors the catalog knows as harmless are shown on the Installation tab but not counted.
  const catalogRef = useRef<Catalog | null>(null)
  catalogRef.current = catalog
  const realFailures = (failed: ScriptReport['failed']) => failed.filter((f) => !catalogRef.current || !harmlessNote(catalogRef.current, f))
  useEffect(() => {
    const n = groupFailures(realFailures(scripts?.failed ?? [])).length
    setTabCount('install', n ? { n, error: true, title: tn(n, 'Script errors in {n} mod at the last game start', 'Script errors in {n} mods at the last game start') } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scripts, catalog, setTabCount])
  // Outdated mods the app replaced in the player's playsets (shared/replaced.ts), once each; it needs to know what is installed.
  useEffect(() => {
    if (!catalog || !scan?.gamePath) return
    let stop = false
    void window.api.listProfiles().then((profiles) => {
      let seen: string[] = []
      try { seen = JSON.parse(localStorage.getItem('replacedSeen') ?? '[]') } catch { /* starts empty */ }
      const found = profiles.flatMap((p) => (p.replaced ?? []).map((r) => ({ ...r, p, id: `${p.id}|${r.from}` }))).filter((r) => !seen.includes(r.id))
      if (stop || !found.length) return
      localStorage.setItem('replacedSeen', JSON.stringify([...seen, ...found.map((r) => r.id)]))
      window.dispatchEvent(new Event(PLAYSETS_CHANGED))
      const name = (key: string) => catalog.mods.find((m) => `mod:${m.id}` === key)?.name ?? key
      const mods = [...new Set(found.map((r) => r.from))]
      for (const from of mods.slice(0, 3)) {
        const all = found.filter((r) => r.from === from)
        const vars = { old: name(from), mod: name(all[0].to), playsets: [...new Set(all.map((r) => r.p.name))].join(', ') }
        notify({
          kind: 'news', timeout: 0,
          text: t('{old} is outdated. {mod} takes its place in {playsets}.', vars),
          actions: [{ label: t('See the mod'), run: () => setOpenModId(all[0].to.slice(4)) }]
        })
      }
    }).catch(() => {})
    return () => { stop = true }
  }, [catalog, scan, notify])
  // News about the player's own setups, contributions and flags (votes, players who use a setup, accepted or retired):
  // one card each, once per change, a few at most; the catalog brings the numbers, so it runs when a catalog is loaded.
  useEffect(() => {
    if (!catalog) return
    let stop = false
    void (async () => {
      const [shared, contributions, profiles, seen] = await Promise.all([
        window.api.listShared(), window.api.listContributions(), window.api.listProfiles(), window.api.newsSeen()
      ])
      const urls = contributions.flatMap((c) => (c.url ? [c.url] : []))
      const statuses = urls.length ? await window.api.contributionStatus(urls).catch(() => ({})) : {}
      const flagged = Object.fromEntries(profiles.flatMap((p) => Object.entries(p.flagged ?? {})))
      const r = newsFor(catalog, shared, contributions, statuses, flagged, seen)
      if (stop) return
      // A new version an author entered for a mod in one of the player's profiles (Your mods → New version…).
      const inProfiles = new Set(profiles.flatMap((p) => [
        ...(templateOf(catalog, p.presetId)?.entries ?? []).flatMap((e) => (e.target && 'mod' in e.target ? [e.target.mod] : [])),
        ...p.extras.flatMap((k) => (k.startsWith('mod:') ? [k.slice(4)] : []))
      ]))
      let seenUpdates: Record<string, string> = {}
      try { seenUpdates = JSON.parse(localStorage.getItem('authorUpdatesSeen') ?? '{}') } catch { /* starts empty */ }
      const u = updateNews(catalog, inProfiles, seenUpdates)
      localStorage.setItem('authorUpdatesSeen', JSON.stringify(u.seen))
      for (const n of u.news.slice(0, 3)) {
        notify({ kind: 'news', timeout: 0, text: n.text, actions: [{ label: t('See the mod'), run: () => setOpenModId(n.mod) }] })
      }
      // New mods and versions from the player's subscriptions (Community → ★ Subscriptions): once each; the first run
      // only remembers what there is.
      let seenSubs: SubNewsSeen | null = null
      try { const v = localStorage.getItem('subNewsSeen'); const p = v ? JSON.parse(v) : null; seenSubs = p?.mods ? p : null } catch { /* starts empty */ }
      let subs: Subscription[] = []
      try { const p = JSON.parse(localStorage.getItem('subscriptions') ?? '[]'); subs = Array.isArray(p) ? p : [] } catch { /* none */ }
      const sn = subscriptionNews(catalog, subs, new Date().toISOString().slice(0, 10), seenSubs)
      if (subs.length || seenSubs) localStorage.setItem('subNewsSeen', JSON.stringify(sn.seen))
      for (const n of sn.news.slice(0, 3)) {
        notify({ kind: 'news', timeout: 0, text: n.text, actions: [{ label: t('See the mod'), run: () => setOpenModId(n.mod) }] })
      }
      await window.api.saveNewsSeen(r.seen)
      for (const n of r.news.slice(0, 3)) {
        notify({
          kind: 'news', timeout: 0, text: n.text,
          actions: [{
            label: n.to === 'setups' ? t('See your setups') : n.to === 'collections' ? t('See your collections') : t('See your contributions'),
            run: () => {
              openPlace({ tab: 'community', 'community.view': n.to === 'setups' ? 'playsets' : n.to === 'collections' ? 'collections' : 'contributions' })
            }
          }]
        })
      }
    })().catch(() => {})
    return () => { stop = true }
  }, [catalog, notify])
  // Who helped translate the app and gave no name: told once, when their language is in the app, that they can.
  useEffect(() => {
    void uncredited().then((l) => l && notify({
      kind: 'news', timeout: 0, text: t('Your translation into {language} is in the app – thank you! If you like, players see your name with it.', { language: l.name }),
      actions: [{ label: t('Add my name'), run: () => { sessionStorage.setItem('settingsAt', 'language'); setTab('settings') } }]
    })).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Who shared a playset without a name: told once, when players see it, that their name can stand there.
  const hasCatalog = !!catalog
  useEffect(() => {
    if (!catalog) return
    void namelessShares(catalog).then((open) => open.length && notify({
      kind: 'news', timeout: 0, text: t('Players see “{name}” as shared by “A player”. Do you want your name there?', { name: open[open.length - 1].name }),
      actions: [{ label: t('Add my name'), run: () => setNameless(open) }]
    })).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCatalog])
  // App updates. The installed app (and the AppImage) downloads a new version by itself and installs it when it closes;
  // a card offers to restart now. Where it cannot (portable exe) or the player turned it off: a card with the download
  // page (asked at most daily).
  useEffect(() => window.api.onUpdateReady((u) => notify({
    id: 'update-ready',
    kind: 'info',
    timeout: 0,
    text: t('Version {v} is ready. It installs when you close the app.', { v: u.version }),
    actions: [{ label: t('Restart now'), run: () => void window.api.installUpdate() }]
  })), [notify])
  useEffect(() => {
    if (!settingsRead) return
    void window.api.autoUpdate().then((auto) => {
      if (auto) return
      return window.api.appUpdate().then((u) => u && notify({
        kind: 'info',
        timeout: 0,
        text: t('Version {v} of WH3 Lewd Mod Manager is out.', { v: u.version }),
        actions: [{ label: t('Open download page'), run: () => void window.api.openExternal(u.url) }]
      }))
    }).catch(() => {})
  }, [notify, settingsRead])
  // A start that stopped while the game loaded its database: the game's report names the pack; the card names the mod of
  // the profile it belongs to and whether it came after the last start that worked (mocks/e1_crash_card.png). A start
  // that got to the main menu (the script log was written) becomes the profile's last good start.
  // The game's folder and the catalog as they are now, for the card after a stop (the listener is set up once).
  const recipesRef = useRef<CommunityRecipe[]>([])
  const rulesRef = useRef<{ id: string }[]>([])
  const gameRef = useRef<{ scan: GameScan | null; index: CatalogIndex | null }>({ scan: null, index: null })
  useEffect(() => window.api.onGameExited(async ({ startedAt, dbStop }) => {
    const snap = await window.api.lastLaunch().catch(() => null)
    if (!snap || snap.at !== startedAt) return
    const profileId = snap.profile.id
    if (!dbStop) {
      clearDbStop(profileId) // the game got past its database this time
      const s = await window.api.scriptReport().catch(() => null)
      const menu = !!s?.written && s.written >= startedAt
      if (menu) saveGoodStart(profileId, snap.entries.map((e) => e.key))
      saveLastStart(profileId, { at: startedAt, menu })
      return
    }
    saveLastStart(profileId, { at: startedAt, menu: false })
    // A pack the app had repaired and the game still stopped on has more faults: no more repair for this version of it.
    const repaired = gameRef.current.scan?.packs.filter((p) => p.repaired && !dbStop.rules?.length && dbStop.pack && p.file.toLowerCase() === repairedName(dbStop.pack).toLowerCase()) ?? []
    if (repaired.length) void window.api.repairFailed(repaired.map((p) => p.path)).then(rescan)
    const fix = repaired.find((p) => p.recipe?.by)?.recipe
    if (fix) notify({
      id: `fix-failed:${fix.id}`, kind: 'info', timeout: 0, text: t('The game still stopped, although the community fix by {name} was loaded. Tell others?', { name: fix.by! }),
      actions: [{ label: `▼ ${t('It doesn’t work')}`, run: () => void rateRecipe(notify, fix.id, false, 'start') }, { label: t('Not now'), run: () => {} }]
    })
    const mark = { ...markFor(dbStop, profileId, snap.entries, lastGoodStart(profileId)), ...(repaired.length ? { repaired: true } : {}) }
    saveDbStop(mark)
    const show = () => openProfile({ profile: profileId }, 'order')
    // The pack the game named is an old copy in the data folder (Gorak: the LoversLab Compendium next to the Workshop
    // one): moving it away is the fix.
    const { scan: now, index: ix } = gameRef.current
    const named = dbStop.pack && now && ix ? staleDataPacks(ix, now.packs).find((w) => w.pack.file.toLowerCase() === dbStop.pack!.toLowerCase()) : undefined
    const compare = named ? toCompare(ix!, [named], now!.packs).map((p) => p.path) : []
    const hashes = compare.length ? await window.api.hashPacks(compare).catch(() => ({} as Record<string, string>)) : {}
    const old = named && localCopies(ix!, [named], now!.packs, hashes, false, {})[0].state !== 'same' ? named : undefined // the Workshop's very file is no old copy
    if (old) {
      const mod = old.modId ? ix!.mods.get(old.modId)?.name : undefined
      notify({
        id: `dbstop:${profileId}`,
        kind: 'error',
        timeout: 0,
        text: (
          <>
            <b>{t('The game stopped while loading.')}</b>{' '}
            {mod
              ? t('It named {pack}, an old copy of “{mod}” in the game’s data folder. It loads instead of the current version.', { pack: old.pack.file, mod })
              : t('It named {pack}, an old copy in the game’s data folder. It loads instead of the current version.', { pack: old.pack.file })}
          </>
        ),
        actions: [
          {
            label: t('Move it to a backup folder and play'),
            run: () => void window.api.backupPacks([old.pack.path]).then((r) => {
              if (!r.moved.length) { notify({ kind: 'error', text: t('Nothing was moved.') }); return }
              clearDbStop(profileId)
              playNow(profileId, r.moved)
              rescan()
              show()
            })
          },
          { label: t('Show the list'), run: show }
        ]
      })
      return
    }
    notify({
      id: `dbstop:${profileId}`,
      kind: 'error',
      timeout: 0,
      text: (
        <>
          <b>{t('The game stopped while loading.')}</b>{' '}
          {mark.name
            ? t('Its database check failed on {pack} (“{mod}”) in {playset}.', { pack: dbStop.pack ?? '', mod: mark.name, playset: snap.profile.name })
            : t('Its database check failed on {pack}, a pack that is not in “{playset}”.', { pack: dbStop.pack ?? '', playset: snap.profile.name })}
          {mark.rules?.length ? ` ${t('A rule changed this table: you can turn it off at the mod in the load order.')}` : ''}
          {mark.repaired ? ` ${t('The app had repaired it for 9.0, but it has more faults.')}` : mark.added ? ` ${t('You switched it on after the last start that worked.')}` : ''}
        </>
      ),
      actions: mark.key
        ? [
            { label: t('Switch it off and play again'), run: () => { saveDbStop({ ...mark, act: 'off-play' }); show() } },
            { label: t('Show it in the list'), run: show }
          ]
        : [{ label: t('Show the list'), run: show }]
    })
  }), [notify, openProfile, rescan])

  useEffect(() => window.api.onGameExited(async ({ startedAt, ranMs, code, dbStop, end }) => {
    const s = await window.api.scriptReport().catch(() => null)
    setScripts(s)
    const reached = !!s?.written && s.written >= startedAt // else the game did not get far enough to write its log
    const real = reached ? realFailures(s.failed) : []
    // How this run went, for Game check and the crash report: what is new since the playset last ran without a crash.
    const snap = await window.api.lastLaunch().catch(() => null)
    let run: LastRun | null = null
    if (snap?.at === startedAt) {
      void rememberCampaigns(snap.profile.id, startedAt)
      const mods = runMods(snap.entries, gameRef.current.scan?.packs ?? [])
      const good = goodRun(snap.profile.id)
      run = {
        at: startedAt, ranMs, ...(end ? { end } : {}), profile: snap.profile, game: { version: snap.game.version, build: snap.game.build }, mods,
        ...(snap.rules?.length ? { rules: snap.rules.map((x) => x.what || x.id) } : {}), ...(dbStop ? { stop: dbStopLine(dbStop) } : {}),
        ...(real.length ? { scriptErrors: groupFailures(real).length, scriptMods: groupFailures(real).map((g) => ({ packs: g.packs, line: g.lines[0]?.line ?? '' })) } : {}), ...(good ? { since: good.at, fresh: freshSince(mods, good) } : {})
      }
      saveLastRun(run)
      if (!end && !dbStop && code === 0 && reached && ranMs >= GOOD_RUN_MS) saveGoodRun(snap.profile.id, { at: startedAt, mods })
    }
    // A crash without a script error (Mia, 2026-12-23: in a battle) said "Game closed. No script errors." in green.
    if (end && !real.length) {
      if (dbStop) return // its own card names the pack
      const r = run
      const fresh = r?.fresh ?? []
      notify({
        id: 'crash', kind: 'error', timeout: 0, title: end === 'crash' ? skaven(t('The game crashed'), t('Broken-broken! The game crashed, not our fault')) : t('The game did not close normally'),
        text: (
          <>
            {r ? t('After {time}, without a hint which mod it was.', { time: ranText(r) }) : t('It left no hint which mod it was.')}
            {fresh.length > 0 && (
              <ul className="crash-new">
                <li className="muted">{t('New since it last ran without a crash:')}</li>
                {fresh.slice(0, 4).map((f) => <li key={f.key}><b>{f.name}</b> <span className="muted">{freshText(f)}</span></li>)}
                {fresh.length > 4 && <li className="muted">{t('…and {n} more', { n: fresh.length - 4 })}</li>}
              </ul>
            )}
          </>
        ),
        actions: r ? [
          { label: t('Copy for Discord'), primary: true, run: () => {
            const c = catalogRef.current
            if (c) void crashText({ catalog: c, scan: gameRef.current.scan }, r).then((x) => navigator.clipboard.writeText(x))
              .then(() => notify({ kind: 'done', text: t('Copied. Paste it on Discord and say what you did last.') }), () => setCrashFor(r))
          } },
          { label: t('Crash report…'), run: () => setCrashFor(r) }
        ] : []
      })
      return
    }
    if (!reached) return
    if (!real.length) {
      const known = s.failed.length - real.length
      notify({ kind: 'done', text: known ? tn(known, 'Game closed. No script errors, only {n} known harmless message.', 'Game closed. No script errors, only {n} known harmless messages.') : t('Game closed. No script errors.') })
      return
    }
    const n = groupFailures(real).length
    // Stays until closed: the player is often still away from the screen when the game closes.
    notify({
      kind: 'error',
      timeout: 0,
      text: tn(n, 'Game closed. Script errors in {n} mod.', 'Game closed. Script errors in {n} mods.'),
      actions: [
        // The first real error: a message the catalog knows as harmless (DCH writes dozens) may stand before it in the log.
        { label: t('Report to the modder…'), run: () => { setTab('install'); setReportFor(Math.max(0, s.failed.indexOf(real[0]))) } },
        { label: t('Details'), run: () => setTab('install') }
      ]
    })
  }), [notify])

  // A co-op test (Coop.tsx): its questions come when the game closes and a co-op campaign was played.
  const [coopAfter, setCoopAfter] = useState<string | null>(null)
  useEffect(() => window.api.onGameExited(async ({ coop }) => { if (coop && (await window.api.coopPlayed(coop).catch(() => null))) setCoopAfter(coop) }), [])

  // After a real session (20 minutes or more), one question per profile and day: did it work? The answer counts for
  // the template or shared setup the profile is based on (relay /vote; shown on the Play page after the daily update).
  useEffect(() => window.api.onGameExited(async ({ startedAt, ranMs, code }) => {
    if (ranMs < 20 * 60 * 1000) return
    // A clean session: the game quit normally (exit code 0), got far enough to write its log, and no mod failed in it. Only
    // then the request for a tip may come – after "It worked" when the question is asked, else right away.
    const s = await window.api.scriptReport().catch(() => null)
    const clean = code === 0 && !!s?.written && s.written >= startedAt && !realFailures(s.failed).length
    const snap = await window.api.lastLaunch().catch(() => null)
    const thanks = () => { if (clean) askSupport(ranMs, snap?.repaired ?? []) }
    if (!snap?.template?.id || snap.template.id === EMPTY_ID) return thanks() // a list of their own: nobody else plays it
    const asked = `asked:${snap.profile.id}:${new Date().toISOString().slice(0, 10)}`
    try {
      if (localStorage.getItem(asked)) return thanks()
      localStorage.setItem(asked, '1')
    } catch { /* without storage it may ask twice a day */ }
    // Community fixes the profile uses get the same answer (shown with the fix on the mod's Play page).
    const fixes = Object.values((await window.api.listProfiles().catch(() => [])).find((p) => p.id === snap.profile.id)?.fixes ?? {})
    const vote = (worked: boolean, reason?: 'start' | 'campaign' | 'content' | 'other') => {
      for (const f of fixes) void window.api.sendVote({ setup: f, worked, reason })
      return window.api.sendVote({ setup: snap.template.id, worked, reason }).then((r) => notify({ kind: r.ok ? 'done' : 'error', text: r.message }))
    }
    const why = () => notify({
      kind: 'info', timeout: 0, text: t('What went wrong?'),
      actions: [
        { label: t('Crash at start'), run: () => void vote(false, 'start') },
        { label: t('Crash in the campaign'), run: () => void vote(false, 'campaign') },
        { label: t('Content missing or broken'), run: () => void vote(false, 'content') },
        { label: t('Other'), run: () => void vote(false, 'other') }
      ]
    })
    notify({
      kind: 'info', timeout: 0,
      text: t('Did “{playset}” work for you? Your answer counts for “{list}” for other players.', { playset: snap.profile.name, list: snap.template.name }),
      actions: [
        { label: `▲ ${t('It worked')}`, run: () => { void vote(true); thanks() } },
        { label: `▼ ${t('It didn’t')}`, run: why },
        { label: t('Not now'), run: () => {} }
      ]
    })
  }), [notify, askSupport])

  // A community fix is rated by itself, apart from the playset: after a real session each one that was loaded is asked about, until it has an
  // answer (Modding → Recipes changes it later).
  useEffect(() => window.api.onGameExited(async ({ startedAt, ranMs, dbStop }) => {
    if (ranMs < 20 * 60 * 1000 || dbStop) return
    const snap = await window.api.lastLaunch().catch(() => null)
    if (!snap || snap.at !== startedAt) return
    for (const id of snap.recipes ?? []) {
      const r = recipesRef.current.find((x) => x.id === id)
      if (!r || voteOf(id)) continue
      const why = () => notify({
        id: `rate:${id}`, kind: 'info', timeout: 0, text: t('What went wrong?'),
        actions: [
          { label: t('Crash at start'), run: () => void rateRecipe(notify, id, false, 'start') }, { label: t('Crash in the campaign'), run: () => void rateRecipe(notify, id, false, 'campaign') },
          { label: t('Content missing or broken'), run: () => void rateRecipe(notify, id, false, 'content') }, { label: t('Other'), run: () => void rateRecipe(notify, id, false, 'other') }
        ]
      })
      notify({
        id: `rate:${id}`, kind: 'info', timeout: 0, text: t('Does {mod} work with the community fix by {name}? Your answer decides whether others are offered it.', { mod: r.modName, name: r.by }),
        actions: [{ label: `▲ ${t('It works')}`, run: () => void rateRecipe(notify, id, true) }, { label: `▼ ${t('It doesn’t')}`, run: why }, { label: t('Not now'), run: () => {} }]
      })
    }
    // The same for a shared rule that took something out of its mods; one at a time.
    const rule = (snap.rules ?? []).find((r) => rulesRef.current.some((x) => x.id === r.id) && !ruleVoteOf(r.id))
    if (rule) {
      const no = () => notify({
        id: `rate-rule:${rule.id}`, kind: 'info', timeout: 0, text: t('What went wrong?'),
        actions: [
          { label: t('Crash at start'), run: () => void rateRule(notify, rule.id, false, 'start') }, { label: t('Crash in the campaign'), run: () => void rateRule(notify, rule.id, false, 'campaign') },
          { label: t('It still looks wrong'), run: () => void rateRule(notify, rule.id, false, 'content') }, { label: t('Other'), run: () => void rateRule(notify, rule.id, false, 'other') }
        ]
      })
      notify({
        id: `rate-rule:${rule.id}`, kind: 'info', timeout: 0, text: t('A rule by {name} was used: “{what}” Does it work for you?', { name: rule.by, what: rule.what }),
        actions: [{ label: `▲ ${t('It works')}`, run: () => void rateRule(notify, rule.id, true) }, { label: `▼ ${t('It doesn’t')}`, run: no }, { label: t('Not now'), run: () => {} }]
      })
    }
  }), [notify])

  const saveRules = useCallback((next: UserRule[]) => {
    setRules(next)
    void window.api.saveRules(next)
  }, [])

  // The user's own rules are merged into the catalog, so every view (profiles, options, load order) respects them.
  recipesRef.current = catalog?.recipes ?? []
  rulesRef.current = catalog?.rules ?? []
  const effective = useMemo(() => (catalog ? withUserRules(withoutSolved(catalog), rules) : null), [catalog, rules])
  const index = useMemo(() => (effective ? buildIndex(effective) : null), [effective])
  gameRef.current = { scan, index }
  // The statistics' public numbers fresh from the relay every two hours (the catalog brings them once a day).
  const [liveStats, setLiveStats] = useState<Catalog['stats'] | null>(null)
  useEffect(() => {
    if (!settingsRead || !statsOn(settings)) { setLiveStats(null); return }
    const get = () => void window.api.statsPublic().then(setLiveStats).catch(() => {})
    get()
    const timer = setInterval(get, 2 * 60 * 60 * 1000 + 60_000)
    return () => clearInterval(timer)
  }, [settingsRead, settings.stats])
  // The relay's numbers are fresher; what it does not send (an older relay without the days) stays the catalog's.
  const withStats = useMemo(() => (effective && liveStats ? { ...effective, stats: { ...effective.stats, ...liveStats } as Catalog['stats'] } : effective), [effective, liveStats])

  // Anonymous statistics (shared/stats.ts, mocks/stats1–7). A clean session of an hour or more – quit normally, got to
  // the main menu, no mod failed – notes what it played for the next daily send.
  const effRef = useRef<Catalog | null>(null)
  effRef.current = effective
  useEffect(() => window.api.onGameExited(async ({ startedAt, ranMs, code, dbStop }) => {
    if (ranMs < PLAYED_MS || code !== 0 || dbStop || !statsOn(settingsRef.current)) return
    const s = await window.api.scriptReport().catch(() => null)
    if (!s?.written || s.written < startedAt || realFailures(s.failed).length) return
    const snap = await window.api.lastLaunch().catch(() => null)
    const cat = effRef.current
    const ix = gameRef.current.index
    if (!snap || snap.at !== startedAt || !cat || !ix) return
    const p = playedFrom(cat, ix, snap.entries.map((e) => e.key))
    if (p.mods.length) void window.api.statsNote({ played: { game: snap.game.version ?? '', ...p } })
  }), [])
  // Once a day: that the app was used, with what collected since and the Workshop items the catalog does not know.
  useEffect(() => {
    if (!settingsRead || !index || !scan || !statsOn(settings)) return
    void window.api.listProfiles()
      .then((profiles) => window.api.statsDaily({ game: scan.gameVersion ?? '', lang: settings.language || 'en', gaps: gapsFrom(index, scan.packs, profiles) }))
      .catch(() => {})
  }, [settingsRead, index, scan, settings.stats, settings.language])
  // Told once (mocks/stats1): what is counted; "Learn more" opens Settings → Statistics, where it can be turned off.
  useEffect(() => {
    if (!settingsRead || !statsOn(settings)) return
    try {
      if (localStorage.getItem(STATS_TOLD)) return
      localStorage.setItem(STATS_TOLD, new Date().toISOString().slice(0, 10))
    } catch { return }
    notify({
      id: 'stats-told', kind: 'info', timeout: 0,
      text: (
        <>
          <b>{t('The app now counts a few things anonymously')}</b>{' – '}
          {t('so everyone can see how many players had a list running for an hour without a crash, broken downloads get fixed faster and missing Workshop mods find their way into the catalog.')}
          <br /><span className="small muted">{t('No name, no Steam account, no folders, no clicks. Numbers only show from 5 players on.')}</span>
        </>
      ),
      actions: [
        { label: t('Okay'), run: () => {} },
        { label: t('Learn more'), run: () => { sessionStorage.setItem('settingsAt', 'stats'); setTab('settings') } }
      ]
    })
  }, [settingsRead])

  // After an update: what changed since the version this player had – every version they skipped (mocks/cl1).
  useEffect(() => {
    void window.api.appVersion().then((v) => {
      const entries = unseenChanges(v)
      if (!entries.length) return
      notify({
        id: 'whats-new', kind: 'news', timeout: 0,
        text: <WhatsNew entries={entries} />,
        actions: [
          { label: t('All changes'), run: () => { sessionStorage.setItem('settingsAt', 'catalog'); setTab('settings') } },
          { label: t('Okay'), run: () => {} }
        ]
      })
    }).catch(() => {})
  }, [])

  // Names for Workshop items the catalog does not know, asked once per item from the Steam client.
  const [workshopDetails, setWorkshopDetails] = useState<AppData['workshopDetails']>({})
  useEffect(() => {
    if (!scan || !index) return
    const ids = [...new Set(scan.packs.filter((p) => p.steamId && !index.bySteamId.has(p.steamId)).map((p) => p.steamId!))]
    if (ids.length) window.api.workshopDetails(ids).then(setWorkshopDetails, () => {})
  }, [scan, index])

  // Files dropped anywhere are installed; an open profile switches them on (see OwnMods).
  // The overlay goes away on its own: dragover keeps firing while files are over the window, so once it stops (the drag
  // left the window, was cancelled with Esc or dropped elsewhere) the overlay hides. dragleave alone misses those cases.
  const [dragging, setDragging] = useState(false)
  const dragTimer = useRef<number | undefined>(undefined)
  const endDrag = () => { window.clearTimeout(dragTimer.current); setDragging(false) }
  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    endDrag()
    const paths = [...e.dataTransfer.files].map((f) => window.api.pathForFile(f)).filter(Boolean)
    if (!paths.length) return
    notify({ id: 'drop', kind: 'info', text: t('Installing…'), timeout: 0 })
    const r = await window.api.installPaths(paths)
    notify({ id: 'drop', kind: r.ok ? 'done' : 'error', text: r.message })
    if (r.ok) {
      rescan()
      announceInstalled({ packs: r.packs })
    }
  }

  // The title bar stays while loading or after an error, so the window can always be moved and closed.
  if (error) return <div className="app"><TitleBar /><div className="fatal">{t('Could not start: {error}', { error })}</div></div>
  if (!effective || !index) return <div className="app"><TitleBar /><div className="loading">{skaven(t('Loading catalog…'), t('Scurry-scurry! Loading catalog…'))}</div></div>

  // The Exalted look belongs to a mod author: their own page in the catalog (or their names until the next update).
  const exalted = author?.ok && author.author
    ? effective.authors?.find((a) => a.id === author.author!.id) ?? { name: author.author.names[0], color: '#8e1f3a', images: [] as string[] }
    // A maintainer tries the look as an author of their choice (Settings → Look → Preview as).
    // As themselves by default: their GitHub name and picture, the apps as their works.
    : maintainer && look === 'exalted'
      ? previewAuthor(effective, exaltedPreview, maintainerUser)
      : null
  // Their colour on the whole look: the banner's cloth and a lighter accent.
  if (exalted) {
    document.documentElement.style.setProperty('--ex-color', exalted.color)
    document.documentElement.style.setProperty('--ex-accent', shade(exalted.color, 0.45))
  }
  const data: AppData = {
    catalog: withStats ?? effective, index, scan, rescan, chooseGame, openMod: setOpenModId, blurImages, setBlurImages,
    rules, saveRules, contribute: setContributing, contribRepo: settings.contribRepo || DEFAULTS.contribRepo, relayUrl: settings.relayUrl || DEFAULTS.relayUrl, settings, workshopDetails,
    notify, setTabCount, scripts, openReport: setReportFor, openCrash: setCrashFor, openProfile, focus, goTab: setTab, author, maintainer: !!maintainer, supporter, refreshSupporter, maintainerUser, openAuthor: setOpenAuthorId, openRecipe: (id) => openPlace({ tab: 'modding', 'modding.view': 'recipes', 'modding.recipe': `r:${id}` }),
    exalted: look === 'exalted' ? exalted : null
  }

  return (
    <DataContext.Provider value={data}>
      <div
        className={`app ${blurImages ? 'blur-images' : ''}`}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes('Files')) return
          e.preventDefault()
          setDragging(true)
          window.clearTimeout(dragTimer.current)
          dragTimer.current = window.setTimeout(() => setDragging(false), 400)
        }}
        onDragLeave={(e) => { if (!e.relatedTarget) endDrag() }}
        onDrop={onDrop}
      >
        <TitleBar who={look === 'exalted' && exalted ? <ExaltedTitle author={exalted} /> : null} openUpdates={() => { sessionStorage.setItem('settingsAt', 'catalog'); setTab('settings') }} />
        {dragging && <div className="drop-overlay">{t('Drop .pack, .7z, .zip or .rar files to install them')}</div>}
        <main>
          <PageGuard key={tab} onReset={() => setTab('play')}>
          {tab === 'play' && <PlayView />}
          {tab === 'profiles' && <ProfilesView />}
          {tab === 'catalog' && <CatalogView />}
          {tab === 'install' && <InstallView />}
          {tab === 'community' && <CommunityView />}
          {tab === 'settings' && <SettingsView onSaved={(s) => setSettings(s)} />}
          {tab === 'modding' && <ModdingView />}
          {tab === 'yours' && author?.ok && <AuthorView />}
          {tab === 'review' && maintainer && <ReviewView onCount={(n) => setTabCount('review', n ? { n, title: t('{n} waiting for review', { n }) } : null)} />}
          </PageGuard>
        </main>
        <nav className="menu" ref={menuFit}>
          {MENU_ORDER.filter((k) => (k !== 'review' || maintainer) && (k !== 'yours' || author?.ok) && (k !== 'modding' || settings.modding !== false)).map((k) => (
            <button key={k} className={`m${tab === k ? ' on' : ''}`} title={t(TAB_LABEL[k])} onClick={() => setTab(k)}>
              <i aria-hidden="true">{TAB_ICON[k]}</i><span className="lbl">{t(TAB_LABEL[k])}</span>
              {k === 'modding' && <span className="beta">{t('Beta')}</span>}
              {tabCounts[k] && <span className={`count${tabCounts[k].error ? ' error' : ''}`} title={tabCounts[k].title}>{tabCounts[k].n}</span>}
            </button>
          ))}
          <div className="right">
            <a className="bug" title={t('An idea, or what you think of the app')} onClick={() => setFeedbackOpen(true)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H11l-4.5 4v-4H4z" /><path d="M8 9.5h8M8 12.5h5" /></svg>
              <span className="lbl">{t('Feedback')}</span>
            </a>
            <a className="bug" title={t('Report a bug of this app')} onClick={reportBug}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M8 8a4 4 0 0 1 8 0" /><rect x="7" y="8" width="10" height="12" rx="5" /><path d="M12 12v8M7 12H3M7 17l-3.2 2M17 12h4M17 17l3.2 2M8.5 5.5 6.5 3.5M15.5 5.5l2-2" /></svg>
              <span className="lbl">{t('Bug')}</span>
            </a>
            <a className="support" title={t('Support this app on Ko-fi')} onClick={() => window.api.openExternal(SUPPORT_URL)}><span className="heart">♥</span><span className="lbl">{t('Support')}</span></a>
            <ContinueButton onOpen={(id) => openProfile({ profile: id }, 'order')} />
          </div>
        </nav>
        {look === 'exalted' && exalted && <ExaltedGallery images={exalted.images ?? []} blur={blurImages} />}
        {openModId && <ModDetail id={openModId} onClose={() => setOpenModId(null)} />}
        {openAuthorId && <AuthorPage id={openAuthorId} onClose={() => setOpenAuthorId(null)} />}
        {contributing && <ContributeDialog req={contributing} onClose={() => setContributing(null)} />}
        {reportFor !== null && scripts?.failed[reportFor] && <ReportDialog failure={reportFor} onClose={() => setReportFor(null)} />}
        {coopAfter && <CoopAfter code={coopAfter} onClose={() => setCoopAfter(null)} />}
        {crashFor && <CrashReportDialog run={crashFor} onClose={() => setCrashFor(null)} />}
        {nameless && <ShareNameDialog shares={nameless} onClose={() => setNameless(null)} />}
        {feedbackOpen && <FeedbackDialog onClose={() => setFeedbackOpen(false)} />}
        {bugOpen && <BugDialog onClose={() => setBugOpen(false)} />}
        <LookCorner />
        {supportAsk && <SupportBubble {...supportAsk} onClose={(never) => {
          if (never) try { localStorage.setItem(SUPPORT_STATE, JSON.stringify({ ...readSupport(), done: true })) } catch { /* asked again in a while */ }
          setSupportAsk(null)
        }} />}
        {greeting && <Greeting onClose={() => setGreeting(false)} />}
        {offerLook && !greeting && <LookOffer onClose={() => setOfferLook(false)} />}
        <NoticeStack notices={notices} dismiss={dismiss} />
      </div>
    </DataContext.Provider>
  )
}
