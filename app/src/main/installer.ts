import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'
import { app, BrowserWindow, session, shell, type DownloadItem } from 'electron'
import { createExtractorFromFile } from 'node-unrar-js'
import { changeJson } from './store'
import { sevenZip } from './sevenzip'
import { catalogPackName, missingOnPage, pickDownloads, type DownloadRow, type FileHint, hintsLeft, shouldHoldPack } from '@shared/install'
import type { PackRef } from '@catalog/schema'
import type { LoversLabJob, LoversLabProgress } from '@shared/api'
import { progressText } from '@shared/progress'
import { noteDownload } from './stats'


const run = promisify(execFile)

/** What the app put into the data folder, so it can tell its own files from others and remove them. */
export interface InstalledRecord {
  pack: string
  modId?: string
  source: string // archive or pack the file came from
  installedAt: string
  /** The community fix (Mod.fixes id) it was installed from. */
  fix?: string
}

export interface InstallResult {
  ok: boolean
  message: string
  packs: string[]
}

const ARCHIVES = new Set(['.7z', '.zip', '.rar'])

// The catalog's packs of a mod, or of every mod without an id (set by the main process from the loaded catalog).
let packsOfMod: (modId?: string) => Promise<PackRef[]> = async () => []
export function setCatalogPacks(f: (modId?: string) => Promise<PackRef[]>): void {
  packsOfMod = f
}

async function listPacks(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...(await listPacks(p)))
    else if (e.name.toLowerCase().endsWith('.pack')) out.push(p)
  }
  return out
}

async function extract(archive: string, target: string): Promise<void> {
  if (extname(archive).toLowerCase() === '.rar') {
    const extractor = await createExtractorFromFile({ filepath: archive, targetPath: target })
    // extract() is lazy: walking the files is what writes them.
    for (const _ of extractor.extract().files) void _
  } else {
    // 7za keeps archive paths below the target (-o) and refuses absolute/parent paths by default.
    await run(await sevenZip(), ['x', '-y', `-o${target}`, archive], { windowsHide: true })
  }
}

/**
 * Installs a downloaded .pack or archive into the game's data folder. Only .pack files are copied;
 * anything else in an archive (readmes, images, scripts) is ignored.
 */
/**
 * Installs a .pack or an archive with packs into data. moveSource: a file the player picked or dropped is
 * removed after a successful install (it now lives in data), unless it already is in the data folder.
 */
export async function installFile(file: string, dataPath: string, modId?: string, moveSource = false, fix?: string, only?: Record<string, string>): Promise<InstallResult> {
  const ext = extname(file).toLowerCase()
  if (ext === '.txt') {
    const link = (await readFile(file, 'utf8').catch(() => '')).match(/https?:\/\/\S+/)?.[0]
    if (link) return { ok: false, message: `The file is hosted elsewhere: ${link} – download it there and drop it onto the app.`, packs: [] }
  }
  if (ext !== '.pack' && !ARCHIVES.has(ext)) return { ok: false, message: `Unsupported file type: ${basename(file)}`, packs: [] }
  let temp: string | null = null
  try {
    let packs: string[]
    if (ext === '.pack') packs = [file]
    else {
      temp = await mkdtemp(join(app.getPath('temp'), 'wh3lmm-'))
      await extract(file, temp)
      packs = await listPacks(temp)
      if (!packs.length) {
        const own = await packsOfMod(modId).catch(() => [])
        if (shouldHoldPack(basename(file), own)) void noteDownload(modId, 'other', 'pack-missing')
        const right = [...new Set(own.flatMap((p) => (p.from !== 'steam' ? [p.archive ?? p.file] : [])))].slice(0, 4)
        return { ok: false, message: `${basename(file)} contains no .pack file.${right.length ? ` The mod's own files: ${right.join(', ')}.` : ''}`, packs: [] }
      }
    }
    const records: InstalledRecord[] = []
    const known = await packsOfMod(modId).catch(() => [])
    const kept: string[] = []
    const done: string[] = []
    let linked = false
    // only: the packs to take (file name in lower case -> the catalog's name), for a file found in the player's folders.
    const taken = only ? packs.filter((p) => only[basename(p).toLowerCase()]) : packs
    if (only && !taken.length) {
      void noteDownload(modId, 'other', 'pack-missing')
      return { ok: false, message: `${basename(file)} no longer holds the expected pack.`, packs: [] }
    }
    for (const p of taken) {
      const name = only ? only[basename(p).toLowerCase()] : catalogPackName(basename(p), known)
      // A pack the catalog marks optional for this mod (an old copy another mod replaces with a fixed one of the same
      // name, say) never overwrites a file that is already there.
      if (modId && known.find((k) => k.file.toLowerCase() === name.toLowerCase())?.optional && existsSync(join(dataPath, name))) {
        kept.push(name)
        continue
      }
      const dest = join(dataPath, name)
      // A link in data (another mod manager's) to this very file: copying would write through it onto the file itself,
      // and moving would then delete the only copy. The link gives way to a real file, and the source stays.
      if ((await lstat(dest).catch(() => null))?.isSymbolicLink()) {
        linked = true
        await rm(dest, { force: true })
      }
      await copyFile(p, dest)
      done.push(name)
      const rec: InstalledRecord = { pack: name, modId, source: basename(file), installedAt: new Date().toISOString(), ...(fix ? { fix } : {}) }
      records.push(rec)
    }
    // Copying takes a while: another download may have written its packs down in the meantime.
    if (records.length) await changeJson<InstalledRecord[]>('installed.json', [], (all) => {
      const by = new Map(all.map((r) => [r.pack.toLowerCase(), r]))
      for (const r of records) by.set(r.pack.toLowerCase(), r)
      return [...by.values()]
    })
    // An archive is only moved when nothing else in it was left behind.
    const moved = moveSource && !linked && taken.length === packs.length && join(file, '..').toLowerCase() !== dataPath.toLowerCase()
    if (moved) await rm(file, { force: true })
    const keptNote = kept.length ? `; kept the ${kept.join(', ')} already in data (this download's copy is an older one)` : ''
    return {
      ok: true,
      message: `${done.length ? `Installed ${done.join(', ')}` : 'Nothing new installed'}${moved ? ` (moved from ${basename(join(file, '..'))})` : ''}${keptNote}`,
      packs: [...done, ...kept]
    }
  } catch (e) {
    return { ok: false, message: `Installing ${basename(file)} failed: ${(e as Error).message}`, packs: [] }
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true })
  }
}

