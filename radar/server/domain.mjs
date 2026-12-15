import { randomUUID } from 'node:crypto'
import { demoProducts } from './simulation.mjs'
import { validResearchScope } from './research-scope.mjs'

export const G0_SOURCES = ['Kickstarter', '美國零售', '台灣通路']
export const G1_SOURCES = ['美國成交']
export const RETAIL_PILOT_SOURCES = ['海外零售', '台灣通路']
export const PILOT_SOURCES = ['Kickstarter', ...RETAIL_PILOT_SOURCES]
export const CATEGORIES = ['小店／市集工具', '桌面／隨身小物']
export const EXCLUSION = 'requires-phone-app'

export class RadarError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function find(records, id, label) {
  const record = records.find(entry => entry.id === id)
  if (!record) throw new RadarError(404, `找不到${label}。`)
  return record
}

function conflict(message) {
  throw new RadarError(409, message)
}

export function linkRun(state, productId, runId) {
  if (!state.links.some(link => link.productId === productId && link.runId === runId)) {
    state.links.push({ id: randomUUID(), productId, runId })
  }
}

export function recordEvidence(state, productId, query, kind, note) {
  const evidence = {
    id: randomUUID(), productId, sourceQueryId: query.id, kind, note, observedAt: query.checkedAt,
    ...(query.url && { url: query.url }),
  }
  state.evidence.push(evidence)
  return evidence.id
}

export function recordDecision(state, product, { actor, action, runId = null, to, reason, evidenceIds = [], now }) {
  state.decisions.push({
    id: randomUUID(), productId: product.id, runId, actor, action,
    from: product.status, to, reason, evidenceIds, createdAt: now,
  })
  Object.assign(product, { status: to, reason, updatedAt: now })
}

export function sameTextArray(left, right) {
  return Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index])
}

export function startRun(state, input, now) {
  if (input?.mode === 'pilot' || !validScope(input)) {
    throw new RadarError(400, '研究範圍或硬性排除條件不在本機示例範圍。')
  }
  const { stage, category, market, window, sources, exclusions, itemIds } = input
  const scope = { stage, category, market, window, sources, exclusions }
  return stage === 1 ? startG1(state, { ...scope, itemIds }, now) : { id: addRun(state, scope, now).id }
}

export function validScope(scope) {
  if (scope?.research === true) return validResearchScope(scope)
  if (!scope || scope.window !== '近 90 天') return false
  if (scope.mode === 'pilot') {
    if (scope.stage === 1) {
      const ids = scope.itemIds
      return scope.category === '所選候選' && scope.market === '海外' &&
        sameTextArray(scope.sources, ['海外付費查證']) && sameTextArray(scope.exclusions, []) &&
        Array.isArray(ids) && ids.length > 0 && ids.every(id => typeof id === 'string') && new Set(ids).size === ids.length
    }
    const campaign = scope.category === '小型實體產品' && sameTextArray(scope.sources, PILOT_SOURCES)
    const retail = ['運動用品小物', '前兩批重審', 'G4 補充線索'].includes(scope.category) &&
      sameTextArray(scope.sources, RETAIL_PILOT_SOURCES)
    return scope.stage === 0 && (campaign || retail) && scope.market === '海外＋台灣替代品' &&
      (sameTextArray(scope.exclusions, []) || sameTextArray(scope.exclusions, [EXCLUSION]))
  }
  if (scope.stage === 0) {
    return CATEGORIES.includes(scope.category) && scope.market === '美國＋台灣替代品' &&
      sameTextArray(scope.sources, G0_SOURCES) &&
      (sameTextArray(scope.exclusions, []) || sameTextArray(scope.exclusions, [EXCLUSION]))
  }
  const ids = scope.itemIds
  return scope.stage === 1 && scope.category === '所選候選' && scope.market === '美國' &&
    sameTextArray(scope.sources, G1_SOURCES) && sameTextArray(scope.exclusions, []) &&
    Array.isArray(ids) && ids.length > 0 && ids.every(id => typeof id === 'string') && new Set(ids).size === ids.length
}

function addRun(state, scope, now) {
  const run = { id: randomUUID(), scope, status: 'running', createdAt: now }
  state.runs.push(run)
  for (const name of scope.sources) {
    state.queries.push({ id: randomUUID(), runId: run.id, name, state: 'pending', query: null, checkedAt: null, note: null })
  }
  return run
}

