import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createRadarServer } from '../server/http.mjs'
import { screenPilotItem } from '../server/pilot.mjs'

test('G0 needs a recent, same-configuration purchase at its source and two local gates', () => {
  const batch = { window: ['2026-09-13', '2026-12-11'], exclusions: [] }
  const purchase = { date: '2026-12-01', kind: 'verified-buyer', sameUse: true, sameConfiguration: true }
  const retail = { name: '海外零售', state: 'found', url: 'https://example.com/item', purchase }
  const item = { sources: [retail], opportunityHypothesis: { audience: '初學球友', scenario: '在家練短推', test: '比較設定時間' }, makingFeasible: true, prototypeFit: 'fits', gap: '待補訊號' }
  assert.equal(screenPilotItem(item, batch)[0], 'candidate')
  assert.equal(screenPilotItem({...item, productForm:'excluded-soft-good', corePart:'毛巾掛架'}, batch)[0], 'archive')
  assert.equal(screenPilotItem({...item, productForm:'unclear'}, batch)[0], 'observe')
  assert.equal(screenPilotItem({...item, productForm:'printable-core', corePart:'按鍵導軌限制滑塊行程'}, batch)[0], 'candidate')
  assert.deepEqual(screenPilotItem({ ...item, prototypeFit: 'oversized', prototypeFitNote: '整體網架太大' }, batch),
    ['observe', '整體網架太大'])
  assert.equal(screenPilotItem({ ...item, prototypeFit: undefined }, batch)[0], 'observe')
  assert.equal(screenPilotItem({ ...item, makingFeasible: false }, batch)[0], 'observe')
  assert.equal(screenPilotItem({ ...item, opportunityHypothesis: { audience: '初學球友', scenario: '在家練短推', test: '' } }, batch)[0], 'observe')
  assert.equal(screenPilotItem({ ...item, sources: [{ ...retail, purchase: { ...purchase, kind: 'paid-preorder' } }] }, batch)[0], 'candidate')
  assert.equal(screenPilotItem({
    ...item, sources: [{ ...retail, purchase: { ...purchase, kind: 'open-preorder', orderable: true } }],
  }, batch)[0], 'candidate')
  for (const alternative of [
    { ...retail, purchase: { ...purchase, kind: 'open-preorder', orderable: false } },
    { ...retail, name: 'Kickstarter' },
    { ...retail, purchase: { ...purchase, date: '2026-09-12' } },
    { ...retail, purchase: { ...purchase, sameConfiguration: false } },
    { ...retail, purchase: { ...purchase, kind: 'pledge' } },
  ]) {
    assert.equal(screenPilotItem({ ...item, sources: [alternative] }, batch)[0], 'observe')
  }
  assert.equal(screenPilotItem({ ...item, requiresPhoneApp: true }, batch)[0], 'candidate')
  assert.equal(screenPilotItem({ ...item, requiresPhoneApp: true }, { ...batch, exclusions: ['requires-phone-app'] })[0], 'archive')
})

test('real G0 sources are previewed, explicitly confirmed, persisted and isolated', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-pilot-'))
  const servers = new Set()
  const start = async (name, mode) => {
    const server = createRadarServer({ databasePath: join(dir, name), mode })
    servers.add(server)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const request = (path, data) => fetch('http://127.0.0.1:' + server.address().port + '/api' + path,
      data === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    const close = async () => {
      const closed = once(server, 'close')
      server.close()
      await closed
      servers.delete(server)
    }
    return { request, close }
  }
  try {
    const pilot = await start('pilot.sqlite', 'pilot')
    const demo = await start('demo.sqlite', 'demo')
    const draft = (await (await pilot.request('/radar')).json()).pilot
    assert.equal(draft.runId, null)
    assert.ok(draft.items.length >= 3 && draft.items.length <= 5)
    assert.equal(new Set(draft.items.map(item => item.sources[0].url)).size, draft.items.length)
    assert.ok(draft.items.every(item => item.sources.some(source => source.url?.includes('example.org'))))
    assert.equal((await pilot.request('/pilot/confirm', { batchId: 'stale-batch' })).status, 409)
    assert.equal((await demo.request('/pilot/confirm', { batchId: draft.id })).status, 404)
    assert.equal((await pilot.request('/runs', {})).status, 409)
    assert.equal((await (await pilot.request('/radar')).json()).products.length, 0)

    const confirm = () => pilot.request('/pilot/confirm', { batchId: draft.id })
    const responses = await Promise.all([confirm(), confirm()])
    assert.ok(responses.every(response => response.ok))
    const [first, again] = await Promise.all(responses.map(response => response.json()))
    assert.deepEqual(first, again)
    const data = await (await pilot.request('/radar')).json()
    assert.equal(data.pilot.runId, first.id)
    assert.equal(data.runs.length, 1)
    assert.equal(data.products.length, draft.items.length)
    assert.ok(data.products.every(product => product.status === 'observe'))
    for (const product of data.products) {
      const changes = data.decisions.filter(decision => decision.productId === product.id)
      assert.deepEqual(changes.map(decision => [decision.actor, decision.action]), [
        ['local-user', 'source-confirm'], ['agent', 'screen'],
      ])
      assert.equal(changes[0].from, changes[0].to)
    }
    assert.ok(data.evidence.some(evidence => evidence.url?.includes('example.org')))
    assert.equal((await (await demo.request('/radar')).json()).products.length, 0)

    const backup = await (await pilot.request('/workspace/export')).json()
    assert.equal((await demo.request('/workspace/import', backup)).status, 400)
    const restored = await start('restored.sqlite', 'pilot')
    const unrelatedSource = structuredClone(backup)
    const quote = unrelatedSource.data.evidence[0]
    const other = unrelatedSource.data.queries.find(query => query.productId !== quote.productId && query.url)
    quote.sourceQueryId = other.id
    quote.url = other.url
    assert.equal((await restored.request('/workspace/import', unrelatedSource)).status, 400)
    const brokenProduct = structuredClone(backup)
    brokenProduct.data.products[0].why = { unexpected: 'object' }
    assert.equal((await restored.request('/workspace/import', brokenProduct)).status, 400)
    assert.equal((await restored.request('/workspace/import', backup)).status, 201)
    assert.deepEqual(await (await restored.request('/radar')).json(), data)
    await pilot.close()
    assert.throws(() => createRadarServer({ databasePath: join(dir, 'pilot.sqlite'), mode: 'demo' }))
    const reopened = await start('pilot.sqlite', 'pilot')
    assert.deepEqual(await (await reopened.request('/radar')).json(), data)
  } finally {
    await Promise.all([...servers].map(server => new Promise(resolve => server.close(resolve))))
    await rm(dir, { recursive: true, force: true })
  }
})