/** Installs several files at once (files dropped onto the window). */
export async function installFiles(files: string[], dataPath: string): Promise<InstallResult> {
  const results = []
  for (const f of files) results.push(await installFile(f, dataPath, undefined, true))
  return {
    ok: results.some((r) => r.ok),
    message: results.map((r) => r.message).filter(Boolean).join(' · '),
    packs: results.flatMap((r) => r.packs)
  }
}

/** Moves data-folder packs into a dated backup folder (never deletes). */
export async function backupPacks(paths: string[], dataPath: string): Promise<{ moved: string[]; folder: string }> {
  const folder = join(app.getPath('userData'), 'backup', new Date().toISOString().replace(/[:.]/g, '-'))
  await mkdir(folder, { recursive: true })
  const moved: string[] = []
  for (const p of paths) {
    // Only files directly inside the data folder are touched.
    if (join(p, '..').toLowerCase() !== dataPath.toLowerCase() || !existsSync(p)) continue
    const dest = join(folder, basename(p))
    try {
      await rename(p, dest)
    } catch {
      await copyFile(p, dest) // across drives rename fails; copy then remove
      await rm(p)
    }
    moved.push(basename(p))
  }
  return { moved, folder }
}

const LOGIN_HINT = 'LoversLab only allows downloads when you are logged in. Sign in here once with "Remember me" ticked (this window then keeps the login).'

const NEXUS_LOGIN = 'WH3 Lewd Mod Manager: sign in to Nexus Mods here once (this window keeps the login).'

/**
 * Opens a LoversLab download page in its own window (persistent LL login, separate from the app).
 * When the user picks a file, it is saved to the app's download folder and installed.
 */
export function downloadFromLoversLab(url: string, dataPath: string, modId: string | undefined, parent: BrowserWindow | null, hints: FileHint[] = []): Promise<InstallResult> {
  const wanted = hints.filter((h) => h.wanted)
  const what = wanted.length
    ? `Take ${wanted.map((h) => `“${h.name}”${h.note ? ` (${h.note})` : ''}`).join(' and ')} – marked in the file list.`
    : hints.some((h) => h.note)
      ? `Which file: ${hints.filter((h) => h.note).map((h) => `“${h.name}” – ${h.note}`).join(' · ')}.`
      : ''
  const closes = wanted.length > 1
    ? 'Download them one after another; each is installed automatically and this window closes after the last one.'
    : wanted.length
      ? 'Only this one file: it is installed automatically and this window closes.'
      : 'Download one file only: it is installed automatically and this window closes. For another file of this mod, start the download again.'
  const guide = guideScript(`WH3 Lewd Mod Manager: ${LOGIN_HINT}`, ['Click “Download”.', what, closes].filter(Boolean).join(' '), LL_SIGNED_IN)
  return downloadInWindow({ url, partition: 'persist:loverslab', title: 'LoversLab – pick the file to install', banner: guide + markFilesScript(hints) }, dataPath, modId, parent, { files: Math.max(1, wanted.length) })
}

