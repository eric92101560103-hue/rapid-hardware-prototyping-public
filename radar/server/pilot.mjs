import { randomUUID } from 'node:crypto'
import { EXCLUSION, PILOT_SOURCES, RadarError, linkRun, recordDecision, recordEvidence } from './domain.mjs'
import { pilotBatch } from './pilot-batch.mjs'

export function pilotView(state) {
  return { ...pilotBatch, runId: state.runs.find(run => run.batchId === pilotBatch.id)?.id ?? null }
}

export function screenPilotItem(item, batch) {
  if (item.productForm === 'excluded-soft-good') {
    return ['archive', 'G0 排除以毛巾、布製擦墊、彈力帶、彈力繩或包袋為主體的商品。加配列印附件仍屬排除類型。']
  }
  if ('productForm' in item && (item.productForm !== 'printable-core' || typeof item.corePart !== 'string' || !item.corePart.trim())) {
    return ['observe', '待說明可用 CAD 設計及 3D 列印的核心零件，以及它在原品主要用途中的作用。']
  }
  if (batch.exclusions.includes(EXCLUSION) && item.requiresPhoneApp) {
    return ['archive', '命中本批硬性條件，產品需要搭配手機 App。']
  }
  if (item.prototypeFit === 'oversized') {
    return ['observe', item.prototypeFitNote ?? '整體原型尺寸超出現階段的小型打樣範圍，待確認縮小版本。']
  }
  const [start, end] = batch.window
  const tradeSignal = item.sources.some(source => {
    const signal = source.purchase
    const orderRecord = ['completed-sale', 'verified-buyer', 'paid-preorder'].includes(signal?.kind)
    const openPreorder = signal?.kind === 'open-preorder' && signal.orderable === true
    return source.name === '海外零售' && source.state === 'found' && source.url &&
      signal?.sameUse && signal.sameConfiguration && (orderRecord || openPreorder) &&
      signal.date >= start && signal.date <= end
  })
  const hypothesis = item.opportunityHypothesis
  const testable = [hypothesis?.audience, hypothesis?.scenario, hypothesis?.test]
    .every(value => typeof value === 'string' && value.trim())
  if (tradeSignal && testable && item.makingFeasible) {
    if (item.prototypeFit !== 'fits') {
      return ['observe', '待補原型整體尺寸、最大列印件與現有印表機的尺寸比對。']
    }
    return ['candidate', item.candidateReason ?? '具備同用途的近期海外交易訊號、可驗證的台灣切入假設及初步製作路徑。']
  }
  return ['observe', item.gap]
}

export function confirmPilot(state, input, now) {
  if (input?.batchId !== pilotBatch.id) throw new RadarError(409, '來源批次已更新，請重新讀取後再確認。')
  const existing = state.runs.find(run => run.batchId === pilotBatch.id)
  if (existing) return { id: existing.id }

  const scope = {
    mode: 'pilot', stage: 0, category: '小型實體產品', market: '海外＋台灣替代品',
    window: '近 90 天', sources: PILOT_SOURCES, exclusions: pilotBatch.exclusions,
  }
  const run = {
    id: randomUUID(), batchId: pilotBatch.id, scope, status: 'done',
    dateRange: pilotBatch.window, createdAt: now, completedAt: now,
  }
  state.runs.push(run)
  for (const item of pilotBatch.items) {
    const sources = new Map(item.sources.map(source => [source.name, source]))
    const campaign = sources.get('Kickstarter')
    const retail = sources.get('海外零售')
    const projectPath = new URL(campaign.url).pathname.split('/').slice(0, 4).join('/')
    const key = new URL(campaign.url).origin + projectPath
    const existingProduct = state.products.find(product => product.key === key)
    const product = existingProduct ?? {
      id: randomUUID(), key, name: item.name, use: item.use, category: item.category,
      why: item.why, gap: item.gap, reason: '', status: null, duplicate: null, mergedInto: null, createdAt: now, updatedAt: now,
      gates: [campaign.note + ' ' + retail.note, item.opportunity, item.making],
    }
    if (!existingProduct) state.products.push(product)
    linkRun(state, product.id, run.id)

    const evidenceIds = []
    for (const source of item.sources) {
      const query = { ...source, id: randomUUID(), runId: run.id, productId: product.id }
      state.queries.push(query)
      if (!source.url) continue
      const kind = source.name === '台灣通路' ? 'taiwan' : source.purchase ? 'purchase' : 'overseas'
      const note = source.purchase ? `${source.note}（購買訊號日期 ${source.purchase.date}）` : source.note
      evidenceIds.push(recordEvidence(state, product.id, query, kind, note))
    }
    state.decisions.push({
      id: randomUUID(), productId: product.id, runId: run.id, actor: 'local-user', action: 'source-confirm',
      from: product.status, to: product.status, reason: '使用者確認這批來源並允許寫入真實試跑。',
      evidenceIds, createdAt: now,
    })
    const [to, reason] = screenPilotItem(item, pilotBatch)
    recordDecision(state, product, { actor: 'agent', action: 'screen', runId: run.id, to, reason, evidenceIds, now })
  }
  return { id: run.id }
}
