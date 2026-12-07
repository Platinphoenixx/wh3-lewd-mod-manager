import { useState } from 'react'
import { lookPoint, type CheckPoint } from '@shared/check'
import type { LookUntil, PickOne, Suggestion } from '@shared/suggest'
import { useData } from './data'
import { FlagLink } from './FlagDialog'
import { t, tn } from './i18n'

/** What keeping a character's looks by stage is called. */
export const keepStagesLabel = (s: LookUntil) => (s.campaign ? t("Keep the campaign's looks") : t("Keep your list's looks"))
/** How long a look holds in a list that changes it by stage. */
export const untilLabel = (s: LookUntil) => (s.partly ? t('Mostly until her first stage') : t('Until her first stage'))

const SHOWN = 10
const PICK_SHOWN = 5
const NONE = '-'

function SuggestionName({ s }: { s: Suggestion }) {
  const data = useData()
  return <a className="plain" title={s.mod.summary} onClick={(e) => { e.preventDefault(); data.openMod(s.mod.id) }}>{s.mod.name}</a>
}

/**
 * Step 1, "Decide": the places where only one of several mods can be used (versions of one add-on, reskins
 * of the same character). An option is selected at first only where players of this kind of list really use it
 * and it replaces nothing in the profile; "Apply" adds the chosen ones and remembers "None of these" so the
 * question does not come back.
 */
