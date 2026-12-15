import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter, useLocation } from '@tanstack/react-router'
import { type ColumnDef } from '@tanstack/react-table'
import { ArrowUpRight, CircleHelp, Download, Ellipsis, Plus, Upload } from 'lucide-react'
import { AppSidebar } from '@/components/layout/app-sidebar'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'
import { LayoutProvider } from '@/context/layout-provider'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { DataTableColumnHeader } from '@/components/data-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { TasksTable, type RadarRow } from '@/features/tasks/components/tasks-table'
import { PilotReview, SourceLink } from '@/features/tasks/pilot-review'
import { AdCreative } from '@/features/ad-creative/ad-creative'
import { STATUS, RUN, SOURCE, showTime, readRadar, startRun, finishRun, applyDecision, importWorkspace, confirmPilot, type RadarState } from './radar-api'
import { StatusDashboard } from './features/status-center/dashboard'
import { ResearchPanel, ResearchControls } from './features/status-center/research-panel'
import { ResearchTime } from './features/status-center/research-time'
import { PhotoDetail, Thumbnail } from './features/status-center/product-photo'
import { GateDetail } from './features/status-center/gate-workspace'
import { useLiveData } from './features/status-center/use-live-data'
import { createJob } from './radar-api'
import '@/styles/index.css'

type Detail =
  | { kind: 'item' | 'run'; id: string }
  | { kind: 'new' | 'help' | 'import' | 'batch' }
  | { kind: 'verify'; ids: string[]; onStarted: () => void }

const pages = {
  '/': { title: '狀態中心', description: '查看工作區待辦、選品漏斗與素材任務。' },
  '/products': { title: '產品漏斗', description: '篩選產品狀態，或開啟產品卡核對判定依據。' },
  '/runs': { title: '研究任務', description: '回查每批任務的範圍、搜尋詞和來源結果。' },
  '/observe': { title: '觀察', description: '查看需要補證或需要確認是否重複的線索。' },
  '/archive': { title: '封存', description: '核對封存條件，或將題目重開為觀察。' },
  '/ad-creative': { title: '廣告素材', description: '選取產品，製作品牌素材並審核對外使用的版本。' },
} as const
type Page = keyof typeof pages
const options = (record: Record<string, string>) => Object.entries(record).map(([value, label]) => ({ value, label }))
const productFilters = options(STATUS)
const runFilters = options(RUN)
const toneClass = {
  warn: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-700/70 dark:bg-emerald-950/60 dark:text-emerald-200',
}

function StatusBadge({ label, tone }: { label: string; tone?: RadarRow['statusTone'] }) {
  return <Badge variant='outline' className={tone ? toneClass[tone] : 'bg-muted text-muted-foreground'}>{label}</Badge>
}

