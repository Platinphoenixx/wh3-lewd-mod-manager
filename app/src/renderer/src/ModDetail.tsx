import { useState } from 'react'
import Markdown from 'react-markdown'
import type { DownloadFile, ModImage, Relation } from '@catalog/schema'
import { matchInstalled, targetKey } from '@shared/match'
import { KIND_LABEL, resolveTarget, steamUrl, useData } from './data'
import { CreatorLink, ExaltedMark } from './Author'
import { HeartButton, SubscribeButton, authorSubOf } from './Scene'
import { CreatorSection } from './Creators'
import { ModTranslations } from './Translations'
import { ModActions } from './ModActions'
import { ModStats } from './Stats'
import type { InstalledPack } from '@shared/api'
import { useEscape } from './escape'
import { GameSettingsSection, HintsSection } from './Hints'
import { t } from './i18n'
import { discordServerOf } from '@shared/install'

const RELATION_TITLE: Record<Relation['kind'], string> = {
  requires: 'Requires',
  recommends: 'Recommended',
  optional: 'Optional add-ons',
  incompatible: 'Incompatible',
  extends: 'Extends',
  supersedes: 'Replaces'
}

function Gallery({ images }: { images: ModImage[] }) {
  const [big, setBig] = useState<ModImage | null>(null)
  useEscape(() => setBig(null), !!big)
  const [broken, setBroken] = useState<Set<string>>(new Set())
  images = images.filter((i) => !broken.has(i.url))
  if (!images.length) return null
  return (
    <>
      <div className="gallery">
        {images.map((img) => (
          <figure key={img.url} onClick={() => setBig(img)}>
            <img src={img.thumb ?? img.url} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((s) => new Set(s).add(img.url))} />
            {img.caption && <figcaption>{img.caption}</figcaption>}
          </figure>
        ))}
      </div>
      {big && (
        <div className="lightbox" onClick={() => setBig(null)}>
          <img src={big.url} referrerPolicy="no-referrer" />
          {big.caption && <p>{big.caption}</p>}
          {/* Under the picture, far from the window's own close button in the corner. */}
          <button className="lightbox-close" onClick={() => setBig(null)}>{t('Close picture (Esc)')}</button>
          <span className="small muted">{t('or click anywhere')}</span>
        </div>
      )}
    </>
  )
}

