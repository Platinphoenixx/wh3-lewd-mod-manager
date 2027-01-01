import { useEffect, useMemo, useRef, useState } from 'react'
import type { Mod } from '@catalog/schema'
import type { InstalledPack, TranslationInfo } from '@shared/api'
import { matchInstalled } from '@shared/match'
import { AREAS, areaOf, bestOf, modLang, scriptLang, TAG_LANG, type MySuggestion, type TextLine, type TextSuggestion, langOf, originShares, soundsMachine, progressOf, sceneOf, sourceHash, TEXT_LANGS, tokenProblem, type Area, type ModTextInfo, type Origin, type SourceText, type TextDraft, type TextLines } from '@shared/modtexts'
import { KIND_LABEL, useData, type AppData } from './data'
import { useEscape } from './escape'
import { mark, t, tn } from './i18n'

/** A text known only when it is shown: a language's name (marked in shared/modtexts.ts), the relay's answer. */
const tx = (text: string) => t(text)
const NONE_YET = mark('None yet.')
/** What the relay and main answer (relay/modtexts.js, main/modtexts.ts), shown through tx(): in the translators' list. */
export const ANSWERS = [mark('Thank you – players who choose it get it at their next start.'), mark('Updated – players get the new texts at their next start.'), mark('Taken back – it goes from players’ apps within a few hours.'),
  mark('It was taken back before.'), mark('Thank you – the translator sees your suggestion when they open it.'), mark('Taken over – players get it at their next start.'), mark('Declined.'), mark('It was decided before.'),
  mark('Only its translator decides, or a maintainer once it waited 30 days.'), mark('Only the app that shared it or a maintainer can take it back.'), mark('This translation was taken back.'), mark('Say how the texts were made.'),
  mark('Sending is not set up yet.'), mark('There is nothing to share yet.'), mark('There is nothing to suggest yet.'), mark('There is nothing translated to save yet.'), mark('Too many sends from here; please wait a minute.'),
  mark('This is your own translation: change it and share it again.'), mark('Say for every text how it was made.'), mark('Your name is missing (without links).')]
import { openPlace, useNavState } from './nav'
import { playNow } from './playnow'
import { appOrigin, TranslateEditor } from './Translate'

/**
 * Translation Hub (Modding → Translations, mocks/tr1–tr2): a mod's texts with a field each, how each was made, and sharing. The mod page shows
 * what players shared (ModTranslations); main gives the game the texts at a start (main/modtexts.ts).
 */

const AREA_LABEL: Record<Area, string> = { events: 'Events', missions: 'Missions', effects: 'Effects', buildings: 'Buildings', units: 'Units', characters: 'Characters', other: 'Other' }
const ORIGIN_LABEL: Record<Origin, string> = { 0: '–', 1: 'By me', 2: 'Machine, checked by me', 3: 'Machine only' }
const STATUS_LABEL: Record<Status, string> = { all: 'Everything', missing: 'Missing', outdated: 'Outdated', mine: 'By me', machine: 'Machine' }
const FILL_LABEL = { 1: ['I wrote them', 'You translated them yourself.'], 2: ['Machine translated, then checked by me', 'A translation tool or AI made them; you read and corrected every one.'], 3: ['Machine translated', 'A translation tool or AI made them, nobody checked them.'] }
const VERDICT_LABEL = { good: 'Good', mistakes: 'Some mistakes', machine: 'Reads like machine translation' }
type Status = 'all' | 'missing' | 'outdated' | 'mine' | 'machine'
const PAGE = 60
/** The app itself as an entry of the hub. */
const APP = 'app'

/** The language mods' texts are shown in: Settings → Language → Mods' texts, else the app's own. */
export const textLangOf = (s: AppData['settings']): string => (s.modTexts === 'off' ? '' : s.modTexts || s.language || 'en')
/** The language a translator writes in: the app's, or English for a player who uses the app in English. */
const writeLang = (s: AppData['settings']): string => s.modTexts && s.modTexts !== 'off' ? s.modTexts : s.language || 'en'

/** Installed mods by key, with a name each: the catalog's, else the pack's. */
export function useInstalledMods(): Map<string, { name: string; packs: InstalledPack[] }> {
  const data = useData()
  return useMemo(() => {
    const out = new Map<string, { name: string; packs: InstalledPack[] }>()
    if (!data.scan) return out
    for (const [key, packs] of matchInstalled(data.index, data.scan.packs).known) {
      const m = key.startsWith('mod:') ? data.index.mods.get(key.slice(4)) : undefined
      if (m) out.set(key, { name: m.name, packs })
    }
    return out
  }, [data.scan, data.index])
}

