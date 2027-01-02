/** What the Warpstone look's rats are told (Vermin.tsx); nothing happens in the other looks. */
export type WarpJob = 'play' | 'add' | 'take' | 'news' | 'swarm'
export const WARP_EVENT = 'wh3lmm:warp'
export const warpOn = (): boolean => document.documentElement.dataset.theme === 'warpstone'
export const warp = (job: WarpJob): void => { if (warpOn()) window.dispatchEvent(new CustomEvent(WARP_EVENT, { detail: job })) }

/** A playset was changed: a parcel for what came in, one carried off for what went. */
export function warpChange(was: { extras: string[]; removed: string[] } | undefined, now: { extras: string[]; removed: string[] }): void {
  if (!was || !warpOn()) return
  const more = now.extras.length - was.extras.length + was.removed.length - now.removed.length
  if (more) warp(more > 0 ? 'add' : 'take')
}
