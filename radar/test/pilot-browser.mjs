import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withBrowser } from './browser-harness.mjs'

test('瀏覽器覆核原頁、確認試跑、查回觀察品項與研究來源', { timeout: 60_000 }, () => withBrowser({
  scenario: 'pilot-browser-scenario.js',
  mode: 'pilot',
  verify(view) {
    assert.equal(view.products.length, 5)
    assert.equal(view.runs.length, 1)
  },
}))
