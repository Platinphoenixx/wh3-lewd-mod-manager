import { useEffect, useMemo, useRef, useState } from 'react'
import type { Settings, TranslationInfo } from '@shared/api'
import template from './i18n-template.json'
import { setTranslation, t, tn } from './i18n'

/**
 * Settings → Language: the app's language (English, or one players translated it into) and "Help translate": every
 * English text of the app with a field for the translation. What a player types is kept on this PC as a draft; Send
 * gives the new and changed texts to the maintainers (relay → GitHub issue); once accepted, every player can pick it.
 */
const KEYS = Object.keys((template as { strings: Record<string, string[]> }).strings)
const WHERE = (template as { strings: Record<string, string[]> }).strings
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

export function LanguageSetting({ settings, save }: { settings: Settings; save(next: Settings): Promise<void> }) {
  const [list, setList] = useState<TranslationInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ language: string; name: string } | null>(null)
  const [newCode, setNewCode] = useState('')
  const [newName, setNewName] = useState('')
  useEffect(() => { void window.api.translations().then(setList) }, [])
  const current = settings.language ?? 'en'

  const pick = async (language: string) => {
    setError('')
    if (language === 'en') {
      setTranslation(null)
      await save({ ...settings, language: undefined })
      location.reload()
      return
    }
    setBusy(true)
    const file = await window.api.translation(language, true)
    setBusy(false)
    if (!file) return setError(t('Could not download this language. Check your connection and try again.'))
    setTranslation(file)
    await save({ ...settings, language })
    location.reload()
  }

  if (editing) return <TranslateEditor {...editing} onClose={() => setEditing(null)} />
  return (
    <>
      <section>
        <h2>{t('Language')}</h2>
        <select value={current} disabled={busy} onChange={(e) => void pick(e.target.value)}>
          <option value="en">English</option>
          {(list ?? []).map((l) => (
            <option key={l.language} value={l.language}>{l.name}{l.coverage != null ? ` · ${l.coverage} %` : ''}</option>
          ))}
        </select>
        {busy && <span className="small muted"> {t('Downloading…')}</span>}
        {error && <p className="small warn-text">{error}</p>}
        {list && !list.length && <p className="small muted">{t('No translations yet. You can start one below.')}</p>}
        <p className="small muted">{t('Texts a translation lacks stay English.')}</p>
      </section>
      <section>
        <h2>{t('Help translate')}</h2>
        <p className="small muted">{tn(KEYS.length, 'The app has {n} text.', 'The app has {n} texts.')} {t('Translate as many as you like; a maintainer checks them before they reach other players.')}</p>
        {!!list?.length && (
          <div className="tr-langs">
            {list.map((l) => (
              <button key={l.language} onClick={() => setEditing({ language: l.language, name: l.name })}>
                {l.name}{l.coverage != null ? ` · ${l.coverage} %` : ''}
              </button>
            ))}
          </div>
        )}
        <div className="tr-new">
          <input placeholder={t('Code, e.g. de or pt-BR')} value={newCode} onChange={(e) => setNewCode(e.target.value.trim())} />
          <input placeholder={t('Name in that language, e.g. Deutsch')} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button disabled={!LANG.test(newCode) || newCode === 'en' || !newName.trim()} onClick={() => setEditing({ language: newCode, name: newName.trim() })}>
            {t('Start translating')}
          </button>
        </div>
      </section>
    </>
  )
}

type Filter = 'missing' | 'all' | 'mine'

