import { useEffect, useState, type ReactNode } from 'react'
import { useData, type AppData } from './data'
import { authorByName, catalogNames } from '@shared/authors'
import { useExaltedPreview } from './Author'
import { t, tn } from './i18n'
import { SUPPORT_URL } from '@shared/api'
import { Vermin } from './Vermin'

/**
 * The app's look (mocks/g1–g8, sk1–sk8, bold1–bold7): Steel & Ember, the default ("bronze" in storage), Slaanesh – rose
 * and lilac, ornaments, a few headings in the theme's voice and pictures from Slaanesh mods –, Exalted for mod authors, and
 * the faction skins Avelorn, Grand Cathay, Warpstone (Skaven, warpstone.css) and Parchment, each with its own shapes and the faction's mark
 * from the game. Kept per PC in the app's own storage and set on <html data-theme> before the first render (main.tsx),
 * so the app never flashes the other look.
 */
export const SKINS = ['avelorn', 'cathay', 'warpstone', 'parchment'] as const
export type Skin = (typeof SKINS)[number]
/** Looks not everyone has: Astrolabe for those who supported the app on Ko-fi (a code), Exalted for mod authors (a key). */
export const EXCLUSIVE = ['astrolabe', 'exalted'] as const
export type Look = 'bronze' | 'slaanesh' | Skin | (typeof EXCLUSIVE)[number]
const LOOKS: readonly Look[] = ['bronze', 'slaanesh', ...EXCLUSIVE, ...SKINS]
const KEY = 'look'
const OFFERED = 'lookOffered'
const EVENT = 'wh3lmm-look'

export function readLook(): Look {
  try {
    const v = localStorage.getItem(KEY) as Look | null
    return v && LOOKS.includes(v) ? v : 'bronze'
  } catch {
    return 'bronze'
  }
}

/** The game's own Slaanesh mark, read from the player's ui.pack by the main process (wh3lmm://game/…). */
export const SLAANESH_ICON = 'wh3lmm://game/slaanesh-icon'
let probed = false
/** Once it has loaded, <html data-sla-icon="game"> puts it where the look has its rosette (styles.css). */
function probeIcon(): void {
  if (probed) return
  probed = true
  const img = new Image()
  img.onload = () => {
    // Set here, not in styles.css: the build would try to resolve the address as a file.
    document.documentElement.style.setProperty('--sla-icon', `url("${SLAANESH_ICON}")`)
    document.documentElement.dataset.slaIcon = 'game'
  }
  img.src = SLAANESH_ICON
}

/**
 * A faction skin's mark (Valkia's wings, Avelorn's heart, Cathay's dragon, the Ice Court's star, the Empire's griffin),
 * read from the player's ui.pack like the Slaanesh mark. Once it loaded, <html data-skin-icon="game"> shows it in the
 * title bar, before the start page's heading and as a faint watermark (skins.css); without the game the skin has none.
 */
const skinIcons = new Map<Skin, boolean>()
function showSkinIcon(look: Look): void {
  const root = document.documentElement
  const skin = (SKINS as readonly string[]).includes(look) ? (look as Skin) : null
  if (!skin) {
    root.style.removeProperty('--skin-icon')
    delete root.dataset.skinIcon
    return
  }
  const url = `wh3lmm://game/${skin}-icon`
  const set = () => {
    if (readLook() !== skin) return
    root.style.setProperty('--skin-icon', `url("${url}")`)
    root.dataset.skinIcon = 'game'
  }
  delete root.dataset.skinIcon
  if (skinIcons.get(skin)) return set()
  const img = new Image()
  img.onload = () => { skinIcons.set(skin, true); set() }
  img.src = url
}

/** The look's mark: the game's Slaanesh icon, or the rosette when the game is not found. */
export const SlaMark = () => <i className="sla-mark" aria-hidden="true" />

export function applyLook(look: Look = readLook()): void {
  probeIcon()
  if (look === 'bronze') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = look
  showSkinIcon(look)
}

export function setLook(look: Look): void {
  try { localStorage.setItem(KEY, look) } catch { /* then only for this session */ }
  applyLook(look)
  window.dispatchEvent(new Event(EVENT))
}

/** A short line in the Skaven's own words while the Warpstone look is on; instructions and warnings stay as they are. */
export const skaven = (plain: string, theirs: string): string => (readLook() === 'warpstone' ? theirs : plain)