// LoversLab shows the member menu when signed in; Nexus Mods shows a "Log in" button when signed out.
const LL_SIGNED_IN = `!!document.querySelector('#elUserLink')`
const NEXUS_SIGNED_IN = `![...document.querySelectorAll('a, button')].some((e) => /^\\s*(log ?in|sign ?in)\\s*$/i.test(e.textContent || ''))`

/**
 * Two boxes on top of every page of the LoversLab download window: the sign-in hint (only while signed
 * out – LoversLab shows the member menu #elUserLink when signed in) and, set apart in green, which file
 * to take. "Remember me" is ticked on the LoversLab login form, because without it LL only sets session
 * cookies and the login is gone after closing the app.
 */
const guideScript = (login: string, file: string, signedIn: string) => `(() => {
  const remember = document.querySelector('input[type=checkbox][name=remember_me]')
  if (remember) remember.checked = true
  let b = document.getElementById('wh3lmm-banner')
  if (!b) {
    b = document.createElement('div')
    b.id = 'wh3lmm-banner'
    b.style.cssText = 'position:sticky;top:0;z-index:2147483647;font:15px/1.4 system-ui,sans-serif;text-align:center'
    document.body.prepend(b)
  }
  b.replaceChildren()
  const box = (text, css) => { const d = document.createElement('div'); d.style.cssText = 'padding:10px 16px;' + css; d.textContent = text; b.append(d); return d }
  if (!(${signedIn})) box(${JSON.stringify(login)}, 'background:#c9a25a;color:#1a140a')
  box(${JSON.stringify(file)}, 'background:#22331f;color:#e4eedc;border-bottom:2px solid #6f9a5c').id = 'wh3lmm-file'
})()`

/**
 * Marks the files of a LoversLab download list: the one the profile uses, what the others are (catalog
 * notes), and preview images the game does not need. Re-runs while the page changes (the file list opens
 * as a dialog after "Download").
 */
const markFilesScript = (hints: FileHint[]) => `;(() => {
  const hints = ${JSON.stringify(hints)}
  const stem = (n) => n.trim().toLowerCase().replace(/\\.(7z|zip|rar|pack)$/, '')
  const mark = () => {
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length || el.dataset.wh3lmm || el.closest('#wh3lmm-banner')) continue
      const text = (el.textContent || '').trim()
      if (!/\\.(7z|zip|rar|pack|png|jpe?g)$/i.test(text) || text.length > 200) continue
      const hint = hints.find((h) => stem(h.name) === stem(text))
      const image = /\\.(png|jpe?g)$/i.test(text)
      if (!hint && !image) continue
      el.dataset.wh3lmm = '1'
      const note = document.createElement('div')
      note.dataset.wh3lmm = '1'
      note.dataset.wh3lmmNote = '1'
      // Green: the profile's file. Amber: another version, with what it is. Grey: not needed.
      note.style.cssText = 'font:13px/1.4 system-ui,sans-serif;margin-top:2px;' + (hint && hint.wanted ? 'color:#8fcf74;font-weight:700'
        : hint && hint.note && !hints.some((h) => h.wanted) ? 'color:#d9b25e' : 'color:#7d7d7d;font-style:italic')
      // When the profile's file is known, every other file says so too; otherwise each says what it is.
      const anyWanted = hints.some((h) => h.wanted)
      note.textContent = hint && hint.wanted ? '✔ Your profile uses this file' + (hint.note ? ' – ' + hint.note : '')
        : hint && anyWanted ? '✕ Not needed for your profile' + (hint.note ? ' – ' + hint.note : '')
        : hint ? (hint.note || 'Not the file your profile uses')
        : '✕ Preview image for mod managers – not needed'
      el.after(note)
    }
  }
  mark()
  if (!window.__wh3lmmMarks) {
    window.__wh3lmmMarks = new MutationObserver(() => { clearTimeout(window.__wh3lmmT); window.__wh3lmmT = setTimeout(mark, 150) })
    window.__wh3lmmMarks.observe(document.body, { childList: true, subtree: true })
  }
})()`

/** The same for a Nexus Mods file page: own persistent Nexus login; Premium downloads start at once. */
export function downloadFromNexus(url: string, dataPath: string, modId: string | undefined, parent: BrowserWindow | null, hints: FileHint[] = []): Promise<InstallResult> {
  const wanted = hints.filter((h) => h.wanted).map((h) => h.name)
  const file = wanted.length
    ? `Your profile needs ${wanted.join(', ')}. The files that contain ${wanted.length > 1 ? 'them' : 'it'} are marked below – click “Manual download” on each (not “Mod manager download”).`
    : 'Click “Manual download” on one file (not “Mod manager download”).'
  const closes = wanted.length
    ? ' Each is installed automatically; this window closes when everything is installed.'
    : ' It is installed automatically and this window closes; for another file of this mod, start the download again.'
  const guide = guideScript(NEXUS_LOGIN, file + closes, NEXUS_SIGNED_IN)
  return downloadInWindow({ url, partition: 'persist:nexus', title: 'Nexus Mods – pick the file to install', banner: guide + markNexusScript(hints) }, dataPath, modId, parent, wanted.length ? { hints } : { files: 1 })
}

