export const STATUS = {
  candidate: '第一輪候選', observe: '觀察', archive: '封存',
  checking: '第二輪查證中', review: '第二輪待核准', approved: '第二輪通過',
} as const
export const RUN = { running: '執行中', done: '已完成', partial: '部分完成' } as const
export const SOURCE = { pending: '尚未查', unsearched: '待補查', found: '查過・有結果', empty: '查過・沒有結果', blocked: '未能查' } as const
export const showTime = (time: string) => time.length===10 ? time : new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' }).format(new Date(time))

export type ItemStatus = keyof typeof STATUS
export type RunStatus = keyof typeof RUN
export type Source = {
  searches?:string[]
  productId?: string
  verdict?: 'candidate'|'observe'|'archive'
  screenReason?: string
  attempts?: {note:string;checkedAt:string;url?:string}[]
  id: string
  name: string
  query: string | null
  state: keyof typeof SOURCE
  note: string | null
  checkedAt: string | null
  url?: string | null
  itemName?: string
}
export type Product = {
  key?: string
  photo?: ProductPhoto
  createdAt: string
  updatedAt: string
  id: string
  name: string
  use: string
  status: ItemStatus
  reason: string
  gates: string[]
  runs: string[]
  duplicateSince?: string
  duplicate: string | null
  reviewRunId?: string
  prototypeFitNote?: string
  program?: {batch:string; configuration:string; supplemental?:boolean; studies?:GateReport[]; references?:GateSource[]}
  verificationGap?: string
  judgment?: string
  category?: string
  why?: string
  gap?: string
}
export type Scope = {
  research?: boolean
  days?: number
  limit?: number
  keywords?: string
  stage: 0 | 1
  category: string
  market: string
  window: string
  sources: string[]
  exclusions: string[]
  itemIds?: string[]
}
export type ResearchRun = {
  events?:{actor:string;note:string;at:string}[]
  id: string
  scope: Scope
  createdAt: string
  completedAt?: string
  status: RunStatus
  sources: Source[]
  dateRange?: [string, string]
}
export type Decision = {
  gate?: {stage:number; status:GateStatus; configuration:string; report?:GateReport; source?:GateSource}
  id: string
  productId: string
  originalProductId?: string
  originalProductName?: string
  actor: 'agent' | 'local-user'
  reason: string
  evidenceIds: string[]
  createdAt: string
  action: string
}
export type GateStatus = 'running' | 'passed' | 'review' | 'needs-evidence'
export type GateSource = {label:string; url:string}
export type Costs = {batch:number; price:number; variable:number; cac:number; fixed:number; prepayment:number; refundReserve:number; downsideLoss:number}
export type GateReport = {stage:number; verdict:'pass'|'review'; summary:string; detail:string; sources:GateSource[]; economics?:Costs}
export type Evidence = {
  id: string
  productId: string
  sourceQueryId: string
  note: string
  observedAt: string
  url?: string
  originalProductName?: string
}
export type RadarState = {
  researchMarkets?:Record<string,string[]>
  workspace: { id: string }
  items: Product[]
  runs: ResearchRun[]
  decisions: Decision[]
  evidence: Evidence[]
  pilot?: PilotBatch
  gatePolicy?: {batch:string;target:number;leads:number;cash:number;loss:number}
}
export type PilotBatch = {
  id: string
  runId: string | null
  window: [string, string]
  items: {
    id: string
    name: string
    category: string
    use: string
    why: string
    opportunity: string
    opportunityHypothesis?: {audience?:string}
    making: string
    gap: string
    sources: Omit<Source, 'id' | 'itemName'>[]
  }[]
}
type Snapshot = Omit<RadarState, 'items'> & { products: Product[] }

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch('/api' + path, body === undefined ? {signal: AbortSignal.timeout(12000)} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!response.ok) {
    const error = await response.json() as { message?: string }
    throw new Error(error.message ?? '操作失敗，請重試。')
  }
  return await response.json() as T
}

export async function readRadar(): Promise<RadarState> {
  const { products, ...data } = await request<Snapshot>('/radar')
  return { ...data, items: products }
}

export const startRun = (scope: Scope) => request<{ id: string }>('/runs', scope)
export type ProductPhoto = {url:string;sourceUrl:string;alt:string}
export type ResearchInput = Pick<Scope,'category'|'market'|'sources'|'exclusions'> & {days:number;limit:number;keywords:string}
export const startResearch = (scope:ResearchInput) => request<{id:string}>('/research',scope)
export const stopResearch = (id:string) => request<{id:string}>('/research/'+id+'/stop',{})
export const retryResearch = (id:string,platform:string,url:string) => request<{id:string}>('/research/'+id+'/retry',{platform,url})
export const confirmPilot = (batchId: string) => request<{ id: string }>('/pilot/confirm', { batchId })
export const finishRun = (id: string, partial: boolean) => request<{ id: string }>('/runs/' + id + '/finish', { partial })
export const applyDecision = (id: string, action: string) => request<{ id: string }>('/products/' + id + '/actions', { action })
export const resolveGate = (id:string, input:{stage:number;previous:string;action:'approve'|'return';note:string;source?:GateSource}) =>
  request<{id:string}>(`/products/${id}/gate`, input)
export const submitStudy = (id:string,stage:number,previous:string|null) =>
  request<{id:string}>(`/products/${id}/gate`, {action:'submit-study',stage,previous})
export const importWorkspace = (data: unknown) => request<{ id: string }>('/workspace/import', data)
export const readAdBackgroundStatus = () => request<{ enabled: boolean }>('/ad-background')
export const generateAdBackground = (scene: string) => request<{ image: string; model: string }>('/ad-background', { scene })
export type BackgroundJob = {
  id: string; productId: string | null; previousId: string | null; scene: string; name: string
  status: 'running' | 'done' | 'failed' | 'interrupted'; createdAt: string; endedAt: string | null
  error: string | null; model: string | null; resolved: boolean
}
export const readJobs = () => request<BackgroundJob[]>('/background-jobs')
export const createJob = (scene: string, productId: string | null = null) => request<{id: string}>('/background-jobs', {scene, productId})
export const retryJob = (id: string, scene: string) => request<{id: string}>(`/background-jobs/${id}/retry`, {scene})
export const dismissJob = (id: string) => request<{id: string}>(`/background-jobs/${id}/dismiss`, {})
export const imageUrl = (id: string) => `/api/background-jobs/${id}/image`
