import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { translate } from './index'
import { translateHours } from './hours'
import { hoursEnglish } from './special-hours'

test('hours-only text matches the full dictionaries for every key, in both languages', () => {
  const params = { store: 'CR3', time: '8:00 PM', date: '2026-12-01', count: 2, kept: 1, total: 3, removed: 'x' }
  for (const key of Object.keys(hoursEnglish)) {
    for (const locale of ['en', 'es'] as const) {
      assert.equal(translateHours(locale, key, params), translate(locale, key, params), `${locale} ${key}`)
    }
  }
  assert.equal(translateHours('es', 'cash.saved'), '[cash.saved]')
  assert.equal(translateHours('en', '__proto__'), '[__proto__]')
})

test('the public schedule components import neither the full dictionaries nor SheetJS', () => {
  for (const file of ['src/components/scheduler/SpecialHours.tsx', 'src/components/schedule/ScheduleViewer.tsx']) {
    const source = readFileSync(file, 'utf8')
    assert.doesNotMatch(source, /from '@\/lib\/internal-tools\/i18n'/, file)
    assert.doesNotMatch(source, /from 'xlsx'/, file)
  }
})