/**
 * Marks the files on a Nexus Mods files tab. The page lists files by title only, so each file's preview
 * (the list of its contents that "Preview file contents" opens) is read once to see which packs it holds.
 * The green box then names the files to take.
 */
const markNexusScript = (hints: FileHint[]) => `;(async () => {
  if (window.__wh3lmmNexus) return
  window.__wh3lmmNexus = true
  const hints = ${JSON.stringify(hints)}
  const take = []
  for (const dt of document.querySelectorAll('dt.file-expander-header')) {
    const dd = dt.nextElementSibling
    const btn = [...(dd ? dd.querySelectorAll('a, button') : [])].find((e) => /Preview file contents/i.test(e.textContent || ''))
    if (!btn) continue
    const url = btn.getAttribute('data-manifest-uri') || (btn.getAttribute('data-url')
      ? 'https://file-metadata.nexusmods.com/file/nexus-files-s3-meta/' + btn.getAttribute('data-gid') + '/' + btn.getAttribute('data-mid') + '/' + btn.getAttribute('data-url') + '.json' : '')
    if (!url) continue
    const text = await fetch(url).then((r) => r.text()).catch(() => '')
    const packs = (text.replace(/\\\\u0026/g, '&').match(/[^"\\/\\\\]+\\.pack/gi) || []).map((p) => p.toLowerCase())
    const found = hints.filter((h) => packs.includes(h.name.toLowerCase()))
    if (!found.length) continue
    const used = found.filter((h) => h.wanted)
    const title = dt.getAttribute('data-name') || dt.textContent.trim()
    if (used.length) take.push(title)
    const note = document.createElement('div')
    note.style.cssText = 'font:14px/1.4 system-ui,sans-serif;padding:6px 16px;' + (used.length ? 'background:#22331f;color:#8fcf74;font-weight:700' : 'color:#d9b25e')
    note.textContent = used.length ? '✔ Your profile uses this file (' + used.map((h) => h.name).join(', ') + ')'
      : found.map((h) => h.name + (h.note ? ' – ' + h.note : '')).join(' · ')
    dt.after(note)
  }
  const box = document.getElementById('wh3lmm-file')
  if (box && take.length) box.textContent = 'Take ' + take.map((t) => '“' + t + '”').join(' and ') + ' – marked below. Click “Manual download” on ' + (take.length > 1 ? 'each, one after another' : 'it') + ' (not “Mod manager download”). ' + (take.length > 1 ? 'Each is installed automatically; this window closes after the last one.' : 'Only this one file: it is installed automatically and this window closes.')
})()`

/**
 * What a download window waits for before it closes: the wanted files (Nexus, names known; another version of the same
 * part will do), or a number of downloaded files (LoversLab). Closing the window earlier keeps what was installed so far.
 */
type WindowNeeds = { hints: FileHint[] } | { files: number }

/**
 * Shows a running download in its window (mocks/dl1.png): a block on top of the page with percent, size, speed and time
 * left, the window's title and its taskbar button; after a minute without data a hint what to do. Returns how long no
 * data has arrived, for the queue's patience.
 */
