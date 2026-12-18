import type { OldMod } from '@shared/repair'
import { useEscape } from './escape'
import { useData } from './data'
import { t, tn } from './i18n'
import { communityLine, ratingLine } from './Recipes'

/** A community fix at a mod: who sent it, what it does, what players say (mocks/rc3). */
export function CommunityFixNote({ id, by }: { id: string; by: string }) {
  const data = useData()
  const r = data.catalog.recipes?.find((x) => x.id === id)
  return (
    <div className="fix-note">
      <b>{communityLine(r?.by ?? by)}</b>
      {r?.what && <p>{r.what}</p>}
      <small>{ratingLine(r)} · {t('tested with game {version}', { version: r?.game ?? '' })} · <a onClick={() => data.openRecipe(id)}>{t('What it changes')}</a></small>
    </div>
  )
}

/**
 * ▶ Play on a list with mods from before game 9.0 that stop the game (mocks/r4_play.png): the app writes the old table of
 * those it can repair again (main/repair.ts); the others are switched off. A fix somebody shared says so, by whom, and how others rate it.
 */
export function RepairDialog({ mods, onRepair, onOff, onAnyway, onClose }: {
  mods: OldMod[]; onRepair(): void; onOff(): void; onAnyway(): void; onClose(): void
}) {
  useEscape(onClose)
  const can = mods.filter((m) => m.state === 'repairable')
  const fixOf = (m: OldMod) => (m.state === 'repairable' ? m.packs.find((p) => p.recipe?.by)?.recipe : undefined)
  const shared = can.filter(fixOf).length
  return (
    <div className="modal-backdrop">
      <div className="modal repair-dialog" role="dialog" aria-modal="true">
        <h2>{shared ? tn(mods.length, '{n} mod stops the game', '{n} mods stop the game') : tn(mods.length, '{n} mod stops the game since 9.0', '{n} mods stop the game since 9.0')}</h2>
        <p className="lead">{shared === mods.length ? tn(shared, 'Somebody from the community has repaired it.', 'People from the community have repaired them.') : t('The data still has the old format.')}</p>
        <ul className="repair-list">
          {mods.map((m) => (
            <li key={m.key} className={fixOf(m) ? 'with-fix' : undefined}>
              <b>{m.name}</b>
              {m.state === 'repairable' ? <span className="ok-text">{t('can be repaired')}</span> : <span className="warn-text">{can.length ? t('has more faults: will be switched off') : t('has more faults')}</span>}
              {fixOf(m) && <CommunityFixNote id={fixOf(m)!.id} by={fixOf(m)!.by!} />}
            </li>
          ))}
        </ul>
        <div className="form-actions repair-foot">
          {can.length > 0 && <button className="primary" autoFocus onClick={onRepair}>{t('Repair and play')}</button>}
          <button className={can.length ? 'btn' : 'primary'} onClick={onOff}>{mods.length === 1 ? t('Switch it off and play') : t('Switch all off and play')}</button>
          <span className="spacer" />
          <button className="link" onClick={onAnyway}>{t('Play anyway')}</button>
          <button className="link" onClick={onClose}>{t('Cancel')}</button>
        </div>
      </div>
    </div>
  )
}
