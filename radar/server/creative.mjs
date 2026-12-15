import { randomUUID } from 'node:crypto'
import { RadarError } from './domain.mjs'
import { validImage } from './jpeg.mjs'
import { approvedPng } from './creative-png.mjs'
import { preserveLegacyApproval } from './creative-backup.mjs'
import { findSources, generateImage } from './creative-provider.mjs'
import { defaultBrand } from './creative-brand.mjs'

const fail = (message, status = 400) => {
  throw new RadarError(status, message)
}
const clean = (value, max = 2000) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const https = (value) =>
  typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:'
const fields = (input, keys) => Object.fromEntries(keys.map((k) => [k, clean(input?.[k])]))
const timestamp = () => new Date().toISOString()
function historyFor(state, productId) {
  const ids = new Set(
    state.products.filter((p) => p.id === productId || p.mergedInto === productId).map((p) => p.id)
  )
  return state.creatives.filter((row) => ids.has(row.productId))
}
const brandKeys = ['color', 'logo', 'style', 'voice']
const workspaceBrand = (rows) => rows.find((row) => row.type === 'brand')?.brand ?? defaultBrand
const briefKeys = ['audience', 'claim', 'copy', 'price', 'cta', 'channel', 'landing']
const upload = (value) =>
  typeof value === 'string' &&
  /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value) &&
  value.length < 8000000
const sourceRow = (source) => ({
  id: randomUUID(),
  title: clean(source.title),
  url: source.url,
  imageUrl: https(source.imageUrl) ? source.imageUrl : '',
  match: source.match === 'exact' ? 'exact' : 'similar',
  kind: clean(source.kind),
  note: clean(source.note),
  visualNotes: clean(source.visualNotes),
  facts:
    source.match === 'exact' && Array.isArray(source.facts)
      ? source.facts
          .filter((f) => clean(f?.name) && clean(f?.value))
          .map((f) => fields(f, ['name', 'value']))
      : [],
  checkedAt: timestamp(),
})

