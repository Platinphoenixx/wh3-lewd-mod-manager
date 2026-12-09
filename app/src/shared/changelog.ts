/**
 * The app's changelog, read from RELEASE.md when the app is built (electron.vite.config.ts → __CHANGELOG__), so the
 * notes players read on GitHub and LoversLab are the ones the app shows, offline and without a second list to keep.
 *
 * A version's notes: `## Notes for 0.5.2` (or `## Notes for the first release (0.1.0)`), a bold headline
 * `**WH3 Lewd Mod Manager 0.5.2 – a small changelog. 18+ only.**`, the changes as `- ` items (lines indented below an
 * item continue it), and small fixes as items under a line `Bugfixes:` – the app sums those up. Paragraphs that are
 * no items (download hints for Windows and Linux) stay on GitHub.
 */
export interface ChangelogEntry {
  version: string
  /** The headline without the app's name and "18+ only": "A small changelog". */
  title: string
  items: string[]
  fixes: string[]
  /** The day the version was tagged (YYYY-MM-DD), where the build knew it. */
  date?: string
}

export function parseReleaseNotes(md: string, dates: Record<string, string> = {}): ChangelogEntry[] {
  const out: ChangelogEntry[] = []
  let cur: ChangelogEntry | null = null
  let list: string[] | null = null
  for (const raw of md.split(/\r?\n/)) {
    const head = /^## Notes for (?:the first release \()?(\d+\.\d+\.\d+)\)?\s*$/.exec(raw)
    if (head) {
      cur = { version: head[1], title: '', items: [], fixes: [], ...(dates[head[1]] ? { date: dates[head[1]] } : {}) }
      out.push(cur)
      list = cur.items
      continue
    }
    if (/^#{1,2} /.test(raw)) { cur = null; list = null; continue }
    if (!cur) continue
    const line = raw.trimEnd()
    const bold = /^\*\*(.+)\*\*$/.exec(line)
    if (bold && !cur.title && !cur.items.length) {
      const t = bold[1].replace(/^WH3 Lewd Mod Manager\s+[\d.]+\s*[–-]\s*/, '').replace(/\s*18\+ only\.?\s*$/, '').replace(/\.$/, '').trim()
      cur.title = t.charAt(0).toUpperCase() + t.slice(1)
      continue
    }
    if (/^Bugfixes:\s*$/i.test(line)) { list = cur.fixes; continue }
    const item = /^- (.+)$/.exec(line)
    if (item && list) { list.push(item[1].trim()); continue }
    if (/^\s+\S/.test(line) && list?.length) { list[list.length - 1] += ' ' + line.trim(); continue }
    if (line.trim()) list = null // a paragraph ends the list; its text is not shown in the app
    else if (list === null) list = cur.items
  }
  return out
}

const parts = (v: string) => v.split('.').map((n) => parseInt(n, 10) || 0)
export function compareVersions(a: string, b: string): number {
  const x = parts(a), y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** What changed after `seen` up to and including `current`, newest first – every version a player skipped. */
export function newSince(log: ChangelogEntry[], seen: string, current: string): ChangelogEntry[] {
  return log
    .filter((e) => compareVersions(e.version, seen) > 0 && compareVersions(e.version, current) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version))
}
