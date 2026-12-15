import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { RUN, SOURCE, STATUS, showTime, startResearch, stopResearch, retryResearch, type ResearchInput, type ResearchRun, type RadarState } from '@/radar-api'
import { Thumbnail } from './product-photo'
import { ResearchTime } from './research-time'
import './research-panel.css'

const platforms=['Shopee MY','Decathlon MY']
const defaults:ResearchInput={market:'馬來西亞',sources:platforms,category:'運動小物',keywords:'訓練輔助、場地定位、器材收納',days:90,limit:20,exclusions:['大型器材']}
type Refresh=()=>Promise<void>
type Markets=Record<string,string[]>
const sourceHints:Record<string,string>={
  Kickstarter:'群眾募資 · 查美國專案與回饋方案',
  Amazon:'零售 · 查同款商品的驗證購買評論',
  eBay:'交易市集 · 查已售商品與成交日期',
  Target:'零售 · 查商品和具日期的已驗證購買評論',
  Walmart:'零售 · 核對美國站原生買家評論及商品規格',
  TikTok:'交易市集 · 查美國買家的同款購買紀錄',
  Makuake:'新品預購 · 查應援購買方案與交付時間',
  Shopee:'交易市集 · 查當地賣場與規格評論',
  Decathlon:'運動零售 · 查品牌型號與在地使用評論',
  Lazada:'交易市集 · 查當地商品、款式與買家紀錄',
}
type LaunchProps = {refresh:Refresh;markets:Markets;onStarted:(id:string)=>void}
function ScopeForm({run,refresh,markets,onStarted,parallel}:{run?:ResearchRun;parallel?:boolean} & LaunchProps) {
  const [open,setOpen]=useState(false), [scope,setScope]=useState<ResearchInput>(defaults)
  const [choices,setChoices]=useState<Record<string,string[]>>({})
  const [error,setError]=useState(''), [busy,setBusy]=useState(false)
  function change<K extends keyof ResearchInput>(field:K,value:ResearchInput[K]){setScope(s=>({...s,[field]:value}))}
  function toggle(value:boolean) {
    if (value) {setScope(run?{...defaults,...run.scope}:defaults);setChoices({});setError('')}
    setOpen(value)
  }
  function switchMarket(market:string) {
    setChoices({...choices,[scope.market]:scope.sources})
    setScope({...scope,market,sources:choices[market] ?? markets[market].slice(0,2)})
  }
  return <Dialog open={open} onOpenChange={toggle}><DialogTrigger asChild>
    <Button variant={run?'outline':'default'} size="sm">{run?'複製條件':parallel?'再開一個研究任務':'啟動研究任務'}</Button>
  </DialogTrigger><DialogContent className="researchDialog"><DialogTitle>確認研究範圍</DialogTitle><DialogDescription>選擇目標市場與資料來源。每查到一款商品，就會寫入 G0 初篩結果。</DialogDescription>
    <form className="researchForm" onSubmit={async e=>{
      e.preventDefault();if(busy)return;setBusy(true);setError('')
      try{const result=await startResearch({...scope,category:scope.category.trim(),exclusions:scope.exclusions.map(s=>s.trim()).filter(Boolean)});setOpen(false);onStarted(result.id);await refresh()}catch(err){setError(err instanceof Error?err.message:'無法啟動研究')}
      finally{setBusy(false)}
    }}>
      <label className="researchWide">目標市場<select value={scope.market} onChange={e=>switchMarket(e.target.value)}>{Object.keys(markets).map(m=><option key={m}>{m}</option>)}</select></label>
      <fieldset className="researchWide"><legend>{scope.market}的資料來源 · 已選 {scope.sources.length} 個</legend>
        <div className="sourceOptions">{markets[scope.market]?.map(p=><label key={p}>
          <input type="checkbox" checked={scope.sources.includes(p)} onChange={e=>change('sources',e.target.checked?[...scope.sources,p]:scope.sources.filter(s=>s!==p))}/>
          <span><strong>{p}</strong><small>{sourceHints[p.split(' ')[0]]}</small></span></label>)}</div>
      </fieldset>
      <label>品類或用途<input required maxLength={150} value={scope.category} onChange={e=>change('category',e.target.value)}/></label>
      <label>搜尋關鍵字<input maxLength={300} value={scope.keywords} onChange={e=>change('keywords',e.target.value)}/></label>
      <label>時間窗（天）<input required type="number" min="1" max="90" value={scope.days||''} onChange={e=>change('days',Number(e.target.value))}/></label>
      <label>不同商品上限<input required type="number" min="1" max="20" value={scope.limit||''} onChange={e=>change('limit',Number(e.target.value))}/></label>
      <label className="researchWide">排除條件（每行一項）<textarea rows={2} value={scope.exclusions.join('\n')} onChange={e=>change('exclusions',e.target.value.split('\n'))}/></label>
      {error && <p role="alert">{error}</p>}
      {!scope.sources.length && <p role="status">請至少選擇一個資料來源。</p>}
      <Button disabled={busy || !scope.sources.length || !scope.category.trim()}>{busy?'啟動中…':'確認並開始研究'}</Button>
    </form></DialogContent></Dialog>
}

