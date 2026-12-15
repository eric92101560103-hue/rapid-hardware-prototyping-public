import { Fragment, useState } from 'react'
import { ArrowRight, Check, ChevronRight, CircleDot, GitBranch } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { resolveGate, submitStudy, showTime, type Costs, type Decision, type GateReport, type Product, type RadarState } from '@/radar-api'
import './gate-workspace.css'
import { PhotoDetail } from './product-photo'

const names = ['產品雷達','海外需求','上市路徑','台灣市場','成本試算']
const labels = {running:'查證中',passed:'已通過',review:'待你核准','needs-evidence':'待補證',queued:'待查證',observe:'觀察',archive:'封存'}
const money = (n:number) => 'NT$' + n.toLocaleString('zh-TW',{maximumFractionDigits:2})

function position(p:Product, decisions:Decision[]):{stage:number;status:keyof typeof labels} {
  if (p.status === 'archive' || p.status === 'observe') return {stage:0,status:p.status}
  if (p.status !== 'approved') return {stage:1,status:p.status === 'review'?'review' as const:p.status === 'checking'?'running' as const:'queued' as const}
  for (const stage of [2,3,4]) {
    const status = decisions.findLast(d=>d.productId===p.id && d.gate?.stage===stage)?.gate?.status ?? 'queued'
    if (status !== 'passed' || stage === 4) return {stage,status}
  }
  return {stage:4,status:'passed' as const}
}
function CostTable({e}:{e:Costs}) {
  const rows = [['批量',e.batch+' 件'],['售價',money(e.price)],['每件變動成本',money(e.variable)],['每單獲客',money(e.cac)],
    ['每單貢獻',money(e.price-e.variable-e.cac)],['一次性投入',money(e.fixed)],['收款前支出',money(e.prepayment)],
    ['退款準備',money(e.refundReserve)],['現金缺口',money(e.prepayment+e.refundReserve)],['悲觀損失',money(e.downsideLoss)]]
  return <dl className="gateCosts">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}
