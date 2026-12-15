import assert from 'node:assert/strict'
import { once } from 'node:events'
import { get } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const fixtureImage = await readFile(new URL('./fixtures/studio.jpg', import.meta.url), 'base64')
import test from 'node:test'
import { createRadarServer } from '../server/http.mjs'
import { createAdBackgrounds } from '../server/ad-background.mjs'

const scope = {
  stage: 0,
  category: '小店／市集工具',
  market: '美國＋台灣替代品',
  window: '近 90 天',
  sources: ['Kickstarter', '美國零售', '台灣通路'],
  exclusions: ['requires-phone-app'],
}

async function environment(t) {
  const root = await mkdtemp(join(tmpdir(), 'radar-http-'))
  const servers = new Set()
  t.after(async () => {
    for (const server of servers) await close(server)
    await rm(root, { recursive: true, force: true })
  })
  async function close(server) {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()))
    servers.delete(server)
  }
  return async (filename = 'workspace.sqlite', adBackgrounds) => {
    const server = createRadarServer({ databasePath: join(root, filename), adBackgrounds })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    servers.add(server)
    const base = `http://127.0.0.1:${server.address().port}/api`
    return {
      base,
      close: () => close(server),
      async call(path, body, expected = 200) {
        const response = await fetch(base + path, body === undefined ? undefined : {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        })
        const result = await response.json()
        assert.equal(response.status, expected, JSON.stringify(result))
        return result
      },
    }
  }
}

test('本機工作區限制主機名稱與跨站寫入，並阻止嵌入外站', async (t) => {
  const open = await environment(t)
  const { base } = await open()
  const response = await fetch(base + '/radar')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  const external = await new Promise((resolve, reject) => {
    get(base + '/workspace/export', { headers: { host: 'external.invalid' } }, resolve)
      .on('error', reject)
  })
  external.resume()
  assert.equal(external.statusCode, 403)
  const write = await fetch(base + '/runs', {
    method: 'POST',
    headers: { origin: 'https://external.invalid', 'content-type': 'application/json' },
    body: JSON.stringify(scope),
  })
  assert.equal(write.status, 403)
})

test('廣告背景僅傳送情境描述，拒絕空白請求並回報未設定狀態', async (t) => {
  const open = await environment(t)
  const offline = await open('offline.sqlite', createAdBackgrounds({ apiKey: '' }))
  assert.deepEqual(await offline.call('/ad-background'), { enabled: false })
  await offline.call('/ad-background', { scene: '市集' }, 503)

  const requests = []
  const api = await open('online.sqlite', createAdBackgrounds({
    apiKey: 'test-key',
    model: 'test-model',
    fetchImage: async (url, request) => {
      requests.push({ url, ...request })
      return Response.json({ data: [{ b64_json: fixtureImage }], model: 'test-snapshot' })
    },
  }))
  assert.deepEqual(await api.call('/ad-background'), { enabled: true })
  await api.call('/ad-background', { scene: '  ' }, 400)
  const result = await api.call('/ad-background', { scene: ' 木桌與自然光 ', product: 'private-image', price: 'private-price' })
  assert.deepEqual(result, { image: fixtureImage, model: 'test-snapshot' })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'https://api.openai.com/v1/images/generations')
  assert.equal(requests[0].headers.Authorization, 'Bearer test-key')
  assert.match(requests[0].body, /木桌與自然光/)
  assert.doesNotMatch(requests[0].body, /private/)
})

test('研究任務於重啟後仍可完成，部分來源及重送操作有一致結果', async (t) => {
  const open = await environment(t)
  let api = await open()
  const { id } = await api.call('/runs', scope, 201)
  assert.equal((await api.call('/radar')).runs[0].status, 'running')
  await api.close()
  api = await open()
  const { runs: [run] } = await api.call('/radar')
  assert.equal(run.id, id)
  assert.deepEqual(run.scope, scope)
  await api.call(`/runs/${id}/finish`, { partial: true })
  const snapshot = await api.call('/radar')
  assert.equal(snapshot.runs[0].status, 'partial')
  assert.deepEqual(snapshot.runs[0].sources.map(entry => entry.state), ['empty', 'blocked', 'found'])
  assert.ok(snapshot.runs[0].sources.every(entry => entry.query && entry.checkedAt))
  await api.call(`/runs/${id}/finish`, { partial: true })
  assert.deepEqual(await api.call('/radar'), snapshot)
})

test('G0 保存初篩依據，集中同款來源，並允許人工確認可能重複與重開', async (t) => {
  const api = await (await environment(t))()
  const first = await api.call('/runs', scope, 201)
  await api.call(`/runs/${first.id}/finish`, { partial: false })
  let view = await api.call('/radar')
  const candidate = view.products.find(product => product.name === '薄桌沿可換牌夾')
  const duplicate = view.products.find(product => product.name === '門邊可換營業牌夾')
  const archived = view.products.find(product => product.status === 'archive')
  assert.equal(candidate.status, 'candidate')
  assert.equal(duplicate.status, 'observe')
  assert.equal(duplicate.duplicate, candidate.id)
  assert.ok(archived.reason.includes('手機 App'))
  assert.ok(view.decisions.some(entry => entry.productId === candidate.id && entry.actor === 'agent' && entry.evidenceIds.length > 0))
  const second = await api.call('/runs', scope, 201)
  await api.call(`/runs/${second.id}/finish`, { partial: false })
  view = await api.call('/radar')
  assert.equal(view.products.filter(product => product.name === candidate.name).length, 1)
  assert.deepEqual(view.products.find(product => product.id === candidate.id).runs, [first.id, second.id])
  await api.call(`/products/${duplicate.id}/actions`, { action: 'merge' })
  await api.call(`/products/${archived.id}/actions`, { action: 'reopen' })
  view = await api.call('/radar')
  assert.ok(!view.products.some(product => product.id === duplicate.id))
  assert.equal(view.products.find(product => product.id === archived.id).status, 'observe')
  assert.ok(view.decisions.some(record => record.productId === candidate.id && record.action === 'merge'))
  assert.ok(view.evidence.some(record => record.productId === candidate.id && record.originalProductId === duplicate.id))
})

