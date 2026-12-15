import { randomUUID } from 'node:crypto'
import { RadarError, archivedDuringRun, linkRun, recordDecision, recordEvidence, validScope } from './domain.mjs'

export function startVerification(state, input, now, actor = 'local-user') {
  const scope = { mode: 'pilot', stage: 1, category: '所選候選', market: '海外', window: '近 90 天',
    sources: ['海外付費查證'], exclusions: [], itemIds: input?.itemIds }
  if (!validScope(scope)) throw new RadarError(400, '請選擇待核實候選。')
  const products = scope.itemIds.map(id => state.products.find(product => product.id === id))
  if (products.some(p => !p || p.status !== 'candidate' || p.mergedInto)) throw new RadarError(409, '品項已離開候選清單。')
  const id = randomUUID()
  const day = Date.parse(now.slice(0,10) + 'T00:00:00Z')
  state.runs.push({ id, batchId: id, scope, status: 'running', createdAt: now,
    dateRange: [new Date(day - 89 * 86400000).toISOString().slice(0,10), now.slice(0,10)] })
  for (const product of products) {
    linkRun(state, product.id, id)
    state.queries.push({ id: randomUUID(), runId: id, productId: product.id, name: scope.sources[0],
      state: 'pending', checkedAt: null, query: null, note: null })
    recordDecision(state, product, { actor, action: 'verify-start', runId: id, to: 'checking', reason: '已啟動正式 G1 海外付費查證。', now })
  }
  return { id }
}

export function submitVerification(state, runId, input, now) {
  const run = state.runs.find(r => r.id === runId && r.scope.stage === 1 && r.scope.mode === 'pilot')
  if (!run || run.status !== 'running') throw new RadarError(409, '查證批次已結束或不存在。')
  const reports = input?.reports
  if (!Array.isArray(reports) || reports.some(row=>!run.scope.itemIds.includes(row?.productId)) || new Set(reports.map(row=>row.productId)).size!==reports.length) throw new RadarError(400, '每款須有一份查證報告。')
  for (const id of run.scope.itemIds) {
    if (archivedDuringRun(state,id,runId)) {
      const query=state.queries.find(q=>q.runId===runId && q.productId===id)
      Object.assign(query,{state:'unsearched',query:'手動封存',note:'使用者已封存，略過此款查證。',checkedAt:now})
      continue
    }
    const row = reports.find(r => r?.productId === id)
    if (!row || ![row.query,row.evidence,row.judgment,row.gap].every(x => typeof x === 'string' && x.trim()) ||
        !URL.canParse(row.url) || new URL(row.url).protocol !== 'https:') throw new RadarError(400, '查證資料不完整。')
    const product = state.products.find(p => p.id === id)
    if (product.status !== 'checking') throw new RadarError(409, '產品不在查證中。')
    const query = state.queries.find(q => q.runId === runId && q.productId === id)
    Object.assign(query, { state: 'found', query: row.query, url: row.url, note: row.evidence, checkedAt: now })
    const proof = recordEvidence(state, id, query, row.confirmedSale === true ? 'purchase' : 'overseas', row.evidence)
    Object.assign(product, { reviewRunId: runId, judgment: row.judgment, verificationGap: row.gap })
    recordDecision(state, product, { actor: 'agent', action: 'verify-result', runId, to: 'review',
      reason: row.judgment + ' 待補：' + row.gap, evidenceIds: [proof], now })
  }
  Object.assign(run, { status: 'done', completedAt: now })
  return { id: runId }
}