export function DecideChoices({ picks, onApply, flagged, onFlag, onUnflag }: {
  picks: PickOne[]; onApply(add: string[], declined: string[]): void
  flagged?: Record<string, string>; onFlag?(p: CheckPoint): void; onUnflag?(rule: string): void
}) {
  // What is picked per choice: one key, or several where options go together (`PickOne.multi`).
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  if (!picks.length) return null

  const id = (p: PickOne) => p.pick[0].key
  const sel = (p: PickOne) => picked[id(p)] ?? p.preselects ?? (p.preselect ? [p.preselect] : [])
  const choice = (p: PickOne) => sel(p)[0] ?? NONE
  const set = (p: PickOne, keys: string[]) => setPicked((prev) => ({ ...prev, [id(p)]: keys }))
  // Ticking one drops the ticked ones it does not work with.
  const toggle = (p: PickOne, key: string) => {
    const now = sel(p)
    set(p, now.includes(key) ? now.filter((k) => k !== key) : [...now.filter((k) => !p.clash?.[key]?.[k] && !p.clash?.[k]?.[key]), key])
  }
  const apply = () => {
    const add = picks.flatMap(sel)
    // The options not taken are answered too, so the same question does not come back without the chosen one.
    const declined = picks.flatMap((p) => p.pick.map((s) => s.key).filter((k) => !sel(p).includes(k)))
    onApply(add, declined)
  }

  return (
    <section className="fill-profile">
      <div className="fill-head">
        <h2>{t('Decide')}</h2>
        <span className="muted small">{t('Optional. Where most players take one option, it is ticked.')}</span>
      </div>
      <div className="fill-col" style={{ marginTop: 12 }}>
        {picks.map((p) => (
          <div key={id(p)} className="fill-row fill-pick">
            <div className="pick-head">{p.multi ? t('Pick any') : t('Pick one')}: <span className="muted">{p.stage
              ? (p.pick.every((s) => s.until)
                ? t('{by} changes how {character} looks by stage. These only show before her first stage.', { by: p.stage.by, character: p.stage.character })
                : t('{by} changes how {character} looks by stage. Those marked “Until her first stage” only show before it.', { by: p.stage.by, character: p.stage.character }))
              : p.multi ? t('{note}; some go together', { note: p.note }) : p.note}</span></div>
            {[...(expanded.has(id(p)) ? p.pick : p.pick.slice(0, PICK_SHOWN)).map((s) => ({ key: s.key, s })), ...(p.multi ? [] : [{ key: NONE, s: null }])].map(({ key, s }) => p.multi && s ? (
              <label key={key} className="pick-option">
                <input type="checkbox" checked={sel(p).includes(key)} onChange={() => toggle(p, key)} />
                <span><SuggestionName s={s} /><span className="why">{[...(sel(p).includes(key) ? [] : sel(p).map((k) => p.clash?.[key]?.[k]).filter((x): x is string => !!x).slice(0, 1)), ...(s.until ? [untilLabel(s.until)] : []), ...s.reasons].join(' · ')}</span></span>
              </label>
            ) : (
              <label key={key} className="pick-option">
                <input type="radio" name={`pick-${id(p)}`} checked={choice(p) === key} onChange={() => set(p, key === NONE ? [] : [key])} />
                {s ? <span><SuggestionName s={s} /><span className="why">{[...(s.until ? [untilLabel(s.until)] : []), ...s.reasons].join(' · ')}</span></span> : p.stage ? <span>{keepStagesLabel(p.stage)}<span className="why">{p.stage.stages ? tn(p.stage.stages, '{n} stage look, nothing to install', '{n} stage looks, nothing to install') : t('Nothing to install')}</span></span> : <span className="muted">{p.kept ? t('None, keep the look from {mod}', { mod: p.kept }) : t('None of these')}</span>}
              </label>
            ))}
            {p.stage && onFlag && (() => {
              const point = lookPoint(p.stage)
              return <div className="more"><FlagLink rule={point.rule} flagged={flagged} onFlag={() => onFlag(point)} onUnflag={() => onUnflag?.(point.rule)} /></div>
            })()}
            {p.pick.length > PICK_SHOWN && (
              <div className="more">
                <a onClick={() => setExpanded((prev) => new Set(prev.has(id(p)) ? [...prev].filter((x) => x !== id(p)) : [...prev, id(p)]))}>
                  {expanded.has(id(p)) ? t('Fewer options') : tn(p.pick.length - PICK_SHOWN, '{n} more option', '{n} more options')}
                </a>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="decide-actions">
        <button className="btn primary" onClick={apply}>{picks.length === 1 ? t('Apply this choice') : t('Apply these {n} choices', { n: picks.length })}</button>
        <span className="small muted">{t('What they need comes along.')}</span>
      </div>
    </section>
  )
}

/**
 * Step 1, "Add more": suggested lewd and general mods that fit, each with why it is suggested. All are
 * ticked (untick to leave one out); the list itself opens on request. Added mods leave the list.
 */
export function SuggestedMods({ lewd, general, character, total, browsing, onAdd, onBrowse }: {
  lewd: Suggestion[]; general: Suggestion[]; character: string; total: number; browsing: boolean
  onAdd(keys: string[]): void; onBrowse(): void
}) {
  // Ticked at first: what belongs to this list (tied to its mods, for its character or faction, used in lists for it);
  // a mod only popular in other characters' lists is offered unticked.
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set([...lewd, ...general].filter((s) => !s.strong && !s.fits).map((s) => s.key)))
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState(false)

  const visible = (id: string, list: Suggestion[]) => (expanded.has(id) ? list : list.slice(0, SHOWN))
  const chosen = (list: Suggestion[]) => list.filter((s) => !skipped.has(s.key)).map((s) => s.key)
  const toggle = (set: (f: (prev: Set<string>) => Set<string>) => void, key: string) => set((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  const all = [...chosen(visible('lewd', lewd)), ...chosen(visible('general', general))]
  const count = lewd.length + general.length

  return (
    <section className="fill-profile">
      <div className="fill-head">
        <h2>{t('Add more')}</h2>
        <span className="muted small">{count ? t('{n} mods that fit {name}.', { n: all.length, name: character }) : t('Nothing more to suggest.')}</span>
      </div>
      <p className="fill-actions">
        {count > 0 && <button className="btn primary" disabled={!all.length} onClick={() => onAdd(all)}>{t('Add the {n} suggested', { n: all.length })}</button>}
        {count > 0 && <button className="btn" onClick={() => setOpen(!open)}>{open ? t('Hide them') : t('Show them')}</button>}
        <button className="btn ghost" onClick={onBrowse}>{browsing ? t('Hide the full list') : t('Browse all {n}', { n: total })}</button>
      </p>
      {open && count > 0 && (
        <div className="fill-cols">
          {column('lewd', t('Lewd mods'), lewd)}
          {column('general', t('General mods'), general)}
        </div>
      )}
    </section>
  )

  function column(id: string, title: string, list: Suggestion[]) {
    if (!list.length) return <div className="fill-col"><h3>{title}</h3><p className="small muted">{t('Nothing more to suggest.')}</p></div>
    const shown = visible(id, list)
    const keys = chosen(shown)
    return (
      <div className="fill-col">
        <h3>
          {title} <span className="muted">{t('{n} suggested', { n: list.length })}</span>
          <button disabled={!keys.length} onClick={() => onAdd(keys)}>{t('Add {n}', { n: keys.length })}</button>
        </h3>
        {shown.map((s) => (
          <label key={s.key} className="fill-row">
            <input type="checkbox" checked={!skipped.has(s.key)} onChange={() => toggle(setSkipped, s.key)} />
            <SuggestionName s={s} />
            <div className="why">{s.reasons.join(' · ')}</div>
          </label>
        ))}
        {list.length > SHOWN && (
          <div className="more">
            <a onClick={() => toggle(setExpanded, id)}>{expanded.has(id) ? t('Show fewer') : t('Show {n} more', { n: list.length - SHOWN })}</a>
          </div>
        )}
      </div>
    )
  }
}
