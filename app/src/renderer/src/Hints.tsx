import { useEffect, useMemo, useState } from 'react'
import type { Mod, PlayerHint } from '@catalog/schema'
import type { OwnHint, RelayHint } from '@shared/api'
import { checkSettings, GAME_SETTINGS, levelLabel, needLabel, settingLabel, type SettingCheck } from '@shared/gamesettings'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'

const KIND_TEXT: Record<PlayerHint['kind'], string> = { general: 'General', load: 'Load order', setting: 'Game setting', with: 'With another mod' }
type Vote = 'up' | 'down' | 'report'

/** What this player said about hints ("Helpful", "Not helpful", "Report"), kept on this PC only. */
function readVotes(): Record<string, Vote> {
  try {
    return JSON.parse(localStorage.getItem('hintVotes') ?? '{}') as Record<string, Vote>
  } catch {
    return {}
  }
}
function saveVotes(v: Record<string, Vote>): void {
  try {
    localStorage.setItem('hintVotes', JSON.stringify(v))
  } catch {
    /* only a convenience */
  }
}

/** The mod page's "Game settings": what the game has to be set to for this mod, from its author or from players' hints. */
export function GameSettingsSection({ mod }: { mod: Mod }) {
  if (!mod.gameSettings?.length) return null
  return (
    <section>
      <h3>{t('Game settings')}</h3>
      <ul>
        {mod.gameSettings.map((n) => (
          <li key={n.key}>
            <strong>{t(settingLabel(n.key))}: {needLabel(n.key, n.min)}.</strong> <span className="muted">{n.reason}</span>{' '}
            <span className="small muted">({n.from === 'author' ? t('its author') : t('players’ hint')}{n.url ? <>, <a href={n.url} target="_blank">{t('source')}</a></> : null})</span>
          </li>
        ))}
      </ul>
      <p className="small muted">{t('Checked before you play a playset with this mod.')}</p>
    </section>
  )
}

/** The mod page's "Hints from players", with "Leave a hint…", votes, and the player's own hints to change or delete. */
export function HintsSection({ mod }: { mod: Mod }) {
  const data = useData()
  const [own, setOwn] = useState<OwnHint[]>([])
  const [votes, setVotes] = useState<Record<string, Vote>>(readVotes)
  const [writing, setWriting] = useState<OwnHint | 'new' | null>(null)
  useEffect(() => {
    void window.api.listHints().then(setOwn)
  }, [])
  const mine = new Set(own.map((h) => h.id))
  const shown: (PlayerHint & { pending?: boolean })[] = [
    ...(mod.hints ?? []).filter((h) => !own.some((o) => o.id === h.id && o.removed)),
    // The player's own hint before the next catalog update brings it to everyone.
    ...own.filter((o) => o.mod === mod.id && !o.removed && !mod.hints?.some((h) => h.id === o.id))
      .map((o) => ({ id: o.id, kind: o.kind, text: o.text, date: o.date, up: 0, down: 0, setting: o.setting, other: o.other, pending: true }))
  ]

  const vote = async (id: string, v: Vote) => {
    const next = votes[id] === v ? 'none' : v
    const r = await window.api.voteHint({ hint: id, vote: next })
    if (!r.ok) return data.notify({ kind: 'error', text: r.message })
    const all = { ...votes }
    if (next === 'none') delete all[id]
    else all[id] = next
    setVotes(all)
    saveVotes(all)
    if (next === 'report') data.notify({ kind: 'done', text: r.message })
  }
  const remove = async (h: OwnHint) => {
    const r = await window.api.editHint({ id: h.id, remove: true })
    data.notify({ kind: r.ok ? 'done' : 'error', text: r.message })
    if (!r.ok) return
    const list = own.map((o) => (o.id === h.id ? { ...o, removed: true } : o))
    setOwn(list)
    await window.api.saveHints(list)
  }

  return (
    <section className="hints">
      <div className="hints-head">
        <h3>{t('Hints from players')}</h3>
        <span className="small muted">{shown.length ? tn(shown.length, '{n} hint', '{n} hints') + ' · ' + t('checked and most helpful first') : t('none yet')}</span>
        <button onClick={() => setWriting('new')}>{t('Leave a hint…')}</button>
      </div>
      {shown.map((h) => {
        const ownHint = own.find((o) => o.id === h.id)
        return (
          <div key={h.id} className="hint">
            <div className="small muted">
              {t(KIND_TEXT[h.kind])}
              {h.setting ? `: ${t(settingLabel(h.setting.key))} ${needLabel(h.setting.key, h.setting.min)}` : ''}
              {h.other ? <> · {t('with')} <a onClick={() => data.openMod(h.other!)}>{data.index.mods.get(h.other)?.name ?? h.other}</a></> : null}
              {' · '}{mine.has(h.id) ? t('yours') : t('a player')}, {h.date} · {h.checked ? t('checked by a maintainer') : h.pending ? t('shown to everyone from the next catalog update') : t('not checked yet')}
            </div>
            <div>{h.text}</div>
            <div className="hint-actions small">
              {ownHint ? (
                <>
                  <a onClick={() => setWriting(ownHint)}>{t('Change')}</a>
                  <a onClick={() => void remove(ownHint)}>{t('Delete')}</a>
                  {!h.pending && <span className="muted">{t('Helpful ({up}) · Not helpful ({down})', { up: h.up, down: h.down })}</span>}
                </>
              ) : (
                <>
                  <a className={votes[h.id] === 'up' ? 'on' : ''} onClick={() => void vote(h.id, 'up')}>{votes[h.id] === 'up' ? t('You found it helpful') : t('Helpful')} ({h.up})</a>
                  <a className={votes[h.id] === 'down' ? 'on' : 'muted'} onClick={() => void vote(h.id, 'down')}>{t('Not helpful')}</a>
                  <a className={votes[h.id] === 'report' ? 'on' : 'muted'} onClick={() => void vote(h.id, 'report')}>{votes[h.id] === 'report' ? t('Reported') : t('Report')}</a>
                </>
              )}
            </div>
          </div>
        )
      })}
      <p className="small muted">{t('Hints come from players, not the mod’s author. New ones show up within a day; 5 reports hide one.')}</p>
      {writing && (
        <HintDialog mod={mod} editing={writing === 'new' ? undefined : writing} onClose={() => setWriting(null)}
          onSaved={(h) => {
            const list = [...own.filter((o) => o.id !== h.id), h]
            setOwn(list)
            void window.api.saveHints(list)
            setWriting(null)
          }} />
      )}
    </section>
  )
}

