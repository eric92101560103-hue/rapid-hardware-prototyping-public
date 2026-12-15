import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRadarServer } from '../server/http.mjs'

test('empty workspace lists creative history and rejects unknown product', async (t) => {
  const server = createRadarServer({ databasePath: ':memory:' })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port + '/api/creative'
  const response = await fetch(url)
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).entries, [])
  const unknown = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'research', productId: 'missing' }),
  })
  assert.equal(unknown.status, 404)
})