export function useLook(): Look {
  const [look, set] = useState(readLook)
  useEffect(() => {
    const on = () => set(readLook())
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return look
}

/** Asked once per PC, at the first start of a version that has the looks. */
export function lookOffered(): boolean {
  try {
    return !!localStorage.getItem(OFFERED)
  } catch {
    return true // without storage it would ask at every start
  }
}
export function markLookOffered(): void {
  try { localStorage.setItem(OFFERED, new Date().toISOString().slice(0, 10)) } catch { /* see lookOffered */ }
}

/**
 * Pictures of the Slaanesh look, picked by the maintainer from Slaanesh mods' own pages: the mod and a piece of the
 * picture's address (so a re-ordered gallery does not swap it). They load from the mod's page like every mod picture;
 * none is stored in the repository. The corner picture changes with every start.
 */
const BANNERS = [{ mod: 'dc-more-lustful-daemonettes-varieties-standalone', match: '4694CDE6E007567B799DD7B97B63C0DC2293B041' }]
const CORNERS = [
  { mod: 'steam-3698854498', match: '5C61CB9043213AE8F78E726662AE43BE1DB6FBBA' },
  { mod: 'll-42028', match: 'Alarielle_placeholder_1' }
]
const cornerPick = Math.floor(Math.random() * CORNERS.length)

export interface LookPicture { url: string; modId: string; name: string }

function resolve(data: Pick<AppData, 'index'>, p: { mod: string; match: string }): LookPicture | null {
  const mod = data.index.mods.get(p.mod)
  const img = mod?.images?.find((i) => i.url.includes(p.match))
  return mod && img ? { url: img.url, modId: mod.id, name: mod.name } : null
}

export const lookBanner = (data: Pick<AppData, 'index'>) => resolve(data, BANNERS[0])
export const lookCorner = (data: Pick<AppData, 'index'>) => resolve(data, CORNERS[cornerPick]) ?? CORNERS.map((c) => resolve(data, c)).find(Boolean) ?? null
export const lookPictures = (data: Pick<AppData, 'index'>) => [...BANNERS, ...CORNERS].map((p) => resolve(data, p)).filter((p): p is LookPicture => !!p)

/** The faint picture in the bottom right corner (App.tsx); nothing in the Steel & Ember look. */
export function LookCorner() {
  const data = useData()
  const look = useLook()
  const pic = look === 'slaanesh' ? lookCorner(data) : null
  if (look === 'warpstone') return <Vermin />
  return pic ? <div className="look-corner" aria-hidden="true" style={{ backgroundImage: `url("${pic.url}")` }} /> : null
}

/** The banner behind Play's heading, with its credit (PlayView). */
export function LookBanner() {
  const data = useData()
  const look = useLook()
  const pic = look === 'slaanesh' ? lookBanner(data) : null
  if (!pic) return null
  return (
    <>
      <div className="look-banner" aria-hidden="true" style={{ backgroundImage: `url("${pic.url}")` }} />
      <div className="look-banner-tint" aria-hidden="true" />
      <div className="look-credit small"><SlaMark /> {t('Picture:')} <a onClick={() => data.openMod(pic.modId)}>{pic.name}</a></div>
    </>
  )
}

/** Small drawn previews of the looks for the settings and the one-time question (no screenshots, no pictures). */
export function LookPreview({ look }: { look: Look }) {
  const s = look === 'slaanesh'
  const skin = (SKINS as readonly string[]).includes(look)
  return (
    <div className={`look-preview ${look}`}>
      <div className="lp-bar"><span className="lp-title">{s && <><SlaMark />{' '}</>}{skin && <i className="lp-mark" aria-hidden="true" style={{ backgroundImage: `url("wh3lmm://game/${look}-icon")` }} />}<span className="lp-name">WH3 Lewd Mod Manager</span>{look === 'exalted' && <span className="lp-ex"> {t('Exalted')}</span>}</span><span className="lp-play">▶ {t('Play')}</span></div>
      <div className="lp-line" />
      <div className="lp-body">
        <div className="lp-head">{s ? <><SlaMark /> {t('Who will you indulge as?')}</> : look === 'warpstone' ? t('Who-who to play?') : look === 'exalted' ? t('Your mods') : t('Who do you want to play?')}</div>
        <div className="lp-cards"><i /><i className="hot" /><i /></div>
      </div>
    </div>
  )
}

/** The name and a few words for each look in Settings. */
const SKIN_LABEL: Record<Skin, [string, string]> = {
  avelorn: ['Avelorn', '(forest and gold leaf, elven arches)'],
  cathay: ['Grand Cathay', '(red lacquer, gold frames, jade)'],
  warpstone: ['Warpstone', '(Skaven scrap metal, glowing warpstone, rats)'],
  parchment: ['Parchment', '(a light page of a book)']
}

/** Asked once at the first start of 0.2.0 (and at a fresh install): try the new look? */
export function LookOffer({ onClose }: { onClose(): void }) {
  const look = useLook()
  const done = () => {
    markLookOffered()
    onClose()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') done() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  // Every look anyone can pick; a click puts it on the whole window at once, so the player sees it before deciding.
  const name = (l: Look) => l === 'bronze' ? t('Steel & Ember') : l === 'slaanesh' ? t('Slaanesh') : t(SKIN_LABEL[l as Skin][0])
  return (
    <div className="modal-backdrop">
      <div className="modal look-offer" role="dialog" aria-label={t('Pick a look')}>
        <h2>{t('Pick a look')}</h2>
        <div className="look-choices offer">
          {([...(['bronze', 'slaanesh'] as const), ...SKINS] as Look[]).map((l) => (
            <button key={l} className={`look-choice${look === l ? ' on' : ''}`} onClick={() => setLook(l)}>
              <LookPreview look={l} />
              <span>{name(l)}</span>
            </button>
          ))}
        </div>
        <div className="look-offer-actions">
          <button className="primary" onClick={done}>{t('Keep {look}', { look: name(look) })}</button>
          <span className="small muted">{t('You can change it later in Settings → Look.')}</span>
        </div>
      </div>
    </div>
  )
}

/** A maintainer's preview of the Exalted look: as which author. Authors with a key first (their real page). */
function ExaltedPreviewPicker() {
  const data = useData()
  const [name, setName] = useExaltedPreview()
  const keyed = data.catalog.authors ?? []
  const others = catalogNames(data.catalog).filter((n) => !authorByName(data.catalog, n.name)).slice(0, 80)
  const me = data.maintainerUser
  return (
    <p className="small row">
      {t('Preview as')}{' '}
      <select value={me ? name : name || keyed[0]?.name || others[0]?.name || ''} onChange={(e) => setName(e.target.value)} style={{ width: 280 }}>
        {me && <option value="">{t('You ({login}): the apps you made', { login: me.login })}</option>}
        {keyed.length > 0 && (
          <optgroup label={t('Authors with a key (their own page)')}>
            {keyed.map((a) => <option key={a.id} value={a.name}>✦ {a.name} · {tn(a.mods, '{n} mod', '{n} mods')}</option>)}
          </optgroup>
        )}
        <optgroup label={t('Other authors (from the catalog)')}>
          {others.map((n) => <option key={n.name} value={n.name}>{n.name} · {tn(n.mods, '{n} mod', '{n} mods')}</option>)}
        </optgroup>
      </select>
      <span className="muted">{t('Only on this PC. Authors without a key have no picture yet.')}</span>
    </p>
  )
}

/**
 * Settings → Supporter: the code someone gets from the app's maker after supporting it on Ko-fi unlocks Astrolabe. A code
 * works on one PC at a time, so one that is active elsewhere asks first.
 */
export function SupporterSettings() {
  const data = useData()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; elsewhere?: boolean } | null>(null)
  const send = async (takeOver = false) => {
    setBusy(true)
    const r = await window.api.redeemSupporter(code, takeOver).catch((e: Error) => ({ ok: false, message: e.message }) as { ok: boolean; message: string; elsewhere?: boolean; since?: string })
    setBusy(false)
    if (r.ok) { setMsg(null); setCode(''); data.refreshSupporter(); setLook('astrolabe'); return }
    setMsg(r.elsewhere ? { text: r.since ? t('This code is active on another PC since {date}.', { date: r.since }) : t('This code is active on another PC.'), elsewhere: true } : { text: r.message })
  }
  return (
    <section>
      <h2>{t('Supporter')}</h2>
      <p className="small muted">
        {t('Everyone who supported the app on Ko-fi gets a code from me for the Astrolabe look. It works on one PC at a time.')}{' '}
        <a onClick={() => window.api.openExternal(SUPPORT_URL)}>{t('Ko-fi')} ›</a>
      </p>
      {data.supporter ? (
        <p className="small">
          <span className="ok-text">{t('✓ Astrolabe is unlocked on this PC.')}</span>{' '}
          <a onClick={() => setLook('astrolabe')}>{t('Use it now')}</a>
        </p>
      ) : (
        <>
          <h3 className="sub">{t('I have a supporter code')}</h3>
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void send() }}>
            <input value={code} placeholder="wh3lmm-supporter-…" spellCheck={false} onChange={(e) => { setCode(e.target.value); setMsg(null) }} style={{ width: 340 }} />
            <button type="submit" disabled={busy || !code.trim()}>{t('Redeem')}</button>
          </form>
          {msg && (msg.elsewhere
            ? <p className="small">{msg.text} <a onClick={() => void send(true)}>{t('Use it here')}</a> · <a onClick={() => setMsg(null)}>{t('Keep it there')}</a></p>
            : <p className="small warn-text">{msg.text}</p>)}
        </>
      )}
    </section>
  )
}

