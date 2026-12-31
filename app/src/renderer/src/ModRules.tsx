import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { InstalledPack } from '@shared/api'
import { findMods, type FindItem } from '@shared/findmod'
import { targetFor, targetKey } from '@shared/match'
import { isOwnKey, ownKeyOf } from '@shared/own'
import { nameOf as nameOfKey } from '@shared/profile'
import {
  canBeEmpty, countTakes, foldFiles, ruleAsText, ruleFromText, canSolve, ruleKind, ruleProblem, RULES_FOR_ALL, searchFor, valueFor,
  type MyRule, type RuleCheck, type RuleFile, type RuleFiles, type RuleKind, type RuleMod, type RulePreview, type RuleTable, type RuleTake, type RuleTest
} from '@shared/modrules'
import { lineChanges } from '@shared/recipes'
import { ruleList } from '@shared/recipetest'
import { useData, type AppData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'
import { titleOfPack } from './Recipes'
import { RulePicture } from './RulePicture'
import { size } from './Versions'

/**
 * Modding → Recipes → New rule (mocks/ru1–ru4): when these mods are loaded together, take these files or rows out of that pack. Marking happens on the real
 * files of the installed packs, and next to each stands what the game takes without it (main/ruleDesk.ts). Nothing is changed on the PC; main/modrules.ts
 * puts the other version on top at the start.
 */

/** The mod a pack belongs to, as profiles and rules name it. */
export const keyOfPack = (data: AppData, p: InstalledPack): string => { const x = targetFor(data.index, p); return x ? targetKey(x) : ownKeyOf(p) }
export const mayMakeRules = (data: AppData): boolean => RULES_FOR_ALL || !!data.author?.ok || data.maintainer

/** What main and the relay answer. */
export const RULE_TEXTS = [
  'This pack is not installed any more.', 'This file could not be read.', 'The app cannot read this table by its rows. It can be taken out as a whole.', 'Save the rule first.',
  'Choose the mods the rule is for.', 'Mark what is to be taken out.', 'Too much is marked for one rule. Mark whole folders or a whole table instead of single files and rows.',
  'Thank you – it applies to every player with these mods in a few minutes.', 'Only mod authors can share rules for now.'
]
export const saidRule = (m: string): string => { const i = RULE_TEXTS.indexOf(m); return i < 0 ? m : t(RULE_TEXTS[i]) }

/** The marks of one pack while the rule is made. Folders are kept as their files as soon as the pack is read. */
type Values = Map<string, Record<string, string>>
interface Marks { files: Set<string>; rows: Map<string, Set<string>>; /** Other values: file → row → field. */ set: Map<string, Values>; use: Record<string, string>; needs: Set<string> }
const noMarks = (): Marks => ({ files: new Set(), rows: new Map(), set: new Map(), use: {}, needs: new Set() })
const countValues = (v?: Values) => [...(v?.values() ?? [])].reduce((n, x) => n + Object.keys(x).length, 0)
const isBlank = (m: Marks | undefined) => !m || !(m.files.size || m.needs.size || m.set.size || [...m.rows.values()].some((s) => s.size))
const fromTake = (take: RuleTake[]): Record<string, Marks> => Object.fromEntries(take.map((x) => [x.pack, {
  files: new Set(x.files), rows: new Map((x.rows ?? []).map((r) => [r.file, new Set(r.keys)])),
  set: (x.set ?? []).reduce((m, s) => m.set(s.file, (m.get(s.file) ?? new Map()).set(s.key, { ...s.values })), new Map<string, Values>()), use: { ...x.use }, needs: new Set(x.needs)
}]))
function toTake(marks: Record<string, Marks>, all: Record<string, RuleFiles>): RuleTake[] {
  return Object.entries(marks).filter(([, m]) => !isBlank(m)).sort(([a], [b]) => a.localeCompare(b)).map(([pack, m]) => {
    const files = all[pack] ? foldFiles(m.files, all[pack].files.map((f) => f.path)) : [...m.files].sort()
    const rows = [...m.rows].filter(([f, k]) => k.size && !m.files.has(f)).map(([file, k]) => ({ file, keys: [...k].sort() }))
    const set = [...m.set].filter(([f]) => !m.files.has(f)).sort(([a], [b]) => a.localeCompare(b)).flatMap(([file, v]) => [...v].sort(([a], [b]) => a.localeCompare(b)).map(([key, values]) => ({ file, key, values })))
    const use = Object.fromEntries(Object.entries(m.use).filter(([p]) => m.files.has(p)))
    return { pack, ...(files.length ? { files } : {}), ...(rows.length ? { rows } : {}), ...(set.length ? { set } : {}), ...(Object.keys(use).length ? { use } : {}), ...(m.needs.size ? { needs: [...m.needs].sort() } : {}) }
  })
}

const KINDS: [RuleKind, () => string][] = [
  ['table', () => t('Tables')], ['text', () => t('Texts')], ['script', () => t('Scripts')], ['picture', () => t('Pictures and textures')], ['model', () => t('Models and materials')], ['ui', () => t('User interface')], ['sound', () => t('Sounds')], ['other', () => t('Anything else')]
]
/** "3 pictures and textures, 1 table" – marked files by kind. */
function kindsOf(paths: string[]): string {
  const n = new Map<RuleKind, number>()
  for (const p of paths) n.set(ruleKind(p), (n.get(ruleKind(p)) ?? 0) + 1)
  const word: Record<RuleKind, (k: number) => string> = {
    table: (k) => tn(k, '{n} table', '{n} tables'), text: (k) => tn(k, '{n} text file', '{n} text files'), script: (k) => tn(k, '{n} script', '{n} scripts'), picture: (k) => tn(k, '{n} picture', '{n} pictures'),
    model: (k) => tn(k, '{n} model or material', '{n} models and materials'), ui: (k) => tn(k, '{n} interface file', '{n} interface files'), sound: (k) => tn(k, '{n} sound', '{n} sounds'), other: (k) => tn(k, '{n} other file', '{n} other files')
  }
  return KINDS.flatMap(([k]) => (n.has(k) ? [word[k](n.get(k)!)] : [])).join(', ')
}
/** "6 files, 1 row, 2 changed values" – what a rule takes out and changes; `out`: only what it takes out. */
export function takesLine(take: RuleTake[], out = false): string {
  const n = countTakes(take)
  return [
    n.folders > 0 && tn(n.folders, '{n} folder', '{n} folders'), n.files > 0 && tn(n.files, '{n} file', '{n} files'), n.rows > 0 && tn(n.rows, '{n} row', '{n} rows'),
    n.needs > 0 && tn(n.needs, '{n} required pack', '{n} required packs'),
    !out && n.values > 0 && tn(n.values, '{n} changed value', '{n} changed values')
  ].filter(Boolean).join(', ')
}
/** "6 files left out: …", at the mod in the load order. */
export function ruleSays(take: RuleTake[], why: string): string {
  const what = takesLine(take, true), n = countTakes(take).values
  const values = tn(n, '{n} value', '{n} values')
  return !n ? t('{what} left out: {why}', { what, why }) : what ? t('{what} left out, {values} changed: {why}', { what, values, why }) : t('{values} changed: {why}', { values, why })
}
/** Whose version counts: "" the game's, "-" nobody's, "=" a value of the rule. */
const whose = (from: string, path?: string) => (from === '=' ? t('what the rule sets') : from === '' ? t('the game’s own') : from === '-' ? (!path || canBeEmpty(path) ? t('nothing') : t('nothing, only this mod has it')) : from)

// ---- long lists: only the rows on screen are drawn ------------------------------------------------------------------------

const ROW = 36
function Long<T>({ items, render, onKey, at }: { items: T[]; render(item: T, i: number): ReactNode; onKey(e: KeyboardEvent): void; /** Kept in view. */ at?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const [height, setHeight] = useState(600)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const o = new ResizeObserver(() => setHeight(el.clientHeight))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    const el = box.current
    if (!el || at === undefined || at < 0) return
    if (at * ROW < el.scrollTop) el.scrollTop = at * ROW
    else if ((at + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (at + 1) * ROW - el.clientHeight
  }, [at])
  const from = Math.max(0, Math.floor(top / ROW) - 6), to = Math.min(items.length, Math.ceil((top + height) / ROW) + 6)
  return (
    <div className="rule-long" ref={box} tabIndex={0} onScroll={(e) => setTop(e.currentTarget.scrollTop)} onKeyDown={onKey}>
      <div style={{ height: items.length * ROW }}>{items.slice(from, to).map((x, i) => <div key={from + i} className="slot" style={{ top: (from + i) * ROW }}>{render(x, from + i)}</div>)}</div>
    </div>
  )
}
function Box({ on, some, label, onClick }: { on: boolean; some?: boolean; label: string; onClick(e: MouseEvent): void }) {
  return <button className={`rule-box${on || some ? ' on' : ''}`} role="checkbox" aria-checked={on ? true : some ? 'mixed' : false} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(e) }}>{on ? '✓' : some ? '–' : ''}</button>
}