export function Translations() {
  const data = useData()
  const mods = useInstalledMods()
  const [mod, setModOnly] = useNavState<string>('modding.textMod', '')
  // A suggestion to somebody else's translation: its id.
  const [to, setTo] = useNavState<string>('modding.textTo', '')
  const setMod = (m: string, how?: { replace?: boolean }) => { setTo('', how); setModOnly(m, how) }
  const [mine, setMine] = useState<MySuggestion[]>([])
  // The app's own languages (translations/index.json): the app is in the hub too, with the same marks.
  const [appLangs, setAppLangs] = useState<TranslationInfo[]>([])
  useEffect(() => void window.api.translations().then(setAppLangs, () => {}), [])
  const [lang, setLang] = useState(() => writeLang(data.settings))
  const appLang = appLangs.find((l) => l.language === lang)
  const [drafts, setDrafts] = useState<TextDraft[]>([])
  const [index, setIndex] = useState<ModTextInfo[]>([])
  const [find, setFind] = useState('')
  const [picking, setPicking] = useState(false)
  // The catalog may not know a mod's language: the translator can say it is not the one picked.
  const [anyway, setAnyway] = useState('')
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  useEffect(() => { if (mods.size) void window.api.textCounts([...mods].map(([key, m]) => ({ key, paths: m.packs.map((p) => p.path) }))).then(setCounts, () => setCounts({})) }, [mods])
  // Fresh from the relay when the page opens (one row there), from the app's copy after that.
  const reload = (fresh = false) => { void window.api.textDrafts().then(setDrafts, () => {}); void window.api.textIndex(fresh).then(setIndex, () => {}); void window.api.mySuggestions().then(setMine, () => {}) }
  useEffect(() => reload(true), [])
  useEffect(() => { if (mod && mod !== APP && !mods.has(mod) && mods.size) setMod('', { replace: true }) }, [mod, mods])

  const langName = tx(langOf(lang)?.name ?? lang)
  const has = (key: string) => drafts.some((d) => d.mod === key && d.lang === lang) || index.some((x) => x.mod === key && x.lang === lang)
  // Mods to start on: campaigns and stories first, then the rest of what is installed and not in this language yet.
  // The lewd stories first, general mods (big overhauls, UI) after the lewd ones.
  const rank = (key: string) => { const m = data.index.mods.get(key.slice(4)); const k = m?.kind; return (m?.tags.includes('general') ? 10 : 0) + (k === 'campaign' || k === 'progression' ? 0 : k === 'submod' ? 1 : 2) }
  // Mods already written in this language are no work to do (an English mod "into English").
  const writtenIn = (k: string) => { const m = data.index.mods.get(k.slice(4)); return m ? modLang(m.tags) : undefined }
  // Every installed mod with texts of its own (xxxx, Discord 2027-01-01: mods without any took room in the list): the stories first, then by how much there is.
  const notYet = counts ? [...mods].filter(([k]) => (counts[k] ?? 0) > 0 && !has(k) && writtenIn(k) !== lang && data.index.mods.get(k.slice(4))?.kind !== 'translation').sort(([a], [b]) => rank(a) - rank(b) || (counts[b] ?? 0) - (counts[a] ?? 0)) : []
  const found = find.trim() ? [...mods].filter(([, m]) => m.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 30) : []

  return (
    <div className="trh">
      <div className="trh-l">
        <h3>{t('Translations')}</h3>
        <label className="trh-lang">{t('Into')} <select value={lang} onChange={(e) => setLang(e.target.value)}>{TEXT_LANGS.map((l) => <option key={l.code} value={l.code}>{l.own}</option>)}</select></label>
        <p className="trh-k">{t('This app')}</p>
        <div className="trh-list"><button className={mod === APP ? 'on' : ''} onClick={() => setMod(APP)}>
          <b>WH3 Lewd Mod Manager</b><small>{lang === 'en' ? t('its own language') : appLang ? `${appLang.coverage ?? 0} % · ${appOrigin(appLang)}` : t('not in {lang} yet', { lang: langName })}</small>
        </button></div>
        {drafts.length > 0 && <>
          <p className="trh-k">{t('Yours')}</p>
          <div className="trh-list">{drafts.map((d) => {
            const sug = mine.find((x) => x.sid === d.shared)
            return (
              <button key={`${d.mod}|${d.lang}|${d.suggestTo ?? ''}`} className={d.mod === mod && d.lang === lang && (d.suggestTo ?? '') === to ? 'on' : ''} disabled={!mods.has(d.mod)} title={mods.has(d.mod) ? undefined : t('The mod is not installed.')} onClick={() => { setLang(d.lang); setModOnly(d.mod); setTo(d.suggestTo ?? '') }}>
                <b>{d.modName}</b>
                <small>{tx(langOf(d.lang)?.name ?? d.lang)} · {d.suggestTo ? (sug && sug.status !== 'open' ? t(sug.status === 'taken' ? 'suggestion taken over by {name}' : 'suggestion declined by {name}', { name: d.toBy ?? '' }) : d.shared ? t('suggestion to {name}, sent', { name: d.toBy ?? '' }) : t('suggestion to {name}, not sent', { name: d.toBy ?? '' }))
                  : d.shared ? t('shared {date}', { date: (d.sharedAt ?? '').slice(0, 10) }) : t('draft, not shared')}</small>
              </button>
            )
          })}</div>
        </>}
        {!counts && mods.size > 0 && <p className="muted small">{t('Counting the mods’ texts…')}</p>}
        {notYet.length > 0 && <>
          <p className="trh-k">{t('Not in {lang} yet', { lang: langName })}</p>
          <div className="trh-list">{notYet.map(([k, m]) => <button key={k} className={k === mod ? 'on' : ''} onClick={() => setMod(k)}><b>{m.name}</b><small>{t(KIND_LABEL[data.index.mods.get(k.slice(4))!.kind])} · {tn(counts?.[k] ?? 0, '{n} text', '{n} texts')}</small></button>)}</div>
        </>}
        {picking ? <>
          <input type="search" autoFocus placeholder={t('Name of an installed mod')} value={find} onChange={(e) => setFind(e.target.value)} />
          <div className="trh-list">{found.map(([k, m]) => <button key={k} onClick={() => { setMod(k); setPicking(false); setFind('') }}><b>{m.name}</b></button>)}</div>
        </> : <button onClick={() => setPicking(true)}>{t('Translate another mod…')}</button>}
      </div>
      {mod === APP ? <div className="trh-app">{lang === 'en' ? <p className="muted trh-empty">{t('The app is written in English. Choose another language above.')}</p>
        : <TranslateEditor key={lang} language={lang} name={appLang?.name ?? langOf(lang)?.own ?? lang} onClose={() => setMod('')} />}</div>
        : mod && mods.get(mod) && writtenIn(mod) === lang && !to && anyway !== `${mod}|${lang}` ? <div className="trh-m"><p className="muted trh-empty">{t('{mod} is written in {lang} already. Choose the language you translate into above.', { mod: mods.get(mod)!.name, lang: langName })}<br /><a onClick={() => setAnyway(`${mod}|${lang}`)}>{t('It is not: translate it anyway')}</a>
          {drafts.some((d) => d.mod === mod && d.lang === lang && !d.suggestTo && !d.shared) && <><br /><a onClick={() => void window.api.dropTextDraft(mod, lang).then(() => reload())}>{t('Delete my draft for it')}</a></>}</p></div>
        : mod && mods.get(mod) ? <Editor key={`${mod}|${lang}|${to}`} mod={mod} name={mods.get(mod)!.name} packs={mods.get(mod)!.packs} lang={lang} index={index} to={to} anyway={anyway === `${mod}|${lang}`} onAnyway={() => setAnyway(`${mod}|${lang}`)} onSuggest={(id) => setTo(id)} onChange={() => reload()} onSaved={() => void window.api.textDrafts().then(setDrafts, () => {})} />
        : <div className="trh-m"><p className="muted trh-empty">{t('Choose a mod on the left.')}</p></div>}
    </div>
  )
}