/** "Leave a hint…" (or change one's own): what it is about, the setting or the other mod, and the text. */
function HintDialog({ mod, editing, onClose, onSaved }: { mod: Mod; editing?: OwnHint; onClose(): void; onSaved(t: OwnHint): void }) {
  useEscape(onClose)
  const data = useData()
  const [kind, setKind] = useState<RelayHint['kind']>(editing?.kind ?? 'general')
  const [key, setKey] = useState(editing?.setting?.key ?? 'gfx_unit_quality')
  const [min, setMin] = useState(editing?.setting?.min ?? 3)
  const [otherName, setOtherName] = useState(editing?.other ? data.index.mods.get(editing.other)?.name ?? '' : '')
  const [text, setText] = useState(editing?.text ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const names = useMemo(() => new Map(data.catalog.mods.filter((m) => m.id !== mod.id).map((m) => [m.name, m.id])), [data.catalog, mod.id])
  const other = names.get(otherName.trim())
  const levels = GAME_SETTINGS[key]?.levels ?? []
  const ready = text.trim().length >= 10 && (kind !== 'with' || !!other)

  const send = async () => {
    setBusy(true)
    setError(null)
    if (editing) {
      const r = await window.api.editHint({ id: editing.id, text: text.trim() })
      setBusy(false)
      if (!r.ok) return setError(r.message)
      data.notify({ kind: 'done', text: r.message })
      return onSaved({ ...editing, text: text.trim() })
    }
    const hint: RelayHint = {
      mod: mod.id, kind, text: text.trim(), game: data.scan?.gameVersion,
      ...(kind === 'setting' ? { setting: { key, min } } : {}), ...(kind === 'with' && other ? { other } : {})
    }
    const r = await window.api.sendHint(hint)
    setBusy(false)
    if (!r.ok || !r.id) return setError(r.message)
    data.notify({ kind: 'done', text: r.message })
    onSaved({ ...hint, id: r.id, date: new Date().toISOString().slice(0, 10), url: r.url })
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{editing ? t('Change your hint') : t('Leave a hint for {mod}', { mod: mod.name })}</h2>
        <p className="muted">
          {editing
            ? t('A changed hint counts as not checked until a maintainer looks again.')
            : t('What should other players know? It shows here within a day, marked “not checked yet”.')}
        </p>
        <div className="form">
          {!editing && (
            <>
              <strong>{t('What is it about?')}</strong>
              <div className="hint-kinds">
                {(Object.keys(KIND_TEXT) as RelayHint['kind'][]).map((k) => (
                  <label key={k}><input type="radio" checked={kind === k} onChange={() => setKind(k)} /> {t(KIND_TEXT[k])}</label>
                ))}
              </div>
              {kind === 'setting' && (
                <div className="hint-setting">
                  <span>{t('Setting')}</span>
                  <select value={key} onChange={(e) => { setKey(e.target.value); setMin((GAME_SETTINGS[e.target.value]?.levels.length ?? 4) - 1) }}>
                    {Object.entries(GAME_SETTINGS).map(([k, s]) => <option key={k} value={k}>{t(s.label)}</option>)}
                  </select>
                  <span>{t('needs')}</span>
                  <select value={min} onChange={(e) => setMin(Number(e.target.value))}>
                    {levels.map((_, i) => i).reverse().map((i) => <option key={i} value={i}>{needLabel(key, i)}</option>)}
                  </select>
                  <span className="small muted">{t('once checked, tested before Play')}</span>
                </div>
              )}
              {kind === 'with' && (
                <label>{t('Which mod?')}
                  <input list="hint-mods" value={otherName} placeholder={t('Start typing a mod’s name')} onChange={(e) => setOtherName(e.target.value)} />
                  <datalist id="hint-mods">{[...names.keys()].map((n) => <option key={n} value={n} />)}</datalist>
                  {otherName && !other && <span className="small muted">{t('Pick a mod from the list.')}</span>}
                </label>
              )}
            </>
          )}
          <label>{t('Your hint')}
            <textarea rows={4} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
          </label>
          <p className="small muted">{t('No account needed. Links are removed; please don’t name other players. It becomes a public GitHub issue, and only this app can change or delete it later.')}</p>
          {error && <p className="error">{error}</p>}
          <div className="form-actions">
            <button className="primary" disabled={busy || !ready} onClick={() => void send()}>{editing ? t('Save') : t('Send hint')}</button>
            <button onClick={onClose}>{t('Cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The install step's "Game settings this list needs": checked against the game's preferences file, set on request. */
export function GameSettingsBox({ mods, onlyProblems }: { mods: Mod[]; onlyProblems?: boolean }) {
  const data = useData()
  const [values, setValues] = useState<Record<string, number> | null>(null)
  const [error, setError] = useState<string | undefined>()
  const [at, setAt] = useState<Date | null>(null)
  const [busy, setBusy] = useState(false)
  const needed = mods.some((m) => m.gameSettings?.length)
  const read = async () => {
    const r = await window.api.gameSettings()
    setValues(r.values)
    setError(r.error)
    setAt(new Date())
  }
  useEffect(() => {
    if (needed) void read()
  }, [needed])
  const checks = checkSettings(mods, values)
  // Next to Play only what still has to change (the install step shows everything).
  if (!checks.length || (onlyProblems && (!at || checks.every((c) => c.ok)))) return null
  const set = async (list: SettingCheck[]) => {
    setBusy(true)
    const r = await window.api.setGameSettings(Object.fromEntries(list.map((c) => [c.key, c.min])))
    setBusy(false)
    data.notify({ kind: r.ok ? 'done' : 'error', text: r.message })
    void read()
  }
  return (
    <div className="install-group settings-box">
      <div className="settings-head">
        <h3>{t('Game settings this playset needs')}</h3>
        <span className="small muted">{error ?? (at ? t('read from the game · {time}', { time: at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) : t('reading…'))}</span>
      </div>
      {checks.map((c) => (
        <div key={c.key} className={`settings-row${c.ok ? ' ok' : ''}`}>
          <span className="mark">{c.ok ? '✓' : '!'}</span>
          <div>
            <div>
              <strong>{t(c.label)}: {needLabel(c.key, c.min)}</strong>{' '}
              <span className="muted">· {c.ok ? t('already set') : c.have === undefined ? t('could not be read') : t('yours is {level}', { level: levelLabel(c.key, c.have) })}</span>
            </div>
            <div className="small muted">
              {c.by.map(({ mod, need }) => `${mod.name}: ${need.reason} (${need.from === 'players' ? t('players’ hint') : t('its author')})`).join(' · ')}
              {!c.ok && ' ' + t('Set it in the game’s graphics settings.')}
            </div>
          </div>
          {!c.ok && c.have !== undefined && <button disabled={busy} onClick={() => void set([c])}>{t('Set it for me')}</button>}
        </div>
      ))}
      <div className="small muted settings-foot">
        {t('“Set it for me” changes only that line, and only while the game is closed.')}{' '}
        <a onClick={() => void read()}>{t('Check again')}</a>
      </div>
    </div>
  )
}
