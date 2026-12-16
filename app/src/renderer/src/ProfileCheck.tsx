import { useState } from 'react'
import { CHECK_LABEL, type CheckAction, type CheckPoint } from '@shared/check'
import { parseTargetKey } from '@shared/match'
import { ideaGroups, type SuggestionEntry } from '@shared/suggest'
import { KIND_LABEL, useData } from './data'
import { ModCover, withParents } from './ModCover'
import { FlagLink } from './FlagDialog'
import { untilLabel } from './Suggestions'
import { t as tr } from './i18n'

/**
 * Check tab of an imported list: what the catalog would warn about, with its reasons. The list runs for the player, so
 * these are hints: change something, keep it as it is, or flag the rule as wrong.
 */
export function ProfileCheck({ points, kept, flagged, onAction, onKeep, onShowAgain, onFlag, onUnflag }: {
  points: CheckPoint[]; kept: string[]; flagged?: Record<string, string>
  onAction(a: CheckAction): void; onKeep(rule: string): void; onShowAgain(rule: string): void; onFlag(p: CheckPoint): void; onUnflag(rule: string): void
}) {
  const data = useData()
  const isKept = (p: CheckPoint) => kept.includes(p.rule)
  const cover = (p: CheckPoint) => p.keys.flatMap((k) => {
    const t = parseTargetKey(k)
    const m = 'mod' in t ? data.index.mods.get(t.mod) : undefined
    return m ? withParents(data.index.mods, m) : []
  })
  const sorted = [...points].sort((a, b) => Number(isKept(a)) - Number(isKept(b)))
  return (
    <section>
      <p className="callout small">{tr('What the catalog would warn about. Your list stays as it is unless you change it.')}</p>
      {!points.length && <p className="muted">{tr('Nothing to warn about.')}</p>}
      {sorted.map((p) => (
        <article key={p.rule} className={`doubt ${isKept(p) ? 'kept' : ''}`}>
          <div className="doubt-thumb"><ModCover mods={cover(p)} placeholder={CHECK_LABEL[p.kind]} /></div>
          <div>
            <div className={`doubt-kind ${p.info ? 'info' : ''}`}>
              {CHECK_LABEL[p.kind]}
              {isKept(p) && <span className="doubt-state"> · {tr('kept')}</span>}
              {flagged?.[p.rule] && <span className="doubt-state flagged"> · {tr('you flagged this {when}', { when: flagged[p.rule] })}</span>}
            </div>
            <strong>{p.title}</strong>
            <div className="doubt-why">{p.why}</div>
            <div className="small muted">
              {p.sourceUrl ? <a onClick={() => window.api.openExternal(p.sourceUrl!)}>{p.source}</a> : p.source}
            </div>
            {flagged?.[p.rule] && <div className="doubt-status">{tr('Changes nothing for others until a maintainer decides.')}</div>}
            {p.status && <div className="doubt-status">{p.status}</div>}
          </div>
          <div className="doubt-acts">
            {isKept(p) ? <button onClick={() => onShowAgain(p.rule)}>{tr('Show again')}</button> : (
              <>
                {p.actions.map((a) => <button key={a.type + a.key} className={a.primary ? 'primary' : ''} onClick={() => onAction(a)}>{a.label}</button>)}
                <button onClick={() => onKeep(p.rule)}>{tr('Keep as it is')}</button>
              </>
            )}
            <FlagLink rule={p.rule} flagged={flagged} onFlag={() => onFlag(p)} onUnflag={() => onUnflag(p.rule)} />
          </div>
        </article>
      ))}
    </section>
  )
}

const SHOWN = 12

/** Ideas tab of an imported list: what fits the mods it already has. Nothing is added until the player picks it. */
export function ProfileIdeas({ entries, declined, onAdd }: { entries: SuggestionEntry[]; declined: Set<string>; onAdd(keys: string[]): void }) {
  const data = useData()
  const [picked, setPicked] = useState<Map<string, string | undefined>>(new Map())
  const [open, setOpen] = useState<Set<string>>(new Set())
  const groups = ideaGroups(entries, declined)
  const toggle = (key: string, pickOf?: string) => setPicked((prev) => {
    const next = new Map(prev)
    if (next.has(key)) next.delete(key)
    else {
      // Options of one choice exclude each other.
      if (pickOf) for (const [k, g] of next) if (g === pickOf) next.delete(k)
      next.set(key, pickOf)
    }
    return next
  })
  const n = picked.size
  return (
    <section>
      <p className="callout small">{tr('Mods that fit the ones you have.')}</p>
      {!groups.length && <p className="muted">{tr('No ideas for this list right now.')}</p>}
      {groups.map((g) => (
        <div key={g.id}>
          <h3>{g.title}</h3>
          <p className="small muted">{g.hint}</p>
          <div className="ideas">
            {(open.has(g.id) ? g.ideas : g.ideas.slice(0, SHOWN)).map(({ s, pickOf, note }) => (
              <article key={s.key} className={`idea ${picked.has(s.key) ? 'on' : ''}`}>
                <div className="idea-cover" onClick={() => data.openMod(s.mod.id)}><ModCover mods={withParents(data.index.mods, s.mod)} placeholder={tr(KIND_LABEL[s.mod.kind])} /></div>
                <div className="idea-body">
                  <strong><a className="plain" onClick={() => data.openMod(s.mod.id)}>{s.mod.name}</a></strong>
                  {s.until && <div className="small warn-text">{untilLabel(s.until)}</div>}
                  {note && <div className="small warn-text">{tr('Pick one: {note}', { note })}</div>}
                  <div className="small muted">{s.reasons.join(' · ')}</div>
                  <button className={picked.has(s.key) ? 'primary' : ''} onClick={() => toggle(s.key, pickOf)}>{picked.has(s.key) ? tr('✓ Added') : tr('Add')}</button>
                </div>
              </article>
            ))}
          </div>
          {g.ideas.length > SHOWN && !open.has(g.id) && <p><a onClick={() => setOpen((o) => new Set([...o, g.id]))}>{tr('Show {n} more', { n: g.ideas.length - SHOWN })}</a></p>}
        </div>
      ))}
      {groups.length > 0 && (
        <div className="step-next ideas-foot">
          <button className="primary" disabled={!n} onClick={() => { onAdd([...picked.keys()]); setPicked(new Map()) }}>{tr('Add the {n} you picked', { n })}</button>
          <span className="small muted">{tr('Your load order stays. New mods go where the rules place them.')}</span>
        </div>
      )}
    </section>
  )
}
