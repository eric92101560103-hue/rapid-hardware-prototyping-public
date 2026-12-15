// Three walkthroughs of one homepage. Scenario state is deliberately local to this prototype.
import { useEffect, useState } from 'react'
import { Activity, ArrowRight, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, ExternalLink, GitBranch, ImageIcon, LayoutDashboard, LoaderCircle, Radar, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Header } from '@/components/layout/header'
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider } from '@/components/ui/sidebar'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import './status-center.css'

const scenes = ['剛開工', '工作進行中', '需要介入']
const keys = ['start', 'working', 'attention']
const stages = ['G0 產品雷達', 'G1 海外付費需求', 'G2 台灣上市路徑', 'G3 台灣市場與通路', 'G4 成本與商業假設', 'G5 台灣需求測試', 'G5b 素材與通路測試', 'G6 打樣決策', 'G7 上市審核', 'G8 小量上市']
const buckets = ['候選', '觀察', '封存']
const products = [
  ['示例紙張定位夾', '桌面工具', '待核對夾持厚度。', 'clip'],
  ['示例拼圖托盤', '桌面工具', '待核對收納尺寸。', 'tray'],
  ['示例書籤架', '桌面工具', '待核對穩定性。', 'stand'],
  ['示例刻度環', '隨身工具', '待核對刻度辨識度。', 'dial'],
  ['示例印章座', '桌面工具', '待核對相容尺寸。', 'holder'],
]
type Status = '生成中' | '已完成' | '生成中斷'
type Task = { id: number; name: string; product: number; status: Status; prompt: string; time: number; due?: number; resolved?: boolean; attempt: number }
type Panel = { kind: 'batch' } | { kind: 'item' | 'task'; id: number } | null
const prompt = '暖灰色工作桌，午後斜光，中央留白。'
function initialTasks(scene: number): Task[] {
  const now = Date.now()
  const base = { id: 1, name: '定位夾桌面情境', product: 0, prompt, attempt: 1, time: now - 42000 }
  if (!scene) return []
  const first: Task = scene === 1 ? { ...base, status: '生成中', due: now + 22000 } : { ...base, status: '生成中斷' }
  return [first, { ...base, id: 2, name: '印章座背景', product: 4, status: '已完成', time: now - 90000 }]
}
const clock = (n: number) => new Date(n).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })
function StatusIcon({ status }: { status: Status }) {
  return status === '生成中' ? <LoaderCircle className="blue animate-spin" /> : status === '生成中斷' ? <CircleAlert className="red" /> : <CheckCircle2 />
}
function Studio({ large = false }: { large?: boolean }) {
  return <div role="img" aria-label="暖灰展示台與午後斜光的示例背景" className={'studio ' + (large ? 'large' : '')}><i /></div>
}

