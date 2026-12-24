import { useEffect, useMemo, useRef, useState } from 'react'
import type { EventPack, InstalledPack } from '@shared/api'
import { firstPicks, type ModifiedReport } from '@shared/modified'
import { onlyData, type RecipeDraft, type RecipeTest } from '@shared/recipes'
import { testList } from '@shared/recipetest'
import { useData } from './data'
import { t, tn } from './i18n'
import { ChangeGroups, day, originOf, Out } from './Modified'
import { answered, communityLine, installedFor, kilobytes, kindsLine, modOfPack, othersOf, titleOfPack } from './Recipes'
import { mayMakeRules } from './ModRules'
import { Chooser, size } from './Versions'

/** What was ticked last for two files, while the app is open. */
const ticks = new Map<string, string[]>()
type Slot = 'old' | 'new' | 'base'
/** main/modified.ts: compared again, not shown. */
const CHANGED = 'A file has changed since the comparison.'

/**
 * Modding → Recipes → Make a recipe (mocks/rc2, mc2, mc3): the original next to the modder's own version, every change to tick or leave; the ticked
 * ones become a recipe, which is tried in the game – only one that reached the main menu can be shared. One that changes only tables and texts, or
 * comes with a mod author's key, is offered right away; anything else waits for a maintainer (the relay decides that itself, relay/recipes.js).
 * `copy`: one of the modder's changed copies in the data folder (Modified.tsx).
 */
