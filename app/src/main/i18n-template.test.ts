import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The translators' list (renderer/src/i18n-template.json, translations/template.json) must hold every text the app shows:
// run `node scripts/i18n-template.mjs` after changing texts.
describe('text templates', () => {
  it('are current and every shown text can be found', () => {
    const app = join(__dirname, '..', '..')
    let out = ''
    let ok = true
    try {
      out = execFileSync(process.execPath, [join(app, 'scripts', 'i18n-template.mjs'), '--check'], { encoding: 'utf8' })
    } catch (e) {
      ok = false
      out = String((e as { stdout?: string }).stdout ?? e)
    }
    expect(out.trim(), out).toBe('')
    expect(ok).toBe(true)
  })
})
