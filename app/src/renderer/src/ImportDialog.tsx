import { useEffect, useState } from 'react'
import { importPlan, keyForImported, profileFromImport, type ImportSource } from '@shared/importlist'
import { isLoose, templateOf, type Profile } from '@shared/profile'
import { isOwnKey } from '@shared/own'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'

/** Turns a mod list of another launcher into a playset of its own (its mods and own mods; the closest list only says whom it plays). */
export function ImportDialog({ onClose, onCreate }: { onClose(): void; onCreate(p: Profile): void }) {
  useEscape(onClose)
  const data = useData()
  const [sources, setSources] = useState<ImportSource[] | null>(null)
  const [chosen, setChosen] = useState<ImportSource | null>(null)

  useEffect(() => {
    window.api.importSources().then(setSources, () => setSources([]))
  }, [])

  const pickFile = async () => {
    const s = await window.api.importTwmods()
    if (s) {
      setSources((list) => [...(list ?? []), s])
      setChosen(s)
    }
  }

  const plan = chosen ? profileFromImport(data.catalog, data.index, chosen.mods) : null
  const keys = chosen ? chosen.mods.map((m) => keyForImported(data.index, m)) : []
  const own = keys.filter(isOwnKey).length
  const template = plan && templateOf(data.catalog, plan.presetId)

  const create = () => {
    if (!chosen || !plan) return
    const now = new Date().toISOString()
    onCreate({ id: crypto.randomUUID(), name: `Imported: ${chosen.label}`, ...importPlan(data.catalog, data.index, chosen, now), createdAt: now, updatedAt: now })
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Import a mod list')}</h2>
        <p className="small muted">{t('Makes a playset of another launcher’s active mods, in their load order. The other launcher stays as it is.')}</p>
        {sources === null && <p className="small">{t('Looking for mod lists on this PC…')}</p>}
        {sources?.length === 0 && <p className="small">{t('No CA launcher or WH3 Mod Manager lists on this PC.')}</p>}
        <ul className="import-sources">
          {sources?.map((s) => (
            <li key={s.id} className={chosen?.id === s.id ? 'active' : ''} onClick={() => setChosen(s)}>
              <strong>{t(s.label)}</strong> <span className="muted small">{tn(s.mods.length, '{n} mod', '{n} mods')}</span>
            </li>
          ))}
        </ul>
        <button onClick={pickFile}>{t('Choose a .twmods file…')}</button>
        {chosen && plan && (
          <div className="callout small">
            <p>
              {t('{n} mods: {known} in the catalog, {own} of your own.', { n: chosen.mods.length, known: keys.length - own, own })}{' '}
              {t('It becomes a playset of its own, with exactly these mods.')}{' '}
              {t('What you change in the other launcher later does not come along: import it again then.')}{' '}
              {template && !isLoose(template) && <>{t('It plays {who}, like {list}.', { who: (plan.playAs ?? template.playAs).join(', '), list: template.name })}</>}
            </p>
            <button className="primary" onClick={create}>{t('Create playset')}</button>
          </div>
        )}
      </div>
    </div>
  )
}
