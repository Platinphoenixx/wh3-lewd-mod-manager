import { Fragment, useState, type ReactNode } from 'react'
import { compareVersions, newSince, type ChangelogEntry } from '@shared/changelog'
import { t, tn } from './i18n'

/**
 * The changelog (mocks/cl1_whats_new.png, cl2_settings.png): the notes of RELEASE.md, built into the app
 * (src/shared/changelog.ts). After an update a card names every version since the one the player had; Settings shows
 * all of them next to the app's version. The notes stay English, like the catalog's texts.
 */
export const CHANGELOG: ChangelogEntry[] = typeof __CHANGELOG__ === 'undefined' ? [] : __CHANGELOG__

const SEEN = 'changelogSeen'
// Read before any effect writes: a player who used the app before the changelog existed has these keys.
const before = (() => {
  try { return { stats: localStorage.getItem('statsTold') !== null, look: localStorage.getItem('lookOffered') !== null } } catch { return { stats: false, look: false } }
})()

/** The versions to tell about at this start (newest first); remembers the current one as seen. */
export function unseenChanges(current: string): ChangelogEntry[] {
  let seen: string | null = null
  try {
    seen = localStorage.getItem(SEEN)
    localStorage.setItem(SEEN, current)
  } catch {
    return []
  }
  if (!seen) {
    // Before 0.5.2 nothing was remembered: from a 0.5 version show what came after 0.5.1, from an older one only this
    // version; a new player sees no card.
    if (before.stats) seen = '0.5.1'
    else if (before.look) seen = CHANGELOG.filter((e) => compareVersions(e.version, current) < 0).sort((a, b) => compareVersions(b.version, a.version))[0]?.version ?? current
    else return []
  }
  return newSince(CHANGELOG, seen, current)
}

/** **bold**, *italic*, `code` and [links](…) of the notes, as text. */
export function noteText(s: string): ReactNode {
  const out: ReactNode[] = []
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|\[(.+?)\]\([^)]*\)/g
  let at = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > at) out.push(s.slice(at, m.index))
    const k = out.length
    out.push(m[1] ? <b key={k}>{m[1]}</b> : m[2] ? <i key={k}>{m[2]}</i> : m[3] ? <code key={k}>{m[3]}</code> : m[4])
    at = m.index + m[0].length
  }
  if (at < s.length) out.push(s.slice(at))
  return out
}

function Changes({ e, fixesOpen = false }: { e: ChangelogEntry; fixesOpen?: boolean }) {
  const [open, setOpen] = useState(fixesOpen)
  return (
    <>
      {e.items.length > 0 && <ul className="cl-items">{e.items.map((x, i) => <li key={i}>{noteText(x)}</li>)}</ul>}
      {e.fixes.length > 0 && (open
        ? <><div className="cl-fixes-head">{t('Bugfixes')}</div><ul className="cl-items cl-fixes">{e.fixes.map((x, i) => <li key={i}>{noteText(x)}</li>)}</ul></>
        : <a className="cl-fixes-link small" onClick={() => setOpen(true)}>+ {tn(e.fixes.length, '{n} bugfix', '{n} bugfixes')}</a>)}
    </>
  )
}

/** The card's text after an update: every version the player had not seen, newest first. */
export function WhatsNew({ entries }: { entries: ChangelogEntry[] }) {
  return (
    <div className="cl-card">
      {entries.map((e) => (
        <Fragment key={e.version}>
          <div className="cl-head"><b>{t('Version {v}', { v: e.version })}</b>{e.title ? ` – ${e.title}` : ''}</div>
          <Changes e={e} />
        </Fragment>
      ))}
    </div>
  )
}

/** Settings' side column: this version open, the ones before as lines that open. */
export function ChangelogSide({ current }: { current: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const now = CHANGELOG.find((e) => e.version === current) ?? CHANGELOG[0]
  if (!now) return null
  const rest = CHANGELOG.filter((e) => e !== now)
  const shown = all ? rest : rest.slice(0, 5)
  const day = (d?: string) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en', { month: 'short', day: 'numeric', year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' }) : '')
  return (
    <div className="changelog">
      <h3 className="fd side-title cl-title">{t("What's new")}</h3>
      <div className="cl-now">
        <div className="cl-row"><b>{now.version}</b><span className="small muted">{now.version === current ? t('this version') : day(now.date)}</span></div>
        {now.title && <div className="small muted">{now.title}</div>}
        <Changes e={now} fixesOpen />
      </div>
      {shown.map((e) => (
        <div key={e.version} className={`cl-old${open === e.version ? ' open' : ''}`}>
          <a className="cl-line" onClick={() => setOpen(open === e.version ? null : e.version)}>
            <b>{e.version}</b><span className="cl-t">{e.title}</span><span className="small muted">{day(e.date)} {open === e.version ? '‹' : '›'}</span>
          </a>
          {open === e.version && <Changes e={e} fixesOpen />}
        </div>
      ))}
      {!all && rest.length > shown.length && <a className="small cl-all" onClick={() => setAll(true)}>{t('All versions')} ›</a>}
    </div>
  )
}