function Editor({ mod, name, packs, lang, index, to, anyway, onAnyway, onSuggest, onChange, onSaved }: { mod: string; name: string; packs: InstalledPack[]; lang: string; index: ModTextInfo[]; to: string; anyway: boolean; onAnyway(): void; onSuggest(id: string): void; onChange(): void; onSaved(): void }) {
  const data = useData()
  const [source, setSource] = useState<SourceText[] | null>(null)
  const [draft, setDraft] = useState<TextDraft | null>(null)
  // A suggestion: the translation as shared (packs by their name in lower case), and only what is changed in the draft.
  const [base, setBase] = useState<TextLines | null>(to ? null : {})
  const [waiting, setWaiting] = useState<{ list: TextSuggestion[]; maintainer: boolean } | null>(null)
  const [looking, setLooking] = useState<{ s: TextSuggestion; maintainer: boolean } | null>(null)
  const target = to ? index.find((x) => x.id === to) : undefined
  const [area, setArea] = useState<Area | 'all'>('all')
  const [status, setStatus] = useState<Status>('all')
  const [find, setFind] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [sharing, setSharing] = useState(false)
  const [note, setNote] = useState('')
  const [dropping, setDropping] = useState(false)
  // Deleting a draft: only what is on this PC; a shared translation stays until it is taken back.
  const drop = async () => {
    window.clearTimeout(saveTimer.current)
    await window.api.dropTextDraft(mod, lang, to || undefined)
    setDropping(false)
    setDraft({ mod, modName: name, lang, lines: {}, updated: '', ...(to ? { suggestTo: to, toBy: draft?.toBy } : {}) })
    onChange()
  }
  const dropLine = (n: number) => dropping
    ? <p className="trh-drop">{tn(n, 'Delete {n} text on this PC?', 'Delete {n} texts on this PC?')} <a onClick={() => void drop()}>{t('Delete')}</a> · <a onClick={() => setDropping(false)}>{t('Keep it')}</a></p>
    : <p><a className="muted" onClick={() => setDropping(true)}>{t('Delete this draft…')}</a></p>
  const saveTimer = useRef<number>(0)
  useEffect(() => {
    void window.api.textSource(packs.map((p) => p.path)).then(setSource, () => setSource([]))
    if (to) void window.api.textLines(to).then((l) => setBase(Object.fromEntries(Object.entries(l ?? {}).map(([k, v]) => [k.toLowerCase(), v]))), () => setBase({}))
    void window.api.textDraft(mod, lang, to || undefined).then((d) => {
      const fresh: TextDraft = { mod, modName: name, lang, lines: {}, updated: '', ...(to ? { suggestTo: to, toBy: target?.by } : {}) }
      setDraft(d ?? fresh)
      setLoaded(d ?? fresh)
    })
  }, [mod, lang, to])
  // What needs the list of translations, once both are there (the list may come after the draft): the translator's waiting suggestions, and
  // a suggestion a maintainer took into their shared translation while they were away – its texts come into the draft unless it was changed since.
  const [loaded, setLoaded] = useState<TextDraft | null>(null)
  useEffect(() => {
    const d = loaded
    if (!d || to || !d.shared) return
    const shared = index.find((x) => x.id === d.shared)
    if (!shared) return
    if (shared.at > (d.sharedAt ?? '') && Date.parse(d.updated) <= Date.parse(d.sharedAt ?? '') + 5000) {
      void window.api.textLines(shared.id).then((lines) => { if (lines) { const next = { ...d, lines, sharedAt: shared.at }; setDraft(next); void window.api.saveTextDraft(next) } })
    }
    if ((shared.suggestions ?? 0) > 0) void window.api.textSuggestions(d.shared).then((r) => setWaiting({ list: r.list ?? [], maintainer: false }))
    setLoaded(null)
  }, [loaded, index, to])
  useEffect(() => { if (to && target && draft && !draft.toBy) setDraft({ ...draft, toBy: target.by }) }, [to, target, draft])
  useEffect(() => () => window.clearTimeout(saveTimer.current), [])
  const change = (d: TextDraft, now = false) => {
    setDraft(d)
    window.clearTimeout(saveTimer.current)
    const save = () => void window.api.saveTextDraft(d).then(onSaved)
    if (now) save(); else saveTimer.current = window.setTimeout(save, 700)
  }

  const langName = tx(langOf(lang)?.name ?? lang)
  const others = index.filter((x) => x.mod === mod && x.lang === lang && x.id !== draft?.shared)
  if (!source || !draft || !base) return <div className="trh-m"><p className="muted trh-empty">{t('Reading the mod’s texts…')}</p></div>
  if (!source.length) return <div className="trh-m"><p className="muted trh-empty">{t('This mod has no texts of its own.')}</p></div>
  // The catalog does not tag every mod's language: the mod's own texts tell it (an untagged Chinese mod "into Chinese").
  const ownLang = scriptLang(source.map((x) => x.text))
  if (!to && ownLang === lang && !anyway) return <div className="trh-m"><p className="muted trh-empty">{t('{mod} is written in {lang} already. Choose the language you translate into above.', { mod: name, lang: langName })}<br /><a onClick={onAnyway}>{t('It is not: translate it anyway')}</a>
    {!draft.shared && Object.keys(draft.lines).length > 0 && <><br /><a onClick={() => void drop()}>{t('Delete my draft for it')}</a></>}</p></div>

  const baseOf = (s: SourceText) => base[s.pack.toLowerCase()]?.[s.key]
  const lineOf = (s: SourceText) => draft.lines[s.pack]?.[s.key] ?? (to ? baseOf(s) : undefined)
  const stateOf = (s: SourceText): 'missing' | 'outdated' | 'done' => { const l = lineOf(s); return !l?.[0].trim() ? 'missing' : l[2] !== sourceHash(s.text) ? 'outdated' : 'done' }
  const problemOf = (s: SourceText) => { const l = lineOf(s); return l?.[0].trim() ? tokenProblem(s.text, l[0]) : null }
  const p = progressOf(to ? Object.fromEntries([...new Set(source.map((s) => s.pack))].map((pk) => [pk, Object.fromEntries(source.filter((s) => s.pack === pk).flatMap((s) => { const l = lineOf(s); return l ? [[s.key, l]] : [] }))])) : draft.lines, source)
  const changed = Object.values(draft.lines).reduce((n, k) => n + Object.keys(k).length, 0)
  // A save still waiting would write the draft as it was over what sharing saves.
  const openShare = async () => { window.clearTimeout(saveTimer.current); await window.api.saveTextDraft(draft); setSharing(true) }
  const faults = source.filter((s) => { if (to && !draft.lines[s.pack]?.[s.key]) return false; const x = problemOf(s); return x && (x.missing.length || x.extra.length) })
  const areas = new Map<Area, number>()
  for (const s of source) areas.set(areaOf(s.key, s.file), (areas.get(areaOf(s.key, s.file)) ?? 0) + 1)
  const q = find.trim().toLowerCase()
  const visible = source.filter((s) => (area === 'all' || areaOf(s.key, s.file) === area)
    && (status === 'all' || (status === 'missing' ? stateOf(s) === 'missing' : status === 'outdated' ? stateOf(s) === 'outdated' : status === 'mine' ? lineOf(s)?.[1] === 1 : (lineOf(s)?.[1] ?? 0) >= 2))
    && (!q || s.text.toLowerCase().includes(q) || s.key.toLowerCase().includes(q) || (lineOf(s)?.[0] ?? '').toLowerCase().includes(q)))
  // Scenes: the texts of one event together; other texts by their file.
  const groups = new Map<string, { title: string; sub: string; rows: (SourceText & { part: string; order: number })[] }>()
  for (const s of visible) {
    const sc = sceneOf(s.key)
    const id = sc.scene ? `s:${sc.scene}` : `f:${s.file}`
    const g = groups.get(id) ?? { title: '', sub: s.file.split('/').pop() ?? s.file, rows: [] }
    g.rows.push({ ...s, part: sc.part, order: sc.order })
    if (sc.part === 'Title' && !g.title) g.title = s.text.replace(/\[\[[^\]]*\]\]/g, '')
    groups.set(id, g)
  }
  // Events and missions first: the stories are what players read most.
  const rankOf = (g: { rows: SourceText[] }) => AREAS.indexOf(areaOf(g.rows[0].key, g.rows[0].file))
  const list = [...groups.entries()].sort(([, a], [, b]) => rankOf(a) - rankOf(b))
  // Pages by texts, not by groups: a file of 500 names is one group.
  let rowsShown = 0
  const page = list.filter(([, g]) => { if (rowsShown >= shown) return false; rowsShown += g.rows.length; return true })
  const set = (s: SourceText, text: string, origin?: Origin) => {
    const was = lineOf(s)
    const lines: TextLines = { ...draft.lines, [s.pack]: { ...draft.lines[s.pack] } }
    const b = to ? baseOf(s) : undefined
    // A suggestion keeps only what differs from the translation as it is.
    if ((!text.trim() && origin === undefined) || (b && b[0] === text && (origin ?? b[1]) === b[1])) delete lines[s.pack][s.key]
    else lines[s.pack][s.key] = [text, origin ?? (draft.lines[s.pack]?.[s.key] ? was?.[1] : 0) ?? 0, sourceHash(s.text)]
    change({ ...draft, lines })
  }
  const last = localStorage.getItem('lastProfile')
  const tryIt = () => {
    if (!last) return
    change({ ...draft, use: true }, true)
    playNow(last)
    data.openProfile({ profile: last }, 'order')
  }
  const saveAs = async () => { const r = await window.api.exportText(packs.map((x) => x.path), mod, lang); if (r.message) setNote(tx(r.message)) }

  return (
    <>
      <div className="trh-m">
        <div className="trh-head"><h2>{name} → {langName}</h2></div>
        <span className="trh-bar"><i className="s1" style={{ width: `${(p.origin[1] / p.total) * 100}%` }} /><i className="s2" style={{ width: `${(p.origin[2] / p.total) * 100}%` }} /><i className="s3" style={{ width: `${(p.origin[3] / p.total) * 100}%` }} /><i className="s0" style={{ width: `${(p.origin[0] / p.total) * 100}%` }} /></span>
        <div className="trh-nums"><span><b>{p.done}</b> {t('translated')}</span><span><b>{p.outdated}</b> {t('outdated')}</span><span><b>{p.missing}</b> {t('missing')}</span><span className="muted">{tn(p.total, 'of {n} text', 'of {n} texts')}</span></div>
        <div className="trh-tools">
          <input type="search" placeholder={t('Search the texts')} value={find} onChange={(e) => { setFind(e.target.value); setShown(PAGE) }} />
          <span className="trh-seg">
            <a className={area === 'all' ? 'on' : ''} onClick={() => { setArea('all'); setShown(PAGE) }}>{t('All')}</a>
            {AREAS.filter((a) => areas.get(a)).map((a) => <a key={a} className={area === a ? 'on' : ''} onClick={() => { setArea(a); setShown(PAGE) }}>{t(AREA_LABEL[a])}<em>{areas.get(a)}</em></a>)}
          </span>
        </div>
        <div className="trh-tools">
          <span className="trh-seg">
            {(['all', 'missing', 'outdated', 'mine', 'machine'] as Status[]).map((x) => <a key={x} className={status === x ? 'on' : ''} onClick={() => { setStatus(x); setShown(PAGE) }}>{t(STATUS_LABEL[x])}{x === 'outdated' && p.outdated > 0 && <em>{p.outdated}</em>}</a>)}
          </span>
        </div>
        {page.map(([id, g]) => (
          <section key={id} className="trh-scene">
            <header><b>{g.title || g.sub}</b><small>{g.title ? g.sub : ''}</small></header>
            {g.rows.sort((a, b) => a.order - b.order).map((s) => {
              const l = lineOf(s), st = stateOf(s), pr = problemOf(s)
              const bad = !!pr && (pr.missing.length > 0 || pr.extra.length > 0)
              return (
                <div key={`${s.pack}|${s.key}`} className="trh-row">
                  <span className="w" title={s.key}>{s.part ? tx(s.part.replace(/ \d$/, '')) + (s.part.match(/ \d$/)?.[0] ?? '') : ''}</span>
                  <span className="o">{s.text}</span>
                  <span>
                    <textarea className={bad ? 'bad' : ''} placeholder={`${langName}…`} value={l?.[0] ?? ''} onChange={(e) => set(s, e.target.value)} />
                    {bad && <div className="err">{pr!.missing.length ? t('{list} missing', { list: pr!.missing.join(' ') }) : ''}{pr!.missing.length && pr!.extra.length ? ' · ' : ''}{pr!.extra.length ? t('not in the original: {list}', { list: pr!.extra.join(' ') }) : ''}</div>}
                    {st === 'outdated' && <div className="old">{t('Outdated: the original changed since this was translated.')}</div>}
                  </span>
                  <span><select value={l?.[1] ?? 0} disabled={!l?.[0].trim()} onChange={(e) => set(s, l?.[0] ?? '', Number(e.target.value) as Origin)}>{([0, 1, 2, 3] as Origin[]).map((o) => <option key={o} value={o} disabled={o === 0}>{t(ORIGIN_LABEL[o])}</option>)}</select></span>
                </div>
              )
            })}
          </section>
        ))}
        {page.length < list.length && <p><button onClick={() => setShown((n) => n + PAGE)}>{t('Show more')} ({visible.length - rowsShown})</button></p>}
        {!list.length && <p className="muted trh-empty">{t('Nothing here.')}</p>}
      </div>
      {to ? (
        <div className="trh-r">
          <h3>{t('Your suggestions to {name}’s translation', { name: target?.by ?? draft.toBy ?? '' })}</h3>
          <p>{tn(changed, '{n} text changed.', '{n} texts changed.')} {t('Saved on this PC as you type.')}{faults.length > 0 && ' ' + tn(faults.length, '{n} text has a fault and is left out until it is fixed.', '{n} texts have a fault and are left out until they are fixed.')}</p>
          <p>{draft.shared ? t('Sent {date}. Send again to update it.', { date: (draft.sharedAt ?? '').slice(0, 10) }) : t('{name} sees your suggestions and decides whether to take them over.', { name: target?.by ?? draft.toBy ?? '' })}</p>
          <div className="row"><button className="primary" disabled={!changed} onClick={() => void openShare()}>{t('Send suggestions…')}</button></div>
          <p><a onClick={() => onSuggest('')}>{t('Translate it yourself instead')}</a></p>
          {changed > 0 && !draft.shared && dropLine(changed)}
          {note && <p className="muted">{note}</p>}
        </div>
      ) : (
      <div className="trh-r">
        <h3>{t('Your {lang} translation', { lang: langName })}</h3>
        <div className="trh-orig">
          <div><span><i className="sw s1" />{t('By me')}</span><b>{p.origin[1]}</b></div>
          <div><span><i className="sw s2" />{t('Machine, checked by me')}</span><b>{p.origin[2]}</b></div>
          <div><span><i className="sw s3" />{t('Machine only')}</span><b>{p.origin[3]}</b></div>
          {p.origin[0] > 0 && <div><span><i className="sw s0" />{t('Not said yet')}</span><b>{p.origin[0]}</b></div>}
        </div>
        <p>{t('Saved on this PC as you type.')}{faults.length > 0 && ' ' + tn(faults.length, '{n} text has a fault and is left out until it is fixed.', '{n} texts have a fault and are left out until they are fixed.')}</p>
        <label className="trh-check"><input type="checkbox" checked={!!draft.use} onChange={(e) => change({ ...draft, use: e.target.checked }, true)} /> {t('Use my texts in the game')}</label>
        <div className="row"><button className="primary" disabled={!last || !p.done || textLangOf(data.settings) !== lang} title={textLangOf(data.settings) !== lang ? t('The game shows mods’ texts in another language: Settings → Language → Mods’ texts.') : last ? t('Starts the playset you played last, with your texts.') : t('Play a playset once first.')} onClick={tryIt}>{t('Try it in the game')}</button></div>
        <h3>{t('Share')}</h3>
        <p>{draft.shared ? t('Shared {date}. Share again to update it.', { date: (draft.sharedAt ?? '').slice(0, 10) }) : t('Share any time, also when it is not finished. Players get the rest in the original.')}</p>
        <div className="row">
          <button className="primary" disabled={!p.done} onClick={() => void openShare()}>{t('Share…')}</button>
          <button disabled={!p.done} onClick={() => void saveAs()}>{t('Save as a pack…')}</button>
          {draft.shared && <button onClick={() => void window.api.withdrawText(draft.shared!).then((r) => { setNote(tx(r.message)); void window.api.textDraft(mod, lang).then((d) => d && setDraft(d)); onChange() })}>{t('Take it back')}</button>}
        </div>
        {note && <p className="muted">{note}</p>}
        {!draft.shared && (p.done + p.outdated) > 0 && dropLine(p.done + p.outdated)}
        {waiting && !waiting.maintainer && waiting.list.length > 0 && <>
          <h3>{t('Suggestions')}</h3>
          {waiting.list.map((x) => <p key={x.sid} className="trh-other"><b>{x.by}</b> · {tn(x.count, '{n} text', '{n} texts')} · {x.at.slice(0, 10)} · <a onClick={() => setLooking({ s: x, maintainer: false })}>{t('Look at it')}</a></p>)}
        </>}
        <h3>{t('{lang} translations of this mod', { lang: langName })}</h3>
        {others.length ? others.map((x) => (
          <p key={x.id} className="trh-other"><b>{x.by}</b> · {Math.round((x.lines / Math.max(1, x.total)) * 100)} % · {originLine(x.origin)}
            <br /><a onClick={() => onSuggest(x.id)}>{t('Suggest changes')}</a>
            {data.maintainer && (x.suggestions ?? 0) > 0 && <> · <a onClick={() => void window.api.textSuggestions(x.id, true).then((r) => setWaiting({ list: r.list ?? [], maintainer: true }))}>{tn(x.suggestions!, '{n} suggestion waits', '{n} suggestions wait')}</a></>}</p>
        )) : <p className="muted">{t(NONE_YET)}</p>}
        {waiting?.maintainer && (waiting.list.length ? waiting.list.map((x) => <p key={x.sid} className="trh-other">{t('Waiting since {date}:', { date: x.at.slice(0, 10) })} <b>{x.by}</b> · <a onClick={() => setLooking({ s: x, maintainer: true })}>{t('Look at it')}</a></p>)
          : <p className="muted">{t('None of them has waited 30 days yet: until then only its translator decides.')}</p>)}
      </div>
      )}
      {sharing && <ShareTexts draft={draft} total={source.length} faults={faults} percent={Math.round((p.done / p.total) * 100)} onClose={() => setSharing(false)}
        onShared={(m) => { setSharing(false); setNote(tx(m)); void window.api.textDraft(mod, lang, to || undefined).then((d) => d && setDraft(d)); onChange() }} />}
      {looking && <SuggestionDialog s={looking.s} source={source} current={(x) => (looking.maintainer ? undefined : draft.lines[x.pack]?.[x.key])} onClose={() => setLooking(null)}
        onDecide={async (take) => {
          const r = await window.api.decideSuggestion(looking.s, take, looking.maintainer ? null : { mod, lang }, looking.maintainer)
          setLooking(null)
          setNote(tx(r.message))
          if (r.ok) {
            setWaiting((w) => w && { ...w, list: w.list.filter((x) => x.sid !== looking.s.sid) })
            if (!looking.maintainer) void window.api.textDraft(mod, lang).then((d) => d && setDraft(d))
            onChange()
          }
        }} />}
    </>
  )
}