/** Settings → Look of the app. */
export function LookSetting() {
  const data = useData()
  const look = useLook()
  const pics = lookPictures(data)
  // An exclusive look is open to whoever has its code or key, and to a maintainer (to try it); the others see it locked.
  const open = (l: (typeof EXCLUSIVE)[number]) => data.maintainer || (l === 'astrolabe' ? !!data.supporter : !!data.author?.ok) || look === l
  const choice = (l: Look, name: ReactNode, locked = false, tip?: string) => (
    <label key={l} className={`look-choice${look === l ? ' on' : ''}${locked ? ' locked' : ''}`}>
      <input type="radio" name="look" checked={look === l} disabled={locked} onChange={() => setLook(l)} />
      <LookPreview look={l} />
      {locked && <span className="lock" aria-hidden="true">🔒</span>}
      <span>{name}</span>
      {locked && tip && <span className="look-tip">{tip}</span>}
    </label>
  )
  return (
    <section>
      <h2>{t('Look of the app')}</h2>
      <div className="look-choices settings">
        {([...(['bronze', 'slaanesh'] as const), ...SKINS] as Look[]).map((l) => choice(l,
          l === 'bronze' ? <>{t('Steel & Ember')} <span className="muted small">{t('(default)')}</span></> : l === 'slaanesh' ? t('Slaanesh') : <>{t(SKIN_LABEL[l as Skin][0])} <span className="muted small">{t(SKIN_LABEL[l as Skin][1])}</span></>))}
      </div>
      <h3 className="fd excl-head">{t('Exclusive looks')}</h3>
      <div className="look-choices settings">
        {choice('astrolabe', <>{t('Astrolabe')} <span className="muted small">{t('(Ko-fi supporters)')}</span></>, !open('astrolabe'),
          t('For everyone who supported the app on Ko-fi: Settings → Supporter.'))}
        {choice('exalted', <>{t('Exalted')} <span className="muted small">{!data.author?.ok && data.maintainer ? t('(mod authors; as a maintainer you can try it as any author)') : t('(mod authors)')}</span></>, !open('exalted'),
          t('For mod authors with an author key: Settings → Mod author.'))}
      </div>
      {look === 'exalted' && !data.author?.ok && data.maintainer && <ExaltedPreviewPicker />}
      <label className="toggle" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={data.blurImages} onChange={(e) => data.setBlurImages(e.target.checked)} />
        {t('Blur images')} <span className="muted small">{t('(for screenshots and streams)')}</span>
      </label>
      <p className="small muted">{t("Changes colours, shapes, ornaments, a few headings and pictures (the faction looks show the faction's mark from your game). Nothing else.")}</p>
      {pics.length > 0 && (
        <p className="small muted">
          {t("Pictures in the Slaanesh look, from the mods' own pages:")}{' '}
          {pics.map((p, i) => <span key={p.url}>{i ? ', ' : ''}<a onClick={() => data.openMod(p.modId)}>{p.name}</a></span>)}
        </p>
      )}
    </section>
  )
}
