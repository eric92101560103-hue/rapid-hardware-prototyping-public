import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { withBrowser } from './browser-harness.mjs'

test('首頁保留產品詳情與快照，生成、失敗、重試和略過均連動', {timeout:60000}, async () => {
  const image = await readFile(new URL('./fixtures/studio.jpg', import.meta.url), 'base64')
  let resolveImage
  let polls = 0
  await withBrowser({
    mode: 'pilot', scenario: 'status-browser-scenario.js',
    adBackgrounds: {enabled:true, async generate({scene}) {
      if (scene === '故障') throw new Error('fixture failure')
      if (scene === '等待中') await new Promise(resolve => { resolveImage = resolve })
      return {image,model:'test-image'}
    }},
    prepare({server}) {
      server.on('request', req => {
        if (resolveImage && req.url === '/api/background-jobs' && req.method === 'GET' && ++polls >= 3) resolveImage()
      })
    },
    verify(view) { assert.equal(view.products.length,5);assert.ok(view.products.every(p=>p.status==='observe')) },
  })
})