/** Download files, with alternatives ("pick one") grouped together. */
function Downloads({ files }: { files: DownloadFile[] }) {
  const groups = new Map<string, DownloadFile[]>()
  for (const f of files) {
    const key = f.exclusiveGroup ?? ''
    groups.set(key, [...(groups.get(key) ?? []), f])
  }
  return (
    <div className="downloads">
      {[...groups.entries()].map(([group, list]) => (
        <div key={group} className={group ? 'download-group' : ''}>
          {group && <div className="small muted">{t('Pick one ({group}):', { group })}</div>}
          <ul>
            {list.map((d) => (
              <li key={d.name + d.url}>
                {d.url ? <a href={d.url} target="_blank">{d.name}</a> : d.name}
                {d.optional && <span className="badge">{t('optional')}</span>}
                {(d.description ?? d.note) && <span className="muted small"> – {d.description ?? d.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** A mod's page: in a drawer from anywhere, and as the right column of the Mods tab. */
export function ModDetail({ id, onClose }: { id: string; onClose(): void }) {
  const data = useData()
  const mod = data.index.mods.get(id)
  useEscape(onClose)
  if (!mod) return null
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        {/* On the left: the window's own × sits right above the drawer's top-right corner. */}
        <button className="drawer-close" title={t('Close (Esc)')} onClick={onClose}>← {t('Close')}</button>
        <ModDetailBody id={id} />
      </aside>
    </div>
  )
}

export function ModDetailBody({ id }: { id: string }) {
  const data = useData()
  const mod = data.index.mods.get(id)
  if (!mod) return null

  const known = data.scan ? matchInstalled(data.index, data.scan.packs).known : new Map<string, InstalledPack[]>()
  const installed = known.get(targetKey({ mod: mod.id }))
  const byKind = new Map<Relation['kind'], Relation[]>()
  for (const r of mod.relations) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r])
  const ll = mod.sources.loverslab

  return (
    <div className="mod-detail">
        <h2>{mod.name}</h2>
      <div className="badges">
        <span className="badge">{t(KIND_LABEL[mod.kind])}</span>
        {mod.status && <span className={`badge status-${mod.status}`}>{t(mod.status)}</span>}
        {mod.campaigns?.map((c) => <span key={c} className="badge">{c}</span>)}
        {installed ? <span className="badge ok">{t('installed')}</span> : <span className="badge">{t('not installed')}</span>}
        {mod.curation.confidence !== 'high' && <span className="badge warn">{mod.curation.confidence === 'low' ? t('low confidence') : t('medium confidence')}</span>}
      </div>
      <ModActions mod={mod} installed={known} />
      <ModStats mod={mod.id} />
      {mod.authors.length > 0 && <p className="muted">{t('by')} {mod.authors.map((a, i) => <span key={a}>{i ? ', ' : ''}<CreatorLink name={a} /> <ExaltedMark name={a} /></span>)}</p>}
      <div className="scene-actions">
        <HeartButton mod={mod} />
        {authorSubOf(data, mod) && <SubscribeButton sub={authorSubOf(data, mod)!} label />}
      </div>
      {mod.authorUpdate && (
        <p className="small">
          <b>{mod.authorUpdate.version ? t('Newest version {v}', { v: mod.authorUpdate.version }) : t('Newest version')}</b>{' '}
          <span className="muted">{t('from its author, {date}', { date: mod.authorUpdate.date })}{mod.authorUpdate.works ? ' · ' + t('works with game {v}', { v: mod.authorUpdate.works }) : ''}</span>
          {mod.authorUpdate.note && <> · {mod.authorUpdate.note}</>} <a onClick={() => window.api.openExternal(mod.authorUpdate!.link)}>{t('Get it')}</a>
        </p>
      )}
      <ModTranslations mod={mod} installed={!!installed} />
      <CreatorSection mod={mod} />
      {mod.communityReports && (
        <p className="small">
          {t('Community:')} <span className="ok-text">{t('{n} works', { n: mod.communityReports.works })}</span> · <span className="warn-text">{t('{n} with issues', { n: mod.communityReports.issues })}</span> ·{' '}
          <span className="danger">{t('{n} broken', { n: mod.communityReports.broken })}</span>
          {mod.communityReports.lastReport && <span className="muted"> ({t('last {date}', { date: mod.communityReports.lastReport })})</span>}
        </p>
      )}
      {mod.curation.openQuestions?.some((q) => q.startsWith('Automatic entry')) && (
        <p className="callout warn small">{t('Added automatically and not reviewed yet. Requirements may be missing.')}</p>
      )}
      <div className="contrib-actions">
        <button onClick={() => data.contribute({ type: 'feedback', modId: mod.id })}>{t('Give feedback')}</button>
        <button onClick={() => data.contribute({ type: 'rule', modId: mod.id })}>{t('Suggest a rule')}</button>
        <button onClick={() => data.contribute({ type: 'correction', modId: mod.id })}>{t('Suggest a correction')}</button>
      </div>

      {mod.images && mod.images.length > 0 && <Gallery images={mod.images} />}

      <div className="markdown">
        <Markdown>{mod.description ?? mod.summary}</Markdown>
      </div>

      {mod.features && mod.features.length > 0 && (
        <section>
          <h3>{t('Features')}</h3>
          <ul>{mod.features.map((f) => <li key={f}>{f}</li>)}</ul>
        </section>
      )}
      {mod.recommendedFor && (
        <section className="callout">
          <h3>{t('Worth adding if…')}</h3>
          <p>{mod.recommendedFor}</p>
        </section>
      )}
      {mod.playAs && mod.playAs.length > 0 && (
        <section>
          <h3>{t('Play as')}</h3>
          <ul>{mod.playAs.map((p) => <li key={p.character}>{p.character}{p.note ? ` – ${p.note}` : ''}</li>)}</ul>
        </section>
      )}

      {[...byKind.entries()].map(([kind, rels]) => (
        <section key={kind}>
          <h3 className={kind === 'incompatible' ? 'danger' : ''}>{t(RELATION_TITLE[kind])}</h3>
          <ul className="relations">
            {rels.map((r, i) => {
              const tg = resolveTarget(data, r.target)
              return (
                <li key={i}>
                  {tg.kind === 'mod' ? (
                    <a onClick={() => data.openMod(tg.mod.id)}>{tg.mod.name}</a>
                  ) : tg.kind === 'external' ? (
                    <span>{tg.ext.name}</span>
                  ) : (
                    <span>{tg.label}</span>
                  )}
                  {r.condition && <em> ({t('only {condition}', { condition: r.condition })})</em>}
                  {r.note && <div className="muted small">{r.note}</div>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {mod.loadOrder?.note && (
        <section>
          <h3>{t('Load order')}</h3>
          <p className="small">{mod.loadOrder.note}</p>
        </section>
      )}
      {(mod.installNotes?.length || mod.cleanup) && (
        <section>
          <h3>{t('Installation notes')}</h3>
          <ul>{mod.installNotes?.map((n) => <li key={n}>{n}</li>)}</ul>
          {mod.cleanup && <p className="callout warn">{mod.cleanup.note}</p>}
        </section>
      )}
      {mod.communityNotes && mod.communityNotes.length > 0 && (
        <section>
          <h3>{t('Community notes')}</h3>
          <ul>
            {mod.communityNotes.map((n) => (
              <li key={n.text}>{n.text} <span className="muted small">({n.date}{n.url ? <>, <a href={n.url} target="_blank">{t('source')}</a></> : null})</span></li>
            ))}
          </ul>
        </section>
      )}
      {mod.knownIssues && mod.knownIssues.length > 0 && (
        <section>
          <h3>{t('Known issues')}</h3>
          <ul>{mod.knownIssues.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
      <GameSettingsSection mod={mod} />
      <HintsSection mod={mod} />

      <section>
        <h3>{t('Sources')}</h3>
        <ul className="links">
          {ll && <li><a href={ll.url} target="_blank">LoversLab {ll.version ? `v${ll.version}` : ''} ({ll.updated?.slice(0, 10)})</a></li>}
          {mod.sources.nexus && (
            <li><a href={mod.sources.nexus.url} target="_blank">Nexus Mods {mod.sources.nexus.version ? `v${mod.sources.nexus.version}` : ''}{mod.sources.nexus.updated ? ` (${mod.sources.nexus.updated})` : ''}{mod.sources.nexus.adult ? ' · ' + t('adult, sign-in needed') : ''}</a></li>
          )}
          {mod.sources.steam?.map((s) => (
            <li key={s.id}><a href={steamUrl(s.id)} target="_blank">Steam: {s.title ?? s.id}{s.unlisted ? ` (${t('unlisted')})` : ''}</a></li>
          ))}
          {mod.sources.discord?.map((d, i) => (
            <li key={i}>{d.messageUrl ? <a href={d.messageUrl} target="_blank">Discord {d.channel}</a> : `Discord ${d.channel}`}
              {d.messageUrl && discordServerOf(d.messageUrl) && <> · <a onClick={() => void window.api.openExternal(discordServerOf(d.messageUrl!)!.invite)}>{t('join {server} to see it', { server: discordServerOf(d.messageUrl)!.name })}</a></>}</li>
          ))}
        </ul>
        {mod.sources.downloads && mod.sources.downloads.length > 0 && <Downloads files={mod.sources.downloads} />}
        {ll?.singleFile && <p className="small muted">{t('LoversLab offers one file: {file}.', { file: ll.singleFile })}</p>}
        {ll?.externalDownload && <p className="small muted">{t('The LoversLab download leads to another site.')}</p>}
        {installed && (
          <p className="small muted">{t('Installed packs: {list}', { list: installed.map((p) => `${p.file} (${p.source})`).join(', ') })}</p>
        )}
      </section>
      {mod.curation.openQuestions && mod.curation.openQuestions.length > 0 && (
        <section>
          <h3>{t('Open questions')}</h3>
          <ul className="small muted">{mod.curation.openQuestions.map((q) => <li key={q}>{q}</li>)}</ul>
        </section>
      )}
    </div>
  )
}