function startG1(state, scope, now) {
  const products = scope.itemIds.map(id => find(state.products, id, '候選'))
  if (products.some(product => product.mergedInto || product.status !== 'candidate')) {
    conflict('部分品項已進入查證或不在第一輪候選，請重新選取。')
  }
  const run = addRun(state, scope, now)
  for (const product of products) {
    linkRun(state, product.id, run.id)
    recordDecision(state, product, {
      actor: 'local-user', action: 'verify-start', runId: run.id, to: 'checking', reason: '使用者啟動 G1 批次查證。', now,
    })
  }
  return { id: run.id }
}

export function finishRun(state, id, partial, now) {
  const run = find(state.runs, id, '研究任務')
  if (run.scope.mode === 'pilot') conflict('真實試跑只接受來源覆核。')
  const status = partial ? 'partial' : 'done'
  if (run.status === status) return { id }
  if (run.status !== 'running') conflict('這批任務已有其他完成結果。')
  if (run.scope.stage === 1) {
    if (partial) throw new RadarError(400, '第二輪示例只支援模擬完成。')
    applyG1(state, run, now)
    Object.assign(run, { status, completedAt: now })
    return { id }
  }
  const outcomes = {
    Kickstarter: ['empty', `${run.scope.category} 概念與募資`, '示例查詢沒有同用途專案。'],
    '美國零售': partial
      ? ['blocked', `${run.scope.category} 買家使用紀錄`, '示例來源無法存取，待補查。']
      : ['found', `${run.scope.category} 買家使用紀錄`, '示例快照含可追溯的商品評論。'],
    '台灣通路': ['found', `${run.scope.category} 台灣替代品`, '示例中找到相鄰替代品。'],
  }
  const queries = new Map(state.queries.filter(query => query.runId === id).map(query => [query.name, query]))
  for (const [name, [result, term, note]] of Object.entries(outcomes)) {
    const query = queries.get(name)
    Object.assign(query, { state: result, query: term, note, checkedAt: now })
  }
  applyG0(state, run, queries, partial, now)
  Object.assign(run, { status, completedAt: now })
  return { id }
}

export function archivedDuringRun(state,id,runId) {
  return state.decisions.some(d=>d.productId===id && d.runId===runId && d.action==='archive' && d.actor==='local-user' && d.to==='archive')
}

function applyG1(state, run, now) {
  const query = state.queries.find(entry => entry.runId === run.id)
  const products = run.scope.itemIds.filter(id=>!archivedDuringRun(state,id,run.id)).map(id => find(state.products, id, '候選'))
  if (products.some(product => product.status !== 'checking')) conflict('部分品項已離開第二輪查證。')
  Object.assign(query, {
    state: 'found', query: run.scope.itemIds.map(id=>find(state.products,id,'候選').name).join('、') + ' · sold',
    note: '虛構成交快照包含用途、售價及規格，供核對目標變體。',
    checkedAt: now,
  })
  for (const product of products) {
    const id = recordEvidence(state, product.id, query, 'purchase', `虛構記錄：「${product.name}」同用途標準款的近期成交。加大型號另列，未計入這項判定。`)
    const reason = 'Agent 建議通過。標準款有示例成交，請確認後續驗證聚焦於相同使用場景。'
    product.judgment = reason
    product.reviewRunId = run.id
    recordDecision(state, product, { actor: 'agent', action: 'verify-result', runId: run.id, to: 'review', reason, evidenceIds: [id], now })
  }
}

function applyG0(state, run, queries, partial, now) {
  for (const demo of demoProducts(run.scope.category)) {
    const key = `${run.scope.category}/${demo.key}`
    let product = state.products.find(entry => entry.key === key)
    if (!product) {
      product = {
        id: randomUUID(), key, name: demo.name, use: demo.use, status: null,
        reason: '', gates: [], duplicate: null, mergedInto: null, createdAt: now, updatedAt: now,
      }
      state.products.push(product)
    }
    const target = canonicalProduct(state, product.id)
    linkRun(state, target, run.id)
    const overseas = partial ? '美國零售來源未能查。' : demo.pending ?? '示例有對應用途的買家使用紀錄。'
    const evidenceIds = [
      recordEvidence(state, target, queries.get('美國零售'), 'overseas', overseas),
      recordEvidence(state, target, queries.get('台灣通路'), 'taiwan', demo.taiwan),
      recordEvidence(state, target, queries.get('台灣通路'), 'making', demo.making),
    ]
    if (target !== product.id) continue
    if (demo.similarTo && !product.duplicateReviewed) {
      if (!product.duplicate) product.duplicateSince = now
      product.duplicate = state.products.find(entry => entry.key === `${run.scope.category}/${demo.similarTo}`)?.id ?? null
    }
    if (product.status && product.status !== 'observe') continue
    const excluded = run.scope.exclusions.includes(demo.exclusion)
    const to = excluded ? 'archive' : partial || demo.pending ? 'observe' : 'candidate'
    const reason = excluded ? '命中本批硬性條件：產品須搭配手機 App。找到可獨立操作的版本後可重開。'
      : to === 'candidate' ? '海外付費訊號、台灣切入假設與製作路徑都有初步依據。'
      : partial ? '美國零售來源未能查，待補同一用途的海外購買訊號。' : demo.pending
    product.gates = [overseas, demo.taiwan, demo.making]
    recordDecision(state, product, { actor: 'agent', action: 'screen', runId: run.id, to, reason, evidenceIds, now })
  }
}

