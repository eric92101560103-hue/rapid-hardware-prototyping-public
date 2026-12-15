export type Brand = { color: string; logo: string; style: string; voice: string }
export type Brief = {
  audience: string
  claim: string
  copy: string
  price: string
  cta: string
  channel: string
  landing: string
}
export type SourceRow = {
  id: string
  title: string
  url: string
  imageUrl: string
  match: string
  kind: string
  note: string
  checkedAt: string
  facts: { name: string; value: string }[]
}
export type Entry = {
  id: string
  productId: string
  type: 'research' | 'asset' | 'selection'
  status: string
  error?: string
  name: string
  kind: 'product' | 'ad' | 'three-view'
  sources?: SourceRow[]
  choices?: Record<string, string>
  referenceId?: string
  referenceSource: string
  hasUpload: boolean
  facts?: Record<string, { value: string; url: string }>
  version: string
  change: string
  parentId: string | null
  prompt: string
  brand: Brand
  brief: Brief
  approvedAt?: string
  previousApproval?: { at: string; purpose: string }
  purpose: string
  createdAt: string
  handoff?: { claim: string; channel: string; landing: string }
}
export type CreativeView = { brand: Partial<Brand>; entries: Entry[] }
export async function creativeRequest<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    '/api/creative' + path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
  )
  const data = await res.json()
  if (!res.ok) throw Error(data.message || '素材工作未完成。')
  return data
}