export function createCreative(store, provider = { findSources, generateImage }) {
  const controller = new AbortController()
  const recover = () =>
    store.transaction((s) => {
      for (const row of s.creatives) {
        if (row.status === 'running')
          Object.assign(row, { status: 'failed', error: '工作中斷，可重試。' })
        if (row.type === 'asset' && row.approvedAt && !store.hasImage(row.id + '.approved'))
          preserveLegacyApproval(row)
      }
    })
  recover()
  function view(productId) {
    const state = store.read()
    const entries = historyFor(state, productId).map(({ uploadData, ...r }) => ({
      ...r,
      hasUpload: !!uploadData,
    }))
    return { brand: workspaceBrand(state.creatives), entries }
  }
  async function run(job, product) {
    try {
      let sources, image
      if (job.type === 'research') {
        const found = (await provider.findSources(product, controller.signal))
          .filter((s) => s && https(s.url))
          .map(sourceRow)
        sources = [...(job.sources || [])]
        for (const result of found) {
          const previous = sources.find(
            (s) => s.url === result.url && s.imageUrl === result.imageUrl
          )
          if (previous) Object.assign(previous, result, { id: previous.id })
          else sources.push(result)
        }
      } else {
        const images = [job.referenceUrl, job.uploadData].filter(Boolean)
        if (job.parentId) {
          const bytes = store.getImage(job.parentId)
          if (!bytes) throw Error('請先完成原稿，再重試這張圖。')
          images.push('data:image/jpeg;base64,' + Buffer.from(bytes).toString('base64'))
        }
        image = await provider.generateImage({ ...job, images }, controller.signal)
        if (!validImage(image)) throw Error('素材圖片格式無效。')
      }
      if (controller.signal.aborted) return
      store.transaction((s) => {
        const row = s.creatives.find((r) => r.id === job.id)
        if (image) store.putImage(row.id, Buffer.from(image, 'base64'))
        Object.assign(row, { status: 'done', ...(sources && { sources }) })
      })
    } catch (error) {
      if (!controller.signal.aborted)
        store.transaction((s) =>
          Object.assign(
            s.creatives.find((r) => r.id === job.id),
            { status: 'failed', error: clean(error.message) }
          )
        )
    }
  }
  function act(input) {
    if (!input || typeof input !== 'object') fail('請提供素材操作。')
    let work, scene, product
    const result = store.transaction((s) => {
      const rows = s.creatives
      if (input.action === 'brand') {
        let row = rows.find((r) => r.type === 'brand')
        if (!row) {
          row = { id: randomUUID(), type: 'brand' }
          rows.push(row)
        }
        row.brand = fields(input.brand, brandKeys)
        if (input.brand?.logo?.startsWith?.('data:')) {
          if (!upload(input.brand.logo) || input.brand.logo.length > 600000)
            fail('請選擇小於 450 KB 的標誌圖片。')
          row.brand.logo = input.brand.logo
        }
        return { id: row.id }
      }
      product = s.products.find((p) => p.id === input.productId)
      if (!product) fail('找不到產品。', 404)
      const history = historyFor(s, product.id)
      const previous = history.find((r) => r.id === input.id)
      const research = history.findLast((r) => r.type === 'research' && r.productId === product.id)
      const sources = research?.sources || []
      const selected = history.find((r) => r.type === 'selection' && r.productId === product.id)
      const fresh = () => ({ id: randomUUID(), productId: product.id, createdAt: timestamp() })
      if (input.action === 'research' && research) return { id: research.id }
      if (input.action === 'delete') {
        if (previous?.type !== 'asset') fail('找不到可刪除的素材。', 404)
        if (previous.status === 'running' ||
          rows.some((row) => row.type === 'asset' && row.status === 'running' && row.parentId === previous.id))
          fail('這張素材或它的衍生圖正在生成，完成後就可以刪除。', 409)
        s.creatives = rows.filter((row) => row.id !== previous.id)
        store.deleteImage(previous.id)
        store.deleteImage(previous.id + '.approved')
        return { id: previous.id }
      }
      if (input.action === 'retry') {
        if (previous?.status !== 'failed') fail('只有失敗的工作可以重試。', 409)
        if (previous.parentId && !store.hasImage(previous.parentId))
          fail('原稿圖片已無法取得，請選用其他素材重新生成。', 409)
        work = Object.assign(previous, { status: 'running', error: null })
        return { id: work.id }
      }
      if (input.action === 'research') {
        const photo = product.photo
        const original = photo?.sourceUrl || product.key
        const known = https(original)
          ? [
              sourceRow({
                title: product.name,
                url: original,
                imageUrl: photo?.url,
                match: 'exact',
                kind: '原商品頁',
                note: product.use,
              }),
            ]
          : []
        work = { ...fresh(), type: 'research', status: 'running', sources: known }
      } else if (input.action === 'select') {
        const reference = sources.find((r) => r.id === input.referenceId)
        if (input.referenceId && (!reference?.imageUrl || !input.confirmed))
          fail('請確認參考圖用途。')
        const facts = {}
        for (const [name, id] of Object.entries(input.choices || {})) {
          const source = sources.find((r) => r.id === id)
          const fact = source?.facts.find((f) => f.name === name)
          if (!fact) fail('規格來源無效。')
          Object.defineProperty(facts, name, {
            value: { value: fact.value, url: source.url },
            enumerable: true,
          })
        }
        const row = selected || { ...fresh(), type: 'selection' }
        Object.assign(row, {
          referenceId: reference?.id || '',
          choices: input.choices || {},
          facts,
        })
        if (!selected) rows.push(row)
        return { id: row.id }
      } else if (input.action === 'three-view') {
        if (previous?.type !== 'asset' || previous.kind !== 'product' || previous.status !== 'done')
          fail('請從已完成的白底產品照生成三視圖。')
        const existing = history.findLast((row) => row.kind === 'three-view' && row.parentId === previous.id &&
          row.productId === product.id && row.status !== 'failed')
        if (existing) return { id: existing.id }
        work = {
          ...fresh(),
          type: 'asset',
          status: 'running',
          name: product.name,
          kind: 'three-view',
          prompt: '依白底產品照製作同一產品版本的正視、右側視及俯視。',
          brand: previous.brand,
          brief: previous.brief,
          version: previous.version,
          change: 'scene',
          parentId: previous.id,
          parentVersion: null,
          facts: previous.facts,
          sources: previous.sources,
          purpose: '動畫外觀參考',
        }
      } else if (input.action === 'generate') {
        const pair = input.kind === 'pair'
        if (!['product', 'ad', 'pair'].includes(input.kind) || (pair && input.id)) fail('請選擇有效圖種。')
        const kind = pair ? 'product' : input.kind
        const prompt = clean(input.prompt) || (kind === 'product' ? '白底產品照' : '工作情境照')
        if (input.id && (previous?.type !== 'asset' || previous.status !== 'done' ||
          previous.kind === 'three-view'))
          fail('原稿尚未完成。')
        if (previous && !['scene', 'product', 'comparison'].includes(input.change))
          fail('請選擇要改動的範圍。')
        if (input.uploadData && (!upload(input.uploadData) || !input.confirmed))
          fail('請確認上傳圖片及用途。')
        const comparison = input.change === 'comparison'
        if (comparison && (previous?.kind !== 'ad' || input.kind !== 'ad'))
          fail('請選擇廣告圖建立對照。')
        const reference = sources.find((r) => r.id === selected?.referenceId)
        work = {
          ...fresh(),
          type: 'asset',
          status: 'running',
          name: product.name,
          kind,
          prompt,
          brand: {
            ...workspaceBrand(rows),
            ...(clean(input.color) && { color: clean(input.color) }),
          },
          brief: comparison
            ? {
                ...previous.brief,
                copy: clean(input.brief?.copy ?? previous.brief.copy),
                channel: previous.handoff?.channel ?? previous.brief.channel,
                landing: previous.handoff?.landing ?? previous.brief.landing,
              }
            : fields(input.brief, briefKeys),
          change: input.change || 'initial',
          version: input.change === 'product' ? randomUUID() : previous?.version || product.id,
          parentId: previous?.id || null,
          parentVersion: input.change === 'product' ? previous?.version || product.id : null,
          facts: selected?.facts || {},
          referenceUrl: reference?.imageUrl || '',
          referenceSource: reference?.url || '',
          sources: sources.map(({ title, url, kind, match, visualNotes, checkedAt }) => ({
            title,
            url,
            kind,
            match,
            visualNotes,
            checkedAt,
          })),
          uploadData: input.uploadData || '',
          purpose: clean(input.purpose) || '概念測試',
        }
        if (pair) {
          scene = { ...work, ...fresh(), kind: 'ad', parentId: work.id, change: 'scene',
            prompt: clean(input.prompt) || '工作情境照' }
          rows.push(work, scene)
          return { id: work.id, sceneId: scene.id }
        }
      } else if (input.action === 'approve') {
        if (previous?.type !== 'asset' || previous.status !== 'done' || !input.checked)
          fail('請先完成逐張核對。')
        if (!previous.approvedAt) {
          const bytes = approvedPng(input.png, previous.kind)
          if (!bytes) fail('核准需要符合輸出尺寸的 PNG。')
          store.putImage(previous.id + '.approved', bytes)
          previous.approvedAt = timestamp()
        }
        return { id: previous.id }
      } else if (input.action === 'handoff') {
        const passed =
          s.decisions.findLast((d) => d.productId === product.id && d.gate?.stage === 4)?.gate
            .status === 'passed'
        if (!passed || previous?.kind !== 'ad' || !previous.approvedAt)
          fail('請選擇 G4 通過產品的核准廣告。')
        if (previous.handoff) return { id: previous.id }
        const { claim, audience, channel: savedChannel, landing: savedLanding } = previous.brief
        const comparison = previous.change === 'comparison'
        const channel = clean(comparison && savedChannel ? savedChannel : input.channel ?? savedChannel)
        const landing = clean(comparison && savedLanding ? savedLanding : input.landing ?? savedLanding)
        if (!claim || !audience) fail('請先補上目標客群和主要價值主張並核准素材。')
        if (!channel || !https(landing)) fail('請填寫預計通路及有效的 HTTPS 落地頁網址。')
        previous.handoff = {
          claim,
          channel,
          landing,
          at: timestamp(),
        }
        return { id: previous.id }
      } else fail('無效的素材操作。')
      rows.push(work)
      return { id: work.id }
    })
    if (work) void run(work, product).then(() => {
      if (scene && !controller.signal.aborted) return run(scene, product)
    })
    return result
  }
  return { view, act, recover, close: () => controller.abort() }
}