function Report({report}:{report:GateReport}) {
  const refs=[...new Map(report.sources.map(s=>[s.url,s])).values()]
  return <><strong>{report.summary}</strong>
    {report.economics && <CostTable e={report.economics}/>}
    <a href={refs[0].url} rel="noreferrer" target="_blank">{refs[0].label} ↗</a>
    <details><summary>查證說明與全部來源（{refs.length}）</summary><p className="gateNarrative">{report.detail}</p>
    <ul className="gateSources">{refs.map(s=><li key={s.url}><a href={s.url} rel="noreferrer" target="_blank">{s.label} ↗</a></li>)}</ul></details></>
}
type DetailProps = {item:Product; state:RadarState; openItem?:(id:string)=>void; refresh:()=>Promise<void>}
export function GateDetail({item,state,openItem,refresh}:DetailProps) {
  const records = state.decisions.filter(d=>d.productId===item.id)
  const current = position(item,records)
  const [choice,choose] = useState<number|null>(null)
  const stage = choice ?? current.stage
  const decision = records.findLast(d=>d.gate?.stage===stage)
  const report = decision?.gate?.report ?? item.program?.studies?.find(r=>r.stage===stage)
  const [note,setNote] = useState(''), [url,setUrl] = useState(''), [busy,setBusy] = useState(false), [error,setError] = useState('')
  const proof = state.evidence.filter(e=>e.productId===item.id)
  const g1 = records.findLast(d=>d.action==='verify-result')
  const relevant = stage === 1 ? proof.filter(e=>g1?.evidenceIds.includes(e.id)) : proof
  const links = [...new Map(relevant.filter(e=>e.url).map(e=>[e.url,e])).values()]
  async function resolve(action:'approve'|'return') {
    if (!decision || busy) return
    setBusy(true);setError('')
    try {
      await resolveGate(item.id,{stage,previous:decision.id,action,note, ...(action==='approve' && {source:{label:'人工覆核補充來源',url}})})
      await refresh(); setNote(''); setUrl(''); choose(null)
    } catch (e) {setError(e instanceof Error?e.message:'操作失敗')}
    finally {setBusy(false)}
  }
  return <section className="gateDetail" aria-label="審核詳情" tabIndex={openItem ? 0 : undefined}><div className="gateDetailHead"><h3>{openItem?item.name:'關卡審核'}</h3>{openItem && <button onClick={()=>openItem(item.id)}>完整產品紀錄 ↗</button>}</div>
    <PhotoDetail item={item}/><p>{item.program?.configuration ?? item.use}</p>
    <div className="gateTabs" aria-label="查閱關卡">{names.map((n,i)=><button key={n} aria-pressed={i===stage} onClick={()=>choose(i)}>G{i} {n}</button>)}</div>
    {stage<2 ? <><strong>{stage===0?item.gates[0]:item.judgment ?? '等待海外付費查證'}</strong>
      <p>{stage===0?item.gates.slice(1).join('　'):item.verificationGap}</p>
      {stage===1 && <p>{records.findLast(d=>d.action==='approve' || d.action==='agent-approve')?.reason}</p>}
      <ul className="gateSources">{links.map(e=><li key={e.id}><a href={e.url} target="_blank" rel="noreferrer">{e.note} ↗</a></li>)}</ul>
      {!!item.program?.references?.length && <details><summary>研究參考連結</summary><ul className="gateSources">{[...new Map(item.program.references.map(s=>[s.url,s])).values()].map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.label} ↗</a></li>)}</ul></details>}
      {stage===1 && item.status==='review' && openItem && <Button onClick={()=>openItem(item.id)}>審核 G1</Button>}</>
    : <>{decision?.gate ? <small>G{stage} {labels[decision.gate.status]} · {decision.actor==='agent'?'Agent':'使用者'} · {showTime(decision.createdAt)}</small>
      : <small>{report?'預研資料 · 尚未過關':'尚無本關報告'}</small>}
      {report && <Report key={stage} report={report}/>}
      {report && !decision && stage===current.stage && item.status==='approved' && <Button size="sm" disabled={busy} onClick={async()=>{
        setBusy(true);setError('')
        try {await submitStudy(item.id,stage,records.findLast(d=>d.gate)?.id ?? null);await refresh()}
        catch(e){setError(e instanceof Error?e.message:'送審失敗')}
        finally {setBusy(false)}
      }}>依此配置送出 G{stage} 預研報告</Button>}
      {decision?.actor==='local-user' && <p>覆核紀錄 · {decision.reason} {decision.gate?.source && <a href={decision.gate.source.url} target="_blank" rel="noreferrer">補充來源 ↗</a>}</p>}
      {decision?.gate?.status==='review' && current.stage===stage && <div className="gateResolve">
        <label>覆核依據或待補問題<textarea value={note} onChange={e=>setNote(e.target.value)}/></label>
        <label>核准依據連結<input type="url" placeholder="https://" value={url} onChange={e=>setUrl(e.target.value)}/></label>
        <div><Button size="sm" variant="outline" disabled={busy||!note.trim()} onClick={()=>void resolve('return')}>退回補證</Button>
        <Button size="sm" disabled={busy||!note.trim()||!url.trim()} onClick={()=>void resolve('approve')}>核准 G{stage}</Button></div>
      </div>}{error && <p role="alert">{error}</p>}</>}
  </section>
}