function TranslateEditor({ language, name, onClose }: { language: string; name: string; onClose(): void }) {
  const [accepted, setAccepted] = useState<Record<string, string>>({})
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [filter, setFilter] = useState<Filter>('missing')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(40)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string; url?: string } | null>(null)
  const sentKey = `trSent:${language}`
  const [sent, setSent] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(sentKey) ?? '{}') } catch { return {} }
  })
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    void window.api.translation(language, true).then((f) => setAccepted(f?.strings ?? {}))
    void window.api.translationDraft(language).then(setDraft)
  }, [language])

  const value = (k: string) => draft?.[k] ?? accepted[k] ?? ''
  const change = (k: string, v: string) => {
    const next = { ...(draft ?? {}), [k]: v }
    setDraft(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void window.api.saveTranslationDraft(language, next), 500)
  }
  // New or changed texts not sent yet, with the same {placeholders} as the English.
  const toSend = useMemo(() => Object.fromEntries(Object.entries(draft ?? {}).filter(([k, v]) =>
    KEYS.includes(k) && v.trim() && v !== accepted[k] && v !== sent[k] && vars(k) === vars(v))), [draft, accepted, sent])
  const done = KEYS.filter((k) => value(k).trim()).length

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return KEYS.filter((k) => {
      if (filter === 'missing' && value(k).trim()) return false
      if (filter === 'mine' && !(draft && k in draft && draft[k] !== accepted[k])) return false
      return !q || k.toLowerCase().includes(q) || value(k).toLowerCase().includes(q)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, query, draft === null, accepted])

  const send = async () => {
    setSending(true)
    const r = await window.api.sendTranslation({ language, name, strings: toSend })
    setSending(false)
    setResult(r)
    if (r.ok) {
      const next = { ...sent, ...toSend }
      setSent(next)
      localStorage.setItem(sentKey, JSON.stringify(next))
    }
  }

  return (
    <section className="tr-editor">
      <div className="tr-head">
        <button className="link" onClick={onClose}>← {t('Back')}</button>
        <h2>{name} <span className="muted small">{language}</span></h2>
        <span className="small muted">{t('{done} of {n} translated', { done, n: KEYS.length })}</span>
      </div>
      <div className="tr-tools">
        <input placeholder={t('Search')} value={query} onChange={(e) => { setQuery(e.target.value); setShown(40) }} />
        {(['missing', 'all', 'mine'] as const).map((f) => (
          <button key={f} className={filter === f ? 'on' : ''} onClick={() => { setFilter(f); setShown(40) }}>
            {f === 'missing' ? t('Not translated') : f === 'all' ? t('All') : t('Yours')}
          </button>
        ))}
        <span className="grow" />
        <button className="primary" disabled={!Object.keys(toSend).length || sending} onClick={() => void send()}>
          {sending ? t('Sending…') : tn(Object.keys(toSend).length, 'Send {n} text', 'Send {n} texts')}
        </button>
      </div>
      {result && (
        <p className={`small ${result.ok ? 'ok-text' : 'warn-text'}`}>
          {result.message} {result.url && <a onClick={() => window.api.openExternal(result.url!)}>{t('Open on GitHub')}</a>}
        </p>
      )}
      <p className="small muted">{t('Keep words in curly braces as they are: the app fills them in. Your work is saved on this PC as you type.')}</p>
      {draft === null ? <p className="muted">{t('Loading…')}</p> : (
        <div className="tr-rows">
          {rows.slice(0, shown).map((k) => {
            const v = value(k)
            const bad = v.trim() && vars(k) !== vars(v)
            return (
              <div key={k} className="tr-row">
                <div className="tr-en">{k}<small>{WHERE[k]?.map((f) => f.replace(/\.tsx?$/, '')).join(', ')}</small></div>
                <textarea rows={Math.min(4, Math.ceil(k.length / 60))} value={v} onChange={(e) => change(k, e.target.value)} />
                {bad && <small className="warn-text">{t('Keep these: {list}', { list: vars(k).split(',').filter(Boolean).map((x) => `{${x}}`).join(' ') || '–' })}</small>}
              </div>
            )
          })}
          {!rows.length && <p className="muted">{filter === 'missing' ? t('Everything is translated.') : t('Nothing found.')}</p>}
          {rows.length > shown && <button onClick={() => setShown(shown + 80)}>{tn(rows.length - shown, 'Show {n} more', 'Show {n} more')}</button>}
        </div>
      )}
    </section>
  )
}