let tracked = 0
function trackDownload(win: BrowserWindow, item: DownloadItem, title: string): { idle(): number } {
  const id = `wh3lmm-progress-${++tracked}`
  let prev = 0
  let prevAt = Date.now()
  let lastData = Date.now()
  let speed = 0
  const tick = () => {
    if (win.isDestroyed()) return
    const got = item.getReceivedBytes()
    const now = Date.now()
    if (got > prev) {
      const inst = (got - prev) / Math.max(0.2, (now - prevAt) / 1000)
      speed = speed ? speed * 0.7 + inst * 0.3 : inst
      prev = got
      prevAt = now
      lastData = now
    }
    const t = progressText({ name: item.getFilename(), got, total: item.getTotalBytes(), speed, idle: now - lastData })
    win.setTitle(`${t.title} – ${title}`)
    win.setProgressBar(t.fraction ?? 2, { mode: t.warn ? 'paused' : t.fraction === undefined ? 'indeterminate' : 'normal' })
    const show = `(() => {
      const t = ${JSON.stringify(t)}
      let b = document.getElementById(${JSON.stringify(id)})
      if (!b) {
        b = document.createElement('div')
        b.id = ${JSON.stringify(id)}
        b.style.cssText = 'position:sticky;top:0;z-index:2147483647;font:15px/1.45 system-ui,sans-serif;text-align:left;background:#22331f;color:#e4eedc;border-bottom:2px solid #6f9a5c'
        b.innerHTML = '<div style="padding:12px 18px"><div style="display:flex;gap:14px;align-items:baseline;flex-wrap:wrap"><span data-p style="font-size:22px;color:#8fcf74;font-weight:700"></span><span data-h></span></div><div style="height:10px;background:#11180f;border-radius:5px;margin:10px 0 6px;overflow:hidden"><i data-bar style="display:block;height:100%;background:#6f9a5c;width:0"></i></div><div data-l style="font-size:13px;color:#b9c7b1"></div></div><div data-w style="display:none;background:#3a2f17;color:#f0d9a4;border-top:2px solid #b8913e;padding:10px 18px"></div>'
        const banner = document.getElementById('wh3lmm-banner')
        if (banner) banner.append(b); else document.body.prepend(b)
      }
      b.querySelector('[data-p]').textContent = t.percent
      b.querySelector('[data-h]').textContent = t.head
      b.querySelector('[data-l]').textContent = t.line
      b.querySelector('[data-bar]').style.width = t.fraction === undefined ? '100%' : (t.fraction * 100).toFixed(1) + '%'
      const w = b.querySelector('[data-w]')
      w.style.display = t.warn ? 'block' : 'none'
      w.textContent = t.warn || ''
    })()`
    void win.webContents.executeJavaScript(show).catch(() => {})
  }
  const timer = setInterval(tick, 1000)
  tick()
  item.once('done', (_e, state) => {
    clearInterval(timer)
    qlog(`done ${state} ${item.getFilename()} ${item.getReceivedBytes()}/${item.getTotalBytes()} bytes`)
    if (!win.isDestroyed()) {
      win.setProgressBar(-1)
      win.setTitle(title)
    }
  })
  return { idle: () => Date.now() - lastData }
}

/** A page that did not load says so, with a way to try again and the way out to the player's own browser. */
const failedPage = (url: string, why: string) => 'data:text/html;charset=utf-8,' + encodeURIComponent(
  `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#151311;color:#e4eedc;font:16px/1.5 system-ui,sans-serif">` +
  `<div style="background:#3a2f17;color:#f0d9a4;border-bottom:2px solid #b8913e;padding:14px 18px">The page did not load (${why.replace(/[<&"]/g, '')}).</div>` +
  `<div style="padding:18px;display:flex;gap:18px"><a href="${url.replace(/"/g, '%22')}" style="color:#8fcf74">Reload</a>` +
  `<a href="wh3lmm-browser:${encodeURIComponent(url)}" style="color:#8fcf74">Open in your browser</a></div>` +
  `<div style="padding:0 18px;color:#b9c7b1;font-size:14px">In your browser: download the file there and drop it onto the app window – it is installed the same way.</div></body>`
)

/** What every download window does besides its downloads: log its pages, show a failed page, open the browser on request. */
function watchWindow(win: BrowserWindow, label: string): void {
  win.webContents.on('did-navigate', (_e, url, code) => qlog(`${label}: page ${code} ${url.slice(0, 160)}`))
  win.webContents.on('did-fail-load', (_e, code, desc, url, mainFrame) => {
    qlog(`${label}: load failed ${code} ${desc} ${url.slice(0, 160)}`)
    // -3 is a navigation that turned into a download (or was replaced): nothing went wrong.
    if (mainFrame && code !== -3 && !url.startsWith('data:') && !win.isDestroyed()) void win.loadURL(failedPage(url, desc)).catch(() => {})
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('wh3lmm-browser:')) return
    e.preventDefault()
    const target = decodeURIComponent(url.slice('wh3lmm-browser:'.length))
    if (/^https:\/\//.test(target)) void shell.openExternal(target)
  })
  win.webContents.on('render-process-gone', (_e, d) => qlog(`${label}: page process gone (${d.reason})`))
}