/** One suggestion: per text the original, what the translation has and what is suggested; taken over or declined as a whole. */
function SuggestionDialog({ s, source, current, onClose, onDecide }: { s: TextSuggestion; source: SourceText[]; current(x: SourceText): TextLine | undefined; onClose(): void; onDecide(take: boolean): Promise<void> }) {
  useEscape(onClose)
  const [busy, setBusy] = useState(false)
  const rows = Object.entries(s.lines).flatMap(([pack, keys]) => Object.entries(keys).map(([key, l]) => ({ key, l, src: source.find((x) => x.key === key && x.pack.toLowerCase() === pack.toLowerCase()) })))
  const go = async (take: boolean) => { setBusy(true); await onDecide(take); setBusy(false) }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share trh-dlg trh-sug" onClick={(e) => e.stopPropagation()}>
        <h2>{t('Suggestion by {name}', { name: s.by })}</h2>
        <p className="muted">{tn(s.count, '{n} text', '{n} texts')} · {s.at.slice(0, 10)}</p>
        <div className="trh-sug-rows">
          {rows.map(({ key, l, src }) => (
            <div key={key} className="trh-sug-row">
              <span className="o">{src?.text ?? key}</span>
              <span className="now">{(src && current(src)?.[0]) || '–'}</span>
              <span className="new">{l[0]}<small>{tx(ORIGIN_LABEL[l[1]])}</small></span>
            </div>
          ))}
        </div>
        <div className="btns"><button disabled={busy} onClick={() => void go(false)}>{t('Decline')}</button><button className="primary" disabled={busy} onClick={() => void go(true)}>{t('Take it over')}</button></div>
      </div>
    </div>
  )
}

