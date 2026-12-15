import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRadarServer } from '../server/http.mjs'
const png = await readFile(new URL('./fixtures/approved-ad.png', import.meta.url), 'base64')
const jpeg = await readFile(new URL('./fixtures/studio.jpg', import.meta.url), 'base64')

test('selected sources, immutable reviews and creative history survive restart and backup', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creative-'))
  const generated = []
  let interruptNext = true
  let attempt = 0,
    server,
    base
  function start(file) {
    server = createRadarServer({
      databasePath: join(dir, file),
      creativeProvider: {
        findSources: async () => [
          {
            title: '官網',
            match: 'exact',
            url: 'https://example.com/one',
            imageUrl: 'https://example.com/photo',
            facts: [{ name: '承重', value: '2 kg' }],
          },
          {
            title: '賣場',
            match: 'exact',
            url: 'https://example.com/two',
            facts: [{ name: '承重', value: '5 kg' }],
          },
        ],
        generateImage: async (job, signal) => {
          generated.push(job)
          if (++attempt === 1) throw Error('離線')
          if (job.prompt === '中斷測試' && interruptNext) {
            interruptNext = false
            return new Promise((_, reject) =>
              signal.addEventListener('abort', () => reject(Error('中斷')), { once: true })
            )
          }
          return jpeg
        },
      },
    })
    server.listen(0, '127.0.0.1')
    return once(server, 'listening').then(() => {
      base = 'http://127.0.0.1:' + server.address().port + '/api'
    })
  }
  const close = () => new Promise((resolve) => server.close(resolve))
  t.after(async () => {
    await close()
    await rm(dir, { recursive: true, force: true })
  })
  await start('one.db')
  async function api(path, body, expected) {
    const res = await fetch(
      base + path,
      body === undefined
        ? undefined
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
    )
    const data = await res.json()
    assert.equal(res.status, expected ?? 200, JSON.stringify(data))
    return data
  }
  const run = await api(
    '/runs',
    {
      stage: 0,
      category: '小店／市集工具',
      market: '美國＋台灣替代品',
      window: '近 90 天',
      sources: ['Kickstarter', '美國零售', '台灣通路'],
      exclusions: ['requires-phone-app'],
    },
    201
  )
  await api('/runs/' + run.id + '/finish', { partial: false })
  const productId = (await api('/radar')).products[0].id
  const act = (action, rest = {}, status) =>
    api('/creative', { productId, action, ...rest }, status)
  const history = async () => (await api('/creative?productId=' + productId)).entries
  const { brand } = await api('/creative?productId=' + productId)
  assert.equal(brand.color, '中性色')
  assert.equal(brand.logo, '')
  await act('research')
  const source = (await history())
    .find((e) => e.type === 'research')
    .sources.find((s) => s.title === '官網')
  await act('select', { referenceId: source.id }, 400)
  await act('brand', { brand: { color: '綠色' } })
  const { id } = await act('generate', { kind: 'ad', prompt: '街景', brief: { claim: '便於攜帶' } })
  assert.equal((await history()).find((r) => r.id === id).status, 'failed')
  await act('retry', { id })
  assert.equal(generated.at(-1).images.length, 0)
  await act('approve', { id, checked: true }, 400)
  await act('approve', { id, checked: true, png })
  await act('select', { referenceId: source.id, confirmed: true, choices: { 承重: source.id } })
  const revised = await act('generate', {
    kind: 'ad',
    prompt: '透明外殼',
    id,
    change: 'product',
    color: '透明',
  })
  assert.equal(generated.at(-1).images[0], source.imageUrl)
  assert.equal(generated.at(-1).facts['承重'].value, '2 kg')
  assert.equal(generated.at(-1).brand.color, '透明')
  await act('handoff', { id }, 400)
  const interrupted = await act('generate', { kind: 'product', prompt: '中斷測試' })
  await act('delete', interrupted, 409)
  await close()
  await start('one.db')
  assert.equal((await history()).find((r) => r.id === interrupted.id).status, 'failed')
  await act('retry', interrupted)
  assert.equal((await history()).find((r) => r.id === interrupted.id).status, 'done')
  const pair = await act('generate', { kind: 'pair' })
  const entries = await history()
  const [studio, scene] = generated.slice(-2)
  assert.equal(studio.kind, 'product')
  assert.equal(scene.kind, 'ad')
  assert.equal(scene.parentId, pair.id)
  assert.equal(scene.version, studio.version)
  assert.equal(scene.images.at(-1), 'data:image/jpeg;base64,' + jpeg)
  for (const assetId of [pair.id, pair.sceneId])
    assert.equal(entries.find(row => row.id === assetId).status, 'done')
  const sheet = await act('three-view', { id: pair.id })
  assert.deepEqual(await act('three-view', { id: pair.id }), sheet)
  await act('three-view', { id: pair.sceneId }, 400)
  const views = generated.at(-1)
  assert.equal(views.kind, 'three-view')
  assert.equal(views.version, studio.version)
  assert.deepEqual(views.images, ['data:image/jpeg;base64,' + jpeg])
  entries.push((await history()).find(row => row.id === sheet.id))
  assert.ok(entries.find((r) => r.id === id).approvedAt)
  assert.equal(entries.find((r) => r.id === revised.id).approvedAt, undefined)
  assert.notEqual(entries.find((r) => r.id === revised.id).version, productId)
  const backup = await api('/workspace/export')
  await close()
  await start('two.db')
  const invalid = structuredClone(backup)
  delete invalid.data.creatives.find((r) => r.type === 'research').sources[0].checkedAt
  await api('/workspace/import', invalid, 400)
  await api('/workspace/import', backup, 201)
  assert.deepEqual(await history(), entries)
  assert.equal(
    Buffer.from(await (await fetch(base + '/creative/approved/' + id)).arrayBuffer()).toString(
      'base64'
    ),
    png
  )
  assert.equal(
    Buffer.from(await (await fetch(base + '/creative/images/' + id)).arrayBuffer()).toString(
      'base64'
    ),
    jpeg
  )
  await close()
  await start('legacy.db')
  const legacy = structuredClone(backup)
  delete legacy.data.creatives.find(row => row.id === id).png
  await api('/workspace/import', legacy, 201)
  const migrated = (await history()).find(row => row.id === id)
  assert.equal(migrated.approvedAt, undefined)
  assert.equal(migrated.previousApproval.at, entries.find(row => row.id === id).approvedAt)
  await act('approve', {id, checked:true, png})
  assert.ok((await api('/workspace/export')).data.creatives.find(row => row.id === id).png)
  await act('delete', { id })
  for (const path of ['images', 'approved'])
    assert.equal((await fetch(base + '/creative/' + path + '/' + id)).status, 404)
  assert.equal((await fetch(base + '/creative/images/' + revised.id)).status, 200)
  assert.ok((await history()).some(row => row.id === revised.id && row.parentId === id))
  await close()
  await start('legacy.db')
  assert.ok(!(await history()).some(row => row.id === id))
  assert.ok(!(await api('/workspace/export')).data.creatives.some(row => row.id === id))
})
