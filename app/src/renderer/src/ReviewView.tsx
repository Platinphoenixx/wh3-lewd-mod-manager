import { useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import type { FlagDecision, IdeaDecision, ReviewItem } from '@shared/api'
import { CoopResults } from './Coop'
import { useData } from './data'
import { t, tn } from './i18n'
import { RecipeDetails } from './Recipes'

const KIND: Record<string, string> = { bug: 'Bug report', idea: 'Idea', opinion: 'Opinion', recipe: 'Community fix', flag: 'Rule flagged', setup: 'Shared setup', hint: 'Hint on a mod', fix: 'Fix for a mod', translation: 'Translation', 'new-mod': 'New mod', feedback: 'Feedback', rule: 'Rule', correction: 'Correction' }
const REASONS = [
  'Own mods other players cannot get',
  'Duplicate of an existing setup or entry',
  'Broken or incomplete list',
  'Inappropriate name or notes',
  'Not about a Total War: Warhammer III mod'
]

const BUG_REASONS = ['It works as intended', 'Already reported', 'We could not make it happen', 'Not a bug of this app (a mod or the game)', 'Already fixed in the newest version']

interface SharedList {
  kind?: 'collection'; base?: string; playAs?: string[]; shownAs?: string; far?: string; notes?: string; game?: string
  own?: string[]; entries?: { pack: string; mod?: string; steamId?: string }[]
}

interface FlagReport { why: string; text: string; link?: string; far?: string; game?: string; order?: string }
const FLAG_WHY: Record<string, string> = { works: 'They work together', outdated: 'It is out of date', reason: 'The reason or source is wrong', other: 'Something else' }

/** The ```json block the app puts into every issue it creates (type, ids, and for a setup the whole list). */
function block(body: string): { type?: string; credit?: string; language?: string; translationId?: string; recipeId?: string; setup?: SharedList; title?: string; says?: string; source?: string; reports?: FlagReport[] } | null {
  const m = /```json\s*(\{[\s\S]*?\})\s*```/.exec(body)
  try { return m ? JSON.parse(m[1]) : null } catch { return null }
}

/** An idea and an opinion share the label; the title says which it is. */
const kindOf = (i: ReviewItem) => (i.kind === 'idea' && i.title.startsWith('Opinion: ') ? 'opinion' : i.kind)
const kindName = (i: ReviewItem) => (KIND[kindOf(i)] ? t(KIND[kindOf(i)]) : i.kind)
const titleOf = (i: ReviewItem) => i.title.replace(/^(Setup|Flag|Hint|Bug|Idea|Opinion): /, '')

const norm = (s: string) => s.toLowerCase().replace(/\.pack$/, '').replace(/[^a-z0-9]/g, '')

/**
 * Review (maintainers only): open GitHub issues from the app – shared setups with packs the catalog does not know, and
 * contributions. Accept labels the issue "accepted" (the repository's workflow puts it into the catalog); Reject
 * closes it with the reason as a comment.
 */
export function ReviewView({ onCount }: { onCount(n: number): void }) {
  const data = useData()
  const [items, setItems] = useState<ReviewItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [other, setOther] = useState('')
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<{ decision: 'change' | 'keep'; text: string } | null>(null)

  // An idea on the list was answered: it stays at hand, but waits for nobody.
  const waiting = (l: ReviewItem[]) => l.filter((i) => !i.listed)
  const load = () => window.api.reviewList().then((l) => { setItems(l); setError(null); onCount(waiting(l).length); setOpen((o) => o ?? waiting(l)[0]?.number ?? null) },
    (e) => setError(String((e as Error).message ?? e)))
  useEffect(() => { void load() }, [])

  const item = items?.find((i) => i.number === open)
  const run = async (act: () => Promise<void>, done: string, keep = false) => {
    if (!item) return
    setBusy(true)
    try {
      await act()
      data.notify({ kind: 'done', text: done })
      const rest = items!.flatMap((i) => (i.number !== item.number ? [i] : keep ? [{ ...i, listed: true }] : []))
      setItems(rest)
      onCount(waiting(rest).length)
      setOpen(waiting(rest)[0]?.number ?? null)
      setReason('')
      setOther('')
      setAnswer(null)
    } catch (e) {
      data.notify({ kind: 'error', text: (e as Error).message })
    }
    setBusy(false)
  }
  const decide = (accepting: boolean) => {
    if (!item) return
    void run(
      () => (accepting ? window.api.reviewAccept(item.number) : window.api.reviewReject(item.number, reason === 'other' ? other.trim() : reason)),
      accepting ? t('Accepted #{n}. It is in the catalog in a few minutes.', { n: item.number }) : t('Rejected #{n}.', { n: item.number })
    )
  }
  const decideIdea = (decision: IdeaDecision, words: string, done: string) => item && void run(() => window.api.reviewIdea(item.number, decision, words), done, decision === 'list')
  const decideFlag = (decision: FlagDecision, text?: string) => {
    if (!item) return
    void run(() => window.api.reviewFlag(item.number, decision, text), t('Decided #{n}. It is in the catalog in a few minutes.', { n: item.number }))
  }
  const row = (i: ReviewItem) => (
    <li key={i.number} className={i.number === open ? 'active' : ''} onClick={() => { if (i.number !== open) { setOpen(i.number); setOther('') } }}>
      <div>
        <div className="review-kind">{kindName(i)}</div>
        <strong>{titleOf(i)}</strong>
        <div className="small muted">#{i.number} · {(i.created ?? '').slice(0, 10)}</div>
      </div>
    </li>
  )

  return (
    <div className="split review">
      <div className="sidebar-list">
        <h4>{t('Waiting for you')}{items ? ` · ${waiting(items).length}` : ''}</h4>
        {error && <p className="small warn-text pad">{error}</p>}
        {!items && !error && <p className="small muted pad">{t('Loading from GitHub…')}</p>}
        {items && waiting(items).length === 0 && <p className="small muted pad">{t('Nothing to decide.')}</p>}
        {items && <ul>{waiting(items).map(row)}</ul>}
        {items?.some((i) => i.listed) && <><h4>{t('On the list')} · {items.length - waiting(items).length}</h4><ul>{items.filter((i) => i.listed).map(row)}</ul></>}
        <CoopTests />
        <p className="small muted pad"><a onClick={() => void load()}>{t('Refresh')}</a> · {t('open issues of the catalog on GitHub')}</p>
      </div>
      <div className="content">
        {item && (
          <>
            <div className="small muted">{kindName(item)} · {t('issue #{n}', { n: item.number })} · {(item.created ?? "").slice(0, 10)} · <a onClick={() => window.api.openExternal(item.url)}>{t('open on GitHub')}</a></div>
            <h2>{titleOf(item)}</h2>
            {item.kind === 'flag' && <FlagDetails item={block(item.body)} />}
            {item.kind === 'setup' && block(item.body)?.setup && <SetupDetails list={block(item.body)!.setup!} />}
            {item.kind === 'translation' && block(item.body)?.credit && <p>{t('To be credited as: {name}', { name: block(item.body)!.credit! })}</p>}
            {item.kind === 'translation' && block(item.body)?.type !== 'translation-credit' && <TranslationDetails id={block(item.body)?.translationId} />}
            {item.kind === 'recipe' && block(item.body)?.recipeId && <RecipeDetails id={block(item.body)!.recipeId!} />}
            {item.kind !== 'flag' && item.kind !== 'translation' && !(item.kind === 'setup' && block(item.body)?.setup) && (
              <div className="markdown"><Markdown>{item.body.replace(item.kind === 'recipe' ? /```[\s\S]*$/ : /```json[\s\S]*?```/, '')}</Markdown></div>
            )}
            {item.kind === 'flag' && (
              <div className="review-flag">
                <div><button className="primary" disabled={busy} onClick={() => decideFlag('retire')}>{t('Retire the rule')}</button><span className="small muted">{t('Gone from the catalog with the next build, for everyone.')}</span></div>
                <div><button disabled={busy} onClick={() => setAnswer({ decision: 'change', text: '' })}>{t('Change the text…')}</button><span className="small muted">{t('The rule stays, with a new reason.')}</span></div>
                <div><button disabled={busy} onClick={() => setAnswer({ decision: 'keep', text: '' })}>{t('Keep the rule, say why…')}</button><span className="small muted">{t('Players see your answer instead of the flag count.')}</span></div>
                <div><button disabled={busy} onClick={() => void run(() => window.api.reviewReject(item.number, 'Not a real report'), t('Closed #{n}.', { n: item.number }))}>{t('Close, not a real report')}</button></div>
                {answer && (
                  <div className="form">
                    <label>{answer.decision === 'change' ? t('The new reason, shown to players') : t('Why the rule stays, shown to players')}
                      <textarea rows={3} value={answer.text} onChange={(e) => setAnswer({ ...answer, text: e.target.value })} />
                    </label>
                    <div className="form-actions">
                      <button className="primary" disabled={busy || !answer.text.trim()} onClick={() => decideFlag(answer.decision, answer.text)}>{t('Save the decision')}</button>
                      <button onClick={() => setAnswer(null)}>{t('Cancel')}</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {item.kind === 'bug' && <div className="review-decide">
              <button className="primary" disabled={busy} onClick={() => void run(() => window.api.reviewBug(item.number, true, other), t('Closed #{n} as fixed.', { n: item.number }))}>{t('Fixed: close it')}</button>
              <input value={other} placeholder={t('A few words for the player, e.g. “in 0.9.2” (optional)')} onChange={(e) => setOther(e.target.value)} />
              <select value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">{t('Close because…')}</option>
                {BUG_REASONS.map((r) => <option key={r} value={r}>{t(r)}</option>)}
              </select>
              <button disabled={busy || !reason} onClick={() => void run(() => window.api.reviewBug(item.number, false, [reason, other.trim()].filter(Boolean).join('. ')), t('Closed #{n}.', { n: item.number }))}>{t('Close it')}</button>
              <span className="small muted">{t('The player sees the result and your words in their app. Until you decide, it stays open here.')}</span>
            </div>}
            {item.kind === 'idea' && (
              <div className="form review-idea" key={item.number}>
                <label>{t('Your answer, shown to the player in their app (optional)')}
                  <textarea rows={3} maxLength={300} value={other} onChange={(e) => setOther(e.target.value)} />
                </label>
                <div className="form-actions">
                  {kindOf(item) === 'opinion' ? (
                    <button className="primary" disabled={busy} onClick={() => decideIdea('done', other, t('Answered #{n}.', { n: item.number }))}>{t('Thank you')}</button>
                  ) : (
                    <>
                      <button className={item.listed ? '' : 'primary'} disabled={busy || (item.listed && !other.trim())} onClick={() => decideIdea('list', other, t('#{n} is on the list.', { n: item.number }))}>{item.listed ? t('Answer again') : t('On the list')}</button>
                      <button className={item.listed ? 'primary' : ''} disabled={busy} onClick={() => decideIdea('done', other, t('Closed #{n} as built.', { n: item.number }))}>{t('Built')}</button>
                      <button disabled={busy} onClick={() => decideIdea('no', other, t('Closed #{n}.', { n: item.number }))}>{t('Not planned')}</button>
                    </>
                  )}
                </div>
                <p className="small muted">{kindOf(item) === 'opinion' ? t('Closes it as read.') : t('“On the list” answers and keeps it open. The other two close it.')}</p>
              </div>
            )}
            {item.kind !== 'flag' && item.kind !== 'bug' && item.kind !== 'idea' && <div className="review-decide">
              <button className="primary" disabled={busy} onClick={() => void decide(true)}>{item.kind === 'setup' ? t('Accept: mark it as reviewed') : item.kind === 'hint' ? t('Accept: mark it as checked') : item.kind === 'fix' ? t('Accept: offer the fix in the app') : item.kind === 'translation' ? t('Accept: add it to the language file') : t('Accept: add it to the catalog')}</button>
              <select value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">{t('Reject because…')}</option>
                {REASONS.map((r) => <option key={r} value={r}>{t(r)}</option>)}
                <option value="other">{t('Other (write a reason)')}</option>
              </select>
              {reason === 'other' && <input value={other} placeholder={t('Reason, shown on GitHub')} onChange={(e) => setOther(e.target.value)} />}
              <button disabled={busy || !reason || (reason === 'other' && !other.trim())} onClick={() => void decide(false)}>{t('Reject')}</button>
              <span className="small muted">{item.kind === 'setup' ? t('Players see it already. Reject hides it.') : item.kind === 'hint' ? t('Players see it already, as not checked. A game setting hint becomes a check before Play once accepted. Reject hides it.') : t('Accept labels it “accepted” and the workflow adds it to the catalog. Reject closes the issue with your reason.')}</span>
            </div>}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * A sent translation, every text (the issue shows a sample). Marked: texts left as the English, and texts with a link or
 * an address in them – the app shows translations as plain text, but nobody should advertise through them.
 */
function TranslationDetails({ id }: { id?: string }) {
  const [tr, setTr] = useState<{ language: string; name: string; strings: Record<string, string> } | null | undefined>(undefined)
  const [only, setOnly] = useState(true)
  useEffect(() => { if (id) void window.api.sentTranslation(id).then(setTr) }, [id])
  if (!id) return <p className="warn-text">{t('This issue has no readable data.')}</p>
  if (tr === undefined) return <p className="muted">{t('Loading…')}</p>
  if (!tr) return <p className="warn-text">{t('The relay does not have this translation (any more).')}</p>
  const odd = (en: string, s: string) => s.trim() === en.trim() || /https?:|www\.|\.com\b|discord\.gg|@/i.test(s)
  const rows = Object.entries(tr.strings)
  const shown = only ? rows.filter(([en, s]) => odd(en, s)) : rows
  return (
    <>
      <p>{tr.name} ({tr.language}) · {tn(rows.length, '{n} text', '{n} texts')}</p>
      <label className="toggle"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> {t('Only texts worth a look (same as the English, links, addresses)')}</label>
      {!shown.length && <p className="ok-text small">{t('Nothing odd.')}</p>}
      <div className="tr-rows">
        {shown.slice(0, 400).map(([en, s]) => (
          <div key={en} className="tr-row"><div className="tr-en">{en}</div><div className={odd(en, s) ? 'warn-text' : ''}>{s}</div></div>
        ))}
      </div>
    </>
  )
}

/** The co-op tests this app made a code for, with what their players sent. */
function CoopTests() {
  const [tests, setTests] = useState<{ code: string; name: string }[]>([])
  useEffect(() => void window.api.listProfiles().then((l) => setTests(l.flatMap((p) => (p.hosting?.test ? [{ code: p.hosting.code, name: p.name }] : [])))).catch(() => {}), [])
  return <>{tests.map((x) => <div key={x.code} className="pad"><div className="small muted">{x.name} · {x.code}</div><CoopResults code={x.code} /></div>)}</>
}

/** A flagged rule: what the catalog says and everything players wrote about it. */
function FlagDetails({ item }: { item: ReturnType<typeof block> }) {
  if (!item) return <p className="warn-text">{t('This issue has no readable data.')}</p>
  return (
    <>
      <div className="flag-says">
        <strong>{t('What the catalog says:')}</strong> {item.says}
        <div className="small muted">{item.source}</div>
      </div>
      <h4>{t('Players')} · {item.reports?.length ?? 0}</h4>
      {item.reports?.map((r, i) => (
        <div key={i} className="flag-report">
          {r.text}{r.link && <> <a onClick={() => window.api.openExternal(r.link!)}>{r.link}</a></>}
          <div className="small muted">{[FLAG_WHY[r.why] ? t(FLAG_WHY[r.why]) : r.why, r.far, r.game && t('game {v}', { v: r.game }), r.order].filter(Boolean).join(' · ')}</div>
        </div>
      ))}
    </>
  )
}

/** A shared setup against the catalog: what it builds on, the packs nobody knows (with a guess), the list as played. */
function SetupDetails({ list }: { list: SharedList }) {
  const data = useData()
  const base = data.catalog.presets.find((p) => p.id === list.base)
  const baseIds = new Set(base?.entries.map((e) => (e.target ? Object.values(e.target)[0] : e.pack)) ?? [])
  const name = (id?: string) => (id && (data.index.mods.get(id)?.name ?? data.catalog.external.find((x) => x.id === id)?.name)) || undefined
  const entries = list.entries ?? []
  const unknown = [...(list.own ?? []).map((p) => ({ pack: p, own: true })), ...entries.filter((e) => !name(e.mod)).map((e) => ({ pack: e.pack, own: false }))]
  // A pack nobody knows that starts like a known one is often a new upload or variant of that mod.
  const packs = useMemo(() => data.catalog.mods.flatMap((m) => m.packs.map((p) => ({ key: norm(p.file), mod: m.name }))), [data.catalog])
  const guess = (pack: string) => {
    const k = norm(pack)
    const hit = packs.find((p) => p.key !== k && k.length >= 8 && p.key.slice(0, 12) === k.slice(0, 12))
    return hit ? t('starts like a pack of {mod}, maybe a new upload or version', { mod: hit.mod }) : undefined
  }
  const added = new Set(entries.filter((e) => e.mod && !baseIds.has(e.mod)).map((e) => e.mod))
  return (
    <>
      <p className="share-sum">
        {list.playAs?.length ? <>{t('for')} <b>{list.playAs.join(', ')}</b> · </> : null}
        {list.kind === 'collection' ? <b>{t('A small collection')}</b> : <>{t('based on')} <b>{base?.name ?? list.base ?? t('no base list')}</b></>} · <b>{entries.length}</b> {t('packs')}
        {list.far ? <> · {t('played to')} <b>{list.far}</b></> : null}{list.game ? <> · {t('game')} <b>{list.game}</b></> : null}
        {list.shownAs ? <> · {t('shown as')} <b>{list.shownAs}</b></> : null}
      </p>
      {list.notes && <p className="play-lead">“{list.notes}”</p>}
      {unknown.length > 0 && (
        <div className="review-unknown">
          <h4>{t('Packs the catalog does not know')} · {unknown.length}</h4>
          <ul>
            {unknown.map((u) => (
              <li key={u.pack}><code>{u.pack}</code> <span className="small muted">{u.own ? t('own mod (the player’s file)') : t('in the list, not in the catalog')}{guess(u.pack) ? ` · ${guess(u.pack)}` : ''}</span></li>
            ))}
          </ul>
        </div>
      )}
      <h4>{t('Load order as played')} · <span className="ok-text">{t('green = not in the base list')}</span></h4>
      <ol className="review-list">
        {entries.map((e, i) => <li key={i} className={added.has(e.mod) ? 'ok-text' : ''}>{name(e.mod) ?? e.pack}</li>)}
      </ol>
    </>
  )
}