type Props = {initialBucket?:string|null;state:RadarState; refresh:()=>Promise<void>; openItem:(id:string)=>void; jobs:{id:string;name:string;productId:string|null}[]; openJob:(id:string)=>void; openRun:(id:string)=>void}
export function GateWorkspace({initialBucket,state,refresh,openItem,jobs,openJob,openRun}:Props) {
  const policy=state.gatePolicy!
  const products=state.items.map(item=>({item,...position(item,state.decisions)}))
  const [filter,setFilter]=useState<number|null>(initialBucket?0:null)
  const [bucket,setBucket]=useState<string|null>(initialBucket ?? null)
  const [selected,select]=useState('')
  const [search,setSearch]=useState('')
  const [reviewOpen,setReviewOpen]=useState(Boolean(initialBucket))
  function inspectStage(stage:number|null) {
    setFilter(stage)
    setBucket(null)
    setSearch('')
    setReviewOpen(true)
  }
  const scoped=products.filter(p=>{
    if(filter===0 && bucket) return p.item.status===bucket
    return filter===null || p.stage===filter
  })
  const query=search.trim().toLocaleLowerCase()
  const visible=query ? scoped.filter(p=>p.item.name.toLocaleLowerCase().includes(query)) : scoped
  const active=visible.find(p=>p.item.id===selected) ?? visible[0]
  const working=products.filter(p=>p.stage>=2 && p.status==='running')
  const runs=state.runs.filter(r=>r.status==='running')
  const numberRunning=working.length+runs.length+jobs.length
  return <section className="gateWorkspace" id="batch-progress" aria-label="選品進度">
    <header><div><h2>選品進度</h2><p>全工作區 · {products.length} 款 · 每款現金缺口 ≤ {money(policy.cash)}　悲觀損失 ≤ {money(policy.loss)}</p></div></header>
    <div className="gateFlow" aria-label="任務關卡流程圖">{names.map((name,i)=>{
      const here=products.filter(p=>p.stage===i), waiting=here.filter(p=>p.status==='review').length
      const done=products.filter(p=>p.stage>i || (p.stage===i && p.status==='passed')).length
      return <Fragment key={i}>{i>0 && <ArrowRight className="gateArrow" aria-hidden/>}
        <button aria-pressed={filter===i} onClick={()=>inspectStage(filter===i?null:i)}><span>G{i} <b>{name}</b></span>
        <strong>{here.length}<small> 款在此</small></strong><small>{waiting>0 && <span className="gateWaiting">{waiting} 待核准 · </span>}{done} 已通過</small>
        {here.filter(p=>p.status==='running').map(p=><small className="gateLive" key={p.item.id}>查證中 · {p.item.name}</small>)}</button></Fragment>
    })}</div>
    <div className="gateActivity"><GitBranch size={16}/><strong>全工作區執行中 {numberRunning}</strong>
      {numberRunning===0 && <span>目前沒有正在執行的任務</span>}
      {runs.map(r=><button key={r.id} onClick={()=>openRun(r.id)}>G{r.scope.stage} · {r.scope.category}</button>)}
      {working.map(({item,stage})=><button key={item.id} onClick={()=>{inspectStage(stage);select(item.id)}}>G{stage} · {item.name}</button>)}
      {jobs.map(j=>{const linked=products.find(p=>p.item.id===j.productId);return <button key={j.id} onClick={()=>openJob(j.id)}>素材生成 · {j.name}{linked && ' · 產品在 G'+linked.stage}</button>})}</div>
    <button className="reviewToggle" aria-expanded={reviewOpen} onClick={()=>setReviewOpen(!reviewOpen)}>{reviewOpen?'收起產品與審核詳情':'查看產品與審核詳情'}</button>
    {reviewOpen && filter===0 && <div className="gateTabs" aria-label="G0 分類"><span>初篩結果</span>
      {(['candidate','observe','archive'] as const).map(status=><button key={status} aria-pressed={bucket===status} onClick={()=>{setBucket(bucket===status?null:status);setSearch('')}}>{{candidate:'候選（待 G1）',observe:'觀察',archive:'封存'}[status]} · {products.filter(p=>p.item.status===status).length}</button>)}
    </div>}
    {reviewOpen && <div className="gateReview">
      <div className="gateList">
        <div className="gateListToolbar">
          <div className="gateListHead">
            <strong aria-live="polite">{bucket?{candidate:'第一輪候選',observe:'觀察',archive:'封存'}[bucket]:filter===null?'全部產品':'G'+filter+' 產品'} · {query ? `${visible.length} / ${scoped.length}` : scoped.length}</strong>
            {filter!==null && <button onClick={()=>inspectStage(null)}>清除篩選</button>}
          </div>
          <input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="搜尋產品名稱" placeholder="搜尋產品名稱…"/>
        </div>
        <div className="gateListRows" key={`${filter}:${bucket}:${query}`} role="region" aria-label="產品清單" tabIndex={0}>
          {visible.map(p=><button key={p.item.id} className="gateProduct" aria-pressed={active?.item.id===p.item.id} onClick={()=>select(p.item.id)}>
            <strong>{p.item.name}</strong><span>{p.status==='passed'?<Check/>:<CircleDot/>}G{p.stage} · {labels[p.status]}</span><ChevronRight/></button>)}
          {!visible.length && <p className="gateBlank">{query?'找不到符合的產品。':'此範圍目前沒有產品。'}</p>}
        </div>
      </div>
      {active && <GateDetail key={active.item.id} item={active.item} state={state} refresh={refresh} openItem={openItem}/>}
    </div>}
  </section>
}

export function FirstBatchHistory({state,openItem}:Pick<Props,'state'|'openItem'>) {
  const policy=state.gatePolicy!
  const batch=state.items.filter(item=>item.program?.batch===policy.batch)
  const passed=batch.filter(item=>{
    return state.decisions.findLast(d=>d.productId===item.id && d.gate?.stage===4)?.gate?.status==='passed'
  })
  function list(items:Product[]) {
    return <ul>{items.map(item=><li key={item.id}><button className="textAction" onClick={()=>openItem(item.id)}>{item.name}<ChevronRight/></button></li>)}</ul>
  }
  return <div className="space-y-2 text-sm">
    <details><summary className="cursor-pointer">首批 G4 · 目標 {policy.target} 款 · 通過 {passed.length} 款</summary>{list(passed)}</details>
    <details><summary className="cursor-pointer">首批追蹤 · {batch.length} 款</summary>
      <small>補找線索 {batch.filter(item=>item.program?.supplemental).length} / {policy.leads}</small>{list(batch)}</details>
  </div>
}
