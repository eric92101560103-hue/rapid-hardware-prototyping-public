import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { createRadarServer } from '../server/http.mjs'
import { address, withBrowser } from './browser-harness.mjs'

async function makeBackup(path) {
  const server = createRadarServer({ databasePath: path })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const base = address(server)
    const run = await fetch(base + '/api/runs', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        stage: 0, category: '桌面／隨身小物', market: '美國＋台灣替代品',
        window: '近 90 天', sources: ['Kickstarter', '美國零售', '台灣通路'], exclusions: [],
      }),
    })
    assert.equal(run.status, 201)
    return await (await fetch(base + '/api/workspace/export')).text()
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

test('瀏覽器完成雷達審核與備份，並合成及匯出兩版廣告', { timeout: 60_000 }, () => withBrowser({
  scenario: 'browser-scenario.js',
  async prepare({ temp, assets, server }) {
    let exported = false
    server.on('request', request => { if (request.url === '/api/workspace/export') exported = true })
    const backup = await makeBackup(join(temp, 'fixture.sqlite'))
    await writeFile(join(assets, 'browser-backup.json'), backup)
    return { backup, wasExported: () => exported }
  },
  verify(view, { backup, wasExported }) {
    const approved = view.products.find(product => product.name === '薄桌沿可換牌夾')
    assert.equal(approved.status, 'approved')
    assert.ok(view.decisions.some(entry => entry.productId === approved.id && entry.actor === 'local-user'))
    assert.equal(view.workspace.id, JSON.parse(backup).data.workspace.id)
    assert.ok(view.runs.some(run => run.scope.category === '桌面／隨身小物' && run.status === 'running'))
    assert.ok(wasExported(), '瀏覽器有提出工作區匯出請求')
  },
}))