/** "by a person 70 %, machine and checked 20 %, machine 10 %": only the kinds there are. */
export function originLine(o: ModTextInfo['origin']): string {
  const s = originShares(o)
  return [s.person ? t('by a person {n} %', { n: s.person }) : '', s.checked ? t('machine and checked {n} %', { n: s.checked }) : '', s.machine ? t('machine {n} %', { n: s.machine }) : ''].filter(Boolean).join(', ')
}

function ShareTexts({ draft, total, faults, percent, onClose, onShared }: { draft: TextDraft; total: number; faults: SourceText[]; percent: number; onClose(): void; onShared(message: string): void }) {
  useEscape(onClose)
  const [fill, setFill] = useState<Origin | null>(null)
  const [by, setBy] = useState(() => draft.by ?? localStorage.getItem('shareName') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lines = Object.values(draft.lines).flatMap((k) => Object.values(k)).filter((l) => l[0].trim())
  const unsaid = lines.filter((l) => !l[1]).length
  const said = lines.length - unsaid
  const langName = tx(langOf(draft.lang)?.name ?? draft.lang)
  const send = async () => {
    setBusy(true)
    localStorage.setItem('shareName', by.trim())
    // Texts with a fault stay out: the game would show their markup wrong.
    const skip = new Set(faults.map((s) => `${s.pack}|${s.key}`))
    const clean = Object.fromEntries(Object.entries(draft.lines).map(([pack, keys]) => [pack, Object.fromEntries(Object.entries(keys).filter(([k]) => !skip.has(`${pack}|${k}`)))]))
    await window.api.saveTextDraft({ ...draft, lines: clean })
    const r = draft.suggestTo ? await window.api.suggestText(draft.mod, draft.lang, draft.suggestTo, by.trim(), fill) : await window.api.shareText(draft.mod, draft.lang, by.trim(), fill, total)
    // The texts with a fault come back into the draft, to be fixed.
    const now = skip.size ? await window.api.textDraft(draft.mod, draft.lang, draft.suggestTo) : null
    if (now) {
      const lines: TextLines = { ...now.lines }
      for (const k of skip) { const [pack, key] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)]; const l = draft.lines[pack]?.[key]; if (l) lines[pack] = { ...lines[pack], [key]: l } }
      await window.api.saveTextDraft({ ...now, lines })
    }
    setBusy(false)
    if (r.ok) onShared(r.message); else setError(tx(r.message))
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share trh-dlg" onClick={(e) => e.stopPropagation()}>
        <h2>{draft.suggestTo ? t('Send your suggestions') : t('Share your translation')}</h2>
        <p className="muted">{draft.modName} · {langName} · {draft.suggestTo ? tn(lines.length, '{n} text changed', '{n} texts changed') : t('{n} of {total} texts', { n: lines.length - faults.length, total })}</p>
        {unsaid > 0 && <>
          <p className="q">{t('How were these texts made?')}</p>
          {([1, 2, 3] as Origin[]).map((o) => (
            <label key={o} className="opt"><input type="radio" name="fill" checked={fill === o} onChange={() => setFill(o)} />
              <b>{t(FILL_LABEL[o as 1 | 2 | 3][0])}</b>
              <small>{t(FILL_LABEL[o as 1 | 2 | 3][1])}</small></label>
          ))}
          {said > 0 && <p className="muted small">{tn(said, '{n} text you marked in the list keeps its mark.', '{n} texts you marked in the list keep their mark.')}</p>}
        </>}
        <label className="f">{t('Your name')}<input type="text" maxLength={40} value={by} onChange={(e) => setBy(e.target.value)} /></label>
        {draft.suggestTo ? <div className="see">{t('{name} sees your suggestions and decides whether to take them over.', { name: draft.toBy ?? '' })}</div> : <div className="see">{t('Players see:')} <b>{langName} · {percent} % · {t('by {name}', { name: by.trim() || '…' })}</b>{unsaid > 0 && fill === null ? <span className="muted"> · {t('how it was made: choose above')}</span> : null}</div>}
        {error && <p className="error">{error}</p>}
        <div className="btns"><button onClick={onClose}>{t('Cancel')}</button>
          <button className="primary" disabled={busy || !by.trim() || (unsaid > 0 && fill === null)} title={unsaid > 0 && fill === null ? t('Choose how the texts were made.') : undefined} onClick={() => void send()}>{busy ? t('Sending…') : draft.suggestTo ? t('Send') : t('Share')}</button></div>
      </div>
    </div>
  )
}

