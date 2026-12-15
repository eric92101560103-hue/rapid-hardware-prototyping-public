import { archivedDuringRun } from './domain.mjs'
import { validImage } from './jpeg.mjs'
import { exportCreatives, restoreCreatives } from './creative-backup.mjs'
import { RadarError, validScope } from './domain.mjs'
import { isGateBatch, validateReport, validSource, writeGate } from './gates.mjs'

const SCHEMA_VERSION = 1
const statuses = ['candidate', 'observe', 'archive', 'checking', 'review', 'approved']
const tables = ['runs', 'queries', 'products', 'links', 'evidence', 'decisions']
const isId = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const isTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.+Z$/.test(value) && Number.isFinite(Date.parse(value))
const isText = value => typeof value === 'string' && value.trim().length > 0
const isDay = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
const textList = value => Array.isArray(value) && value.every(isText)
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const webUrl = value => typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:'

export function exportWorkspace(state, mode = 'demo', store) {
  state = { ...state, creatives: exportCreatives(state.creatives,store), jobs: state.jobs.map(({ owner, ...job }) => ({
    ...job, ...(job.status === 'done' && { image: Buffer.from(store.getImage(job.id)).toString('base64') }),
  })) }
  return { version: SCHEMA_VERSION, ...(mode === 'pilot' && { mode }), data: state }
}

function validateCollection(rows, predicate, label) {
  if (!Array.isArray(rows)) invalid(label)
  const index = new Map()
  for (const row of rows) {
    if (!record(row) || !isId(row.id) || index.has(row.id) || !predicate(row)) invalid(label)
    index.set(row.id, row)
  }
  return index
}

function invalid(label) {
  throw new RadarError(400, `工作區備份的${label}不完整或格式錯誤。`)
}

