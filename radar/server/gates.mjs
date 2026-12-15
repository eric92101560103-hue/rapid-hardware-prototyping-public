import { randomUUID } from 'node:crypto'
import { RadarError } from './domain.mjs'

export const gatePolicy = Object.freeze({ batch: 'sample-g4', target: 3, leads: 20, cash: 12000, loss: 24000 })
export const sportsBatch = 'sports-g4'
export const desktopBatch = 'desktop-g4'
export const isGateBatch = batch => [gatePolicy.batch, sportsBatch, desktopBatch].includes(batch)
const invalid = message => { throw new RadarError(400, message) }
const conflict = message => { throw new RadarError(409, message) }
const text = value => typeof value === 'string' && value.trim().length > 0
export function validSource(source) {
  return text(source?.label) && text(source.url) && URL.canParse(source.url) && new URL(source.url).protocol === 'https:'
}

export function evaluateCosts(e) {
  const fields = ['batch','price','variable','cac','fixed','prepayment','refundReserve','downsideLoss']
  if (!e || !fields.every(k => Number.isFinite(e[k]) && e[k] >= 0) || !Number.isSafeInteger(e.batch) || !e.batch || !e.price)
    invalid('請填寫批量、售價、成本、獲客、前期支出、準備金與悲觀損失。')
  const contribution = Math.round((e.price - e.variable - e.cac) * 100) / 100
  const cashGap = e.prepayment + e.refundReserve
  return { contribution, cashGap, eligible: contribution > 0 && cashGap <= gatePolicy.cash && e.downsideLoss <= gatePolicy.loss }
}

export function validateReport(report) {
  if (![2,3,4].includes(report?.stage) || !['pass','review'].includes(report.verdict) ||
      !text(report.summary) || !text(report.detail) || !Array.isArray(report.sources) ||
      !report.sources.length || !report.sources.every(validSource)) invalid('查證報告缺少判定、理由或可追溯的來源。')
  if (report.stage === 4 && (report.economics || report.verdict === 'pass')) evaluateCosts(report.economics)
}

export function gateRecords(state, id) {
  return state.decisions.filter(d => d.productId === id && d.gate)
}

export function nextGate(records) {
  for (const stage of [2,3,4]) {
    if (records.findLast(d => d.gate.stage === stage)?.gate.status !== 'passed') return stage
  }
  return null
}

export function writeGate(state, id, input, now) {
  const item = state.products.find(p => p.id === id && !p.mergedInto)
  if (!item || !isGateBatch(item.program?.batch) || item.status !== 'approved') conflict('此產品尚未取得本批 G1 通過紀錄。')
  const records = gateRecords(state, id)
  const last = records.at(-1)
  const stage = nextGate(records)
  if (!stage || input?.stage !== stage || input.previous !== (last?.id ?? null)) conflict('關卡狀態已改變，請重新核對。')
  const current = records.findLast(d => d.gate.stage === stage)
  const previous = current?.gate.status
  if (input.action === 'submit-study') {
    if (current) conflict('已有本關正式紀錄，請重新查證。')
    const study = item.program.studies?.find(r => r.stage === stage)
    if (!study) invalid('此關尚無預研報告。')
    const start = writeGate(state,id,{...input,action:'start'},now)
    return writeGate(state,id,{stage,previous:start.id,action:'report',report:study},now)
  }
  let actor = 'agent', status, reason, report
  if (input.action === 'start') {
    if (previous && previous !== 'needs-evidence') conflict('已有查證或待核准的結果。')
    status = 'running'
    reason = 'Agent 已開始本關查證。'
  } else if (input.action === 'report') {
    if (previous !== 'running') conflict('請先開始本關查證。')
    report = input.report
    validateReport(report)
    if (report.stage !== stage) invalid('報告與關卡不符。')
    const passes = report.verdict === 'pass' && (stage !== 4 || evaluateCosts(report.economics).eligible)
    status = passes ? 'passed' : 'review'
    reason = report.summary
  } else if (input.action === 'approve' || input.action === 'return') {
    if (previous !== 'review') conflict('只有待核准報告可做此操作。')
    if (!text(input.note)) invalid('請留下核准依據或需補查的問題。')
    report = current.gate.report
    if (input.action === 'approve' && !validSource(input.source)) invalid('請附上釐清疑義的來源。')
    if (input.action === 'approve' && stage === 4 && !evaluateCosts(report.economics).eligible) conflict('試算未達本批 G4 門檻，需補證或重估。')
    actor = 'local-user'
    status = input.action === 'approve' ? 'passed' : 'needs-evidence'
    reason = input.note.trim()
  } else invalid('未知的關卡操作。')
  const entry = { id:randomUUID(), productId:id, runId:null, actor, action:'gate-' + input.action,
    from:item.status, to:item.status, reason, evidenceIds:[], createdAt:now,
    gate:{stage,status,configuration:item.program.configuration, ...(report && {report}),
      ...(input.action === 'approve' && {source:input.source})} }
  state.decisions.push(entry)
  item.updatedAt = now
  return {id:entry.id, status}
}
