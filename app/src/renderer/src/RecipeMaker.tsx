import { useEffect, useMemo, useRef, useState } from 'react'
import type { EventPack } from '@shared/api'
import { onlyData, type RecipeDraft, type RecipeTest } from '@shared/recipes'
import { testList } from '@shared/recipetest'
import { useData } from './data'
import { t, tn } from './i18n'
import { answered, communityLine, installedFor, kilobytes, kindsLine, modOfPack, modSize, othersOf, titleOfPack, WhatChanges } from './Recipes'
import { Chooser, size } from './Versions'

/**
 * Modding → Recipes → Make a recipe (mocks/rc2): the mod as published and the modder's repaired version become a recipe, which is tried in the
 * game – only one that reached the main menu can be shared. One that changes only tables and texts, or comes with a mod author's key, is
 * offered right away; anything else waits for a maintainer (the relay decides that itself, relay/recipes.js).
 */
export function RecipeMaker({ modId, picked, onDone }: { modId?: string; picked: EventPack[]; onDone(): void }) {
  const data = useData()
  const { catalog, index, scan } = data
  const installed = useMemo(() => scan?.packs ?? [], [scan])
  const [pair, setPair] = useState<{ old?: string; new?: string }>(() => ({
    old: modId ? installedFor(data, modId).sort((a, b) => Number(!!b.old) - Number(!!a.old) || b.size - a.size)[0]?.path : undefined
  }))
  const [choosing, setChoosing] = useState<'old' | 'new' | null>(null)
  const [draft, setDraft] = useState<RecipeDraft | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState<RecipeTest | 'running' | null>(null)
  const [what, setWhat] = useState('')
  const [stops, setStops] = useState(false)
  const me = data.author?.ok ? data.author.author : undefined
  const [name, setName] = useState(() => { try { return localStorage.getItem('shareName') ?? '' } catch { return '' } })
  const [sending, setSending] = useState(false)
  const run = useRef(0)
  const original = installed.find((p) => p.path === pair.old)
  const mod = modOfPack(data, original) ?? (modId ? index.mods.get(modId) : undefined)

  useEffect(() => {
    const n = ++run.current
    setDraft(null)
    setError('')
    setTest(null)
    if (!pair.old || !pair.new) return
    setBusy(true)
    void window.api.makeRecipe([pair.old, ...othersOf(data, pair.old).filter((p) => p !== pair.new)], pair.new).catch((e) => ({ error: String((e as Error).message ?? e) })).then((r) => {
      if (n !== run.current) return
      setBusy(false)
      if ('error' in r) { setError(r.error); return }
      setDraft(r)
      setStops(r.stops || !!mod?.stopsGame)
    })
  }, [pair.old, pair.new])

  const inside = draft?.inside
  const list = useMemo(() => {
    const own = inside ? installed.filter((p) => inside.packs.some((x) => x.file.toLowerCase() === p.file.toLowerCase() && x.size === p.size)) : []
    return testList(catalog, index, installed, mod?.id, own)
  }, [inside, installed, mod, catalog, index])
  const start = async () => {
    const n = run.current
    setTest('running')
    const r = await window.api.testRecipe(list.paths).catch((e) => ({ ok: false, menu: false, message: String((e as Error).message ?? e) }))
    if (n === run.current) setTest(r)
  }
  const running = test === 'running'
  const result = running ? null : test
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
    return (
      <button className="ver" onClick={() => setChoosing(side)}>
        <small>{side === 'old' ? t('The mod as published') : t('Your repaired version')}</small>
        <b>{path ? path.split(/[\\/]/).pop() : t('Choose a pack…')}</b>
        {path && <span>{[p && new Date(p.mtime).toLocaleDateString(), p && size(p.size), p ? (p.source === 'workshop' ? t('Workshop') : t('in the game’s data folder')) : path.replace(/[\\/][^\\/]+$/, '')].filter(Boolean).join(' · ')}</span>}
      </button>
    )
  }
  const data_ = !!inside && onlyData(inside.kinds)
  const direct = data_ || !!me
  return (
    <div className={`mdg-vs rc${draft ? ' two' : ''}`}>
      <div className="m">
        <a className="rc-back" onClick={onDone}>← {t('Recipes')}</a>
        <div className="pair">{box('old')}<span className="arrow">→</span>{box('new')}</div>
        {modId && !pair.old && <p className="muted hint">{t('{mod} is not installed. Get it first: the recipe is made from the published version.', { mod: mod?.name ?? modId })} <a onClick={() => data.openMod(modId)}>{t('See the mod')}</a></p>}
        {pair.old && !pair.new && <p className="muted hint">{t('Repair the mod in RPFM as usual and save it under another name – the whole mod, or a pack with only the files you changed. Then choose it here.')}</p>}
        {error && <p className="warn-text">{answered(error)}</p>}
        {busy && <p className="muted">{t('Making the recipe…')}</p>}
        {inside && <WhatChanges r={inside} />}
      </div>
      {inside && (
        <aside className="r">
          <h3>{t('The recipe')}</h3>
          <p className="rc-size"><b>{kilobytes(inside.size)}</b> {t('instead of {size}. Only your changes are in it, no file of the mod.', { size: modSize(inside) })}</p>
          <h3>{t('Checks')}</h3>
          <ul className="ck">
            {data_ ? <li>{t('Only tables and texts')}</li> : <li className="w">{t('It changes more than tables and texts')}<small>{kindsLine(inside.kinds)}</small></li>}
            <li>{t('Gives exactly your repaired files')}</li>
            {draft!.removed.length > 0 && <li className="w">{tn(draft!.removed.length, 'You took {n} file out', 'You took {n} files out')}<small>{t('A recipe cannot do that: for players they stay in the mod.')}</small></li>}
            {list.missing.length > 0 && <li className="w">{t('Not installed, but the mod needs it: {names}', { names: list.missing.join(', ') })}</li>}
            {passed ? <li>{t('With the recipe the game reaches the main menu')}{inside.game && <small>{t('Game {version}', { version: inside.game })}</small>}</li>
              : result ? <li className="w">{!result.ok ? answered(result.message) : result.stop ? t('The game still stops: {table}', { table: [result.stop.pack, result.stop.table].filter(Boolean).join(', ') }) : t('The game did not reach the main menu')}</li>
                : <li className="p">{running ? t('The game runs. Close it once you are in the main menu, or play a few turns first.') : t('Not tried in the game yet')}</li>}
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
        </aside>
      )}
      {choosing && (
        <Chooser side={choosing} title={choosing === 'old' ? t('The mod as published') : t('Your repaired version')} other={pair[choosing === 'old' ? 'new' : 'old']} picked={picked}
          onPick={(p) => { setPair({ ...pair, [choosing]: p }); setChoosing(null) }} onClose={() => setChoosing(null)} />
      )}
    </div>
  )
}