function checkData(data, mode) {
  if (!record(data?.workspace) || !isId(data.workspace.id) || !isTime(data.workspace.createdAt)) invalid('工作區資料')
  const products = validateCollection(data.products, row =>
    isText(row.key) && isText(row.name) && isText(row.use) && statuses.includes(row.status) && isText(row.reason) &&
    textList(row.gates) && row.gates.length === 3 && isTime(row.createdAt) && isTime(row.updatedAt) &&
    (row.category === undefined || isText(row.category)) && (row.why === undefined || isText(row.why)) &&
    (row.gap === undefined || isText(row.gap)) &&
    (row.judgment === undefined || isText(row.judgment)), '產品紀錄')
  if (new Set(data.products.map(row => row.key)).size !== products.size) invalid('產品識別')
  for (const product of products.values()) {
    if (product.photo !== undefined && (!webUrl(product.photo?.url) || !webUrl(product.photo?.sourceUrl) ||
      !isText(product.photo?.alt))) invalid('海外參考品主圖')
    if (product.program !== undefined) {
      const program = product.program
      if (mode !== 'pilot' || !record(program) || !isGateBatch(program.batch) || !isText(program.configuration) ||
          !Array.isArray(program.studies) || new Set(program.studies.map(r=>r?.stage)).size !== program.studies.length) invalid('批次研究')
      program.studies.forEach(validateReport)
      if (program.references!==undefined && (!Array.isArray(program.references) || !program.references.every(validSource))) invalid('批次來源')
    }
    if (product.mergedInto !== null &&
        (product.mergedInto === product.id || products.get(product.mergedInto)?.mergedInto !== null)) invalid('合併關聯')
    if (product.duplicate !== null && (product.duplicate === product.id || !products.has(product.duplicate))) invalid('重複關聯')
  }

  const runs = validateCollection(data.runs, row => {
    const scope = row.scope
    const pilot = scope?.mode === 'pilot'
    return validScope(scope) &&
      pilot === (mode === 'pilot') &&
      (!pilot || ((scope.research || row.status === 'done' || (scope.stage === 1 && row.status === 'running')) && isText(row.batchId) && textList(row.dateRange) &&
        row.dateRange.length === 2 && row.dateRange.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)))) &&
      ['running', 'done', 'partial'].includes(row.status) && (scope.stage === 0 || row.status !== 'partial') && isTime(row.createdAt) &&
      (row.status === 'running' ? row.completedAt === undefined : isTime(row.completedAt)) &&
      (scope.stage === 0 || (Array.isArray(scope.itemIds) && scope.itemIds.length > 0 && scope.itemIds.every(id => products.has(id))))
  }, '研究任務')
  if (mode === 'pilot' && new Set(data.runs.map(run => run.batchId)).size !== runs.size) invalid('批次識別')
  const links = validateCollection(data.links, row => products.has(row.productId) && runs.has(row.runId), '產品與任務關聯')
  const linked = new Set([...links.values()].map(link => `${link.productId}/${link.runId}`))
  if (linked.size !== links.size) invalid('重複的產品與任務關聯')
  const queries = validateCollection(data.queries, row =>
    runs.get(row.runId)?.scope.sources.includes(row.name) &&
    (mode === 'pilot' ? (runs.get(row.runId)?.scope.research && row.productId === undefined) || linked.has(`${row.productId}/${row.runId}`) : row.productId === undefined) &&
    (row.url == null || webUrl(row.url)) &&
    (row.state === 'pending' ? row.query === null && row.checkedAt === null && row.note === null
      : (['found', 'empty', 'blocked'].includes(row.state) || (mode === 'pilot' && row.state === 'unsearched')) &&
        isText(row.query) && (isTime(row.checkedAt) || (runs.get(row.runId)?.scope.research && isDay(row.checkedAt))) && isText(row.note)), '來源紀錄')
  for (const run of runs.values()) {
    const found = data.queries.filter(query => query.runId === run.id)
    if (run.scope.research) {
      const platforms = found.filter(q=>q.productId === undefined)
      if (platforms.length !== run.scope.sources.length || !run.scope.sources.every(p=>platforms.some(q=>q.name===p)) ||
        platforms.some(q=>q.state==='pending') !== (run.status==='running') ||
        (run.status==='done' && platforms.some(q=>q.state==='blocked')) ||
        data.links.filter(l=>l.runId===run.id).length > run.scope.limit ||
        found.some(q=>q.productId && (q.state!=='found' || !q.url))) invalid('研究平台及結果')
      continue
    }
    const groups = mode === 'pilot'
      ? data.links.filter(link => link.runId === run.id).map(link => found.filter(query => query.productId === link.productId))
      : [found]
    if (groups.length === 0 || groups.some(group => group.length !== run.scope.sources.length ||
        !run.scope.sources.every(name => group.some(query => query.name === name))) ||
        found.some(query => (query.state === 'pending') !== (run.status === 'running'))) invalid('任務來源關聯')
  }
  const checking = new Set()
  for (const run of runs.values()) {
    if (run.scope.stage === 1 && run.scope.itemIds.some(id => !linked.has(`${id}/${run.id}`))) invalid('查證品項關聯')
    if (run.scope.stage === 1 && run.status === 'running') {
      for (const id of run.scope.itemIds) {
        if (archivedDuringRun(data,id,run.id)) continue
        if (checking.has(id) || products.get(id).status !== 'checking') invalid('執行中的查證品項')
        checking.add(id)
      }
    }
  }
  const evidence = validateCollection(data.evidence, row =>
    linked.has(`${row.productId}/${queries.get(row.sourceQueryId)?.runId}`) &&
    (mode === 'demo' || (queries.get(row.sourceQueryId).productId === row.productId &&
      row.url === queries.get(row.sourceQueryId).url)) &&
    (row.url == null || webUrl(row.url)) &&
    ['overseas', 'taiwan', 'making', 'purchase'].includes(row.kind) && isText(row.note) &&
    (isTime(row.observedAt) || (isDay(row.observedAt) && queries.get(row.sourceQueryId)?.checkedAt===row.observedAt)), '證據')
  const decisions = validateCollection(data.decisions, row =>
    products.has(row.productId) && (row.runId === null || linked.has(`${row.productId}/${row.runId}`)) &&
    ['agent', 'local-user'].includes(row.actor) && isText(row.action) && isText(row.reason) &&
    (row.from === null || statuses.includes(row.from)) &&
    (row.action === 'source-confirm'
      ? mode === 'pilot' && row.actor === 'local-user' && row.runId !== null && row.to === row.from
      : statuses.includes(row.to)) && isTime(row.createdAt) &&
    Array.isArray(row.evidenceIds) && row.evidenceIds.every(id => evidence.get(id)?.productId === row.productId &&
      (row.runId === null || queries.get(evidence.get(id).sourceQueryId).runId === row.runId)), '審核歷程')
  for (const p of products.values()) {
    const history = data.decisions.filter(d=>d.productId===p.id && (d.gate || d.action.startsWith('gate-')))
    if (!history.length) continue
    const replay = {products:[structuredClone(p)],decisions:[]}
    if (data.decisions.some(d=>d.productId===p.id && d.action==='archive' && d.actor==='local-user' && d.from==='approved')) replay.products[0].status='approved'
    for (const entry of history) {
      if (!entry.gate || !p.program || entry.gate.configuration!==p.program.configuration) invalid('關卡版本')
      const action = entry.action.slice(5)
      if (!['start','report','approve','return'].includes(action)) invalid('關卡操作')
      try {
        writeGate(replay,p.id,{stage:entry.gate.stage,previous:replay.decisions.at(-1)?.id ?? null,
          action,report:entry.gate.report,source:entry.gate.source,note:entry.reason},entry.createdAt)
      } catch { invalid('關卡順序或核准依據') }
      const checked = replay.decisions.at(-1)
      if (checked.actor!==entry.actor || checked.gate.status!==entry.gate.status ||
          JSON.stringify(checked.gate.report)!==JSON.stringify(entry.gate.report)) invalid('關卡判定')
    }
  }
  for (const product of products.values()) {
    if (product.status === 'checking' && !checking.has(product.id)) invalid('執行中的查證品項')
    if (product.status === 'review' && ![...decisions.values()].some(entry => entry.productId === product.id &&
      entry.action === 'verify-result' && entry.runId === product.reviewRunId && entry.evidenceIds.length > 0)) {
      invalid('待核准的查證依據')
    }
  }
}

