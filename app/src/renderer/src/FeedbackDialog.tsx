import { useState } from 'react'
import { bugDraft } from './BugDialog'
import { reportBug } from './bugs'
import { useEscape } from './escape'
import { t } from './i18n'

/** What the player typed stays until it is sent, also when the dialog is closed to look something up. */
const draft: { kind: 'idea' | 'opinion'; text: string; contact: string } = { kind: 'idea', text: '', contact: '' }

/**
 * "Feedback" (mocks/fb1–fb3): an idea for the app or what the player thinks of it, in their words. The relay files it as a
 * public GitHub issue (label idea); a maintainer's answer comes back under Community → Your contributions and as a card.
 */
export function FeedbackDialog({ onClose }: { onClose(): void }) {
  useEscape(onClose)
  const [kind, setKind] = useState(draft.kind)
  const [text, setText] = useState(draft.text)
  const [contact, setContact] = useState(draft.contact)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ ok: boolean; message: string; url?: string } | null>(null)
  const [copied, setCopied] = useState(false)
  Object.assign(draft, { kind, text, contact })

  const send = async () => {
    setBusy(true)
    const r = await window.api.sendFeedback({ kind, text: text.trim(), contact: contact.trim() || undefined })
    setBusy(false)
    setDone(r)
    if (!r.ok) return
    if (r.url) {
      await window.api.addContribution({
        id: crypto.randomUUID(), type: kind, title: text.trim().split('\n')[0].slice(0, 90), payload: {}, createdAt: new Date().toISOString(), sentAs: 'relay', url: r.url
      })
    }
    setText('')
    setContact('')
  }
  // What was typed goes along, below anything a bug report already says.
  const asBug = () => {
    if (text.trim()) {
      bugDraft.text = [bugDraft.text.trim(), text.trim()].filter(Boolean).join('\n\n')
      bugDraft.contact ||= contact
      Object.assign(draft, { text: '', contact: '' })
    }
    onClose()
    reportBug()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share bug-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Feedback')}</h2>
        {done?.ok ? (
          <>
            <p className="callout">{t('Thank you! It was sent. The answer is shown under Community → Your contributions.')}
              {done.url && <> <a onClick={() => window.api.openExternal(done.url!)}>{t('See it on GitHub')} ↗</a></>}</p>
            <button onClick={onClose}>{t('Close')}</button>
          </>
        ) : (
          <div className="form">
            <div className="share-kind">
              <button type="button" className={kind === 'idea' ? 'on' : ''} onClick={() => setKind('idea')}>
                <b>{t('An idea')}</b><small>{t('Something the app could do, or do better.')}</small>
              </button>
              <button type="button" className={kind === 'opinion' ? 'on' : ''} onClick={() => setKind('opinion')}>
                <b>{t('My opinion')}</b><small>{t('What you like, and what gets in your way.')}</small>
              </button>
            </div>
            <label>{kind === 'idea' ? t('What is your idea?') : t('What do you think of the app?')}
              <textarea rows={5} autoFocus value={text} maxLength={4000} placeholder={kind === 'idea' ? t('What should it do, and what would you use it for?') : t('What works well for you, and what does not?')} onChange={(e) => setText(e.target.value)} />
            </label>
            <label>{t('Where can we ask back? (optional)')}
              <input value={contact} maxLength={80} placeholder={t('e.g. your Discord name')} onChange={(e) => setContact(e.target.value)} />
              <span className="small muted">{t("Everyone can read it: your feedback becomes an entry on the project's GitHub page. Only the app's version goes with it.")}</span>
            </label>
            <p className="small muted">{t('Something does not work?')} <a onClick={asBug}>{t('Report a bug instead')} ›</a></p>
            {done && !done.ok && <p className="callout warn">{t('Not sent: {error}', { error: done.message })}</p>}
            <div className="form-actions">
              <button className="primary" disabled={busy || text.trim().length < 10} onClick={() => void send()}>{busy ? t('Sending…') : t('Send')}</button>
              {done && !done.ok && <button onClick={() => void navigator.clipboard.writeText(text.trim()).then(() => setCopied(true))}>{copied ? t('Copied') : t('Copy the text')}</button>}
              <button onClick={onClose}>{t('Cancel')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