// ---- the maker -------------------------------------------------------------------------------------------------------------

type View = 'shared' | 'game' | 'marked' | 'all' | 'needs' | RuleKind

export function RuleMaker({ id, onDone }: { id?: string; onDone(): void }) {
  const data = useData()
  const { catalog, index, scan } = data
  const packs = useMemo(() => scan?.packs ?? [], [scan])
  const me = data.author?.ok ? data.author.author : undefined
  const [rule, setRule] = useState<MyRule | null>(null)
  const [marks, setMarks] = useState<Record<string, Marks>>({})
  const [read, setRead] = useState<Record<string, RuleFiles>>({})
  const [step, setStep] = useState<'mark' | 'check'>('mark')
  const latest = useRef<MyRule | null>(null)
  latest.current = rule
  const [pack, setPack] = useState<string | null>(null)
  const [picking, setPicking] = useState<'mods' | 'not' | 'pack' | 'text' | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    void window.api.myRules().then((l) => {
      const r = l.find((x) => x.id === id)
      setRule(r ?? { id: crypto.randomUUID().replace(/-/g, '').slice(0, 12), when: { mods: [] }, take: [], what: '', by: me?.names[0] ?? shareName(), at: new Date().toISOString() })
      if (r) setMarks(fromTake(r.take))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const keys = useMemo(() => rule?.when.mods.map((m) => m.key) ?? [], [rule?.when.mods])
  const marked = useMemo(() => packs.filter((p) => !isBlank(marks[p.file])).map((p) => p.path), [packs, marks])
  const list = useMemo(() => ruleList(catalog, index, packs, keys, marked), [catalog, index, packs, keys, marked.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  const byPath = useMemo(() => new Map(packs.map((p) => [p.path, p])), [packs])
  // The packs to take something out of: those of the rule's mods, and any other of the list the modder asked for.
  const [more, setMore] = useState<string[]>([])
  const offered = useMemo(() => {
    const own = keys.flatMap((k) => list.packs[k] ?? [])
    const rest = [...more, ...marked].flatMap((p) => byPath.get(p) ?? [])
    return [...new Map([...own, ...rest].map((p) => [p.path, p])).values()]
  }, [keys, list, more, marked, byPath])
  const current = offered.find((p) => p.path === pack) ?? offered.find((p) => marked.includes(p.path)) ?? offered[0]
  // Which mod a pack belongs to: two packs of one mod that have the same file are no conflict.
  const modOf = useMemo(() => new Map(packs.map((p) => [p.file, keyOfPack(data, p)])), [packs, data.index]) // eslint-disable-line react-hooks/exhaustive-deps
  const foreign = useCallback((file: string, f: RuleFile) => !!f.others?.some((o) => modOf.get(o.pack) !== modOf.get(file)), [modOf])

  const paths = list.paths.join('|')
  useEffect(() => { setRead({}) }, [paths])
  useEffect(() => {
    if (!current || read[current.file]) return
    let live = true
    void window.api.ruleFiles(list.paths, current.path).then((r) => {
      if (!live) return
      if ('error' in r) { data.notify({ kind: 'error', text: saidRule(r.error) }); return }
      setRead((x) => ({ ...x, [r.pack]: r }))
    })
    return () => { live = false }
  }, [current?.path, paths, read]) // eslint-disable-line react-hooks/exhaustive-deps

  // The other packs are read after it, so that the list says where conflicts are.
  useEffect(() => {
    if (!current || !read[current.file]) return
    const next = offered.find((p) => !read[p.file])
    if (!next) return
    let live = true
    void window.api.ruleFiles(list.paths, next.path).then((r) => { if (live && !('error' in r)) setRead((x) => (x[r.pack] ? x : { ...x, [r.pack]: r })) })
    return () => { live = false }
  }, [current?.path, offered, read]) // eslint-disable-line react-hooks/exhaustive-deps

  // Folders of a saved rule become the files they stand for.
  useEffect(() => {
    setMarks((x) => {
      let next = x
      for (const [pack, m] of Object.entries(x)) {
        const dirs = [...m.files].filter((f) => f.endsWith('/'))
        if (dirs.length && read[pack]) next = { ...next, [pack]: { ...m, files: new Set([...[...m.files].filter((f) => !f.endsWith('/')), ...read[pack].files.map((f) => f.path).filter((p) => dirs.some((d) => p.startsWith(d)))]) } }
      }
      return next
    })
  }, [read])

  // Saved a moment after each change, once there is something to keep.
  const take = useMemo(() => toTake(marks, read), [marks, read])
  const last = useRef('')
  useEffect(() => {
    if (!rule || (!rule.when.mods.length && !take.length)) return
    const now = JSON.stringify([rule, take])
    if (!last.current) { last.current = now; if (id) return }
    if (last.current === now) return
    unsaved.current = { ...rule, take }
    const h = setTimeout(() => { last.current = now; unsaved.current = null; void window.api.saveMyRule({ ...rule, take }) }, 500)
    return () => clearTimeout(h)
  }, [rule, take, id])
  // Gone to another tab before that: saved on the way out.
  const unsaved = useRef<MyRule | null>(null)
  useEffect(() => () => { if (unsaved.current) void window.api.saveMyRule(unsaved.current) }, [])

  // What the rule does right now, for a test that ends after the maker went on marking.
  const does = useRef('')
  does.current = JSON.stringify([rule?.when, take])
  /** A change of what the rule does: its last test counts no longer. */
  const change = useCallback((f: (r: MyRule) => MyRule, same = false) => setRule((r) => { if (!r) return r; const n = f(r); return same ? n : { ...n, tested: undefined } }), [])
  const edit = useCallback((file: string, f: (m: Marks) => void) => {
    setMarks((x) => { const o = x[file] ?? noMarks(); const m: Marks = { files: new Set(o.files), rows: new Map(o.rows), set: new Map(o.set), use: { ...o.use }, needs: new Set(o.needs) }; f(m); return { ...x, [file]: m } })
    change((r) => r)
  }, [change])

  if (!rule || !scan) return <p className="muted mdg-wait">{t('Loading…')}</p>
  const problem = ruleProblem({ when: rule.when, take })
  const leave = () => {
    unsaved.current = null
    const now = latest.current ?? rule
    if (now.when.mods.length || take.length) void window.api.saveMyRule({ ...now, take }).then(onDone)
    else onDone()
  }
  const setMods = (which: 'mods' | 'not', mods: RuleMod[]) => change((r) => ({ ...r, when: { ...r.when, [which]: mods } }))
  const chip = (which: 'mods' | 'not', m: RuleMod) => {
    const own = which === 'mods' ? (list.packs[m.key] ?? []).filter((p) => list.paths.includes(p.path)) : packs.filter((p) => keyOfPack(data, p) === m.key)
    const all = which === 'mods' ? rule.when.mods : rule.when.not ?? []
    return (
      <span className="rule-mod" key={which + m.key}>
        {m.name}
        {own.length > 0 && <select value={m.packs ? 'this' : 'any'} title={t('For which version of the mod?')} onChange={(e) => setMods(which, all.map((x) => (x === m ? { key: m.key, name: m.name, ...(e.target.value === 'this' ? { packs: own.map((p) => ({ file: p.file, size: p.size })) } : {}) } : x)))}>
          <option value="any">{t('any version')}</option><option value="this">{t('only this version')}</option>
        </select>}
        <button className="x" title={t('Remove')} onClick={() => setMods(which, all.filter((x) => x !== m))}>×</button>
      </span>
    )
  }
  return (
    <div className="rule">
      <div className="rule-top">
        <div className="a">
          <a className="rc-back" onClick={leave}>← {t('Recipes')}</a>
          <h2 className="fd">{id ? t('Your rule') : t('New rule')}</h2>
          <nav><a className={step === 'mark' ? 'on' : ''} onClick={() => setStep('mark')}>1 · {t('Mark')}</a>
            <a className={`${step === 'check' ? 'on' : ''}${problem ? ' off' : ''}`} title={problem ? saidRule(problem) : undefined} onClick={() => !problem && setStep('check')}>2 · {t('Check & share')}</a></nav>
        </div>
        <div className="rule-when">
          <span>{t('When')}</span>
          {rule.when.mods.length > 1 && <select value={rule.when.any ? 'any' : 'all'} onChange={(e) => change((r) => ({ ...r, when: { ...r.when, any: e.target.value === 'any' || undefined } }))}><option value="all">{t('all of these')}</option><option value="any">{t('any of these')}</option></select>}
          {rule.when.mods.map((m) => chip('mods', m))}
          <button className="link" onClick={() => setPicking('mods')}>+ {rule.when.mods.length ? t('Mod') : t('Choose a mod…')}</button>
          {rule.when.mods.length > 0 && <span>{rule.when.mods.length > 1 ? t('are loaded') : t('is loaded')}</span>}
          {!!rule.when.not?.length && <span>{t('but not')}</span>}
          {rule.when.not?.map((m) => chip('not', m))}
          {rule.when.mods.length > 0 && <button className="link" onClick={() => setPicking('not')}>+ {t('but not with…')}</button>}
        </div>
      </div>
      {!rule.when.mods.length ? (
        <div className="rule-start">
          <h3 className="fd">{t('Two mods that get in each other’s way?')}</h3>
          <p>{t('A rule leaves single files or table rows of a mod out, or changes single values, whenever the mods you choose are loaded together. For what is left out the game takes another mod’s version, or its own.')}</p>
          <p className="muted">{t('No file of a mod is changed, and nothing of it is in the rule.')}</p>
          <div className="row"><button className="primary" onClick={() => setPicking('mods')}>{t('Choose the mods…')}</button><button onClick={() => setPicking('text')}>{t('Paste a rule…')}</button></div>
        </div>
      ) : step === 'check' && !problem ? <CheckStep rule={rule} take={take} paths={list.paths} missing={list.missing} change={change} stamp={() => does.current} onBack={() => setStep('mark')} onShared={(x) => { unsaved.current = null; last.current = ''; void window.api.saveMyRule({ ...rule, ...x, take }).then(onDone) }} onUnmark={(l) => { for (const x of l) edit(x.pack, (m) => { m.files.delete(x.path); delete m.use[x.path] }) }} />
        : current ? <Marking key={current.path} pack={current} packs={offered} q={q} setQ={setQ} hits={(p) => { const s = searchFor(q); return s ? read[p.file]?.files.filter((f) => s(f.path)).length : undefined }} files={read[current.file]} foreign={foreign} shared={(p) => read[p.file]?.files.filter((f) => foreign(p.file, f)).length} list={list.paths} marks={marks} edit={edit} onPack={(p) => setPack(p.path)} onMore={() => setPicking('pack')} next={problem ? undefined : () => setStep('check')} inUse={(p) => list.paths.includes(p.path)} />
          : <div className="rule-start"><p className="warn-text">{t('None of these mods is installed. Install the one you want to take something out of.')}</p></div>}
      {(picking === 'mods' || picking === 'not') && <ModPicker title={picking === 'mods' ? t('Which mod?') : t('Not when this mod is loaded')} taken={[...keys, ...(rule.when.not ?? []).map((m) => m.key)]} installedOnly={picking === 'mods'} onClose={() => setPicking(null)}
        onPick={(m) => { setMods(picking, [...(picking === 'mods' ? rule.when.mods : rule.when.not ?? []), m]); setPicking(null) }} />}
      {picking === 'text' && <PasteRule onClose={() => setPicking(null)} onRule={(x) => { setMarks(fromTake(x.take)); change((r) => ({ ...r, when: x.when, solves: x.solves, what: x.what, by: me?.names[0] ?? r.by })); setPicking(null) }} />}
      {picking === 'pack' && <PackPicker packs={list.paths.flatMap((p) => byPath.get(p) ?? []).filter((p) => !offered.includes(p))} onClose={() => setPicking(null)} onPick={(p) => { setMore([...more, p.path]); setPack(p.path); setPicking(null) }} />}
    </div>
  )
}
const shareName = () => { try { return localStorage.getItem('shareName') ?? '' } catch { return '' } }

function ModPicker({ title, taken, installedOnly, onPick, onClose }: { title: string; taken: string[]; installedOnly: boolean; onPick(m: RuleMod): void; onClose(): void }) {
  const data = useData()
  useEscape(onClose)
  const [q, setQ] = useState('')
  const items = useMemo(() => {
    const out = new Map<string, FindItem & { sub: string; here: boolean }>()
    const add = (key: string, name: string, files: string[], here: boolean) => { if (!taken.includes(key) && !out.has(key)) out.set(key, { key, name, packs: files, sub: files.slice(0, 2).join(', ') + (files.length > 2 ? ' …' : ''), here }) }
    const by = new Map<string, InstalledPack[]>()
    for (const p of data.scan?.packs ?? []) { const x = keyOfPack(data, p); by.set(x, [...(by.get(x) ?? []), p]) }
    for (const [key, ps] of by) add(key, isOwnKey(key) ? titleOfPack(data, ps[0]) : nameOfKey(data.catalog, data.index, key), ps.map((p) => p.file), true)
    if (!installedOnly) for (const m of data.catalog.mods) if (m.status !== 'superseded') add(`mod:${m.id}`, m.name, m.packs.map((p) => p.file), false)
    return [...out.values()]
  }, [data, taken, installedOnly])
  const shown = q.trim() ? findMods(q, items) : items.filter((i) => i.here).sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="modal-backdrop" onClick={onClose}><div className="modal mdg-choose" onClick={(e) => e.stopPropagation()}>
      <button className="close" title={t('Close (Esc)')} onClick={onClose}>×</button>
      <h2>{title}</h2>
      <div className="row"><input autoFocus placeholder={t('Name or file…')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="list">{shown.slice(0, 80).map((i) => <button key={i.key} onClick={() => onPick({ key: i.key, name: i.name })}><b>{i.name}</b><small>{[i.sub, !i.here && t('not installed')].filter(Boolean).join(' · ')}</small></button>)}
        {!shown.length && <p className="muted">{t('Nothing found.')}</p>}</div>
    </div></div>
  )
}
function PackPicker({ packs, onPick, onClose }: { packs: InstalledPack[]; onPick(p: InstalledPack): void; onClose(): void }) {
  const data = useData()
  useEscape(onClose)
  return (
    <div className="modal-backdrop" onClick={onClose}><div className="modal mdg-choose" onClick={(e) => e.stopPropagation()}>
      <button className="close" title={t('Close (Esc)')} onClick={onClose}>×</button>
      <h2>{t('Another pack of this list')}</h2>
      <p className="muted">{t('Mods that come along because the chosen ones need them. For any other mod, add it to the condition above.')}</p>
      <div className="list">{packs.map((p) => <button key={p.path} onClick={() => onPick(p)}><b>{p.file}</b><small>{titleOfPack(data, p)}</small></button>)}
        {!packs.length && <p className="muted">{t('Nothing found.')}</p>}</div>
    </div></div>
  )
}

// ---- marking files -----------------------------------------------------------------------------------------------------------

type Line = { dir: string; files: RuleFile[] } | { file: RuleFile }
const isDir = (l: Line): l is { dir: string; files: RuleFile[] } => 'dir' in l

function Marking({ pack, packs, q, setQ, hits, files, shared, foreign, list, marks, edit, onPack, onMore, next, inUse }: {
  pack: InstalledPack; packs: InstalledPack[]; q: string; setQ(q: string): void; /** How many files of a pack the search finds. */ hits(p: InstalledPack): number | undefined; files?: RuleFiles; shared(p: InstalledPack): number | undefined; foreign(file: string, f: RuleFile): boolean; list: string[]; marks: Record<string, Marks>; edit(file: string, f: (m: Marks) => void): void
  onPack(p: InstalledPack): void; onMore(): void; next?(): void; inUse(p: InstalledPack): boolean
}) {
  const m = marks[pack.file] ?? noMarks()
  const [view, setView] = useState<View>('shared')
  const [at, setAt] = useState<string | null>(null)
  const [rows, setRows] = useState<string | null>(null)
  const [paste, setPaste] = useState(false)
  const anchor = useRef<string | null>(null)
  const all = useMemo(() => files?.files ?? [], [files])
  const isMarked = (f: RuleFile) => m.files.has(f.path) || !!m.rows.get(f.path)?.size || m.set.has(f.path)
  const fits = useCallback((f: RuleFile, v: View): boolean => v === 'all' || (v === 'shared' ? foreign(pack.file, f) : v === 'game' ? !!f.game : v !== 'marked' && v !== 'needs' && ruleKind(f.path) === v), [foreign, pack.file])
  const counts = useMemo(() => { const c = new Map<View, number>(); for (const v of ['shared', 'game', ...KINDS.map((k) => k[0])] as View[]) c.set(v, all.filter((f) => fits(f, v)).length); return c }, [all, fits])
  // It opens where conflicts are; a pack without any shows what replaces the game, else everything.
  useEffect(() => { if (files) setView(q ? 'all' : counts.get('shared') ? 'shared' : counts.get('game') ? 'game' : 'all') }, [files?.pack]) // eslint-disable-line react-hooks/exhaustive-deps
  const search = useMemo(() => searchFor(q), [q])
  const found = useMemo(() => all.filter((f) => (view === 'marked' ? isMarked(f) : fits(f, view)) && (!search || search(f.path))), [all, view, search, view === 'marked' ? m : null]) // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => {
    const out: Line[] = []
    let last = ''
    for (const f of [...found].sort((a, b) => (dirOf(a.path) === dirOf(b.path) ? a.path.localeCompare(b.path) : dirOf(a.path).localeCompare(dirOf(b.path))))) {
      const d = dirOf(f.path)
      if (d !== last) { out.push({ dir: d, files: [] }); last = d }
      const head = out.findLast(isDir)!
      head.files.push(f)
      out.push({ file: f })
    }
    return out
  }, [found])
  const selected = all.find((f) => f.path === at)
  const set = (paths: string[], on: boolean) => edit(pack.file, (x) => { for (const p of paths) { x.set.delete(p); if (on) { x.files.add(p); x.rows.delete(p) } else { x.files.delete(p); x.rows.delete(p); delete x.use[p] } } })
  const click = (f: RuleFile, shift: boolean) => {
    const on = !m.files.has(f.path)
    const a = shift && anchor.current ? lines.findIndex((l) => !isDir(l) && l.file.path === anchor.current) : -1
    const b = lines.findIndex((l) => !isDir(l) && l.file.path === f.path)
    set(a < 0 ? [f.path] : lines.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap((l) => (isDir(l) ? [] : [l.file.path])), a < 0 ? on : true)
    anchor.current = f.path
    setAt(f.path)
  }
  const onKey = (e: KeyboardEvent) => {
    const i = lines.findIndex((l) => !isDir(l) && l.file.path === at)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      for (let k = i + step; k >= 0 && k < lines.length; k += step) { const l = lines[k]; if (!isDir(l)) { setAt(l.file.path); break } }
    } else if (e.key === ' ' && selected) { e.preventDefault(); click(selected, e.shiftKey) } else if (e.key === 'Enter' && selected && hasRows(selected.path)) { e.preventDefault(); setRows(selected.path) }
  }
  const allOn = found.length > 0 && found.every((f) => m.files.has(f.path))
  const total = m.files.size + new Set([...[...m.rows].filter(([, k]) => k.size).map(([f]) => f), ...m.set.keys()].filter((f) => !m.files.has(f))).size
  const filter = (v: View, name: string, n: number | undefined) => <button key={v} className={view === v && !rows ? 'on' : ''} disabled={!n && v !== 'all'} onClick={() => { setRows(null); setView(v) }}><b>{name}</b><em>{n?.toLocaleString('en') ?? ''}</em></button>
  /** What counts without it, as long as nothing else is marked: another mod's version below this one, the game's, or nothing. */
  const without = (f: RuleFile): { from: string; idle?: boolean; choices: string[] } => {
    const above = f.others?.find((o) => o.above && !marks[o.pack]?.files.has(f.path))
    if (above) return { from: above.pack, idle: true, choices: [] }
    const below = (f.others ?? []).filter((o) => !marks[o.pack]?.files.has(f.path)).map((o) => o.pack)
    const choices = [...below, ...(f.game ? [''] : [])]
    const wish = m.use[f.path]
    return { from: wish !== undefined && choices.includes(wish) ? wish : choices[0] ?? '-', choices }
  }
  // One choice for all marked files shown, where there is one to make.
  const bulk = [...new Set(found.filter((f) => m.files.has(f.path)).map(without).filter((w) => w.choices.length > 1).flatMap((w) => w.choices))]
  return (
    <div className="rule-grid">
      <div className="l">
        <h4>{t('Take out of')}</h4>
        {packs.map((p) => {
          const x = marks[p.file]
          const n = x ? x.files.size + [...x.rows.values()].reduce((k, s) => k + s.size, 0) + x.needs.size + [...x.set.values()].reduce((k, v) => k + v.size, 0) : 0
          return <button key={p.path} className={p === pack ? 'on' : ''} onClick={() => onPack(p)}><b title={p.file}>{p.file}</b><em>{n ? t('{n} marked', { n }) : ''}</em><small>{[hits(p) !== undefined && tn(hits(p)!, '{n} file found', '{n} files found'), size(p.size), !!shared(p) && tn(shared(p)!, '{n} file shared', '{n} files shared'), !inUse(p) && t('not loaded with this list')].filter(Boolean).join(' · ')}</small></button>
        })}
        <button className="more" onClick={onMore}>+ {t('Another pack…')}</button>
        {files && <>
          <h4>{t('Show')}</h4>
          {filter('shared', t('Same file in another mod here'), counts.get('shared'))}
          {filter('game', t('Replaces a file of the game'), counts.get('game'))}
          {filter('all', t('All files'), all.length)}
          {total > 0 && filter('marked', t('Marked'), total)}
          <h4>{t('Only')}</h4>
          {KINDS.filter(([k]) => counts.get(k)).map(([k, name]) => filter(k, name(), counts.get(k)))}
          {files.needs.length > 0 && filter('needs', t('Packs it requires'), files.needs.length)}
        </>}
      </div>
      {!files ? <div className="m"><p className="muted">{t('Reading the pack…')}</p></div>
        : rows ? <Rows key={rows} pack={pack} file={rows} marks={m} onBack={() => setRows(null)} edit={(f) => edit(pack.file, f)} />
          : view === 'needs' ? (
            <div className="m">
              <p className="muted">{t('The game loads these packs from its data folder by itself, whether they are in the list or not. Mark one, and this mod no longer asks for it.')}</p>
              <Long items={files.needs} onKey={() => {}} render={(n) => <div className="line"><Box on={m.needs.has(n)} label={n} onClick={() => edit(pack.file, (x) => { if (!x.needs.delete(n)) x.needs.add(n) })} /><span className="nm">{n}</span><span /><span /></div>} />
              <div className="foot"><span>{t('For this the app loads a copy of the pack from its own folder ({size}). The mod’s file stays as it is.', { size: size(pack.size) })}</span></div>
            </div>
          ) : (
            <div className="m">
              {files.movie && <p className="warn-text">{t('The game always loads this kind of pack by itself, above everything else. A rule cannot take anything out of it.')}</p>}
              <div className="find"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Part of a name or folder; commas for one or the other')} />
                <button disabled={!found.length} onClick={() => set(found.map((f) => f.path), !allOn)}>{allOn ? tn(found.length, 'Unmark the {n} shown', 'Unmark all {n} shown') : tn(found.length, 'Mark the {n} shown', 'Mark all {n} shown')}</button>
                <button onClick={() => setPaste(true)}>{t('Paste a list…')}</button></div>
              <div className="line head"><span /><span>{t('File')}</span><span className="r">{t('Size')}</span><span>{bulk.length > 1 ? <select value="" title={t('For all marked files shown')} onChange={(e) => edit(pack.file, (x) => { for (const f of found) { const w = without(f); if (!m.files.has(f.path) || !w.choices.includes(e.target.value.slice(1))) continue; if (e.target.value.slice(1) === w.choices[0]) delete x.use[f.path]; else x.use[f.path] = e.target.value.slice(1) } })}><option value="">{t('Without it the game takes…')}</option>{bulk.map((c) => <option key={c} value={`=${c}`}>{t('all: {from}', { from: whose(c) })}</option>)}</select> : t('Without it the game takes')}</span></div>
              {!lines.length && <p className="muted none">{q ? t('Nothing found.') : t('No files here.')}</p>}
              {q && view !== 'all' && view !== 'marked' && (hits(pack) ?? 0) > found.length && <p className="muted none"><a onClick={() => setView('all')}>{t('Show all {n} files found', { n: hits(pack)!.toLocaleString('en') })}</a></p>}
              <Long items={lines} onKey={onKey} at={lines.findIndex((l) => !isDir(l) && l.file.path === at)} render={(l) => {
                if (isDir(l)) {
                  const n = l.files.filter((f) => m.files.has(f.path)).length
                  return <div className="line dir"><Box on={n === l.files.length} some={n > 0} label={l.dir} onClick={() => set(l.files.map((f) => f.path), n !== l.files.length)} /><span className="nm" title={l.dir}><bdi>{l.dir || '/'}</bdi></span><span className="r">{l.files.length}</span><span /></div>
                }
                const f = l.file, w = without(f), on = m.files.has(f.path), some = (m.rows.get(f.path)?.size ?? 0) + (m.set.get(f.path)?.size ?? 0)
                return (
                  <div className={`line${f.path === at ? ' sel' : ''}`} onClick={() => setAt(f.path)} onDoubleClick={() => hasRows(f.path) && setRows(f.path)}>
                    <Box on={on} some={!!some} label={f.path} onClick={(e) => click(f, e.shiftKey)} />
                    <span className="nm" title={f.path}>{nameOf(f.path)}{hasRows(f.path) && <a onClick={(e) => { e.stopPropagation(); setAt(f.path); setRows(f.path) }}>{some && !on ? tn(some, '{n} row marked', '{n} rows marked') : t('rows')} ›</a>}</span>
                    <span className="r">{size(f.size)}</span>
                    <span className={w.idle ? 'muted' : w.from === '-' && !canBeEmpty(f.path) ? 'warn-text' : 'ok-text'}>{w.idle ? t('already {pack}, it loads above', { pack: w.from })
                      : on && w.choices.length > 1 ? <select value={w.from} onClick={(e) => e.stopPropagation()} onChange={(e) => edit(pack.file, (x) => { if (e.target.value === w.choices[0]) delete x.use[f.path]; else x.use[f.path] = e.target.value })}>{w.choices.map((c) => <option key={c} value={c}>{whose(c)}</option>)}</select>
                        : whose(w.from, f.path)}</span>
                  </div>
                )
              }} />
              <div className="foot"><span>{t('{n} of {all} files marked', { n: m.files.size.toLocaleString('en'), all: all.length.toLocaleString('en') })}</span><span className="tip">{t('Shift-click marks everything in between, the box of a folder what is in it.')}</span></div>
            </div>
          )}
      <aside className="r">
        {selected && files && !rows && <Look pack={pack} file={selected} list={list} use={m.use[selected.path]} onRows={hasRows(selected.path) ? () => setRows(selected.path) : undefined} />}
        <h4>{t('In this rule')}</h4>
        <InRule marks={marks} onDrop={(file, what) => edit(file, (x) => { if (what === 'files') { x.files.clear(); x.use = {} } else if (what === 'needs') x.needs.clear(); else if (what.startsWith('=')) x.set.delete(what.slice(1)); else x.rows.delete(what) })} />
        <button className="primary wide" disabled={!next} onClick={next}>{t('Check & share')}</button>
        <p className="muted">{t('No file on your PC is changed. The app loads the other version on top.')}</p>
      </aside>
      {paste && <PasteList files={all} onClose={() => setPaste(false)} onMark={(p) => { set(p, true); setView('marked'); setQ(''); setPaste(false) }} />}
    </div>
  )
}
const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')))
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const hasRows = (p: string) => ['table', 'text'].includes(ruleKind(p))

function InRule({ marks, onDrop }: { marks: Record<string, Marks>; onDrop?(file: string, what: string): void }) {
  const lines = Object.entries(marks).flatMap(([pack, m]) => [
    ...(m.files.size ? [{ pack, what: 'files', title: [...m.files].some((f) => f.endsWith('/')) ? takesLine([{ pack, files: [...m.files] }]) : kindsOf([...m.files]) }] : []),
    ...[...m.rows].filter(([f, k]) => k.size && !m.files.has(f)).map(([f, k]) => ({ pack, what: f, title: f.endsWith('.loc') ? `${tn(k.size, '{n} text', '{n} texts')} · ${nameOf(f)}` : `${tn(k.size, '{n} row', '{n} rows')} · ${f.split('/')[1].replace(/_tables$/, '')}` })),
    ...[...m.set].filter(([f]) => !m.files.has(f)).map(([f, v]) => ({ pack, what: `=${f}`, title: `${tn(countValues(v), '{n} changed value', '{n} changed values')} · ${f.endsWith('.loc') ? nameOf(f) : f.split('/')[1].replace(/_tables$/, '')}` })),
    ...(m.needs.size ? [{ pack, what: 'needs', title: tn(m.needs.size, '{n} required pack', '{n} required packs') }] : [])
  ])
  if (!lines.length) return <p className="muted">{t('Nothing marked yet.')}</p>
  return <div className="in">{lines.map((l) => <div key={l.pack + l.what}><b>{l.title}</b>{onDrop && <button className="x" title={t('Unmark')} onClick={() => onDrop(l.pack, l.what)}>×</button>}<small>{l.pack}</small></div>)}</div>
}

function PasteList({ files, onMark, onClose }: { files: RuleFile[]; onMark(paths: string[]): void; onClose(): void }) {
  useEscape(onClose)
  const [text, setText] = useState('')
  const wanted = text.split(/\r?\n/).map((l) => l.trim().replace(/^["'\s]+|["',;\s]+$/g, '').replace(/[\\/]+/g, '/').toLowerCase()).filter(Boolean)
  const found = files.filter((f) => wanted.some((w) => f.path === w || f.path.startsWith(w.endsWith('/') ? w : `${w}/`))).map((f) => f.path)
  const lost = wanted.filter((w) => !files.some((f) => f.path === w || f.path.startsWith(w.endsWith('/') ? w : `${w}/`)))
  return (
    <div className="modal-backdrop" onClick={onClose}><div className="modal rule-paste" onClick={(e) => e.stopPropagation()}>
      <button className="close" title={t('Close (Esc)')} onClick={onClose}>×</button>
      <h2>{t('Paste a list of files')}</h2>
      <p className="muted">{t('One path per line, as RPFM copies them. A folder marks everything in it.')}</p>
      <textarea autoFocus rows={10} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      {lost.length > 0 && <p className="warn-text">{tn(lost.length, '{n} line is not in this pack:', '{n} lines are not in this pack:')} {lost.slice(0, 3).join(', ') + (lost.length > 3 ? ' …' : '')}</p>}
      <div className="form-actions"><button className="primary" disabled={!found.length} onClick={() => onMark(found)}>{tn(found.length, 'Mark {n} file', 'Mark {n} files')}</button></div>
    </div></div>
  )
}

/** A rule somebody sent as text. */
function PasteRule({ onRule, onClose }: { onRule(r: NonNullable<ReturnType<typeof ruleFromText>>): void; onClose(): void }) {
  useEscape(onClose)
  const [text, setText] = useState('')
  const r = useMemo(() => ruleFromText(text), [text])
  return (
    <div className="modal-backdrop" onClick={onClose}><div className="modal rule-paste" onClick={(e) => e.stopPropagation()}>
      <button className="close" title={t('Close (Esc)')} onClick={onClose}>×</button>
      <h2>{t('Paste a rule')}</h2>
      <p className="muted">{t('Somebody sent you a rule as text (Check & share → Copy as text)? Paste it here.')}</p>
      <textarea autoFocus rows={10} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      {text.trim() && !r && <p className="warn-text">{t('This is no rule.')}</p>}
      {r && <RuleWords rule={r} take={r.take} />}
      <div className="form-actions"><button className="primary" disabled={!r} onClick={() => r && onRule(r)}>{t('Take it over')}</button></div>
    </div></div>
  )
}

/** The selected file, and next to it what counts without it. */
function Look({ pack, file, list, use, onRows }: { pack: InstalledPack; file: RuleFile; list: string[]; use?: string; onRows?(): void }) {
  const [p, setP] = useState<RulePreview | null>(null)
  const kind = ruleKind(file.path)
  const none = kind === 'table' || kind === 'text' || kind === 'sound'
  useEffect(() => {
    setP(null)
    if (none) return
    let live = true
    const h = setTimeout(() => void window.api.rulePreview(list, pack.path, file.path, use).then((r) => { if (live && !('error' in r)) setP(r) }), 120)
    return () => { live = false; clearTimeout(h) }
  }, [pack.path, file.path, use, list.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  const text = p?.mine.shown && 'text' in p.mine.shown ? p.mine.shown.text : null
  const other = p?.instead.shown && 'text' in p.instead.shown ? p.instead.shown.text : null
  const dims = (s?: RulePreview['mine']) => (s?.shown && 'w' in s.shown ? `${s.shown.w} × ${s.shown.h}` : '')
  return (
    <div className="look">
      <h4>{t('Selected file')}</h4>
      <p className="path">{file.path}</p>
      {onRows && <button onClick={onRows}>{kind === 'text' ? t('Choose single texts…') : t('Choose single rows…')}</button>}
      {p && kind === 'picture' && <div className="two">
        <div><RulePicture side={p.mine} /><small>{t('In this pack')}<br />{dims(p.mine)}</small></div>
        <div><RulePicture side={p.instead} none={p.instead.from === '-' ? t('Nothing') : undefined} /><small>{whose(p.instead.from, file.path)}<br />{dims(p.instead)}</small></div>
      </div>}
      {text !== null && (other === null ? <pre>{text.slice(0, 6000)}</pre> : p!.same ? null : <pre>{lineChanges(other, text).slice(0, 40).map((h, i) => <span key={i}><small>{t('line {n}', { n: h.at })}</small>{h.removed.slice(0, 30).map((l, k) => <del key={`d${k}`}>{l || ' '}</del>)}{h.added.slice(0, 30).map((l, k) => <ins key={`i${k}`}>{l || ' '}</ins>)}</span>)}</pre>)}
      {text !== null && other !== null && !p!.same && <p className="muted">{t('Struck out: {from}. Green: this pack.', { from: whose(p!.instead.from, file.path) })}</p>}
      {p?.same && <p className="muted">{t('Both are the same: taking it out changes nothing.')}</p>}
      {p?.idle && <p className="muted">{t('{pack} loads above and has this file too, so this one does not count now.', { pack: p.instead.from })}</p>}
      {p && p.instead.from === '-' && !canBeEmpty(file.path) && <p className="warn-text">{t('Only this mod has the file. It is gone in a copy of the pack that the app loads instead ({size}); usually it is enough to take out what names it.', { size: size(pack.size) })}</p>}
    </div>
  )
}

// ---- marking rows --------------------------------------------------------------------------------------------------------------

type RowFilter = 'all' | 'changed' | 'new' | 'marked'
function Rows({ pack, file, marks, edit, onBack }: { pack: InstalledPack; file: string; marks: Marks; edit(f: (m: Marks) => void): void; onBack(): void }) {
  const [tb, setTb] = useState<RuleTable | null>(null)
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<RowFilter>('all')
  const [at, setAt] = useState<number | null>(null)
  const anchor = useRef<number | null>(null)
  useEffect(() => { void window.api.ruleTable(pack.path, file).then((r) => setTb('fields' in r ? r : { fields: [], keyed: false, rows: [], error: r.error })) }, [pack.path, file])
  const whole = marks.files.has(file)
  const on = marks.rows.get(file) ?? new Set<string>()
  const mine = marks.set.get(file)
  const changesOf = useCallback((r: RuleTable['rows'][number]) => (r.game && tb ? tb.fields.flatMap((f, i) => (r.values[i] !== r.game![i] ? [{ f, a: r.game![i], b: r.values[i] }] : [])) : null), [tb])
  const loc = file.endsWith('.loc')
  const search = useMemo(() => searchFor(q), [q])
  const found = useMemo(() => (tb?.rows ?? []).map((r, i) => ({ r, i })).filter(({ r }) => (only === 'all' || (only === 'marked' ? on.has(r.key) || !!mine?.has(r.key) : only === 'new' ? !r.game : !!r.game && !!changesOf(r)?.length)) && (!search || search(`${r.name ?? ''} ${r.values.join(' ')}`))), [tb, only, search, changesOf, only === 'marked' ? on : null, only === 'marked' ? mine : null]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!tb) return <div className="m"><p className="muted">{t('Reading the table…')}</p></div>
  /** Another value for one field; the mod's own takes the change back. */
  const put = (r: RuleTable['rows'][number], i: number, value: string) => edit((m) => {
    const all: Values = new Map(m.set.get(file)), v = { ...all.get(r.key) }
    if (value === r.values[i]) delete v[tb.fields[i]]; else v[tb.fields[i]] = value
    if (Object.keys(v).length) all.set(r.key, v); else all.delete(r.key)
    if (all.size) m.set.set(file, all); else m.set.delete(file)
  })
  const set = (keys: string[], add: boolean) => edit((m) => {
    const left: Values = new Map(m.set.get(file)); keys.forEach((k) => left.delete(k)); if (left.size) m.set.set(file, left); else m.set.delete(file)
    const s = new Set(m.rows.get(file)); if (m.files.delete(file)) tb.rows.forEach((r) => s.add(r.key)); for (const k of keys) { if (add) s.add(k); else s.delete(k) } if (s.size) m.rows.set(file, s); else m.rows.delete(file)
  })
  const click = (i: number, shift: boolean) => {
    const k = tb.rows[i].key
    const a = shift && anchor.current !== null ? found.findIndex((x) => x.i === anchor.current) : -1, b = found.findIndex((x) => x.i === i)
    set(a < 0 ? [k] : found.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.r.key), a < 0 ? !(whole || on.has(k)) : true)
    anchor.current = i
    setAt(i)
  }
  const onKey = (e: KeyboardEvent) => {
    const p = found.findIndex((x) => x.i === at)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = found[Math.max(0, Math.min(found.length - 1, p + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) setAt(n.i) } else if (e.key === ' ' && at !== null) { e.preventDefault(); click(at, e.shiftKey) } else if (e.key === 'Escape') onBack()
  }
  const sel = at === null ? null : tb.rows[at]
  const allOn = found.length > 0 && found.every(({ r }) => whole || on.has(r.key))
  const n = { changed: tb.rows.filter((r) => changesOf(r)?.length).length, fresh: tb.rows.filter((r) => !r.game).length }
  const tab = (v: RowFilter, name: string, k?: number) => (k === 0 ? null : <a className={only === v ? 'on' : ''} onClick={() => setOnly(v)}>{name}{k !== undefined && <span> {k.toLocaleString('en')}</span>}</a>)
  return (
    <div className="m">
      <div className="where"><a onClick={onBack}>← {t('Files')}</a><b>{loc ? nameOf(file) : file.split('/')[1].replace(/_tables$/, '')}</b><small>{loc ? file : nameOf(file)}</small>
        <button className="end" onClick={() => { edit((m) => { if (!m.files.delete(file)) { m.files.add(file); m.rows.delete(file); m.set.delete(file) } }) }}>{whole ? t('Do not take it out as a whole') : loc ? t('Take out the whole file') : t('Take out the whole table')}</button></div>
      {tb.error || !tb.keyed ? <p className="warn-text">{saidRule(tb.error ?? 'The app cannot read this table by its rows. It can be taken out as a whole.')}</p> : <>
        <div className="find"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={loc ? t('Key or text; commas for one or the other') : t('Name, key or value; commas for one or the other')} autoFocus />
          <button disabled={!found.length} onClick={() => set(found.map((x) => x.r.key), !allOn)}>{allOn ? tn(found.length, 'Unmark the {n} shown', 'Unmark all {n} shown') : tn(found.length, 'Mark the {n} shown', 'Mark all {n} shown')}</button></div>
        <div className="flt">{tab('all', t('All rows'), tb.rows.length)}{!loc && tab('changed', t('Changes the game’s'), n.changed)}{!loc && tab('new', t('New rows'), n.fresh)}{on.size + (mine?.size ?? 0) > 0 && tab('marked', t('Marked'), on.size + (mine?.size ?? 0))}</div>
        <div className="line rows head"><span /><span>{loc ? t('Key') : t('Row')}</span>{!loc && <span>{t('In the game')}</span>}<span>{loc ? t('Text') : t('What the mod changes')}</span></div>
        {!found.length && <p className="muted none">{t('Nothing found.')}</p>}
        <Long items={found} onKey={onKey} at={found.findIndex((x) => x.i === at)} render={({ r, i }) => {
          const ch = changesOf(r), own = Object.entries(mine?.get(r.key) ?? {}).map(([f, b]) => ({ f, a: r.values[tb.fields.indexOf(f)], b }))
          return (
            <div className={`line rows${loc ? ' loc' : ''}${i === at ? ' sel' : ''}`} onClick={() => setAt(i)}>
              <Box on={whole || on.has(r.key)} some={own.length > 0} label={r.key} onClick={(e) => click(i, e.shiftKey)} /><span className="nm" title={r.key}>{r.key.replace(/\|/g, ' · ')}</span>
              {!loc && <span title={r.name}>{r.name ?? ''}</span>}
              <span>{own.length ? own.slice(0, 3).map((c) => <span key={c.f} className="ch own">{!loc && <small>{c.f}</small>} <del>{c.a || '–'}</del> → {c.b || '–'}</span>) : loc ? r.values[1] : !ch ? <em>{t('new row')}</em> : !ch.length ? <em>{t('the same as the game’s')}</em> : ch.slice(0, 3).map((c, k) => <span key={k} className="ch"><small>{c.f}</small> <del>{c.a || '–'}</del> → {c.b || '–'}</span>)}</span>
            </div>
          )
        }} />
        {sel && <div className="fields">{tb.fields.map((f, i) => (loc && !i ? null : <Field key={`${sel.key}|${i}`} name={f} kind={tb.kinds?.[i]} value={sel.values[i]} game={sel.game?.[i]} now={mine?.get(sel.key)?.[f]} isKey={!!tb.keys?.includes(i)} locked={whole || on.has(sel.key)} onPut={(v) => put(sel, i, v)} />))}</div>}
        <div className="foot"><span>{whole ? t('The whole table is taken out.') : t('{n} of {all} rows marked', { n: on.size.toLocaleString('en'), all: tb.rows.length.toLocaleString('en') })}</span><span className="tip">{sel ? (whole || on.has(sel.key) ? t('This row is taken out. Unmark it to change its values instead.') : t('Click a value to change it.')) : t('Marked rows are taken out. Click a row to change single values in it.')}</span></div>
      </>}
    </div>
  )
}

/** One value of a row: a click makes it a field. */
function Field({ name, kind, value, game, now, isKey, locked, onPut }: { name: string; kind?: string; value: string; game?: string; now?: string; isKey: boolean; locked: boolean; onPut(v: string): void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)
  const own = now !== undefined
  const keep = (v: string, leave: boolean) => { const ok = valueFor(kind!, v); if (ok !== null) { onPut(ok); setTyped(null) } else if (leave) setTyped(null); else setWrong(true) }
  if (typed !== null) {
    return (
      <span className="edit"><small>{name}</small> <input autoFocus size={Math.max(8, Math.min(60, typed.length + 2))} className={wrong ? 'wrong' : ''} value={typed} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => { setTyped(e.target.value); setWrong(false) }} onBlur={() => keep(typed, true)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') keep(typed, false); else if (e.key === 'Escape') { e.preventDefault(); setTyped(null) } }} />
        {game !== undefined && game !== typed && <a onMouseDown={(e) => { e.preventDefault(); keep(game, true) }}>{t('the game’s: {value}', { value: game || '–' })}</a>}
        {wrong ? <em className="warn-text">{/[hilHpP]/.test(kind!) ? t('A whole number belongs here.') : /[fd]/.test(kind!) ? t('A number belongs here.') : t('This value does not fit here.')}</em> : isKey && <em>{t('This is what the row is found by: with another one, the row of the old name counts as the game or another mod has it.')}</em>}</span>
    )
  }
  const open = () => { if (kind === 'b') onPut((now ?? value) === 'yes' ? 'no' : 'yes'); else { setWrong(false); setTyped(now ?? value) } }
  const differs = game !== undefined && game !== value
  return (
    <span className={own ? 'own' : differs ? 'd' : ''}><small>{name}</small> {own ? <del>{value || '–'}</del> : differs && <del>{game || '–'}</del>} {locked || !name || !kind ? value || '–' : <button className="val" title={t('Change it')} onClick={open}>{(now ?? value) || '–'}</button>}
      {own && !locked && <a title={t('As the mod has it')} onClick={() => onPut(value)}>↺</a>}</span>
  )
}

// ---- check, test, share ---------------------------------------------------------------------------------------------------------

/** "When A and B are loaded together, leave out …" */
export function RuleWords({ rule, take }: { rule: Pick<MyRule, 'when'>; take: RuleTake[] }) {
  const names = (l: RuleMod[], word: string) => l.map((m, i) => <span key={m.key}>{i > 0 && (i === l.length - 1 ? ` ${word} ` : ', ')}<b>{m.name}</b></span>)
  const { mods, any, not } = rule.when
  const out = take.filter((x) => takesLine([x], true)), changed = take.filter((x) => x.set?.length)
  const of = (l: RuleTake[], what: (x: RuleTake) => string) => l.map((x, i) => <span key={x.pack}>{i > 0 && (i === l.length - 1 ? ` ${t('and')} ` : ', ')}<b>{what(x)}</b> {t('of')} {x.pack}</span>)
  return (
    <p className="rule-say">
      {t('When')} {names(mods, any ? t('or') : t('and'))} {mods.length > 1 && !any ? t('are loaded together') : t('is loaded')}{not?.length ? <> {t('without')} {names(not, t('or'))}</> : null}, {out.length > 0 && <>{t('these are left out:')} {of(out, (x) => takesLine([x], true))}</>}{out.length > 0 && changed.length > 0 && '; '}{changed.length > 0 && <>{t('these are changed:')} {of(changed, (x) => tn(countTakes([x]).values, '{n} value', '{n} values'))}</>}.
    </p>
  )
}
const allTakes = (take: RuleTake[]) => take.flatMap((x) => [
  ...(x.files ?? []).map((f) => ({ pack: x.pack, name: f, note: x.use?.[f] !== undefined ? t('instead: {from}', { from: whose(x.use[f]) }) : f.endsWith('/') ? t('everything in it, also what an update adds') : '' })),
  ...(x.rows ?? []).flatMap((r) => r.keys.map((k) => ({ pack: x.pack, name: `${r.file} · ${k.replace(/\|/g, ' · ')}`, note: '' }))),
  ...(x.set ?? []).flatMap((s) => Object.entries(s.values).map(([f, v]) => ({ pack: x.pack, name: `${s.file} · ${s.key.replace(/\|/g, ' · ')}${s.file.endsWith('.loc') ? '' : ` · ${f}`}`, note: `→ ${v || '–'}` }))), ...(x.needs ?? []).map((n) => ({ pack: x.pack, name: n, note: t('required pack') }))
])
export function TakeList({ take }: { take: RuleTake[] }) {
  const all = allTakes(take)
  const [more, setMore] = useState(false)
  return <ul className="rule-takes">{(more ? all : all.slice(0, 12)).map((x) => <li key={x.pack + x.name} title={`${x.pack}: ${x.name}`}>{x.name.includes('/') && !x.name.endsWith('/') ? <>{nameOf(x.name)} <small>{dirOf(x.name)}</small></> : x.name}{x.note && <small> {x.note}</small>}</li>)}{all.length > 12 && !more && <li><a onClick={() => setMore(true)}>{t('{n} more', { n: all.length - 12 })}</a></li>}</ul>
}

function CheckStep({ rule, take, paths, missing, change, stamp, onBack, onShared, onUnmark }: { rule: MyRule; take: RuleTake[]; paths: string[]; missing: string[]; change(f: (r: MyRule) => MyRule, same?: boolean): void; stamp(): string; onBack(): void; onShared(x: Pick<MyRule, 'by' | 'shared' | 'url'>): void; onUnmark(l: { pack: string; path: string }[]): void }) {
  const data = useData()
  const me = data.author?.ok ? data.author.author : undefined
  const [check, setCheck] = useState<RuleCheck | null>(null)
  const [error, setError] = useState('')
  const [test, setTest] = useState<{ with: boolean; r: RuleTest | null } | null>(null)
  const [sending, setSending] = useState(false)
  const key = JSON.stringify([take, paths])
  useEffect(() => { setCheck(null); setError(''); void window.api.checkRule(paths, take).then((r) => ('error' in r ? setError(r.error) : setCheck(r))) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = async (withIt: boolean) => {
    setTest({ with: withIt, r: null })
    const was = stamp()
    const r = await window.api.testRule(paths, take, withIt).catch((e) => ({ ok: false, menu: false, message: String((e as Error).message ?? e) }) as RuleTest)
    setTest({ with: withIt, r })
    // Changed while the game ran: what was tested is not what the rule is now.
    if (withIt && r.menu && stamp() === was) change((x) => ({ ...x, tested: new Date().toISOString(), game: data.scan?.gameVersion, use: x.use ?? true }), true)
  }
  const running = !!test && !test.r
  const files = check?.instead.reduce((n, i) => n + i.files + i.rows, 0) ?? 0
  const bad = !!check && !files && !check.copies.length
  // A mod author shares under their name; anybody else under the name they give (rules are open to everyone, RULES_FOR_ALL).
  const by = me ? me.names[0] : rule.by.trim()
  const canShare = (!!me || (RULES_FOR_ALL && !!by)) && !!rule.tested && !bad && rule.what.trim().length >= 8
  const share = async () => {
    setSending(true)
    if (!me) localStorage.setItem('shareName', by)
    await window.api.saveMyRule({ ...rule, take, by, at: new Date().toISOString() })
    const r = await window.api.shareRule(rule.id)
    setSending(false)
    data.notify({ kind: r.ok ? 'done' : 'error', text: saidRule(r.message) })
    if (r.ok) onShared({ by, shared: r.id, url: r.url })
  }
  const line = (ok: boolean | null, text: ReactNode, note?: ReactNode) => <li className={ok === null ? 'p' : ok ? undefined : 'w'}>{text}{note && <small>{note}</small>}</li>
  return (
    <div className="rule-check">
      <div className="m">
        <RuleWords rule={rule} take={take} />
        <TakeList take={take} />
        {error && <p className="warn-text">{saidRule(error)}</p>}
        {check && <>
          <h3 className="fd">{t('What counts instead')}</h3>
          <div className="instead">{check.instead.map((i) => <div key={i.from}><span>{[i.files > 0 && tn(i.files, '{n} file', '{n} files'), i.rows > 0 && (i.from === '=' ? tn(i.rows, '{n} value', '{n} values') : tn(i.rows, '{n} row', '{n} rows'))].filter(Boolean).join(', ')}</span><b className="ok-text">{whose(i.from)}</b></div>)}{!check.instead.length && <p className="warn-text">{t('Nothing changes with this rule.')}</p>}</div>
          <h3 className="fd">{t('Checks')}</h3>
          <ul className="ck">
            {check.gone.length ? line(false, tn(check.gone.length, '{n} marked entry is no longer in the pack', '{n} marked entries are no longer in the pack'), check.gone.slice(0, 4).map((g) => g.path).join(', ')) : line(true, t('Everything marked is there'))}
            {check.idle.length > 0 && line(false, tn(check.idle.length, '{n} marked file does not count anyway', '{n} marked files do not count anyway'), t('{pack} loads above and has them too', { pack: [...new Set(check.idle.map((i) => i.by))].join(', ') }))}
            {check.twice.length > 0 && line(false, tn(check.twice.length, '{n} changed row now has the name of another row of its table', '{n} changed rows now have the name of another row of their table'), check.twice.slice(0, 4).map((g) => g.path).join(', '))}
            {check.over.length > 0 && line(false, tn(new Set(check.over.map((o) => o.path)).size, '{n} changed row does not count', '{n} changed rows do not count'), t('{pack} has the same row, and the game takes that one', { pack: [...new Set(check.over.map((i) => i.by))].join(', ') }))}
            {check.same.length > 0 && line(false, <>{tn(check.same.length, '{n} marked file is the same without the rule', '{n} marked files are the same without the rule')} <a onClick={() => onUnmark(check.same)}>{t('Unmark them')}</a></>, t('Taking them out changes nothing: {files}', { files: check.same.slice(0, 3).map((x) => nameOf(x.path)).join(', ') + (check.same.length > 3 ? ' …' : '') }))}
            {check.copies.map((c) => <li key={c.pack} className="w">{t('{pack} is loaded as a copy without them', { pack: c.pack })}<small>{t('Only this pack has {files}. Players need {size} more on their disk; the mod’s own file stays as it is.', { files: [...c.files, ...c.needs].slice(0, 3).map(nameOf).join(', ') + (c.files.length + c.needs.length > 3 ? ' …' : ''), size: size(c.size) })}</small></li>)}
            {check.size > 100 * 1024 * 1024 && line(false, t('The pack on top gets large: {size}', { size: size(check.size) }), t('It is written once per player, and again when a mod changes.'))}
            {missing.length > 0 && line(false, t('Not installed, but the mods need it: {names}', { names: missing.join(', ') }))}
            {rule.tested ? line(true, t('With the rule the game reaches the main menu'), [data.scan?.gameVersion && t('Game {version}', { version: rule.game ?? data.scan.gameVersion }), tn(paths.length, '{n} pack', '{n} packs')].filter(Boolean).join(' · '))
              : test?.with && test.r ? line(false, !test.r.ok ? test.r.message : test.r.stop ? t('The game still stops: {table}', { table: [test.r.stop.pack, test.r.stop.table].filter(Boolean).join(', ') }) : t('The game closed before its main menu')) : line(null, running && test?.with ? t('The game runs. Close it once you are in the main menu, or play a few turns first.') : t('Not tried in the game yet'))}
            {test && !test.with && (test.r ? line(null, test.r.menu ? t('Without the rule it reaches the main menu too') : t('Without the rule the game does not reach its main menu')) : line(null, t('The game runs without the rule, to compare.')))}
            {rule.tested && line(null, t('Look at it yourself'), t('The app only sees that the game starts, not whether everything looks right.'))}
          </ul>
        </>}
        {!check && !error && <p className="muted">{t('Checking…')}</p>}
        <div className="row"><button className={rule.tested ? undefined : 'primary'} disabled={running || !check || bad} onClick={() => void start(true)}>{running && test?.with ? t('Waiting for the game…') : rule.tested ? t('Test again') : t('Test it in the game')}</button>
          <button disabled={running} onClick={() => void start(false)}>{running && !test?.with ? t('Waiting for the game…') : t('Test without the rule')}</button><button className="link" onClick={onBack}>{t('Mark more')}</button></div>
        <p className="muted">{tn(paths.length, 'Starts the game with this mod.', 'Starts the game with these mods and what they need, {n} packs.')}</p>
      </div>
      <aside className="r">
        <h4>{t('For you')}</h4>
        <label className="toggle"><input type="checkbox" checked={!!rule.use} onChange={(e) => change((r) => ({ ...r, use: e.target.checked }), true)} /> {t('Use it in my playsets')}</label>
        <p className="muted">{t('Whenever these mods are loaded together in one of them. Each playset can turn it off.')}</p>
        <p><a onClick={() => void navigator.clipboard.writeText(ruleAsText({ ...rule, take })).then(() => data.notify({ kind: 'done', text: t('Copied. Somebody else can paste it under New rule.') }))}>{t('Copy as text')}</a> <span className="muted">{t('for somebody who shall try it first')}</span></p>
        <h4>{t('Share it')}</h4>
        <p className="muted">{t('Only names of files and rows and the values you typed are in it, nothing of the mods. It goes in right away, and players say whether it works.')}</p>
        <label>{t('What does it solve?')}<textarea rows={3} maxLength={300} value={rule.what} onChange={(e) => { const what = e.target.value; change((r) => ({ ...r, what }), true) }} placeholder={t('e.g. Miao Ying keeps her own face next to the Warmaidens packs.')} /></label>
        {canSolve(rule.when) && <label className="toggle"><input type="checkbox" checked={!!rule.solves} onChange={(e) => { const solves = e.target.checked || undefined; change((r) => ({ ...r, solves }), true) }} /> {t('With it these mods go together: the app no longer calls them a conflict')}</label>}
        {!me && RULES_FOR_ALL && <label>{t('Your name')}<input type="text" maxLength={40} value={rule.by} onChange={(e) => { const name = e.target.value; change((r) => ({ ...r, by: name }), true) }} /></label>}
        {me ? <p className="muted">{t('Players see: {text}', { text: ruleLine(me.names[0]) })}</p>
          : RULES_FOR_ALL ? <p className="muted">{t('Players see: {text}', { text: ruleLine(by || '…') })} · {t('It is offered to them until three players say it works.')}</p>
          : <p className="muted">{t('Sharing is open to mod authors with a key for now (Settings → Mod author).')}</p>}
        <button className="primary wide" disabled={!canShare || sending} title={!rule.tested ? t('Test it in the game first.') : undefined} onClick={() => void share()}>{sending ? t('Sending…') : rule.shared ? t('Share the change') : t('Share the rule')}</button>
        <h4>{t('After an update of a mod')}</h4>
        <p className="muted">{t('The rule goes on working while the marked files are still there under the same names.')}</p>
      </aside>
    </div>
  )
}
/** What a rule does, for the player whose playset it applies to. */
export function RuleDialog({ rule, onClose }: { rule: Pick<MyRule, 'when' | 'take' | 'what' | 'by'>; onClose(): void }) {
  useEscape(onClose)
  return (
    <div className="modal-backdrop" onClick={onClose}><div className="modal rule-dialog" onClick={(e) => e.stopPropagation()}>
      <button className="close" title={t('Close (Esc)')} onClick={onClose}>×</button>
      <h2>{rule.what}</h2>
      <p className="muted">{ruleLine(rule.by)}</p>
      <RuleWords rule={rule} take={rule.take} />
      <TakeList take={rule.take} />
      <p className="muted">{t('No file on your PC is changed. The app loads the other version on top.')}</p>
    </div></div>
  )
}
export const ruleLine = (by: string): string => t('Rule by {name}', { name: by })
