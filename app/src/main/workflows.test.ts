import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The catalog's automatic jobs (.github/workflows) commit what the curator scripts fetch. A file a script wrote but a
// workflow did not add kept the statistics out of the catalog once (raw/stats.json, fetched daily, never committed), so
// every job that commits takes the whole curator/raw folder, and what the build reads from there is in the repository.
const ROOT = resolve(import.meta.dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8')
const FLOWS = readdirSync(resolve(ROOT, '.github/workflows')).filter((f) => f.endsWith('.yml'))
const committing = FLOWS.map((f) => ({ f, text: read(`.github/workflows/${f}`) })).filter((w) => /git commit/.test(w.text))
const addsRawFolder = (text: string) => /git add[^\n]*\scurator\/raw(\s|$)/m.test(text)

describe('catalog workflows', () => {
  it('commit the whole curator/raw folder wherever they run a curator script', () => {
    const runs = committing.filter((w) => /python curator\//.test(w.text))
    expect(runs.map((w) => w.f).sort()).toEqual(expect.arrayContaining(['apply-contribution.yml', 'community-daily.yml', 'update-catalog.yml']))
    for (const w of runs) expect(addsRawFolder(w.text), `${w.f} must "git add curator/raw"`).toBe(true)
  })

  it('every raw file the fetch writes is one the build reads', () => {
    const written = [...read('curator/fetch_community.py').matchAll(/RAW \/ "([^"]+)"/g)].map((m) => m[1])
    expect(written).toEqual(expect.arrayContaining(['community_setups.json', 'votes.json', 'uses.json', 'flags.json', 'hints.json', 'stats.json']))
    const build = read('curator/build_catalog.py') + read('curator/authors_layer.py') + read('curator/scene.py')
    for (const name of written) expect(build.includes(`"${name}"`), `build_catalog.py never reads raw/${name}`).toBe(true)
  })

  it('the daily and the weekly job fail when a part could not be fetched, after committing the rest', () => {
    for (const f of ['community-daily.yml', 'update-catalog.yml']) {
      const flow = read(`.github/workflows/${f}`)
      expect(flow, f).toMatch(/FETCH_PROBLEMS:/)
      expect(flow.indexOf('name: Fail when a part could not be fetched'), f).toBeGreaterThan(flow.indexOf('git push'))
    }
  })

  it('a community fix goes into the repository, and its issue stays open while it is offered', () => {
    const flow = read('.github/workflows/apply-contribution.yml')
    expect(flow).toMatch(/git add -A recipes/)
    expect(flow).toMatch(/--label recipe --state closed/) // closing it takes it out
    const close = flow.slice(flow.indexOf('name: Close issues'))
    expect(close).toContain('recipes.txt')
    // The three places that tell harmless files from others read them the same way.
    const py = read('curator/recipes.py'), js = read('relay/recipes.js')
    for (const text of [py, js]) { expect(text).toContain('db\\/[a-z0-9_]+_tables'.replaceAll('\\/', text === js ? '\\/' : '/')); expect(text.indexOf('.lua')).toBeLessThan(text.indexOf('_tables')) }
  })

  it('LoversLab refusing the crawl does not stop the weekly update', () => {
    expect(read('curator/update.py')).not.toMatch(/crawl_ll\.py"\)\], check=True/)
  })
})