export function ResearchControls({run,refresh,markets,onStarted}:{run:ResearchRun} & LaunchProps) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[urls,setUrls]=useState<Record<string,string>>({})
  async function act(work:()=>Promise<unknown>){
    if(busy)return
    setBusy(true);setError('')
    try{await work();await refresh()}catch(e){setError(e instanceof Error?e.message:'操作失敗')}finally{setBusy(false)}
  }
  return <div className="researchControls"><ScopeForm run={run} refresh={refresh} markets={markets} onStarted={onStarted}/>
    {run.status==='running' && <Button variant="outline" size="sm" disabled={busy} onClick={()=>void act(()=>stopResearch(run.id))}>停止並保留結果</Button>}
    {run.sources.filter(q=>!q.productId && q.state==='blocked').map(q=><form key={q.id} onSubmit={e=>{e.preventDefault();void act(()=>retryResearch(run.id,q.name,urls[q.id]))}}>
      <label>{q.name} 商品連結<input required type="url" placeholder="https://" value={urls[q.id]||''} onChange={e=>setUrls({...urls,[q.id]:e.target.value})}/></label>
      <Button variant="outline" size="sm" disabled={busy}>補查此平台</Button></form>)}
    {error && <p role="alert">{error}</p>}
  </div>
}

export function ResearchPanel({state,refresh,openRun,openItem}:{state:RadarState;refresh:Refresh;openRun:(id:string)=>void;openItem:(id:string)=>void}) {
  const runs=state.runs.filter(r=>r.scope.research).slice().reverse()
  const [selected,select]=useState('')
  const active=runs.filter(r=>r.status==='running')
  const history=runs.filter(r=>r.status!=='running')
  const run=runs.find(r=>r.id===selected) ?? active[0] ?? history[0]
  const rows=state.items.filter(p=>run && p.runs.includes(run.id)).map(item=>({item,screen:run.sources.findLast(q=>q.productId===item.id && q.verdict)}))
  const count=(status:string)=>rows.filter(r=>r.screen?.verdict===status).length
  const screened=rows.filter(row=>row.screen).length
  const markets=state.researchMarkets ?? {'馬來西亞':platforms}
  const sources=run?.sources.filter(q=>!q.productId) ?? []
  return <section className="researchPanel" aria-label="研究任務與 G0 初篩"><header><h2>研究任務與 G0 初篩</h2><ScopeForm markets={markets} refresh={refresh} onStarted={select} parallel={active.length>0}/></header>
    {!run?<p>選擇平台和研究範圍，查到商品後會自動進行 G0 初篩。</p>:<>
      <div className="researchQueue">
        <div className="queueToolbar"><h3>執行中 <b>{active.length}</b></h3>
          {history.length>0 && <label>歷史任務<select value={run.status==='running'?'':run.id} onChange={e=>select(e.target.value)}>
            <option value="" disabled>選擇批次（{history.length}）</option>
            {history.map(r=><option value={r.id} key={r.id}>{showTime(r.createdAt)} · {r.scope.market} · {r.scope.category} · {RUN[r.status]}</option>)}
          </select></label>}
        </div>
        {active.map(r=>{
          const platforms=r.sources.filter(s=>!s.productId)
          return <button key={r.id} className="queueRow" aria-pressed={run.id===r.id} onClick={()=>select(r.id)}>
            <span><strong>{r.scope.category}</strong><small>{r.scope.market} · {showTime(r.createdAt)} 啟動</small></span>
            <span>平台已回報 {platforms.filter(s=>s.state!=='pending').length} / {platforms.length}</span>
            <span>已執行 <ResearchTime run={r}/></span>
          </button>
        })}
      </div>
      <div className="researchHeading"><strong>{run.scope.market} · {run.scope.category}</strong><span>{RUN[run.status]}</span>
        <button className="researchLink" onClick={()=>openRun(run.id)}>完整任務 ↗</button></div>
      <small>{showTime(run.createdAt)} 啟動 · 累計執行 <ResearchTime run={run}/></small>
      <small>{run.dateRange?.join(' 至 ')} · 已回報平台 {sources.filter(q=>q.state!=='pending').length} / {sources.length} · 線索 {rows.length} / {run.scope.limit}</small>
      <p><strong>G0 已初篩 {screened} 款</strong> · 第一輪候選 {count('candidate')} · 觀察 {count('observe')} · 封存 {count('archive')}</p>
      <div className="researchPlatforms">{sources.map(q=><div key={q.id}><b>{q.name}</b><span>{q.state==='pending' && run.status==='running'?'查核中':SOURCE[q.state]}</span><p>{q.note ?? '正在查核所選範圍'}</p>
        {!!q.attempts?.length && <details><summary>先前查核（{q.attempts.length}）</summary>{q.attempts.map((a,i)=><p key={i}>{showTime(a.checkedAt)} · {a.note}</p>)}</details>}</div>)}</div>
      {rows.length>0 && <details className="researchResults" open><summary>G0 判定與來源（{rows.length}）</summary><div>{rows.map(({item,screen})=><button key={item.id} onClick={()=>openItem(item.id)}>
        <Thumbnail photo={item.photo}/><div><strong>{item.name}</strong><small>{screen?.name} · {screen?.verdict && STATUS[screen.verdict]}</small><p>{screen?.screenReason||item.reason}</p></div></button>)}</div></details>}
      <ResearchControls key={run.id} run={run} refresh={refresh} markets={markets} onStarted={select}/>
    </>}
  </section>
}