type Verdict = 'good' | 'mistakes' | 'machine'

/** A mod's translations (mocks/tr3): what players shared here, and the catalog's own translation mods, which say nothing about how they were made. */
export function ModTranslations({ mod, installed }: { mod: Mod; installed: boolean }) {
  const data = useData()
  const key = `mod:${mod.id}`
  const [index, setIndex] = useState<ModTextInfo[]>([])
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [votes, setVotes] = useState<Record<string, string>>({})
  const lang = textLangOf(data.settings)
  const [ownUse, setOwnUse] = useState(false)
  const reload = () => { void window.api.textIndex().then(setIndex, () => {}); void window.api.textChoices().then(setChoices, () => {}); void window.api.myTextVotes().then(setVotes, () => {}); void window.api.textDraft(key, lang).then((d) => setOwnUse(!!d?.use), () => {}) }
  useEffect(reload, [mod.id])
  const shared = index.filter((x) => x.mod === key)
  const workshop = data.catalog.mods.filter((m) => m.kind === 'translation' && m.relations.some((r) => r.kind === 'extends' && 'mod' in r.target && r.target.mod === mod.id))
  if (!shared.length && !workshop.length && !installed) return null
  const chosen = choices[`${key}|${lang}`]
  const mine = shared.filter((x) => x.lang === lang)
  // At a start the player's own texts come first, when they play with them.
  const inUse = chosen === 'off' || ownUse ? undefined : mine.find((x) => x.id === chosen) ?? (modLang(mod.tags) === lang ? undefined : bestOf(mine))
  const order = [...shared].sort((a, b) => Number(b.lang === lang) - Number(a.lang === lang) || a.lang.localeCompare(b.lang) || b.lines - a.lines)
  const choose = (id: string | null) => void window.api.chooseText(key, lang, id).then(reload)
  const vote = (id: string, v: Verdict) => void window.api.voteText(id, votes[id] === v ? 'none' : v).then(reload)
  const translate = () => openPlace({ mod: null, tab: 'modding', 'modding.view': 'translations', 'modding.textMod': key })
  return (
    <section className="trh-mod">
      <h3>{t('Translations')}</h3>
      {order.map((x) => {
        const s = originShares(x.origin)
        const pct = Math.min(100, Math.round((x.lines / Math.max(1, x.total)) * 100))
        const here = x.lang === lang
        return (
          <div key={x.id} className={`trh-li${inUse?.id === x.id ? ' use' : ''}`}>
            <b>{langOf(x.lang)?.own ?? x.lang}</b>
            <span><span className="bar"><i className="s1" style={{ width: `${(pct * s.person) / 100}%` }} /><i className="s2" style={{ width: `${(pct * s.checked) / 100}%` }} /><i className="s3" style={{ width: `${(pct * s.machine) / 100}%` }} /></span><small>{t('{n} % of {total} texts', { n: pct, total: x.total })}</small></span>
            <span className="who">{t('by {name}', { name: x.by })}{x.helpers?.length ? ' · ' + t('with help from {names}', { names: x.helpers.join(', ') }) : ''} · {originLine(x.origin)}{x.votes.good > 0 && <> · {tn(x.votes.good, '{n} player: good', '{n} players: good')}</>}
              {soundsMachine(x) && <> · <span className="w">{tn(x.votes.machine, '{n} player: reads like machine translation', '{n} players: reads like machine translation')}</span></>}
              {inUse?.id === x.id && <span className="trh-vote">{t('How is it?')} {(['good', 'mistakes', 'machine'] as Verdict[]).map((v) => <a key={v} className={votes[x.id] === v ? 'on' : ''} onClick={() => vote(x.id, v)}>{t(VERDICT_LABEL[v])}</a>)}</span>}
              {data.maintainer && <> · <a onClick={() => void window.api.withdrawText(x.id, true).then((r) => { data.notify({ kind: r.ok ? 'info' : 'error', text: tx(r.message) }); void window.api.textIndex(true).then(setIndex) })}>{t('Take it out')}</a></>}
            </span>
            {here ? (inUse?.id === x.id ? <span className="muted">{t('In use')}</span> : <button onClick={() => choose(x.id)}>{t('Use')}</button>) : <span />}
          </div>
        )
      })}
      {workshop.map((m) => {
        // By its tag, else by its name ("Russian translation").
        const l = TAG_LANG[m.tags.find((x) => TAG_LANG[x]) ?? ''] ?? TAG_LANG[Object.keys(TAG_LANG).find((x) => m.name.toLowerCase().includes(x)) ?? '']
        return (
          <div key={m.id} className="trh-li">
            <b>{l ? langOf(l)?.own : t('Translation')}</b>
            <span><small>{t('Workshop item')}</small></span>
            <span className="who">{m.name} · {t('not stated how it was made')}</span>
            <button onClick={() => data.openMod(m.id)}>{t('Details')}</button>
          </div>
        )
      })}
      {ownUse && <p className="trh-foot">{t('Your own texts are in use (Modding → Translations).')}</p>}
      <p className="trh-foot">
        {inUse && <><a onClick={() => choose('off')}>{t('Show it in the original')}</a> · </>}
        {chosen === 'off' && mine.length > 0 && <><a onClick={() => choose(null)}>{t('Show it in {lang} again', { lang: tx(langOf(lang)?.name ?? lang) })}</a> · </>}
        {installed && <a onClick={translate}>{t('Translate it into your language…')}</a>}
        {mod.authors[0] && <span className="muted"> · {t('{name} is credited with every translation', { name: mod.authors[0] })}</span>}
      </p>
    </section>
  )
}