function downloadInWindow(site: { url: string; partition: string; title: string; banner: string }, dataPath: string, modId: string | undefined, parent: BrowserWindow | null, needs: WindowNeeds = { files: 1 }): Promise<InstallResult> {
  const { url } = site
  const ses = session.fromPartition(site.partition)
  void clearServiceWorkers(ses)
  const win = new BrowserWindow({ width: 1100, height: 800, parent: parent ?? undefined, title: site.title, webPreferences: { session: ses } })
  const downloads = join(app.getPath('userData'), 'downloads')
  const results: InstallResult[] = []
  const combined = (): InstallResult => ({ ok: results.every((r) => r.ok), message: results.map((r) => r.message).join(' · '), packs: results.flatMap((r) => r.packs) })
  return new Promise((resolve) => {
    let done = false
    const finish = (r: InstallResult) => {
      if (done) return
      done = true
      ses.removeListener('will-download', onDownload)
      if (!win.isDestroyed()) win.close()
      resolve(r)
    }
    // The save path must be set right inside the event; set any later, Electron shows Windows' save dialog.
    const onDownload = (_e: unknown, item: DownloadItem) => {
      if (IMAGE.test(item.getFilename())) return item.cancel() // preview images are not mods
      mkdirSync(downloads, { recursive: true })
      const target = join(downloads, basename(item.getFilename()))
      rmSync(target, { force: true }) // a leftover of an earlier, interrupted run makes the download hang
      item.setSavePath(target)
      qlog(`${site.title}: download ${item.getFilename()} (${item.getTotalBytes()} bytes)`)
      trackDownload(win, item, site.title)
      item.once('done', async (_ev, state) => {
        if (state !== 'completed') return finish({ ok: false, message: `Download ${state}.`, packs: [] })
        const s = await stat(target)
        if (!s.size) return finish({ ok: false, message: 'Empty download.', packs: [] })
        const r = await installFile(target, dataPath, modId)
        // The packs are in data now; the archive would only fill up the app folder.
        if (r.ok) await rm(target, { force: true })
        results.push(r)
        const got = new Set(results.flatMap((x) => x.packs.map((p) => basename(p).toLowerCase())))
        const left = 'hints' in needs ? hintsLeft(needs.hints, got) : []
        const complete = 'hints' in needs ? !left.length : results.length >= needs.files
        if (complete || !r.ok) return finish(combined())
        // More to come: say what was done and what is still missing, or the player takes the same file again.
        if (left.length && !win.isDestroyed()) {
          const text = `${r.message}. Still needed: ${left.map((h) => (h.note ? `${h.note} (${h.name})` : h.name)).join(', ')}. Click “Manual download” on the file marked for it; this window closes when everything is installed.`
          void win.webContents.executeJavaScript(`(() => { const b = document.getElementById('wh3lmm-file'); if (b) b.textContent = ${JSON.stringify(text)} })()`).catch(() => {})
        }
      })
    }
    ses.on('will-download', onDownload)
    win.on('closed', () => finish(results.length ? combined() : { ok: false, message: 'Window closed without downloading.', packs: [] }))
    // Keep our title instead of the page's, and show what to do on every page.
    win.on('page-title-updated', (e) => e.preventDefault())
    watchWindow(win, site.title)
    win.webContents.on('did-finish-load', () => {
      // Not on the app's own pages (a page that did not load): its boxes are about the site's page.
      void win.webContents.executeJavaScript(`if (location.protocol !== 'data:') { ${site.banner} }`).catch(() => {})
    })
    qlog(`${site.title}: open ${url.slice(0, 160)}`)
    void win.loadURL(url)
  })
}

export type QueueJob = LoversLabJob
export type QueueProgress = LoversLabProgress

// Files listed on a LoversLab download page (a page with several files).
const ROWS_JS = `[...document.querySelectorAll('li.ipsDataItem, .ipsDataItem')].map(row => {
  const a = row.querySelector('a[href*="do=download"][href*="r="]')
  const t = (row.querySelector('.ipsType_break, h4, .ipsDataItem_title') || row).cloneNode(true)
  t.querySelectorAll('[data-wh3lmm-note]').forEach((n) => n.remove()) // the window's own notes are not part of the name
  const date = row.querySelector('time[datetime]')?.getAttribute('datetime') || undefined
  return a ? { href: a.href, name: t.textContent.trim().split(/\\s*\\n/)[0].trim(), date } : null
}).filter(Boolean)`

const FILE_LIMIT_MS = 15 * 60 * 1000
/** A running download that got no data for this long is given up (the window has told the player what to do since the first minute). */
const STALLED_MS = 10 * 60 * 1000
const QUEUE_TITLE = 'LoversLab – downloads for your profile'

/**
 * The sites' service workers (background scripts the sites register) are not needed in the download windows,
 * and a stale one can hold up requests. Clearing them keeps the login (cookies stay).
 */
async function clearServiceWorkers(ses: Electron.Session): Promise<void> {
  await ses.clearStorageData({ storages: ['serviceworkers'] }).catch(() => {})
}

/** What the download windows do, for finding out why one hangs (userData/queue.log, newest at the end). */
function qlog(text: string): void {
  try {
    appendFileSync(join(app.getPath('userData'), 'queue.log'), `${new Date().toISOString()} ${text}\n`)
  } catch {
    // logging must never break a download
  }
}
const IMAGE = /\.(png|jpe?g|gif|webp)$/i

