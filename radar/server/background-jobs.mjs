import { validImage } from './jpeg.mjs'
import { randomUUID } from 'node:crypto'
import { RadarError } from './domain.mjs'

const interrupted = '服務中斷，未能取回生成結果。重試會送出新的生成請求。'
const ended = (job, status, error) => Object.assign(job, { status, error, endedAt: new Date().toISOString() })
function available(job) {
  if (!job) throw new RadarError(404, '找不到素材任務。')
  if (!['failed','interrupted'].includes(job.status) || job.resolved) throw new RadarError(409, '這項任務已處理。')
  return job
}
export function createBackgroundJobs(store, provider) {
  const owned = new Set()
  let closed = false
  store.transaction(state => {
    for (const job of state.jobs) {
      if (job.status === 'running') ended(job, 'interrupted', interrupted)
    }
  })
  async function execute(job) {
    try {
      const result = await provider.generate({ scene: job.scene })
      if (closed) return
      if (!validImage(result.image)) throw new Error('Invalid JPEG')
      store.transaction(state => {
        const current = state.jobs.find(entry => entry.id === job.id)
        store.putImage(job.id, Buffer.from(result.image, 'base64'))
        ended(current, 'done', null)
        current.model = result.model
      })
    } catch (error) {
      if (!closed) store.transaction(state => ended(state.jobs.find(entry => entry.id === job.id),
        error.status === 504 ? 'interrupted' : 'failed', error instanceof RadarError ? error.message : '生成失敗，請稍後再試。'))
    } finally { owned.delete(job.id) }
  }
  function start(input, retryId) {
    const job = store.transaction(state => {
      const previous = retryId ? available(state.jobs.find(entry => entry.id === retryId)) : null
      if (!provider.enabled) throw new RadarError(503, '尚未設定 OpenAI 圖片生成。')
      const scene = (input?.scene ?? previous?.scene)
      if (typeof scene !== 'string' || !scene.trim() || scene.trim().length > 300) throw new RadarError(400, '背景描述限 1 至 300 字。')
      const productId = previous?.productId ?? input?.productId ?? null
      const product = state.products.find(entry => entry.id === productId)
      if (productId !== null && !product) throw new RadarError(400, '關聯產品不存在。')
      const entry = { id: randomUUID(), productId, name: previous?.name ?? product?.name ?? scene.trim().slice(0,48),
        scene: scene.trim(), status: 'running', previousId: previous?.id ?? null,
        createdAt: new Date().toISOString(), endedAt: null, error: null, model: null, resolved: false }
      if (previous) Object.assign(previous, { resolved: true, resolution: 'retry', resolvedAt: entry.createdAt, resolvedBy: 'local-user' })
      state.jobs.push(entry)
      return entry
    })
    owned.add(job.id)
    void execute(job)
    return { id: job.id }
  }
  return {
    start,
    dismiss(id) { return store.transaction(state => { Object.assign(available(state.jobs.find(entry => entry.id === id)), { resolved: true, resolution: 'dismiss', resolvedAt: new Date().toISOString(), resolvedBy: 'local-user' }); return { id } }) },
    close() {
      closed = true
      if (owned.size) store.transaction(state => {
        for (const job of state.jobs) if (owned.has(job.id) && job.status === 'running') ended(job, 'interrupted', interrupted)
      })
    },
  }
}