test('G1 整批驗證資格並要求人工核准，退回仍保留 G1 履歷', async (t) => {
  const api = await (await environment(t))()
  const first = await api.call('/runs', scope, 201)
  await api.call(`/runs/${first.id}/finish`, { partial: false })
  const view = await api.call('/radar')
  const candidates = view.products.filter(product => product.status === 'candidate')
  const observe = view.products.find(product => product.status === 'observe')
  const verify = {
    stage: 1, category: '所選候選', market: '美國', window: '近 90 天',
    sources: ['美國成交'], exclusions: [], itemIds: [candidates[0].id, observe.id],
  }
  await api.call('/runs', verify, 409)
  assert.deepEqual(await api.call('/radar'), view)
  await api.call(`/products/${candidates[0].id}/actions`, { action: 'approve' }, 409)
  verify.itemIds = candidates.map(product => product.id)
  const run = await api.call('/runs', verify, 201)
  await api.call('/runs', verify, 409)
  await api.call(`/runs/${run.id}/finish`, { partial: false })
  let updated = await api.call('/radar')
  assert.ok(candidates.every(product => updated.products.find(entry => entry.id === product.id).status === 'review'))
  await api.call(`/products/${candidates[0].id}/actions`, { action: 'approve' })
  await api.call(`/products/${candidates[1].id}/actions`, { action: 'more' })
  updated = await api.call('/radar')
  const approved = updated.products.find(product => product.id === candidates[0].id)
  assert.equal(approved.status, 'approved')
  assert.deepEqual(approved.runs, [first.id, run.id])
  const decision = updated.decisions.find(entry => entry.productId === approved.id && entry.action === 'approve')
  assert.equal(decision.actor, 'local-user')
  assert.equal(decision.runId, run.id)
  assert.ok(decision.evidenceIds.every(id => updated.evidence.some(entry => entry.id === id)))
  const returned = updated.products.find(product => product.id === candidates[1].id)
  assert.equal(returned.status, 'candidate')
  assert.deepEqual(returned.runs, [first.id, run.id])
})

test('匯出和還原保留工作區 ID、各階段、來源與人工核准，拒絕錯誤的匯入', async (t) => {
  const open = await environment(t)
  let api = await open()
  const first = await api.call('/runs', scope, 201)
  await api.call(`/runs/${first.id}/finish`, { partial: false })
  await api.call('/runs', { ...scope, category: '桌面／隨身小物' }, 201)
  const view = await api.call('/radar')
  const candidate = view.products.find(product => product.status === 'candidate')
  const verify = await api.call('/runs', {
    stage: 1, category: '所選候選', market: '美國', window: '近 90 天',
    sources: ['美國成交'], exclusions: [], itemIds: [candidate.id],
  }, 201)
  await api.call(`/runs/${verify.id}/finish`, { partial: false })
  await api.call(`/products/${candidate.id}/actions`, { action: 'approve' })
  const before = await api.call('/radar')
  await api.close()
  api = await open()
  assert.deepEqual(await api.call('/radar'), before)
  const exported = await api.call('/workspace/export')
  const restored = await open('restored.sqlite')
  const invalid = structuredClone(exported)
  invalid.data.evidence[0].sourceQueryId = '00000000-0000-4000-8000-000000000000'
  await restored.call('/workspace/import', invalid, 400)
  const missingSource = structuredClone(exported)
  const pending = missingSource.data.runs.find(run => run.status === 'running')
  pending.scope.sources = pending.scope.sources.filter(name => name !== '台灣通路')
  missingSource.data.queries = missingSource.data.queries.filter(query => query.runId !== pending.id || query.name !== '台灣通路')
  await restored.call('/workspace/import', missingSource, 400)
  const unrelated = structuredClone(exported)
  unrelated.data.evidence[0].sourceQueryId = unrelated.data.queries.find(query => query.runId === pending.id).id
  await restored.call('/workspace/import', unrelated, 400)
  assert.equal((await restored.call('/radar')).runs.length, 0)
  await restored.call('/workspace/import', exported, 201)
  assert.deepEqual(await restored.call('/radar'), before)
  await restored.call('/workspace/import', exported, 409)
  assert.deepEqual(await restored.call('/radar'), before)

  const reordered = await open('reordered.sqlite')
  const shuffled = structuredClone(exported)
  shuffled.data.queries.reverse()
  await reordered.call('/workspace/import', shuffled, 201)
  await reordered.call(`/runs/${pending.id}/finish`, { partial: true })
  const after = await reordered.call('/radar')
  const run = after.runs.find(entry => entry.id === pending.id)
  assert.deepEqual(Object.fromEntries(run.sources.map(entry => [entry.name, entry.state])),
    { '台灣通路': 'found', '美國零售': 'blocked', Kickstarter: 'empty' })
  const product = after.products.find(entry => entry.name === '窄版理線座')
  const overseas = after.evidence.find(entry => entry.productId === product.id && entry.kind === 'overseas')
  assert.equal(run.sources.find(entry => entry.id === overseas.sourceQueryId).name, '美國零售')
})
