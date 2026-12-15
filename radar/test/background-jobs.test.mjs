import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const fixtureImage = await readFile(new URL('./fixtures/studio.jpg', import.meta.url), 'base64')
import test from 'node:test'
import { createRadarServer } from '../server/http.mjs'

test('背景生成跨頁保存、重啟中斷、重試、略過和還原', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-status-'))
  const servers = new Set()
  const close = async server => { await new Promise(resolve => server.close(resolve)); servers.delete(server) }
  t.after(async () => {
    for (const server of servers) await close(server)
    await rm(dir, { recursive: true, force: true })
  })
  let generate = () => new Promise(() => {})
  const open = async (name = 'work') => {
    const server = createRadarServer({ databasePath: join(dir, name), adBackgrounds: { enabled: true, generate: input => generate(input) } })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    servers.add(server)
    const call = (path, body) => fetch('http://127.0.0.1:' + server.address().port + '/api/' + path,
      body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { server, call }
  }
  let api = await open()
  const created = await api.call('background-jobs', { scene: '暖灰桌面' })
  assert.equal(created.status, 202)
  const { id } = await created.json()
  const list = async () => (await api.call('background-jobs')).json()
  assert.equal((await list())[0].status, 'running')
  await close(api.server)
  api = await open()
  assert.equal((await list())[0].status, 'interrupted')
  generate = async () => { throw new Error('provider error') }
  const failed = await (await api.call('background-jobs/' + id + '/retry', {})).json()
  assert.equal((await api.call('background-jobs/' + id + '/retry', {})).status, 409)
  assert.equal((await list()).find(job => job.id === failed.id).status, 'failed')
  assert.equal((await api.call('background-jobs/' + failed.id + '/dismiss', {})).status, 200)
  generate = async () => ({ image: fixtureImage, model: 'test' })
  const done = await (await api.call('background-jobs', { scene: '完成範例' })).json()
  assert.equal((await list()).find(job => job.id === done.id).status, 'done')
  const backup = await (await api.call('workspace/export')).json()
  api = await open('restore')
  backup.padding = 'a'.repeat(11 * 1024 * 1024)
  assert.equal((await api.call('workspace/import', backup)).status, 201)
  assert.equal((await list()).length, 3)
  assert.equal((await api.call('background-jobs/' + done.id + '/image')).headers.get('content-type'), 'image/jpeg')
})
