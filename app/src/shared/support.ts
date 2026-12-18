/**
 * When the app may ask for a tip on Ko-fi (mocks/dn2_after_game.png): only after a game that ran well, never someone who
 * already supported it, never again after "Don't ask again" or a click on Ko-fi.
 */
export interface SupportState {
  /** The last time it asked (ms). */
  last?: number
  /** No more questions: "Don't ask again", or the player went to Ko-fi. */
  done?: boolean
  /** Repaired mods it already asked about. */
  mods?: string[]
}

export type SupportAsk = { kind: 'ran' } | { kind: 'repaired'; mods: string[] }

const DAY = 24 * 3600 * 1000
/** A mod the app repaired ran well: at most once in 30 days, once per mod. */
export const REPAIRED_DAYS = 30
/** Any other good session: at most once in 90 days. */
export const RAN_DAYS = 90

/**
 * What to ask after a clean session, if anything. `supporter`: null while it is not known yet. `before`: asked by a version
 * before 1.0.1, which promised "You see this only once" – such a player is only asked after a repair.
 */
export function supportDue(now: number, state: SupportState, supporter: boolean | null, repaired: string[], before: boolean): SupportAsk | null {
  if (supporter !== false || state.done) return null
  const days = state.last === undefined ? Infinity : (now - state.last) / DAY
  const mods = repaired.filter((m) => !state.mods?.includes(m))
  if (mods.length && days >= REPAIRED_DAYS) return { kind: 'repaired', mods }
  return !before && days >= RAN_DAYS ? { kind: 'ran' } : null
}

export const supportAsked = (now: number, state: SupportState, ask: SupportAsk): SupportState => ({
  ...state, last: now, ...(ask.kind === 'repaired' ? { mods: [...new Set([...(state.mods ?? []), ...ask.mods])] } : {})
})