function Dashboard({ scene }: { scene: number }) {
  const [approved, setApproved] = useState(scene !== 0)
  const [tasks, setTasks] = useState(() => initialTasks(scene))
  const [now, setNow] = useState(Date.now)
  const [panel, setPanel] = useState<Panel>(null)
  const [bucket, setBucket] = useState<number | null>(null)
  const [full, setFull] = useState(false)
  const [all, setAll] = useState(false)
  const [filter, setFilter] = useState('全部')
  const [expanded, setExpanded] = useState(false)
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState('')
  const active = tasks.filter(t => t.status === '生成中')
  useEffect(() => {
    if (!active.length) return
    const timer = window.setInterval(() => {
      const time = Date.now()
      setNow(time)
      setTasks(list => list.map(t => t.status === '生成中' && t.due && time >= t.due ? { ...t, status: '已完成', time } : t))
    }, 500)
    return () => clearInterval(timer)
  }, [active.length])
  function open(next: Panel) { setEdit(false); setPanel(next) }
  function jump(id: string) { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  function retry(task: Task, description: string) {
    const time = Date.now()
    const next = { ...task, id: Math.max(...tasks.map(t => t.id)) + 1, status: '生成中' as const, prompt: description, time, due: time + 9000, attempt: task.attempt + 1, resolved: false }
    setNow(time)
    setTasks(list => [next, ...list.map(t => t.id === task.id ? { ...t, resolved: true } : t)])
    open({ kind: 'task', id: next.id })
  }
  const blocked = tasks.filter(t => t.status === '生成中斷' && !t.resolved).sort((a,b) => a.time-b.time)
  const todos = blocked.map(t => ({ name: t.name, sub: '生成中斷 · 結果未確認', action: '查看原因', isError: true, onClick: () => open({ kind: 'task', id: t.id }) }))
  if (!approved) todos.push({ name: '首批來源待覆核', sub: '1 批 · 5 個 Kickstarter 專案', action: '核對來源', isError: false, onClick: () => open({ kind: 'batch' }) })
  const task = panel?.kind === 'task' ? tasks.find(t => t.id === panel.id) : undefined
  const item = panel?.kind === 'item' ? products[panel.id] : undefined
  const finished = tasks.filter(t => t.status !== '生成中').sort((a,b) => b.time-a.time)
  const shown = [...active, ...(all ? finished : finished.slice(0,5))].filter(t => !all || filter === '全部' || filter === t.status)
  const counts = [0, approved ? products.length : 0, 0]
  return <SidebarProvider><Sidebar variant="inset"><SidebarHeader><div className="brand"><Radar /><div><strong>海外產品雷達</strong><small>本機工作區</small></div></div></SidebarHeader>
    <SidebarContent><SidebarGroup><SidebarGroupLabel>工作區</SidebarGroupLabel><SidebarMenu>
      {[[LayoutDashboard,'狀態中心','top'],[ClipboardList,'待你處理','todo'],[GitBranch,'產品漏斗','funnel'],[ImageIcon,'素材任務','materials']].map(([Icon,label,id]) => {
        const NavIcon = Icon as typeof Radar
        return <SidebarMenuItem key={String(id)}><SidebarMenuButton isActive={id === 'top'} onClick={() => jump(String(id))}><NavIcon />{String(label)}</SidebarMenuButton></SidebarMenuItem>
      })}
    </SidebarMenu></SidebarGroup></SidebarContent></Sidebar>
    <SidebarInset className="min-w-0"><div id="top" /><Header><span className="text-sm text-muted-foreground">工作區　/　狀態中心</span><span className="demoTag">示例資料</span></Header>
      <main className="statusHome">
        <div className="heading"><h1>狀態中心</h1><span><i className="dot" />已連線 · {active.length ? active.length + ' 個任務執行中' : '目前沒有執行中的任務'}</span></div>
        <section id="todo" className="box"><h2><ClipboardList />待你處理 <em>{todos.length}</em></h2>
          {!todos.length && <p className="empty"><CheckCircle2 />目前沒有待你處理的事項</p>}
          {(expanded ? todos : todos.slice(0,5)).map(t => <div className="todoRow" key={t.name}><CircleAlert className={t.isError ? 'red' : 'amber'}/><div className="grow"><strong>{t.name}</strong><small>{t.sub}</small></div><Button size="sm" variant="outline" onClick={t.onClick}>{t.action}<ArrowRight /></Button></div>)}
          {todos.length > 5 && <Button variant="ghost" onClick={() => setExpanded(!expanded)}>{expanded ? '收起' : '展開其餘 ' + (todos.length-5) + ' 件'}</Button>}
        </section>
        <div className="columns"><section id="funnel" className="box"><h2><GitBranch />選品漏斗</h2>
          <div className="stage"><span className="g0">G0</span><strong>產品雷達</strong><span className="meta">第一輪初篩</span></div>
          {!approved && <button className="pendingLink" onClick={() => open({kind:'batch'})}>待覆核 1 批 / 5 個專案 <ChevronRight /></button>}
          <div className="buckets">{buckets.map((name,i) => <button key={name} aria-pressed={bucket===i} onClick={() => setBucket(bucket===i ? null : i)}><small>{name}</small><strong>{counts[i]}</strong><ChevronDown /></button>)}</div>
          {bucket!==null && <div className="items"><h3>{buckets[bucket]} · {counts[bucket]} 筆</h3>{counts[bucket] ? products.map((p,i) => <button key={p[0]} onClick={() => open({kind:'item',id:i})}><div><strong>{p[0]}</strong><small>{p[2]}</small></div><ChevronRight /></button>) : <p className="empty">目前沒有{buckets[bucket]}產品</p>}</div>}
          <button className="textAction" aria-expanded={full} onClick={() => setFull(!full)}>{full ? '收起完整流程' : '查看完整流程'}<ChevronDown /></button>
          {full && <ol className="stageList">{stages.slice(1).map((s,i) => <li key={s}>{s}<small>{i===0 ? '示例流程' : '尚未接入'}</small></li>)}</ol>}
        </section>
        <section id="materials" className="box"><h2><ImageIcon />AI 素材任務</h2>
          {all && <label className="filter">任務狀態 <select value={filter} onChange={e=>setFilter(e.target.value)}>{['全部','生成中','已完成','生成中斷'].map(s=><option key={s}>{s}</option>)}</select></label>}
          {shown.map(t => <button className="taskRow" key={t.id} onClick={()=>open({kind:'task',id:t.id})}>{t.status==='已完成' ? <Studio /> : <span className="thumb"><StatusIcon status={t.status}/></span>}<div className="grow"><strong>{t.name}</strong><small className={t.status==='生成中'?'blue':t.status==='生成中斷'&&!t.resolved?'red':''}>{t.status}{t.resolved?' · 已處理':''}{t.status==='生成中'?' · 已過 '+Math.max(0,Math.floor((now-t.time)/1000))+' 秒':' · '+clock(t.time)}</small></div><ChevronRight /></button>)}
          {!shown.length && <p className="empty"><ImageIcon />{tasks.length ? '沒有符合條件的任務' : '目前沒有素材任務'}</p>}
          {!!tasks.length && <button className="textAction" onClick={()=>{setAll(!all);setFilter('全部')}}>{all?'收起紀錄':'查看全部紀錄'}<ChevronDown /></button>}
        </section></div>
      </main>
    </SidebarInset>
    <Sheet open={!!panel} onOpenChange={v=>{if(!v)open(null)}}><SheetContent className="statusSheet w-full sm:max-w-lg">
      <SheetHeader><SheetTitle>{item?.[0] ?? task?.name ?? '首批來源覆核'}</SheetTitle><SheetDescription>{item?'G0 產品詳情':task?'背景生成任務 · 第 '+task.attempt+' 次':'1 批 · 5 個 Kickstarter 專案'}</SheetDescription></SheetHeader>
      <div className="sheetBody">
        {panel?.kind==='batch' && <>{products.map(p=><details key={p[0]}><summary>{p[0]}</summary><small>{p[1]}</small><p>{p[2]}</p><a href={'https://example.org/projects/'+p[3]} target="_blank" rel="noreferrer">查看 Kickstarter 原頁 <ExternalLink /></a></details>)}<Button onClick={()=>{setApproved(true);setBucket(1);open(null)}}>確認來源並執行示例初篩</Button></>}
        {item && <><h3>觀察 · {item[1]}</h3><p>{item[2]}</p><a href={'https://example.org/projects/'+item[3]} target="_blank" rel="noreferrer">查看來源 <ExternalLink /></a></>}
        {task && <><p className="taskState"><StatusIcon status={task.status}/>{task.status}{task.status==='生成中斷'?' · 結果未確認':''}</p>
          {task.status==='已完成' && <Studio large />}
          {task.status==='生成中' && <p>已過 {Math.max(0,Math.floor((now-task.time)/1000))} 秒，完成後會在這裡顯示背景。</p>}
          {task.status==='生成中斷' && <p>主機重啟後未能取回生成結果。{task.resolved?'這次中斷已處理。':'你可以重試，或略過這次。'}</p>}
          <h3>背景描述</h3>{edit?<textarea aria-label="背景描述" value={draft} onChange={e=>setDraft(e.target.value)} />:<p>{task.prompt}</p>}
          {task.status==='生成中斷'&&!task.resolved && <div className="actions"><Button disabled={edit&&!draft.trim()} onClick={()=>retry(task,edit?draft.trim():task.prompt)}>{edit?'送出新描述':'用原描述重試'}</Button>{!edit&&<Button variant="outline" onClick={()=>{setDraft(task.prompt);setEdit(true)}}>修改描述</Button>}<Button variant="ghost" onClick={()=>{setTasks(list=>list.map(t=>t.id===task.id?{...t,resolved:true}:t));open(null)}}>略過這次</Button></div>}
          <h3>關聯產品</h3><button className="textAction" onClick={()=>open({kind:'item',id:task.product})}>{products[task.product][0]}<ChevronRight /></button>
        </>}
      </div>
    </SheetContent></Sheet>
  </SidebarProvider>
}

export function StatusCenter() {
  const [scene,setScene]=useState(()=>Math.max(0,keys.indexOf(new URLSearchParams(location.search).get('variant')??'')))
  const [revision,setRevision]=useState(0)
  function select(i:number) {
    const next=(i+scenes.length)%scenes.length
    const url=new URL(location.href)
    url.searchParams.set('variant',keys[next])
    history.replaceState(null,'',url)
    setScene(next)
  }
  useEffect(()=>{
    document.title='狀態中心 · 可點擊草圖'
    const key=(event:KeyboardEvent)=>{
      if(document.querySelector('[role="dialog"]') || (event.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]'))return
      if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();select(scene+(event.key==='ArrowLeft'?-1:1))}
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[scene])
  return <><Dashboard key={scene+'-'+revision} scene={scene}/><nav className="scenarioBar" aria-label="驗收情境"><Activity /><span>驗收情境</span><button aria-label="上一個情境" onClick={()=>select(scene-1)}><ChevronLeft/></button>{scenes.map((name,i)=><button aria-pressed={scene===i} key={name} onClick={()=>select(i)}>{name}</button>)}<button aria-label="下一個情境" onClick={()=>select(scene+1)}><ChevronRight/></button><button aria-label="重設目前情境" title="重設目前情境" onClick={()=>setRevision(v=>v+1)}><RotateCcw/></button></nav></>
}
