// Applies this authorized batch to a stopped pilot workspace, atomically and once per lead.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createStore } from './store.mjs'
import { exportWorkspace, importWorkspace } from './backup.mjs'
import { RETAIL_PILOT_SOURCES, linkRun, recordDecision, recordEvidence } from './domain.mjs'
import { desktopBatch, gatePolicy, isGateBatch, sportsBatch, validateReport, writeGate } from './gates.mjs'
import { screenPilotItem } from './pilot.mjs'
import { startVerification, submitVerification } from './verification.mjs'

function addLead(state, row, now) {
  const end = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date(now))
  const start = new Date(Date.parse(end) - 89 * 86400000).toISOString().slice(0, 10)
  const window = [start, end]
  const product = {id:randomUUID(),key:row.key,name:row.name,use:row.use,category:row.category,why:row.why,
    gates:row.gates,status:null,reason:'',duplicate:null,mergedInto:null,createdAt:now,updatedAt:now}
  state.products.push(product)
  const run = {id:randomUUID(),batchId:'g4-discovery:'+row.key,createdAt:now,completedAt:now,status:'done',dateRange:window,
    scope:{mode:'pilot',stage:0,market:'海外＋台灣替代品',category:'G4 補充線索',window:'近 90 天',sources:RETAIL_PILOT_SOURCES,exclusions:[]}}
  state.runs.push(run)
  linkRun(state,product.id,run.id)
  const sources = RETAIL_PILOT_SOURCES.map((name,i)=>{
    const ref=row.sources?.[i]
    return {id:randomUUID(),runId:run.id,productId:product.id,name,query:ref?.label || name,url:ref?.url || null,
      note:row.gates[i],state:ref?'found':'unsearched',checkedAt:now,...(!i && row.purchase && {purchase:row.purchase})}
  })
  state.queries.push(...sources)
  const evidenceIds=sources.filter(s=>s.url).map(s=>recordEvidence(state,product.id,s,s.name==='台灣通路'?'taiwan':'overseas',s.note))
  const fit = row.prototypeFitNote && row.opportunityHypothesis
  const [eligible,why]=screenPilotItem({sources,opportunityHypothesis:row.opportunityHypothesis,
    productForm:row.productForm ?? 'unclear',corePart:row.corePart,
    makingFeasible:!!fit,prototypeFit:fit?'fits':undefined,gap:row.g1reason}, {window,exclusions:[]})
  const candidate=eligible==='candidate' && row.g0==='candidate'
  if (row.prototypeFitNote) Object.assign(product,{prototypeFit:'fits',prototypeFitNote:row.prototypeFitNote})
  const verdict=candidate?'candidate':eligible==='archive'?'archive':'observe'
  recordDecision(state,product,{actor:'agent',action:'screen',runId:run.id,to:verdict,
    reason:eligible==='candidate' && !candidate ? (row.g1reason || why) : why,evidenceIds,now})
  if (candidate) {
    const run=startVerification(state,{itemIds:[product.id]},now,'agent')
    submitVerification(state,run.id,{reports:[{productId:product.id,url:sources[0].url,query:sources[0].query,
      evidence:row.gates[0],judgment:row.g1reason,gap:row.gap || '後續核對台灣配置與海外用途的需求是否相符。',
      confirmedSale:row.purchase?.kind==='completed-sale' || row.purchase?.kind==='paid-preorder'}]},now)
  }
  return product
}

export function applyResearch(state, rows, now, batch=gatePolicy.batch) {
  if (!isGateBatch(batch)) throw new Error('未知的研究批次：'+batch)
  for (const row of rows) {
    let item=state.products.find(p=>p.key===row.key)
    if (item?.program?.batch===batch) continue
    const supplemental=!!row.g0
    if (item?.program) throw new Error('產品已有其他批次紀錄：'+row.key)
    const scopedCategories = batch===sportsBatch ? ['運動小物','運動用品小物']
      : batch===desktopBatch ? ['桌面舒壓','桌面簡單機構'] : null
    if (scopedCategories && (supplemental || !item || item.mergedInto ||
      !scopedCategories.includes(item.category) || !['approved','review'].includes(item.status) ||
      !state.decisions.some(d=>d.productId===item.id && d.action==='screen' && d.to==='candidate' &&
        state.runs.some(run=>run.id===d.runId && run.scope.stage===0))))
      throw new Error('本研究批次僅可納入同品類且已有正式 G0 候選與 G1 結果的有效產品：'+row.key)
    if (supplemental) {
      if (item) throw new Error('補充線索與既有產品重複：'+row.key)
      if (state.products.filter(p=>p.program?.batch===gatePolicy.batch && p.program.supplemental).length>=gatePolicy.leads)
        throw new Error('超過本批新增線索上限。')
      item=addLead(state,row,now)
    }
    if (!item || !row.configuration) throw new Error('找不到產品或台灣配置：'+row.key)
    row.reports.forEach(validateReport)
    item.program={batch,configuration:row.configuration,supplemental,studies:row.reports,
      ...(supplemental && {references:[{label:'海外參考品',url:row.key},...row.sources]})}
    const verdict= supplemental ? row.g1==='pass' : item.judgment?.startsWith('建議通過')
    if (item.status==='review' && verdict) {
      const proof=state.decisions.findLast(d=>d.productId===item.id && d.action==='verify-result' && d.runId===item.reviewRunId)
      if (!proof?.evidenceIds.length) throw new Error('G1 來源缺漏。')
      recordDecision(state,item,{actor:'agent',action:'agent-approve',runId:proof.runId,to:'approved',
        reason:'依本批授權核准 G1。'+item.judgment,evidenceIds:proof.evidenceIds,now})
    }
    if (item.status!=='approved') continue
    let previous=null
    for (const stage of [2,3,4]) {
      const report=row.reports.find(r=>r.stage===stage)
      if (!report) break
      const start=writeGate(state,item.id,{stage,previous,action:'start'},now)
      const result=writeGate(state,item.id,{stage,previous:start.id,action:'report',report},now)
      if(result.status!=='passed') break
      previous=result.id
    }
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2)
  const batch=args[0]==='--batch' ? args.splice(0,2)[1] : gatePolicy.batch
  const [db,...files]=args
  if(!db || !files.length || !batch) throw new Error('用法：node server/apply-research.mjs [--batch <id>] <pilot.sqlite> <research.json> ...')
  const rows=files.flatMap(file=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')))
  const store=createStore(db,'pilot')
  try {
    store.transaction(state=>{
      applyResearch(state,rows,new Date().toISOString(),batch)
      const restored=createStore(':memory:','pilot')
      try { restored.transaction(target=>importWorkspace(target,exportWorkspace(state,'pilot',store),'pilot',restored)) }
      finally { restored.close() }
    })
  } finally {store.close()}
}