function canonicalProduct(state, id) {
  const product = find(state.products, id, '產品')
  return product.mergedInto ?? id
}

export function productAction(state, id, input, now) {
  const product = find(state.products, id, '產品')
  if (product.mergedInto) conflict('此題目已合併。')
  const action = input?.action
  if (action === 'approve' || action === 'more') {
    if (product.status !== 'review') conflict('只有待核准的第二輪結果可核准或退回。')
    const judgment = state.decisions.findLast(entry => entry.productId === id &&
      entry.action === 'verify-result' && entry.runId === product.reviewRunId)
    if (!judgment) conflict('找不到可核准的第二輪證據。')
    const approved = action === 'approve'
    recordDecision(state, product, {
      actor: 'local-user', action, runId: judgment.runId, to: approved ? 'approved' : 'candidate',
      reason: approved ? '使用者核准第二輪。' : '使用者退回補證，等待重新啟動查證。',
      evidenceIds: judgment.evidenceIds, now,
    })
    return { id }
  }
  if (action === 'archive') {
    if (product.status === 'archive') return { id }
    const pending = product.status==='checking' ? state.decisions.findLast(d=>d.productId===id && d.action==='verify-start') : null
    recordDecision(state, product, {actor:'local-user', action, runId:pending?.runId ?? null, to:'archive', reason:'使用者手動封存。', now})
    return { id }
  }
  if (action === 'reopen') {
    if (product.status !== 'archive') conflict('只能重開已封存的產品。')
    recordDecision(state, product, { actor: 'local-user', action, to: 'observe', reason: '使用者重開封存，待補新的可行配置或證據。', now })
    return { id }
  }
  if (action === 'keep' || action === 'merge') {
    if (product.status !== 'observe' || !product.duplicate) conflict('這張卡目前沒有待確認的重複候選。')
    const other = find(state.products, canonicalProduct(state, product.duplicate), '可能重複項目')
    if (other.id === product.id) conflict('不可合併至同一產品。')
    product.duplicateReviewed = true
    product.duplicate = null
    if (action === 'keep') {
      recordDecision(state, product, { actor: 'local-user', action, to: product.status, reason: '使用者確認分開追蹤。', now })
      return { id }
    }
    product.mergedInto = other.id
    for (const child of state.products.filter(entry => entry.mergedInto === product.id)) child.mergedInto = other.id
    recordDecision(state, product, { actor: 'local-user', action, to: product.status, reason: `使用者確認合併來源至「${other.name}」。`, now })
    return { id: other.id }
  }
  throw new RadarError(400, '未知的產品操作。')
}

export function radarView(state) {
  const links = state.links.map(link => ({ ...link, productId: canonicalProduct(state, link.productId) }))
  const projected = records => records.map(record => {
    const id = canonicalProduct(state, record.productId)
    return id === record.productId ? record : {
      ...record, productId: id, originalProductId: record.productId,
      originalProductName: find(state.products, record.productId, '原始產品').name,
    }
  })
  return {
    workspace: state.workspace,
    runs: state.runs.map(run => ({
      ...run,
      sources: state.queries.filter(query => query.runId === run.id).map(query => query.productId
        ? { ...query, itemName: find(state.products, query.productId, '原始產品').name }
        : query),
    })),
    products: state.products.filter(product => !product.mergedInto).map(product => ({
      ...product, runs: [...new Set(links.filter(link => link.productId === product.id).map(link => link.runId))],
    })),
    links,
    evidence: projected(state.evidence),
    decisions: projected(state.decisions),
  }
}