export function importWorkspace(state, input, mode = 'demo', store) {
  if (state.creatives?.length || state.jobs.length || tables.some(table => state[table].length > 0)) {
    throw new RadarError(409, '只可還原到空白工作區。')
  }
  if (input?.version !== SCHEMA_VERSION || !record(input.data)) invalid('版本')
  if ((input.mode ?? 'demo') !== mode) invalid('工作區類型')
  checkData(input.data, mode)
  state.creatives = restoreCreatives(input.data,store)
  const jobs = validateCollection(input.data.jobs ?? [], job =>
    ['running','failed','interrupted','done'].includes(job.status) && isText(job.name) && isText(job.scene) &&
    job.scene.length <= 300 && isTime(job.createdAt) && typeof job.resolved === 'boolean' &&
    (job.error === null || isText(job.error)) && (job.model === null || isText(job.model)) &&
    (job.status === 'running' ? job.endedAt === null : isTime(job.endedAt)) &&
    (job.productId === null || input.data.products.some(product => product.id === job.productId)) &&
    (!job.resolved || (['interrupted','failed'].includes(job.status) && isTime(job.resolvedAt) &&
      isText(job.resolvedBy) && ['retry','dismiss'].includes(job.resolution))) &&
    (job.status !== 'done' || validImage(job.image)), '素材任務')
  const parents = new Set()
  for (const { image, ...job } of jobs.values()) {
    if (job.previousId !== null) {
      const parent = jobs.get(job.previousId)
      if (!parent?.resolved || parent.resolution !== 'retry' || parent.productId !== job.productId ||
          parents.has(parent.id) || !state.jobs.some(entry => entry.id === parent.id)) invalid('重試歷程')
      parents.add(parent.id)
    }
    if (job.status === 'done') store.putImage(job.id, Buffer.from(image, 'base64'))
    if (job.status === 'running') Object.assign(job, { status: 'interrupted', endedAt: new Date().toISOString(), error: '從備份還原，生成結果未確認。' })
    state.jobs.push(job)
  }
  state.workspace = input.data.workspace
  for (const table of tables) state[table] = input.data[table]
  return { id: state.workspace.id }
}
