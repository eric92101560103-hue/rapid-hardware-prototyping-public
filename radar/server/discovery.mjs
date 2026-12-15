import { randomUUID } from 'node:crypto'
import { RadarError, linkRun, recordDecision, recordEvidence } from './domain.mjs'
import { screenPilotItem } from './pilot.mjs'
import { validResearchScope, listingUrl, identity } from './research-scope.mjs'

const stamp = () => new Date().toISOString()
const problem = (status, message) => { throw new RadarError(status, message) }
const text = v => typeof v === 'string' && v.trim().length > 0
const https = v => typeof v === 'string' && URL.canParse(v) && new URL(v).protocol === 'https:'
function logEvent(run,actor,note,at) {
  run.events ??= []
  run.events.push({actor,note,at})
}
export function beginResearch(state, input, now, batchId = randomUUID()) {
  const {market,sources,category,keywords,days,limit,exclusions}=input ?? {}
  const scope = {market,sources,category,keywords,days,limit,exclusions,mode:'pilot',stage:0,research:true,window:'近 ' + days + ' 天'}
  if (!validResearchScope(scope)) problem(400,'請核對研究範圍、平台、天數與線索上限。')
  const end = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei'}).format(new Date(now))
  const start = new Date(Date.parse(end) - (scope.days - 1) * 86400000).toISOString().slice(0,10)
  const run = {id:randomUUID(),batchId,scope,createdAt:now,status:'running',dateRange:[start,end],
    events:[{at:now,actor:'local-user',note:'確認研究範圍並啟動任務。'}]}
  state.runs.push(run)
  for (const name of scope.sources) state.queries.push({id:randomUUID(),name,runId:run.id,state:'pending',query:null,checkedAt:null,note:null})
  return run
}

function summaries(state,id) { return state.queries.filter(q=>q.runId===id && !q.productId) }
function settle(state,run,now) {
  const platforms=summaries(state,run.id)
  if (platforms.some(q=>q.state==='pending')) return
  run.status=platforms.some(q=>q.state==='blocked')?'partial':'done'
  run.completedAt=now
  logEvent(run,'agent',run.status==='done'?'平台查核完成。':'已保存部分結果。',now)
}

function addFinding(state,run,platform,item,now,observedAt=now) {
  const url=listingUrl(item?.url,platform)
  if (!url || !text(item.name) || !text(item.use)) throw Error('來源商品缺少可驗證的名稱、用途或同站商品頁。')
  const key=identity(url,platform)
  let product=state.products.find(p=>listingUrl(p.key,platform) && identity(p.key,platform)===key)
  const linked=state.links.filter(l=>l.runId===run.id)
  if (linked.length>=run.scope.limit && !linked.some(l=>l.productId===product?.id)) return
  const signal=item.signal
  const paid=signal?.sameConfiguration===true && signal?.sameUse===true && signal?.sameMarket===true &&
    (['completed-sale','verified-buyer','paid-preorder'].includes(signal.type) || (signal.type==='open-preorder' && signal.orderable===true &&
      signal.date===new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei'}).format(new Date(now)) &&
      Number.isFinite(signal.price) && signal.price>0 && /^[A-Z]{3}$/.test(signal.currency))) &&
    /^\d{4}-\d{2}-\d{2}$/.test(signal.date) && text(signal.note) && https(signal.url) &&
    listingUrl(signal.url,platform) && identity(signal.url,platform)===key
    ? {...signal,kind:signal.type} : null
  const note=item.researchNote || item.note || '已核對'+run.scope.market+'的'+platform+'原頁。'
  const fitNote=item.fitNote || '待核對原型尺寸與列印配置。'
  const hypothesis=item.hypothesis
  const local=[hypothesis?.audience,hypothesis?.scenario,hypothesis?.test].filter(text).join(' · ') || '待補可驗證的台灣切入假設。'
  const missing=[!paid && note,!paid && '待補時間窗內同款、同市場的交易或預購證據。',item.fit==='unknown' && fitNote,item.makingFeasible!==true && '待確認可保留原用途的製作路徑。',item.gap].filter(text).join(' ')
  const [verdict,reason]=screenPilotItem({
    productForm:item.productForm ?? 'unclear',corePart:item.corePart,
    sources:[{name:'海外零售',state:'found',url,purchase:paid}], opportunityHypothesis:hypothesis,
    prototypeFit:item.fit,prototypeFitNote:fitNote,makingFeasible:item.makingFeasible===true,
    candidateReason:item.corePart && '海外交易、台灣切入假設及小型打樣已初核。核心列印件：'+item.corePart,
    gap:missing || '交易日期、原型或切入假設尚待核實。'
  },{window:run.dateRange,exclusions:run.scope.exclusions})
  if (!product) {
    product={id:randomUUID(),key:url,name:item.name,use:item.use,category:run.scope.category,createdAt:now,updatedAt:now,
      duplicate:null,mergedInto:null,status:null,reason:'',gates:[note,local,[fitNote,item.makingNote].filter(text).join(' ')],prototypeFitNote:fitNote}
    state.products.push(product)
  }
  linkRun(state,product.id,run.id)
  if (https(item.imageUrl)) product.photo={url:item.imageUrl,sourceUrl:https(item.imageSourceUrl)?item.imageSourceUrl:url,alt:item.name}
  const previous=state.queries.filter(q=>q.productId===product.id && q.runId===run.id)
  const evidenceIds=[]
  function save(link,detail,kind,extra) {
    if (previous.some(q=>q.url===link && q.note===detail)) return
    const q={id:randomUUID(),productId:product.id,runId:run.id,name:platform,state:'found',url:link,
      query:item.name,note:detail,checkedAt:observedAt,...extra}
    state.queries.push(q)
    evidenceIds.push(recordEvidence(state,product.id,q,kind,detail))
  }
  save(url,note,'overseas',{})
  for (const ref of item.references || []) {
    if (https(ref.url) && text(ref.note)) save(ref.url,ref.note,'overseas',{})
  }
  if (paid) save(paid.url,paid.date+' · '+paid.note,'purchase',{purchase:paid})
  if (!evidenceIds.length && previous.some(q=>q.verdict===verdict)) return
  const query=state.queries.findLast(q=>q.productId===product.id && q.runId===run.id)
  Object.assign(query,{verdict,screenReason:reason})
  if (product.status===null || (product.status==='observe' && verdict==='candidate' &&
      state.decisions.findLast(d=>d.productId===product.id)?.actor==='agent')) {
    recordDecision(state,product,{actor:'agent',action:'screen',runId:run.id,to:verdict,reason,evidenceIds,now})
  }
}

