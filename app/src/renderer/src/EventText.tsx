import { createContext, useContext } from 'react'
import { gameText } from '@shared/events'

/** A picture of the mod shown in Modding, from its packs, the game's or another mod's (main/modding.ts); `v` changes when the pack did. */
export const pictureUrl = (path: string, v: number, w?: number) => `wh3lmm://modding/${path.split('/').map(encodeURIComponent).join('/')}?v=${Math.round(v)}${w ? `&w=${w}` : ''}`

/** The text colours of the game and the mod by name; a name nobody knows gets the look's accent. */
export const EventColors = createContext<Record<string, string>>({})

/** A text with the game's marks: colours, bold, pictures in the line. */
export function GameText({ text, v }: { text: string; v: number }) {
  const colors = useContext(EventColors)
  return (
    <>
      {gameText(text).map((p, i) => p.image
        ? <img key={i} className="ico" src={pictureUrl(p.image, v)} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />
        : <span key={i} className={p.color ? 'col' : undefined} style={{ ...(p.color ? { color: colors[p.color.trim()] ?? 'var(--accent-2)' } : {}), ...(p.bold ? { fontWeight: 700 } : {}), ...(p.italic ? { fontStyle: 'italic' } : {}) }}>{p.text}</span>)}
    </>
  )
}