function columnsFor(labels: Record<string, string>, open: (id: string) => void, allowSelection: boolean): ColumnDef<RadarRow>[] {
  // Selection pattern from the upstream Tasks columns, with review-gate eligibility.
  const select: ColumnDef<RadarRow> = {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && 'indeterminate')}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(Boolean(value))}
        aria-label='選取此頁候選'
        className='translate-y-[2px]'
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        disabled={!row.getCanSelect()}
        onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
        aria-label={'選取 ' + row.original.title}
        className='translate-y-[2px]'
      />
    ),
    enableSorting: false,
    enableHiding: false,
  }
  return [
    ...(allowSelection ? [select] : []),
    { accessorKey: 'id', header: ({ column }) => <DataTableColumnHeader column={column} title='編號' />, enableHiding: false, cell: ({ row }) => <span className='text-muted-foreground font-mono text-xs'>{row.original.id}</span> },
    {
      accessorKey: 'title',
      header: ({ column }) => <DataTableColumnHeader column={column} title='名稱' />,
      enableHiding: false,
      cell: ({ row }) => (
        <div className='min-w-44 whitespace-normal'>
          <button type='button' className='flex items-center gap-2 text-start font-medium hover:underline' onClick={() => open(row.original.id)}><Thumbnail photo={row.original.photo}/>{row.original.title}</button>
          <p className='text-muted-foreground text-xs'>{row.original.description}</p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: ({ column }) => <DataTableColumnHeader column={column} title='狀態' />,
      filterFn: (row, id, value: string[]) => value.includes(row.getValue(id)),
      cell: ({ row }) => (
        <div className='flex flex-wrap gap-1'>
          <StatusBadge label={labels[row.original.status]} tone={row.original.statusTone} />
          {row.original.flag && <StatusBadge label={row.original.flag} tone='warn' />}
        </div>
      ),
    },
    {
      accessorKey: 'source',
      header: ({ column }) => <DataTableColumnHeader column={column} title='來源紀錄' />,
      cell: ({ row }) => <span className='text-muted-foreground text-xs'>{row.original.source}</span>,
    },
    {
      id: 'actions',
      enableHiding: false,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant='ghost' size='icon' aria-label={'開啟選單 ' + row.original.title}><Ellipsis /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align='end'><DropdownMenuItem onSelect={() => open(row.original.id)}>查看詳情 <ArrowUpRight /></DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ]
}

function Radar() {
  const path = useLocation({ select: (location) => location.pathname }) as Page
  const live = useLiveData<RadarState>(readRadar, {workspace:{id:''}, items:[], runs:[], decisions:[], evidence:[]}, path === '/' || path === '/runs')
  const { data: state, refresh } = live
  const [bucket,setBucket] = useState<import('./radar-api').ItemStatus|null>(null)
  const [scene, setScene] = useState('')
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [excludeApp, setExcludeApp] = useState(true)
  const [backup, setBackup] = useState<File | null>(null)
  const saving = useRef(false)

  const [detail, setDetail] = useState<Detail | null>(null)
  const [category, setCategory] = useState('小店／市集工具')

  const { title, description } = pages[path]
  const isRuns = path === '/runs'
  const pilot = state.pilot
  const allowSelection = path === '/products' || (!pilot && path === '/')
  const candidates = state.items.filter((item) => item.status === 'candidate')
  const reviews = state.items.filter((item) => item.status === 'review')

  const products = path === '/' ? [...reviews, ...candidates]
    : path === '/archive' ? state.items.filter((item) => item.status === 'archive')
    : path === '/observe' ? state.items.filter((item) => item.status === 'observe')
    : state.items
  const rows: RadarRow[] = isRuns ? state.runs.slice().reverse().map((run) => ({
    id: run.id, title: run.scope.stage ? '第二輪海外付費查證' : run.scope.category,
    description: run.scope.market + ' · ' + showTime(run.createdAt), status: run.status,
    source: run.sources.filter((entry) => entry.state !== 'pending').length + '／' + run.sources.length + ' 筆',
    statusTone: run.status === 'partial' ? 'warn' : run.status === 'done' ? 'success' : undefined,
  })) : products.map((item) => ({
    id: item.id, title: item.name, photo:item.photo, description: item.use, status: item.status,
    source: item.runs.join('、'), selectable: item.status === 'candidate',
    flag: item.duplicate ? '可能重複' : undefined,
    statusTone: item.status === 'observe' ? 'warn' : item.status === 'approved' ? 'success' : undefined,
  }))
  const openRun = (id: string) => { setProblem(''); setDetail({ kind: 'run', id }) }
  const openItem = (id: string) => { setScene(''); setProblem(''); setDetail({ kind: 'item', id }) }
  const columns = useMemo(() => columnsFor(isRuns ? RUN : STATUS, (id) => setDetail({ kind: isRuns ? 'run' : 'item', id }), allowSelection), [isRuns, allowSelection])

  async function perform<T>(work: () => Promise<T>, message: string, next?: (result: T) => void) {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setProblem('')
    try {
      const result = await work()
      setNotice(message)
      next?.(result)
      await refresh().catch(()=>{})
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '操作失敗，請重試。')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  function begin(stage: 0 | 1) {
    const selection = detail?.kind === 'verify' ? detail : null
    if (stage && !selection?.ids.length) return
    const scope = stage === 1
      ? { stage, category: '所選候選', market: '美國', window: '近 90 天', sources: ['美國成交'], exclusions: [], itemIds: selection!.ids }
      : { stage, category, market: '美國＋台灣替代品', window: '近 90 天', sources: ['Kickstarter', '美國零售', '台灣通路'], exclusions: excludeApp ? ['requires-phone-app'] : [] }
    void perform(() => startRun(scope), pilot ? '已啟動正式 G1 查證。' : '已啟動模擬任務。', result => {
      selection?.onStarted()
      openRun(result.id)
    })
  }
  const item = detail?.kind === 'item' ? state.items.find((row) => row.id === detail.id) : undefined
  const run = detail?.kind === 'run' ? state.runs.find((row) => row.id === detail.id) : undefined
  const duplicate = item && state.items.find((row) => row.id === item.duplicate)
  const logs = item ? state.decisions.filter(entry => entry.productId === item.id) : []
  const evidence = item ? state.evidence.filter(entry => entry.productId === item.id) : []
  const screening = logs.filter(entry => ['screen', 'rescreen'].includes(entry.action) && !entry.originalProductId)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt)).at(-1)
  const sourcesById = new Map(state.runs.flatMap(task => task.sources.map(source => [
    source.id, { source, task },
  ] as const)))
  function trace(sourceId: string) {
    const result = sourcesById.get(sourceId)
    if (!result) return null
    return <button className='underline underline-offset-4' onClick={() => openRun(result.task.id)}>
      {result.source.name} · {result.source.query ?? '待執行'}
    </button>
  }
  const sheetTitle = detail?.kind === 'batch' ? '核對來源' : item?.name ?? (run ? (pilot ? (run.scope.stage ? 'G1 海外付費查證' : 'G0 研究任務') : run.id + ' · ' + (run.scope.stage ? '第二輪查證' : '研究任務')) : detail?.kind === 'verify' ? '確認第二輪查證' : detail?.kind === 'help' ? '試走流程' : detail?.kind === 'import' ? '還原工作區' : '確認研究範圍')

  return (
    <LayoutProvider>
      <SidebarProvider>
        <AppSidebar home={path === '/'} />
        <SidebarInset className='@container/content min-w-0'>
          <Header fixed className='bg-background/95'>
            <span className='text-muted-foreground text-sm'>{title}</span>
            <div className='ms-auto flex items-center gap-2'>
              {state.workspace.id && <Badge variant='secondary'>{pilot ? '正式工作區' : '虛構資料'}</Badge>}
              {!pilot && path !== '/ad-creative' && <Button variant='ghost' size='sm' onClick={() => setDetail({ kind: 'help' })}><CircleHelp /> 試走流程</Button>}
            </div>
          </Header>
          <Main className='flex min-w-0 flex-1 flex-col gap-4 sm:gap-6'>
            <div className='flex flex-wrap items-end justify-between gap-3'>
              {path !== '/' && <div><h1 className='text-2xl font-bold tracking-tight'>{title}</h1><p className='text-muted-foreground text-sm'>{description}</p></div>}
              {path !== '/ad-creative' && <div className='flex flex-wrap gap-2'>
                <Button asChild variant='outline'><a href='/api/workspace/export' download><Download /> 匯出</a></Button>
                <Button variant='outline' onClick={() => { setBackup(null); setDetail({ kind: 'import' }) }}><Upload /> 還原</Button>
                {state.workspace.id && !pilot && <Button onClick={() => setDetail({ kind: 'new' })}><Plus /> 啟動研究任務</Button>}
              </div>}
            </div>
            {pilot && isRuns && <ResearchPanel state={state} refresh={refresh} openRun={openRun} openItem={openItem}/>}
            {path === '/' && <StatusDashboard bucket={bucket} setBucket={setBucket} state={state} checked={live.checked} error={live.error} refresh={refresh}
              openItem={openItem} openRun={openRun} reviewBatch={()=>setDetail({kind:'batch'})} />}
            {path !== '/' && live.error && <p role='alert'>工作區讀取失敗 <Button onClick={()=>void refresh().catch(()=>{})}>重試讀取</Button></p>}
            {notice && <p role='status' className='bg-muted rounded-md px-3 py-2 text-sm'>{notice}</p>}{problem && !detail && <p role='alert' className='border-destructive/50 rounded-md border px-3 py-2 text-sm'>{problem} <button className='underline' onClick={() => void refresh().then(() => setProblem('')).catch(error => setProblem(error.message))}>重試讀取</button></p>}
            {path === '/ad-creative' ? <AdCreative /> : path !== '/' && <TasksTable
              key={path}
              data={rows}
              columns={columns}
              statuses={isRuns ? runFilters : productFilters}
              onVerify={allowSelection ? (ids, onStarted) => setDetail({ kind: 'verify', ids, onStarted }) : undefined}
            />}
          </Main>
        </SidebarInset>
        <Sheet open={detail !== null} onOpenChange={(open) => { if (!open) setDetail(null) }}>
          <SheetContent className='w-full gap-0 sm:max-w-xl' onOpenAutoFocus={e=>{if(item){e.preventDefault();document.getElementById('product-review-title')?.focus()}}}>
            <SheetHeader className='border-b pr-12'>
              <SheetTitle><span id="product-review-title" tabIndex={-1}>{sheetTitle}</span></SheetTitle>
              <SheetDescription>{item?.use ?? (pilot ? '正式工作區' : '介面草圖 · 使用虛構資料')}</SheetDescription>
            </SheetHeader>
            <div className='min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 text-sm'>
              {detail?.kind === 'batch' && pilot && <PilotReview batch={pilot} busy={busy} onOpenRun={openRun}
                onConfirm={() => void perform(() => confirmPilot(pilot.id), '已確認來源並完成 G0 初篩。', () => {setBucket('observe');setDetail(null)})} />}
              {detail?.kind === 'help' && <ol className='list-decimal space-y-3 pl-5'>
                <li>啟動研究任務，確認範圍後選「模擬完成」或「模擬部分完成」。</li>
                <li>從產品漏斗勾選第一輪候選，使用底部的批次工具列啟動第二輪。</li>
                <li>模擬查證完成，開啟產品卡核對來源，再核准或退回補證。</li>
                <li>到「觀察」處理可能重複，或到「封存」核對原因、重開題目。</li>
              </ol>}
              {detail?.kind === 'new' && <>
                <label className='flex flex-col gap-2 font-medium'>品類
                  <select value={category} onChange={(event) => setCategory(event.target.value)} className='bg-background rounded-md border px-3 py-2 font-normal'>
                    <option>小店／市集工具</option><option>桌面／隨身小物</option>
                  </select>
                </label>
                <p>美國 Kickstarter、零售通路及台灣替代品 · 近 90 天</p><label className='flex items-center gap-2'><input type='checkbox' checked={excludeApp} onChange={event => setExcludeApp(event.target.checked)} /> 封存須搭配手機 App 的產品</label>
              </>}
              {problem && <p role='alert' className='border-destructive/50 rounded-md border p-3'>{problem}</p>}
              {detail?.kind === 'import' && <label className='block space-y-2'>匯入已匯出的 JSON 檔案（限空白工作區）<input className='block' type='file' accept='.json,application/json' onChange={event => setBackup(event.target.files?.[0] ?? null)} /></label>}
              {detail?.kind === 'verify' && <>
                <ul className='list-disc space-y-1 pl-5'>{candidates.filter((row) => detail.ids.includes(row.id)).map((row) => <li key={row.id}>{row.name}</li>)}</ul>
                <p>{pilot ? '海外付費查證' : '美國成交資料'} · 近 90 天</p>
              </>}
              {run && <>
                {run.scope.research && <><p>{run.scope.keywords} · 上限 {run.scope.limit} 筆 · 排除 {run.scope.exclusions.join('、') || '無'}</p><p>累計執行 <ResearchTime run={run}/></p><ResearchControls key={run.id} run={run} refresh={refresh} markets={state.researchMarkets || {}} onStarted={openRun}/>
                  <details><summary>任務歷程</summary>{run.events?.map((e,i)=><p key={i}>{showTime(e.at)} · {e.actor==='agent'?'Agent':'本機使用者'} · {e.note}</p>)}</details></>}
                <StatusBadge label={RUN[run.status]} tone={run.status === 'partial' ? 'warn' : run.status === 'done' ? 'success' : undefined} />
                <div><p>{pilot ? (run.scope.stage ? 'Agent 付費查證' : 'Agent 初篩') : '示範 Agent'} · {run.scope.market} · {run.scope.category} · {run.dateRange?.join(' 至 ') ?? run.scope.window}</p><p className='text-muted-foreground'>{pilot ? '研究紀錄' : '啟動時間'} {showTime(run.createdAt)}</p>{!run.scope.research && run.scope.exclusions.length > 0 && <p>本批硬性條件：封存須搭配手機 App 的產品</p>}</div>
                <section className='space-y-2'>
                  <h3 className='font-semibold'>查詢與來源紀錄</h3>
                  {run.sources.map((source) => <article className='space-y-1 rounded-md border p-3' key={source.id}>
                    <div className='flex flex-wrap items-center justify-between gap-2'><strong>{source.itemName ? source.itemName + ' · ' : ''}{source.name}</strong><StatusBadge label={SOURCE[source.state]} tone={source.state === 'blocked' ? 'warn' : undefined} /></div>
                    <p className='text-muted-foreground'>查詢 {source.query ?? '待執行'}</p>{source.checkedAt && <p className='text-muted-foreground'>{source.state === 'unsearched' ? '紀錄時間' : '查核時間'} {showTime(source.checkedAt)}</p>}<p>{source.note}</p>
                    {source.url && <SourceLink url={source.url} />}
                    {!!source.searches?.length && <details><summary>實際查詢與查閱網址（{source.searches.length}）</summary><ul className="break-all">{source.searches.map(q=><li key={q}>{q}</li>)}</ul></details>}
                  </article>)}
                </section>
                <section className='space-y-2'>
                  <h3 className='font-semibold'>關聯產品</h3>
                  {state.items.filter((row) => row.runs.includes(run.id)).map((row) => <button key={row.id} className='block underline underline-offset-4' onClick={() => openItem(row.id)}>{row.name}</button>)}
                </section>
              </>}
              {item && <>
                {!item.program && <PhotoDetail item={item}/>}
                {item.program && <div className="gateWorkspace"><GateDetail key={item.id} item={item} state={state} refresh={refresh}/></div>}
                {item.prototypeFitNote && <section className='space-y-1 rounded-md border p-3'>
                  <h3 className='font-semibold'>G0 打樣尺寸</h3>
                  <p>{item.prototypeFitNote}</p>
                </section>}
                {item.reviewRunId && <section className='space-y-2 rounded-md border p-3'>
                  <h3 className='font-semibold'>最近一次 G1 付費證據</h3>
                  {evidence.filter(entry => sourcesById.get(entry.sourceQueryId)?.task.id === item.reviewRunId).map(entry =>
                    <div key={entry.id}><p>{entry.note}</p>{entry.url && <SourceLink url={entry.url}/>}</div>)}
                  <h4>Agent 判斷</h4><p>{item.judgment}</p>
                  {item.verificationGap && <><h4>G1 待補資料</h4><p>{item.verificationGap}</p></>}
                </section>}
                <div className='space-y-2'><StatusBadge label={STATUS[item.status]} />{item.category && <Badge className='ms-2' variant='outline'>{item.category}</Badge>}<p>{item.reason}</p></div>
                <form className='space-y-2 rounded-md border p-3' onSubmit={e=>{e.preventDefault();void perform(()=>createJob(scene,item.id),'已建立背景生成任務。',()=>{setScene('');setDetail(null)})}}>
                  <label className='block'>產品背景描述<input className='mt-1 block w-full rounded border p-2' maxLength={300} value={scene} onChange={e=>setScene(e.target.value)} /></label>
                  <Button disabled={busy||!scene.trim()} size='sm' variant='outline'>建立產品背景生成任務</Button>
                </form>
                {item.why && <section className='space-y-1'><h3 className='font-semibold'>可能的付費動機</h3><p>{item.why}</p></section>}
                {item.gap && item.gap !== item.reason && <section className='space-y-1'><h3 className='font-semibold'>待補證據</h3><p>{item.gap}</p></section>}
                <section className='space-y-2'><h3 className='font-semibold'>初篩判定</h3><p>{screening?.reason}</p>
                  <dl className='space-y-2 rounded-md border p-3'>{['海外交易訊號', '台灣切入假設', '製作路徑'].map((label, index) => <div key={label}><dt className='font-medium'>{label}</dt><dd className='text-muted-foreground'>{item.gates[index]}</dd></div>)}</dl>
                </section>
                {!item.reviewRunId && item.judgment && <section className='space-y-1'><h3 className='font-semibold'>第二輪查證</h3><p>{item.judgment}</p>{item.verificationGap && <><h4>G1 待補資料</h4><p>{item.verificationGap}</p></>}</section>}
                {evidence.length > 0 && <section className='space-y-2'><h3 className='font-semibold'>證據明細</h3>
                  {evidence.map(entry => <article key={entry.id} className='rounded-md border p-3'>
                    {entry.originalProductName && <p className='text-muted-foreground'>原始產品 {entry.originalProductName}</p>}
                    <p>{entry.note}</p>{trace(entry.sourceQueryId)}
                    {entry.url && <div><SourceLink url={entry.url} /></div>}
                    <p className='text-muted-foreground'>{showTime(entry.observedAt)}</p>
                  </article>)}
                </section>}
                <section className='space-y-2'><h3 className='font-semibold'>來源任務</h3>
                  {state.runs.filter((entry) => item.runs.includes(entry.id)).map((entry) => <button key={entry.id} className='block underline underline-offset-4' onClick={() => openRun(entry.id)}>{entry.id} · {entry.scope.stage ? '第二輪查證' : entry.scope.category}</button>)}
                </section>
                {logs.length > 0 && <section className='space-y-2'><h3 className='font-semibold'>決策紀錄</h3>
                  {logs.map(decision => <article key={decision.id} className='space-y-1 rounded-md border p-3'>
                    <p className='text-muted-foreground'>{showTime(decision.createdAt)} · {decision.actor === 'agent' ? 'Agent' : '本機使用者'}{decision.originalProductName && ' · 原始產品 ' + decision.originalProductName}</p>
                    <p>{decision.reason}</p>
                    {evidence.filter(entry => decision.evidenceIds.includes(entry.id)).map(entry => <div key={entry.id} className='border-s ps-3'>
                      <p>{entry.note}</p>{trace(entry.sourceQueryId)}
                    </div>)}
                  </article>)}
                </section>}
                {duplicate && <section className='space-y-2 rounded-md border p-3'>
                  <h3 className='font-semibold'>可能重複</h3>
                  <button className='underline underline-offset-4' onClick={() => openItem(duplicate.id)}>{duplicate.name}</button>
                  <p className='text-muted-foreground'>{duplicate.use}</p>
                  <div className='flex flex-wrap gap-2'>
                    <Button size='sm' variant='outline' disabled={busy} onClick={() => void perform(() => applyDecision(item.id, 'keep'), '已保留兩張卡。')}>保留兩張卡</Button>
                    <Button size='sm' disabled={busy} onClick={() => void perform(() => applyDecision(item.id, 'merge'), '已合併來源。', result => openItem(result.id))}>合併來源</Button>
                  </div>
                </section>}
              </>}
            </div>
            {(detail?.kind === 'new' || detail?.kind === 'verify' || detail?.kind === 'import' || run?.status === 'running' || item) && (
              <SheetFooter className='border-t sm:flex-row sm:justify-end'>
                {detail?.kind === 'new' && <Button disabled={busy} onClick={() => begin(0)}>確認並啟動</Button>}
                {detail?.kind === 'verify' && <Button disabled={busy} onClick={() => begin(1)}>確認並啟動</Button>}
                {detail?.kind === 'import' && <Button disabled={busy || !backup} onClick={() => { if (backup) void perform(async () => importWorkspace(JSON.parse(await backup.text())), '工作區已還原。', () => setDetail(null)) }}>確認還原</Button>}
                {!pilot && run?.status === 'running' && <>
                  {run.scope.stage === 0 && <Button variant='outline' disabled={busy} onClick={() => void perform(() => finishRun(run.id, true), '部分完成，可回查未能查的來源。')}>模擬部分完成</Button>}
                  <Button disabled={busy} onClick={() => void perform(() => finishRun(run.id, false), run.scope.stage ? '第二輪已完成，等待人工核准。' : '初篩已完成。')}>模擬完成</Button>
                </>}
                {item?.status === 'review' && <>
                  <Button variant='outline' disabled={busy} onClick={() => void perform(() => applyDecision(item.id, 'more'), '已退回補證。')}>退回補證</Button>
                  <Button disabled={busy} onClick={() => void perform(() => applyDecision(item.id, 'approve'), '已核准第二輪。')}>核准第二輪</Button>
                </>}
                {item && item.status !== 'archive' && <Button variant='outline' disabled={busy} onClick={()=>void perform(()=>applyDecision(item.id,'archive'),'已手動封存，可從封存清單重開。')}>手動封存</Button>}
                {item?.status === 'archive' && <Button disabled={busy} onClick={() => void perform(() => applyDecision(item.id, 'reopen'), '已重開為觀察。')}>重開為觀察</Button>}
              </SheetFooter>
            )}
          </SheetContent>
        </Sheet>
      </SidebarProvider>
    </LayoutProvider>
  )
}

// Memory routing lets the compiled prototype open directly as file://.
const prototypeMode = import.meta.env.MODE === 'status-prototype'
const Prototype = prototypeMode
  ? lazy(() => import('./features/status-prototype/status-center').then(module => ({ default: module.StatusCenter })))
  : Radar
const root = createRootRoute({ component: prototypeMode ? () => <Suspense fallback={null}><Prototype /></Suspense> : Radar })
const routes = (Object.keys(pages) as Page[]).map((path) => createRoute({ path, getParentRoute: () => root }))
const router = createRouter({ origin: 'http://localhost', routeTree: root.addChildren(routes), history: createMemoryHistory({ initialEntries: ['/'] }) })
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />)