export function completeSource(state,id,platform,result,now) {
  const run=state.runs.find(r=>r.id===id && r.scope.research)
  const q=summaries(state,id).find(s=>s.name===platform)
  if (run?.status!=='running' || q?.state!=='pending') return
  if (!['found','empty','blocked'].includes(result?.status) || !text(result.note) || !Array.isArray(result.items) ||
      (result.status==='found')!==(result.items.length>0)) throw Error('來源回覆不完整，待重新查核。')
  const observed=result.observedAt ?? now
  for (const item of result.items) addFinding(state,run,platform,item,now,observed)
  const paths=[...new Set([...(q.searches || []),...(result.queries || []),q.retryUrl,result.searchUrl,...result.items.map(i=>i.url)].filter(text))]
  Object.assign(q,{state:result.status,query:paths[0] || '未取得實際查詢紀錄',searches:paths,
    note:result.note,checkedAt:observed,...(https(result.searchUrl) && {url:result.searchUrl})})
  settle(state,run,now)
}

export function haltResearch(state,id,reason,now,actor='local-user') {
  const run=state.runs.find(r=>r.id===id && r.scope.research)
  if (!run) problem(404,'找不到研究任務。')
  if (run.status!=='running') return
  logEvent(run,actor,reason,now)
  for (const q of summaries(state,id).filter(s=>s.state==='pending')) {
    Object.assign(q,{state:'blocked',note:reason,checkedAt:now,query:q.retryUrl || q.searches?.[0] || '未取得實際查詢紀錄'})
  }
  settle(state,run,now)
}

export function createDiscovery(store,source) {
  const active=new Map()
  const recover=()=>store.transaction(state=>{
    for (const r of state.runs.filter(r=>r.scope.research && r.status==='running'))
      haltResearch(state,r.id,'主機工作程序已中斷，可指定原商品頁補查。',stamp(),'agent')
  })
  recover()
  async function collect(run,platform,url) {
    const key=run.id+platform
    const controller=new AbortController()
    active.set(key,controller)
    try {
      const onItem=(item,queries=[])=>{
        if (controller.signal.aborted) return false
        if (url && (!listingUrl(item.url,platform) || identity(item.url,platform)!==identity(url,platform)))
          throw Error('補查所回傳的商品與指定連結不符。')
        return store.transaction(state=>{
          const q=summaries(state,run.id).find(s=>s.name===platform)
          if(q?.state!=='pending') return false
          addFinding(state,run,platform,item,stamp())
          q.searches=[...new Set([...(q.searches || []),...queries.filter(text),item.url])]
          return state.links.filter(l=>l.runId===run.id).length<run.scope.limit
        })
      }
      const result=await source({platform,scope:run.scope,dateRange:run.dateRange,url,signal:controller.signal,onItem})
      if (url && result.items?.some(item=>!listingUrl(item.url,platform) || identity(item.url,platform)!==identity(url,platform)))
        throw Error('補查所回傳的商品與指定連結不符。')
      if (!controller.signal.aborted) store.transaction(state=>completeSource(state,run.id,platform,result,stamp()))
    } catch (err) {
      if (!controller.signal.aborted) store.transaction(state=>completeSource(state,run.id,platform,{
        status:'blocked',note:err instanceof Error?err.message.slice(0,500):'平台讀取失敗。',items:[]
      },stamp()))
    } finally {if (active.get(key)===controller) active.delete(key)}
  }
  return {
    recover,
    start(input) {
      const run=store.transaction(state=>beginResearch(state,input,stamp()))
      for (const p of run.scope.sources) void collect(run,p)
      return {id:run.id}
    },
    stop(id) {
      store.transaction(state=>haltResearch(state,id,'使用者停止任務，已取得的證據保留。',stamp()))
      for (const [key,controller] of active) if (key.startsWith(id)) controller.abort()
      return {id}
    },
    retry(id,input) {
      const url=listingUrl(input?.url,input?.platform)
      if (!url) problem(400,'請提供原平台的 HTTPS 商品頁。')
      const run=store.transaction(state=>{
        const r=state.runs.find(r=>r.id===id && r.scope.research)
        const q=summaries(state,id).find(s=>s.name===input.platform)
        if (!r || q?.state!=='blocked') problem(409,'僅可重試原批中受阻的平台。')
        q.attempts=[...(q.attempts||[]),{note:q.note,checkedAt:q.checkedAt,url:q.retryUrl || q.url}]
        logEvent(r,'local-user','指定商品連結重試 '+input.platform+' · '+url,stamp())
        Object.assign(q,{state:'pending',note:null,query:null,checkedAt:null,url:null,retryUrl:url})
        r.status='running'
        delete r.completedAt
        return r
      })
      void collect(run,input.platform,url)
      return {id}
    },
    close(){for(const controller of active.values()) controller.abort()}
  }
}
