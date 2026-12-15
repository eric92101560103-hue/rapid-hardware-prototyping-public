import { RadarError } from './domain.mjs'
import { validImage } from './jpeg.mjs'
import { approvedPng } from './creative-png.mjs'

export function preserveLegacyApproval(entry) {
  entry.previousApproval = { at: entry.approvedAt, purpose: entry.purpose, handoff: entry.handoff }
  delete entry.approvedAt
  delete entry.handoff
}

export function exportCreatives(rows, store) {
  return (rows || []).map((r) =>
    r.type === 'asset' && r.status === 'done'
      ? {
          ...r,
          image: Buffer.from(store.getImage(r.id)).toString('base64'),
          ...(r.approvedAt && {
            png: Buffer.from(store.getImage(r.id + '.approved')).toString('base64'),
          }),
        }
      : r
  )
}
const string = (v) => typeof v === 'string'
const object = (v) => v && typeof v === 'object' && !Array.isArray(v)
const url = (v) => string(v) && URL.canParse(v) && new URL(v).protocol === 'https:'
const fields = (v, keys) => object(v) && keys.every((k) => string(v[k]))
const validFacts = (v) =>
  object(v) && Object.values(v).every((f) => object(f) && string(f.value) && url(f.url))
const validBrand = (v) => fields(v, ['color', 'logo', 'style', 'voice'])
function validRow(r, productIds) {
  if (r.type === 'brand') return validBrand(r.brand)
  if (!productIds.has(r.productId)) return false
  if (r.type === 'selection') return validFacts(r.facts) && object(r.choices)
  if (!['running', 'failed', 'done'].includes(r.status)) return false
  if (r.type === 'research')
    return (
      Array.isArray(r.sources) &&
      r.sources.every(
        (s) =>
          fields(s, ['id', 'title', 'kind', 'match', 'note', 'checkedAt']) &&
          Number.isFinite(Date.parse(s.checkedAt)) &&
          url(s.url) &&
          (!s.imageUrl || url(s.imageUrl)) &&
          Array.isArray(s.facts) &&
          s.facts.every((f) => fields(f, ['name', 'value']))
      )
    )
  return (
    r.type === 'asset' &&
    ['product', 'ad', 'three-view'].includes(r.kind) &&
    validBrand(r.brand) &&
    validFacts(r.facts) &&
    fields(r, ['name', 'prompt', 'purpose', 'version']) &&
    fields(r.brief, ['audience', 'claim', 'cta', 'channel', 'landing', 'price']) &&
    (!r.referenceUrl || url(r.referenceUrl)) &&
    (!r.referenceSource || url(r.referenceSource)) &&
    (!r.handoff || url(r.handoff.landing)) &&
    (r.status !== 'done' || validImage(r.image))
  )
}
export function restoreCreatives(input, store) {
  const rows = input.creatives ?? []
  const ids = new Set()
  const productIds = new Set(input.products.map((p) => p.id))
  if (!Array.isArray(rows)) throw new RadarError(400, '素材備份格式無效。')
  return rows.map((r) => {
    if (
      !object(r) ||
      !string(r.id) ||
      !/^[a-f0-9-]{36}$/i.test(r.id) ||
      ids.has(r.id) ||
      !validRow(r, productIds)
    )
      throw new RadarError(400, '素材版本、來源或圖片無效。')
    ids.add(r.id)
    const { image, png, ...entry } = r
    if (entry.type === 'asset' && entry.status === 'done' && entry.approvedAt && png === undefined)
      preserveLegacyApproval(entry)
    if (entry.approvedAt) {
      const bytes = approvedPng(png, entry.kind)
      if (!bytes || entry.type !== 'asset' || entry.status !== 'done')
        throw new RadarError(400, '核准素材缺少符合尺寸的 PNG。')
      store.putImage(entry.id + '.approved', bytes)
    }
    if (r.type === 'asset' && r.status === 'done')
      store.putImage(r.id, Buffer.from(image, 'base64'))
    if (entry.status === 'running')
      Object.assign(entry, { status: 'failed', error: '從備份還原後可重試。' })
    return entry
  })
}
