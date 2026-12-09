import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { parseReleaseNotes } from './src/shared/changelog'

const shared = { '@catalog': resolve(__dirname, '../catalog'), '@shared': resolve(__dirname, 'src/shared') }

// Shown in Settings next to the version: when this build was made and from which commit.
const now = new Date()
const pad = (n: number) => String(n).padStart(2, '0')
let commit = ''
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
} catch {
  // not a git checkout
}
const buildInfo = {
  date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
  commit
}

// The changelog the app shows (src/shared/changelog.ts): the notes in RELEASE.md, each version with the day it was tagged.
const tagDates: Record<string, string> = {}
try {
  const refs = execSync("git for-each-ref refs/tags --format=%(refname:short)=%(creatordate:short)", { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
  for (const line of refs.split(/\r?\n/)) {
    const m = /^v(\d+\.\d+\.\d+)=(\d{4}-\d{2}-\d{2})$/.exec(line.trim())
    if (m) tagDates[m[1]] = m[2]
  }
} catch {
  // no tags (a shallow checkout): the changelog has no dates
}
const changelog = parseReleaseNotes(readFileSync(resolve(__dirname, '../RELEASE.md'), 'utf8'), tagDates)

export default defineConfig({
  main: {
    define: { __BUILD_INFO__: JSON.stringify(buildInfo) },
    resolve: { alias: shared },
    build: {
      rollupOptions: {
        // The Steam worker runs as its own process (see src/main/steam.ts).
        input: { index: resolve(__dirname, 'src/main/index.ts'), steamWorker: resolve(__dirname, 'src/main/steamWorker.ts') }
      }
    }
  },
  preload: { resolve: { alias: shared } },
  renderer: {
    define: { __CHANGELOG__: JSON.stringify(changelog) },
    resolve: { alias: shared },
    plugins: [react()]
  }
})
