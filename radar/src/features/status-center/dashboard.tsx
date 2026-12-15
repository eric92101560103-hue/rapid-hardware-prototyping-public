import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, ClipboardList, GitBranch, ImageIcon, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { createJob, dismissJob, imageUrl, readJobs, retryJob, showTime, STATUS, type BackgroundJob, type ItemStatus, type RadarState } from '@/radar-api'
import { useLiveData } from './use-live-data'
import './dashboard.css'
import { FirstBatchHistory, GateWorkspace } from './gate-workspace'
import { ResearchSummary } from './research-summary'

const jobLabels = { running: '生成中', done: '已完成', interrupted: '生成中斷', failed: '生成失敗' }
const buckets: { status: ItemStatus; label: string }[] = [
  {status:'candidate',label:'候選'}, {status:'observe',label:'觀察'}, {status:'archive',label:'封存'},
]
const later = ['G2 台灣上市路徑','G3 台灣市場與通路','G4 成本與商業假設','G5 台灣需求測試','G5b 素材與通路測試','G6 打樣決策','G7 上市審核','G8 小量上市']
const failed = (job: BackgroundJob) => job.status === 'failed' || job.status === 'interrupted'
type Props = {
  bucket: ItemStatus | null; setBucket: (status: ItemStatus | null) => void; state: RadarState; checked: number | null; error: string; refresh: () => Promise<void>
  openItem: (id:string) => void; openRun: (id:string) => void; reviewBatch: () => void
}
function ReadStatus({ label, error, checked, retry }: { label:string; error:string; checked:number|null; retry:()=>Promise<void> }) {
  if (!error) return checked ? null : <p className="empty">讀取{label}中…</p>
  return <p role="status" className="empty">{checked ? label + '更新中斷 · 最後更新 ' + showTime(new Date(checked).toISOString()) : label + '暫時無法讀取'}
    <Button size="sm" variant="outline" onClick={() => void retry().catch(()=>{})}>重試讀取</Button></p>
}
export function StatusDashboard({bucket,setBucket,state,checked,error,refresh,openItem,openRun,reviewBatch}:Props) {
  const jobs = useLiveData<BackgroundJob[]>(readJobs, [], true)
  const [full,setFull] = useState(false)
  const [expanded,setExpanded] = useState(false)
  const [all,setAll] = useState(false)
  const [filter,setFilter] = useState('全部')
  const [selected,setSelected] = useState<string | null>(null)
  const [editing,setEditing] = useState(false)
  const [description,setDescription] = useState('')
  const [busy,setBusy] = useState(false)
  const [problem,setProblem] = useState('')
  const [now,setNow] = useState(Date.now)
  const active = jobs.data.filter(t=>t.status==='running')
  useEffect(()=>{
    if (!active.length) return
    const timer=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[active.length])
  function select(id:string|null) { setSelected(id);setEditing(false);setProblem('');setDescription('') }
  const task = jobs.data.find(t=>t.id===selected)
  async function change(work:()=>Promise<{id:string}>, close=false) {
    if (busy) return
    setBusy(true);setProblem('')
    try { const result=await work();select(close?null:result.id);await jobs.refresh().catch(()=>{}) }
    catch(e) {setProblem(e instanceof Error?e.message:'操作失敗')}
    finally {setBusy(false)}
  }
  const pilot=state.pilot
  const pending=pilot && !pilot.runId
  const policyReviews = state.runs.filter(run => run.status === 'done' && run.scope.category === '前兩批重審')
  const retailRuns = state.runs.filter(run => run.status === 'done' && run.scope.category === '運動用品小物')
  const runningRuns=state.runs.filter(run=>run.status==='running')
  const todo=jobs.data.filter(t=>failed(t)&&!t.resolved).map(t=>({
    key:t.id, name:t.name, sub:jobLabels[t.status]+' · '+t.error, urgent:true, at:t.endedAt??t.createdAt,
    action:'查看原因', open:()=>select(t.id),
  }))
  if(pending) todo.push({key:pilot.id,name:'首批來源待覆核',sub:'1 批 · '+pilot.items.length+' 個 Kickstarter 專案',urgent:false,
    at:pilot.items[0]?.sources[0]?.checkedAt??'',action:'核對來源',open:reviewBatch})
  const pairs=new Set<string>()
  let runningGates=0
  for(const p of state.items) {
    const event = p.status==='approved' && state.decisions.findLast(d=>d.productId===p.id && d.gate) || undefined
    if(event?.gate?.status==='running') runningGates++
    if(event?.gate?.status==='review') todo.push({key:event.id,name:p.name,sub:'G'+event.gate.stage+' · '+event.reason,urgent:false,at:event.createdAt,action:'覆核關卡',open:()=>openItem(p.id)})
    if(p.status==='review') todo.push({key:p.id,name:p.name,sub:'等待第二輪核准',urgent:false,at:p.updatedAt,action:'核對結果',open:()=>openItem(p.id)})
    if(p.status==='observe' && p.duplicate) {
      const key=[p.id,p.duplicate].sort().join('/')
      if(!pairs.has(key)) todo.push({key,name:p.name,sub:'待決定是否合併',urgent:false,at:p.duplicateSince??p.createdAt,action:'檢視重複',open:()=>openItem(p.id)})
      pairs.add(key)
    }
  }
  todo.sort((a,b)=>Number(b.urgent)-Number(a.urgent)||a.at.localeCompare(b.at))
  const ended=jobs.data.filter(t=>t.status!=='running').sort((a,b)=>(b.endedAt??'').localeCompare(a.endedAt??''))
  const shown=[...active,...(all?ended:ended.slice(0,5))].filter(t=>!all||filter==='全部'||jobLabels[t.status]===filter)
  const inBucket=state.items.filter(p=>p.status===bucket)
  const running=runningRuns.length+active.length+runningGates
  const connection = error||jobs.error ? [error&&'漏斗',jobs.error&&'素材'].filter(Boolean).join('、')+'狀態待更新' :
    !checked||!jobs.checked?'連線中…':'已連線 · '+(running?running+' 個任務執行中':'目前沒有執行中的任務')
  const elapsed=(t:BackgroundJob)=>Math.max(0,Math.floor((now-Date.parse(t.createdAt))/1000))
  const taskStatus=(t:BackgroundJob)=>jobLabels[t.status]+(t.resolved?' · 已處理':'')+' · '+(t.status==='running'?'已過 '+elapsed(t)+' 秒':showTime(t.endedAt??t.createdAt))
  return <div className="statusHome">
    <div className="heading"><h1>狀態中心</h1><span><i className="dot"/>{connection}</span></div>
    {pilot && state.gatePolicy && <GateWorkspace key={bucket} initialBucket={buckets.some(b=>b.status===bucket)?bucket:null} state={state} refresh={refresh} openItem={openItem} jobs={active} openJob={select} openRun={openRun}/>}
    {pilot && <ResearchSummary runs={state.runs} openRun={openRun}/>}
    <section id="status-todo" className="box"><h2><ClipboardList/>待你處理 <em>{checked && jobs.checked ? todo.length : '…'}</em></h2>
      {todo.length===0 && checked && jobs.checked && !error && !jobs.error && <p className="empty"><CheckCircle2/>目前沒有待你處理的事項</p>}
      {(expanded?todo:todo.slice(0,3)).map(t=><div className="todoRow" key={t.key}><CircleAlert className={t.urgent?'red':'amber'}/><div className="grow"><strong>{t.name}</strong><small>{t.sub}</small></div><Button variant="outline" size="sm" onClick={t.open}>{t.action}<ArrowRight/></Button></div>)}
      {todo.length>3 && <Button variant="ghost" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起':'展開其餘 '+(todo.length-3)+' 件'}</Button>}
    </section>
    <div className="columns"><section id="status-funnel" className="box"><h2><GitBranch/>{state.gatePolicy?'流程與歷史紀錄':'選品漏斗'}</h2><ReadStatus label="漏斗" error={error} checked={checked} retry={refresh}/>
    {state.gatePolicy && <FirstBatchHistory state={state} openItem={openItem}/>}
    {checked && <>{!state.gatePolicy && <div className="stage"><span className="g0">G0</span><strong>產品雷達</strong><span className="meta">第一輪初篩</span></div>}
      {pending && <button className="pendingLink" onClick={reviewBatch}>待覆核 1 批 / {pilot.items.length} 個專案 <ChevronRight/></button>}
      {pilot?.runId && <button className="textAction" onClick={()=>openRun(pilot.runId!)}>回查本批研究任務 <ChevronRight/></button>}
      {policyReviews.slice(-1).map(run => <button className="textAction" key={run.id} onClick={() => openRun(run.id)}>G0 十款重審 · {run.dateRange?.[1]}<ChevronRight/></button>)}
      {retailRuns.slice(-1).map(run => <button className="textAction" key={run.id} onClick={() => openRun(run.id)}>eBay 運動用品小物 · {run.dateRange?.[1]}<ChevronRight/></button>)}
      {runningRuns.filter(run=>!run.scope.research).map(run=><button className="textAction" key={run.id} onClick={()=>openRun(run.id)}>執行中 · {run.scope.category}<ChevronRight/></button>)}
      {!state.gatePolicy && <div className="buckets">{buckets.map(b=><button aria-pressed={bucket===b.status} key={b.status} onClick={()=>setBucket(bucket===b.status?null:b.status)}><small>{b.label}</small><strong>{state.items.filter(p=>p.status===b.status).length}</strong><ChevronDown/></button>)}</div>}
      {bucket && (!state.gatePolicy || !buckets.some(b=>b.status===bucket)) && <div className="items"><h3>{STATUS[bucket]} · {inBucket.length} 筆</h3>{inBucket.map(p=><button key={p.id} onClick={()=>openItem(p.id)}><div><strong>{p.name}</strong><small>{p.reason}</small></div><ChevronRight/></button>)}{!inBucket.length&&<p className="empty">目前沒有符合的產品</p>}</div>}
      <button className="textAction" aria-expanded={full} onClick={()=>setFull(!full)}>{full?'收起完整流程':'查看完整流程'}<ChevronDown/></button>
      {full && <ol className="stageList"><li>G1 海外付費需求<small>{pilot?'正式查證':'示例流程'}</small></li>{(['checking','review','approved'] as const).map(s=><li key={s}><button onClick={()=>setBucket(s)}>{STATUS[s]} {state.items.filter(p=>p.status===s).length}</button></li>)}{later.map((s,i)=><li key={s}>{s}<small>{pilot && state.gatePolicy && i<3?'正式查證':'尚未接入'}</small></li>)}</ol>}
    </>}</section><section id="status-materials" className="box"><h2><ImageIcon/>AI 素材任務</h2>
    <ReadStatus label="素材" error={jobs.error} checked={jobs.checked} retry={jobs.refresh}/>
    {all && <label className="filter">任務狀態 <select value={filter} onChange={e=>setFilter(e.target.value)}>{['全部',...Object.values(jobLabels)].map(s=><option key={s}>{s}</option>)}</select></label>}
    {shown.map(t=><button className="taskRow" key={t.id} onClick={()=>select(t.id)}>{t.status==='done'?<img className="thumb object-cover" src={imageUrl(t.id)} alt="背景縮圖"/>:<span className="thumb">{t.status==='running'?<LoaderCircle className="blue animate-spin"/>:<CircleAlert className="red"/>}</span>}<div className="grow"><strong>{t.name}</strong><small>{taskStatus(t)}</small></div><ChevronRight/></button>)}
    {jobs.checked&&!shown.length&&!jobs.error&&<p className="empty"><ImageIcon/>{jobs.data.length?'沒有符合條件的任務':'目前沒有素材任務'}</p>}
    {!!jobs.data.length && <button className="textAction" onClick={()=>{setAll(!all);setFilter('全部')}}>{all?'收起紀錄':'查看全部紀錄'}<ChevronDown/></button>}
    <Button variant="outline" size="sm" onClick={()=>select('new')}>建立背景生成任務</Button>
    </section></div>
    <Sheet open={!!selected} onOpenChange={v=>{if(!v)select(null)}}><SheetContent className="statusSheet w-full sm:max-w-lg"><SheetHeader><SheetTitle>{task?.name??(selected==='new'?'建立背景生成任務':'背景生成任務')}</SheetTitle><SheetDescription>{task?'背景生成任務':'獨立素材 · 輸入背景描述以開始生成'}</SheetDescription></SheetHeader>
    <div className="sheetBody">
      {selected && selected!=='new' && !task && <ReadStatus label='素材' error={jobs.error} checked={null} retry={jobs.refresh}/>}
      {task && <><strong>{taskStatus(task)}</strong>{task.error&&<p>{task.error}</p>}{task.status==='done'&&<img src={imageUrl(task.id)} alt="已完成的背景圖"/>}<h3>背景描述</h3>{!editing&&<p>{task.scene}</p>}</>}
      {(editing||selected==='new') && <textarea aria-label="背景描述" maxLength={300} value={description} onChange={e=>setDescription(e.target.value)}/>}
      {selected==='new'&&<Button disabled={busy||!description.trim()} onClick={()=>void change(()=>createJob(description))}>生成背景</Button>}
      {task&&failed(task)&&!task.resolved && <div className="actions"><Button disabled={busy||(editing&&!description.trim())} onClick={()=>void change(()=>retryJob(task.id,editing?description:task.scene))}>{editing?'送出新描述':'用原描述重試'}</Button>{!editing&&<Button variant="outline" onClick={()=>{setDescription(task.scene);setEditing(true)}}>修改描述</Button>}<Button disabled={busy} variant="ghost" onClick={()=>void change(()=>dismissJob(task.id),true)}>略過這次</Button></div>}
      {task?.productId && <button className="textAction" onClick={()=>{const p=state.items.find(p=>p.id===task.productId || state.decisions.some(d=>d.originalProductId===task.productId&&d.productId===p.id));if(p){select(null);openItem(p.id)}}}>關聯產品 · {task.name}<ChevronRight/></button>}
      {task?.previousId&&<button className="textAction" onClick={()=>select(task.previousId)}>查看上一次生成紀錄<ChevronRight/></button>}
      {problem&&<p role="alert" className="red">{problem}</p>}
    </div></SheetContent></Sheet>
  </div>
}