/** A plain dark page for the queue window while a file downloads. */
const statusPage = (text: string) => 'data:text/html;charset=utf-8,' + encodeURIComponent(
  `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#151311;color:#e4eedc;font:16px/1.5 system-ui,sans-serif">` +
  `<div style="background:#22331f;border-bottom:2px solid #6f9a5c;padding:14px 18px">${text.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</div>` +
  `</body>`
)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Downloads several mods from LoversLab one after another in one visible window, with the saved
 * login, and installs each. Nothing is clicked for the player: with a free account LoversLab shows
 * its wait page before every download, and the queue simply waits until LoversLab hands out the file
 * (or the player clicks its Download button). On pages with several files the queue takes the
 * downloads the profile needs (pickDownloads); when that is unclear, the player picks the file.
 */
export async function downloadQueueFromLoversLab(
  jobs: QueueJob[],
  dataPath: string,
  parent: BrowserWindow | null,
  progress: (p: QueueProgress) => void
): Promise<{ modId: string; ok: boolean; message: string }[]> {
  const ses = session.fromPartition('persist:loverslab')
  await clearServiceWorkers(ses)
  const win = new BrowserWindow({ width: 1100, height: 800, parent: parent ?? undefined, title: QUEUE_TITLE, webPreferences: { session: ses } })
  // Running downloads and how long each has had no data: while one is running, the queue waits for it.
  const active = new Set<DownloadItem>()
  const watched = new Map<DownloadItem, { idle(): number }>()
  const downloads = join(app.getPath('userData'), 'downloads')
  await mkdir(downloads, { recursive: true })
  let cancelled = false
  // The same boxes as the single download window: sign-in (only while signed out) and, in green, the
  // current mod and which file to take; the page's files are marked from the job's hints.
  let guide = ''
  win.on('closed', () => (cancelled = true))
  win.on('page-title-updated', (e) => e.preventDefault())
  qlog(`queue: ${jobs.length} jobs`)
  watchWindow(win, 'queue')
  const onLoversLab = () => !win.isDestroyed() && win.webContents.getURL().startsWith('https://www.loverslab.com/')
  win.webContents.on('did-finish-load', () => void (onLoversLab() && win.webContents.executeJavaScript(guide).catch(() => {})))
  const setGuide = (text: string, hints: FileHint[] = []) => {
    guide = guideScript(`WH3 Lewd Mod Manager: ${LOGIN_HINT}`, text, LL_SIGNED_IN) + markFilesScript(hints)
    if (onLoversLab()) void win.webContents.executeJavaScript(guide).catch(() => {})
  }
  // A page script on a page that is not there (a download ends the navigation) never answers: wait at most 3 s.
  const pageJs = <T>(code: string, fallback: T): Promise<T> =>
    Promise.race([win.webContents.executeJavaScript(code).catch(() => fallback), sleep(3000).then(() => fallback)])
  let current = ''

  let finished: string[] = []
  let failed: string | null = null
  const onDownload = (_e: unknown, item: DownloadItem) => {
    // Preview images are not mods: skip them and keep waiting for the real file.
    qlog(`download ${item.getFilename()} (${item.getTotalBytes()} bytes) from ${item.getURL().slice(0, 120)}`)
    if (IMAGE.test(item.getFilename())) return item.cancel()
    const target = join(downloads, basename(item.getFilename()))
    rmSync(target, { force: true }) // a leftover of an earlier, interrupted run makes the download hang
    item.setSavePath(target)
    active.add(item)
    item.once('done', (_ev, state) => {
      active.delete(item)
      if (state === 'completed') finished.push(target)
      else failed = `Download ${state}.`
    })
    // The download ends the page; show what is going on instead of an empty window: the job, then the running download.
    if (!win.isDestroyed()) {
      void win.loadURL(statusPage(`${current}: downloading “${item.getFilename()}”. LoversLab sets the speed. It is installed when it is complete, then the next mod follows. Close this window to stop.`))
        .catch(() => {}).finally(() => { if (!win.isDestroyed()) watched.set(item, trackDownload(win, item, QUEUE_TITLE)) })
    }
  }
  ses.on('will-download', onDownload)
  // The time limit is for a download to start; a running one may take as long as it needs while data arrives (a 2 GB
  // file on a slow line), and only one that got nothing for STALLED_MS is given up.
  const waitFor = async (count: number) => {
    for (let t0 = Date.now(); finished.length < count && !failed && !cancelled && Date.now() - t0 < FILE_LIMIT_MS; ) {
      await sleep(1000)
      if (!active.size) continue
      t0 = Date.now()
      const stuck = [...active].find((it) => (watched.get(it)?.idle() ?? 0) > STALLED_MS)
      if (stuck) {
        qlog(`stalled ${stuck.getFilename()}`)
        stuck.cancel()
        failed = `No data for ${STALLED_MS / 60_000} minutes – download it in your browser and drop it onto the app window.`
      }
    }
    return finished.length >= count
  }

  const results: { modId: string; ok: boolean; message: string }[] = []
  try {
    for (const [i, job] of jobs.entries()) {
      const step = { modId: job.modId, index: i + 1, total: jobs.length }
      if (cancelled) {
        results.push({ modId: job.modId, ok: false, message: 'Cancelled.' })
        progress({ ...step, status: 'skipped' })
        continue
      }
      finished = []
      failed = null
      const waitNote = 'If LoversLab makes a download wait, the queue waits with it. Close this window to stop.'
      const hints = job.hints ?? []
      const wanted = hints.filter((h) => h.wanted).map((h) => `“${h.name}”`)
      current = `${i + 1} of ${jobs.length} – ${job.name}`
      qlog(`job ${current} ${job.url}`)
      setGuide(`${current}${wanted.length ? `: taking ${wanted.join(' and ')}` : ''}. ${waitNote}`, hints)
      progress({ ...step, status: 'downloading' })
      const pageUrl = job.url.replace(/\/?$/, '/') + '?do=download'
      // Something to see while LoversLab answers (or hands out the file at once): not an empty white window.
      await win.loadURL(statusPage(`${current}: opening LoversLab… If LoversLab makes a download wait, the queue waits with it.`)).catch(() => {})
      let moved = false
      const onMove = () => (moved = true)
      win.webContents.once('did-navigate', onMove)
      void win.loadURL(pageUrl).catch(() => {}) // a download aborts the navigation
      // Seen in one player's session: the first request to LoversLab never answered, a second one at once.
      void sleep(20_000).then(() => {
        win.webContents.removeListener('did-navigate', onMove)
        if (!moved && !finished.length && !failed && !cancelled && !win.isDestroyed()) {
          qlog(`no answer after 20 s, loading again: ${pageUrl}`)
          void win.loadURL(pageUrl).catch(() => {})
        }
      })

      // Either the file arrives, or the page lists several files (only on the first page, never on a file's own page).
      let expected = 1
      for (const t0 = Date.now(); !finished.length && !failed && !cancelled && !active.size && Date.now() - t0 < FILE_LIMIT_MS; await sleep(1000)) {
        if (!onLoversLab() || /[?&]r=/.test(win.webContents.getURL())) continue
        const rows: DownloadRow[] = await pageJs(ROWS_JS, [] as DownloadRow[])
        if (new Set(rows.map((r) => r.href)).size < 2) continue
        qlog(`file list: ${rows.map((r) => r.name).join(', ')}`)
        const picks = pickDownloads(rows, job.archives)
        // The catalog names the file, the page lists files, but not that one: the catalog's source is out of date.
        if (missingOnPage(rows, job.archives)) void noteDownload(job.modId, 'loverslab', 'not-on-page')
        if (!picks) {
          const which = wanted.length
            ? `click “Download” at ${wanted.join(' and ')} (marked below)`
            : hints.some((h) => h.note)
              ? 'choose one file – the notes below say what each one is; preview images (.png) are not needed'
              : 'choose one file – preview images (.png) are not needed'
          setGuide(`${i + 1} of ${jobs.length} – ${job.name}: ${which}. After it the next mod follows. ${waitNote}`, hints)
          progress({ ...step, status: 'choose' })
          break // the player's click starts the download
        }
        expected = picks.length
        for (const [n, p] of picks.entries()) {
          void win.loadURL(p.href).catch(() => {})
          if (!(await waitFor(n + 1))) break
        }
        break
      }
      const ok = await waitFor(expected)
      if (!ok) {
        const message = cancelled ? 'Cancelled.' : failed ?? 'No download arrived in time.'
        results.push({ modId: job.modId, ok: false, message })
        progress({ ...step, status: cancelled ? 'skipped' : 'failed', message })
        continue
      }
      const installed = []
      for (const f of finished) {
        const r = await installFile(f, dataPath, job.modId)
        if (r.ok) await rm(f, { force: true })
        installed.push(r)
      }
      const message = installed.map((r) => r.message).join(' · ')
      qlog(`installed: ${message}`)
      const allOk = installed.every((r) => r.ok)
      results.push({ modId: job.modId, ok: allOk, message })
      progress({ ...step, status: allOk ? 'installed' : 'failed', message })
    }
  } finally {
    ses.removeListener('will-download', onDownload)
    if (!win.isDestroyed()) win.close()
  }
  return results
}