export function RecipeMaker({ modId, copy, picked, onDone, onRule }: { modId?: string; copy?: string; picked: EventPack[]; onDone(): void; onRule(): void }) {
  const data = useData()
  const { catalog, index, scan } = data
  const installed = useMemo(() => scan?.packs ?? [], [scan])
  const twin = (path?: string) => { const file = path?.split(/[\\/]/).pop()!.toLowerCase(); return file ? installed.find((p) => p.source === 'workshop' && p.path !== path && p.file.toLowerCase() === file)?.path : undefined }
  const [pair, setPair] = useState<Partial<Record<Slot, string>>>(() => ({
    old: copy ? twin(copy) : modId ? installedFor(data, modId).sort((a, b) => Number(!!b.old) - Number(!!a.old) || b.size - a.size)[0]?.path : undefined, new: copy
  }))
  const [choosing, setChoosing] = useState<Slot | null>(null)
  const [report, setReport] = useState<ModifiedReport | null>(null)
  const [picks, setPicks] = useState<string[] | null>(null)
  const [draft, setDraft] = useState<RecipeDraft | null>(null)
  const [error, setError] = useState('')
  const [tooMuch, setTooMuch] = useState('')
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState<RecipeTest | 'running' | null>(null)
  const [what, setWhat] = useState('')
  const [stops, setStops] = useState(false)
  const me = data.author?.ok ? data.author.author : undefined
  const [name, setName] = useState(() => { try { return localStorage.getItem('shareName') ?? '' } catch { return '' } })
  const [sending, setSending] = useState(false)
  const run = useRef(0)
  // A download from another folder is the original too: its name says which mod it is.
  const original = useMemo((): InstalledPack | undefined => installed.find((p) => p.path === pair.old) ?? (pair.old ? { file: pair.old.split(/[\\/]/).pop()!, source: 'data', path: pair.old, size: 0, mtime: 0 } : undefined), [installed, pair.old])
  const mod = modOfPack(data, original) ?? (modId ? index.mods.get(modId) : undefined) ?? modOfPack(data, installed.find((p) => p.path === pair.new))
  const origin = original && originOf(data, original)
  const mine = installed.find((p) => p.path === pair.new)
  const page = !original && mine ? originOf(data, mine).page : undefined
  const updated = origin?.updated
  const originals = () => [pair.old!, ...othersOf(data, pair.old!).filter((p) => p !== pair.new)]
  const pairKey = `${pair.old}|${pair.new}|${pair.base ?? ''}`
  // A file saved again in RPFM while this is open is compared anew: what is ticked must be what is shown.
  const [round, setRound] = useState(0)
  useEffect(() => {
    if (!report) return
    const seen = [[pair.old!, report.original], [pair.new!, report.copy]] as const
    const look = () => { if (!document.hidden) for (const [path, f] of seen) void window.api.packStamp(path).then((s) => { if (s && s !== `${f.size}:${f.mtime}`) setRound((n) => n + 1) }) }
    const timer = window.setInterval(look, 4000)
    window.addEventListener('focus', look)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', look) }
  }, [report]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setReport(null)
    setPicks(null)
    setDraft(null)
    setError('')
    if (!pair.old || !pair.new) return
    let gone = false
    void window.api.modifiedReport(originals(), pair.new, updated, pair.base).catch((e) => ({ error: String((e as Error).message ?? e) })).then((r) => {
      if (gone) return
      if ('error' in r) { setError(r.error); return }
      const ids = new Set(r.files.flatMap((f) => f.changes.map((c) => c.id)))
      setReport(r)
      setPicks(ticks.get(r.stamp)?.filter((i) => ids.has(i)) ?? firstPicks(r))
    })
    return () => { gone = true }
  }, [pairKey, updated, round]) // eslint-disable-line react-hooks/exhaustive-deps

  // The recipe follows the ticks, a moment after the last one.
  useEffect(() => {
    const n = ++run.current
    setDraft(null)
    setTooMuch('')
    setTest(null)
    setBusy(false)
    if (!picks || !report) return
    ticks.set(report.stamp, picks)
    if (!picks.length) return
    setBusy(true)
    const timer = window.setTimeout(() => {
      void window.api.makeRecipe(originals(), pair.new!, { ids: picks, updated, base: pair.base, stamp: report.stamp }).catch((e) => ({ error: String((e as Error).message ?? e) })).then((r) => {
        if (n !== run.current) return
        setBusy(false)
        if ('error' in r) { if (r.error === CHANGED) setRound((x) => x + 1); else setTooMuch(r.error); return }
        setDraft(r)
        setStops(r.stops || !!mod?.stopsGame)
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [picks]) // eslint-disable-line react-hooks/exhaustive-deps

  const on = useMemo(() => new Set(picks ?? []), [picks])
  const pick = (ids: string[], yes: boolean) => setPicks((p) => { const s = new Set(p ?? []); for (const i of ids) { if (yes) s.add(i); else s.delete(i) } return [...s] })

  const inside = draft?.inside
  const list = useMemo(() => {
    // By their paths: the modder's copy can have the name and the size of the original.
    const own = (draft?.used ?? []).flatMap((path) => installed.find((p) => p.path === path) ?? (original?.path === path ? original : []))
    // The original is tried, not the modder's copy of it in the data folder.
    const files = new Set(own.map((p) => p.file.toLowerCase()))
    return testList(catalog, index, installed.filter((p) => own.includes(p) || !files.has(p.file.toLowerCase())), mod?.id, own)
  }, [draft, original, installed, mod, catalog, index])
  const [gameOpen, setGameOpen] = useState(false) // also after another tick: one test at a time
  const start = async () => {
    const n = run.current
    setTest('running')
    setGameOpen(true)
    const r = await window.api.testRecipe(list.paths).catch((e) => ({ ok: false, menu: false, message: String((e as Error).message ?? e) }))
    setGameOpen(false)
    if (n === run.current) setTest(r)
  }
  const running = test === 'running' || gameOpen
  const result = gameOpen || test === 'running' ? null : test
  const passed = !!result?.menu
  const share = async () => {
    setSending(true)
    const modName = mod?.name ?? (original ? titleOfPack(data, original) : '')
    const r = await window.api.shareRecipe({ mod: mod?.id, modName, by: me ? me.names[0] : name.trim(), what: what.trim(), stops, original: pair.old, fixed: pair.new }, !!me)
    setSending(false)
    data.notify({ kind: r.ok ? 'done' : 'error', text: answered(r.message) })
    if (!r.ok) return
    try { if (!me) localStorage.setItem('shareName', name.trim()) } catch { /* only for this session */ }
    onDone()
  }
  const box = (side: 'old' | 'new') => {
    const path = pair[side]
    const p = installed.find((x) => x.path === path)
    const file = report?.[side === 'old' ? 'original' : 'copy'] ?? p
    const where = !path ? '' : p ? (p.source === 'workshop' ? t('Workshop') : t('in the game’s data folder')) : path.replace(/[\\/][^\\/]+$/, '')
    const when = side === 'new' ? file && t('Saved {day}', { day: day(file.mtime) }) : updated !== undefined && (origin?.by ? t('Updated {day} by {name}', { day: day(updated), name: origin.by }) : t('Updated {day}', { day: day(updated) }))
    return (
      <button className="ver" onClick={() => setChoosing(side)}>
        <small>{side === 'old' ? t('Original') : t('Your copy')}</small>
        <b>{path ? path.split(/[\\/]/).pop() : t('Choose a pack…')}</b>
        {when && <span className="when">{when}</span>}
        {path && <span>{[where, file && size(file.size)].filter(Boolean).join(' · ')}</span>}
      </button>
    )
  }
  const late = !!report && updated !== undefined && updated > report.copy.mtime
  const data_ = !!inside && onlyData(inside.kinds)
  const direct = data_ || !!me
  const title = original ? titleOfPack(data, original) : mod?.name
  const save = async () => {
    const x = await window.api.saveRepaired('draft', `${(title ?? 'mod').replace(/[^\p{L}\p{N} _-]/gu, '').trim()} - my changes.pack`)
    if (x) data.notify({ kind: x.error ? 'error' : 'done', text: x.error ? answered(x.error) : t('Saved: {path}', { path: x.path! }) })
  }
  const CHOOSE: Record<Slot, string> = { old: t('The original mod'), new: t('Your changed copy'), base: t('The version you started from') }
  return (
    <div className={`mdg-vs rc${report?.files.length ? ' two' : ''}`}>
      <div className="m">
        <a className="rc-back" onClick={onDone}>← {t('Recipes')}</a>
        <h2 className="fd">{title ?? t('Make a recipe')}</h2>
        <div className="pair">{box('old')}<span className="arrow">→</span>{box('new')}
          {origin?.page && <p className="mc-links"><Out url={origin.page.url}>{origin.page.label}</Out>{origin.notes && <Out url={origin.notes}>{t('Change notes')}</Out>}</p>}</div>
        {origin?.newer && <p className="warn-text hint">{t('There is a newer version from {day}, which Steam has not downloaded yet. A recipe fits one version only: let Steam update the mod first.', { day: day(origin.newer) })}</p>}
        {modId && !pair.old && <p className="muted hint">{t('{mod} is not installed. Get it first: a recipe is made from the original.', { mod: mod?.name ?? modId })} <a onClick={() => data.openMod(modId)}>{t('See the mod')}</a></p>}
        {!pair.new && pair.old && <p className="muted hint">{t('Change the mod in RPFM and save it under another name: the whole mod, or a pack with only the files you changed. Then choose it here.')}</p>}
        {pair.new && !pair.old && <p className="muted hint">{t('This mod is not on the Workshop, so the app has no original here. Download the current version, unpack it into any folder and choose it as the original.')}{page && <> <Out url={page.url}>{page.label}</Out></>}</p>}
        {pair.new && !pair.old && mayMakeRules(data) && <p className="muted hint">{t('Do you only leave out files of the mod? A rule does that whatever its version is, so it survives updates.')} <a onClick={() => onRule()}>{t('Make a rule…')}</a></p>}
        {!pair.old && !pair.new && !modId && <p className="muted hint">{t('Choose your changed copy of a mod and the original. You see every change and decide which ones go into the recipe.')}</p>}
        {error && <p className="warn-text">{answered(error)}</p>}
        {pair.old && pair.new && !report && !error && <p className="muted">{t('Comparing…')}</p>}
        {report && !report.files.length && <p>{t('Your copy holds the same files as the original.')}</p>}
        {report && late && !pair.base && <p className="hint mc-late">{t('The original was updated after you saved your copy. Some differences can be the author’s work, not yours: check the ticks.')} {t('If you still have the version you started from, the app can tell for certain.')} <a onClick={() => setChoosing('base')}>{t('Choose that version…')}</a></p>}
        {report && report.files.length > 0 && !late && !pair.base && <p className="muted hint">{t('Did you start from an older version than this original? Then choose that one too, or your recipe can undo what its author changed since.')} <a onClick={() => setChoosing('base')}>{t('Choose that version…')}</a></p>}
        {pair.base && <p className="hint mc-late">{t('You started from {file}.', { file: pair.base.split(/[\\/]/).pop()! })} <a onClick={() => setPair({ ...pair, base: undefined })}>{t('Undo')}</a></p>}
        {report && picks && <ChangeGroups r={report} picked={on} onPick={pick} />}
        {report && report.lacks.length > 0 && <details className="mc-lacks"><summary>{tn(report.lacks.length, 'The original has {n} file that your copy does not have. It stays in the mod.', 'The original has {n} files that your copy does not have. They stay in the mod.')}</summary>
          <p className="muted">{t('A recipe cannot take files out.')}</p><ul>{report.lacks.slice(0, 200).map((f) => <li key={f}>{f}</li>)}</ul></details>}
      </div>
      {!!report?.files.length && (
        <aside className="r">
          <h3>{t('The recipe')}</h3>
          {!picks?.length ? <p>{t('Tick at least one change.')}</p> : busy ? <p className="muted">{t('Making the recipe…')}</p> : tooMuch ? <p className="warn-text">{answered(tooMuch)}</p> : inside && <>
            <p className="rc-size"><b>{kilobytes(inside.size)}</b> {tn(picks.length, 'with {n} change. Nothing else of the mod is in it.', 'with {n} changes. Nothing else of the mod is in it.')}</p>
            <ul className="ck">
              {data_ ? <li>{t('Only tables and texts')}</li> : <li className="w">{t('It changes more than tables and texts')}<small>{kindsLine(inside.kinds)}</small></li>}
              {list.missing.length > 0 && <li className="w">{t('Not installed, but the mod needs it: {names}', { names: list.missing.join(', ') })}</li>}
              {passed ? <li>{t('With the recipe the game reaches the main menu')}{inside.game && <small>{t('Game {version}', { version: inside.game })}</small>}</li>
                : result ? <li className="w">{!result.ok ? answered(result.message) : result.stop ? t('The game still stops: {table}', { table: [result.stop.pack, result.stop.table].filter(Boolean).join(', ') }) : t('The game did not reach the main menu')}</li>
                : <li className="p">{running ? t('The game runs. Close it once you are in the main menu, or play a few turns first.') : t('Not tried in the game yet')}</li>}
              {result?.asks && <li className="w">{t('{pack} asks for this mod by its file name, so the game loaded your copy as well. Move it out of the data folder for a clean test.', { pack: result.asks })}</li>}
            </ul>
            <div className="row"><button className={passed ? undefined : 'primary'} disabled={running} onClick={() => void start()}>{running ? t('Waiting for the game…') : passed ? t('Test again') : t('Test it in the game')}</button></div>
            {!passed && !running && <p className="foot">{list.paths.length === 1 ? t('Starts the game with only this mod.') : t('Starts the game with this mod and what it needs, {n} packs.', { n: list.paths.length })}</p>}
            <h3>{t('Share it')}</h3>
            <p className="foot">{direct ? t('It goes in right away. Players rate it after playing; a fix that fails for most of them is no longer offered.')
              : t('Scripts and interface files could do more than repair a mod, so a maintainer looks at them before players get the fix.')}</p>
            <label>{t('What did you fix?')}<textarea rows={3} maxLength={600} value={what} onChange={(e) => setWhat(e.target.value)} placeholder={t('e.g. Runs with game 9.0 again. Played 20 turns, the new units work.')} /></label>
            <label className="toggle"><input type="checkbox" checked={stops} onChange={(e) => setStops(e.target.checked)} /> {t('The game stops without this fix')}</label>
            {!me && <label>{t('Your name')}<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>}
            <p className="foot">{t('Players see:')} {communityLine(me ? me.names[0] : name.trim() || '…')}</p>
            <div className="row"><button className="primary" disabled={!passed || sending || what.trim().length < 8 || (!me && !name.trim())} title={passed ? undefined : t('Test it in the game first.')} onClick={() => void share()}>{direct ? t('Share the fix') : t('Send for review')}</button></div>
            <h3>{t('Or keep it to yourself')}</h3>
            <p className="foot">{t('Your ticked changes as a pack of their own. Load it above the original instead of your whole copy.')}</p>
            <div className="row"><button onClick={() => void save()}>{t('Save as a pack…')}</button></div>
          </>}
        </aside>
      )}
      {choosing && (
        <Chooser side={choosing === 'new' ? 'new' : 'old'} title={CHOOSE[choosing]} other={choosing === 'new' ? pair.old : pair.new} picked={picked}
          onPick={(p) => { setPair(choosing === 'base' ? { ...pair, base: p } : { ...pair, base: undefined, [choosing]: p, ...(choosing === 'new' && !pair.old ? { old: twin(p) } : {}) }); setChoosing(null) }} onClose={() => setChoosing(null)} />
      )}
    </div>
  )
}
