import { useEffect, useRef, useState } from 'react'
import { readRadar, type RadarState, type Product } from '@/radar-api'
import {
  creativeRequest,
  type Brand,
  type Brief,
  type Entry,
  type CreativeView,
} from './creative-types'
import { CreativePreview } from './creative-preview'
import './creative-workspace.css'

const blankBrand: Brand = { color: '', logo: '', style: '', voice: '' }
const briefLabels: Record<Exclude<keyof Brief, 'channel' | 'landing'>, string> = {
  audience: '目標客群',
  claim: '主要價值主張',
  copy: '廣告文案',
  price: '預計售價',
  cta: '行動按鈕',
}
const brandLabels: Record<keyof Brand, string> = {
  color: '品牌色',
  logo: '標誌描述',
  style: '攝影風格',
  voice: '文案語氣',
}
const message = (error: unknown) => (error instanceof Error ? error.message : '操作失敗。')
const assetLabels = { product: '產品圖', ad: '廣告圖', 'three-view': '產品三視圖' }

function stage(state: RadarState, p: Product) {
  const latest = state.decisions.filter((d) => d.productId === p.id && d.gate)
  for (const n of [4, 3, 2])
    if (latest.findLast((d) => d.gate?.stage === n)?.gate?.status === 'passed') return n
  return p.status === 'approved' ? 1 : 0
}
function initialBrief(state: RadarState, p: Product): Brief {
  const report = state.decisions.findLast((d) => d.productId === p.id && d.gate?.report?.economics)
    ?.gate?.report
  const idea = state.pilot?.items.find((i) => i.name === p.name)
  const research = state.runs.some((run) => p.runs.includes(run.id) && run.scope.research)
  const audience =
    idea?.opportunityHypothesis?.audience ||
    (research && p.gates[1]?.includes(' · ') ? p.gates[1].split(' · ')[0] : '')
  return {
    audience,
    claim: p.use || p.why || '',
    copy: '',
    price: report?.economics ? String(report.economics.price) : '',
    cta: '登記購買意向',
    channel: '',
    landing: '',
  }
}
function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('讀取圖片失敗。'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
}
function ProductDesk({ state, product }: { state: RadarState; product: Product }) {
  const [view, setView] = useState<CreativeView>({ brand: {}, entries: [] })
  const [brand, setBrand] = useState<Brand>(blankBrand)
  const [brief, setBrief] = useState(() => initialBrief(state, product))
  const [kind, setKind] = useState<'ad' | 'product' | 'pair'>('pair')
  const [prompt, setPrompt] = useState(''),
    [color, setColor] = useState(''),
    [purpose, setPurpose] = useState('概念測試')
  const [parent, setParent] = useState<Entry>(),
    [change, setChange] = useState('')
  const [reference, setReference] = useState(''),
    [choices, setChoices] = useState<Record<string, string>>({})
  const fileInput = useRef<HTMLInputElement>(null)
  const [upload, setUpload] = useState(''),
    [confirmed, setConfirmed] = useState(false)
  const [problem, setProblem] = useState(''),
    [busy, setBusy] = useState(false)
  const [handoffId, setHandoffId] = useState<string>(),
    [handoffError, setHandoffError] = useState('')
  const alive = useRef(false)
  const url = '?productId=' + encodeURIComponent(product.id)
  async function refresh() {
    const data = await creativeRequest<CreativeView>(url)
    if (alive.current) setView(data)
    return data
  }
  useEffect(() => {
    alive.current = true
    let cancelled = false
    async function init() {
      await creativeRequest('', { action: 'research', productId: product.id })
      const data = await refresh()
      if (cancelled) return
      setBrand({ ...blankBrand, ...data.brand })
      const selection = data.entries.find(
        (e) => e.type === 'selection' && e.productId === product.id
      )
      setChoices(selection?.choices || {})
      setReference(selection?.referenceId || '')
    }
    void init().catch((e) => {
      if (!cancelled) setProblem(message(e))
    })
    const timer = setInterval(() => {
      void refresh().catch((e) => {
        if (!cancelled) setProblem(message(e))
      })
    }, 2200)
    return () => {
      cancelled = true
      alive.current = false
      clearInterval(timer)
    }
  }, [product.id])
  async function act(action: string, body: Record<string, unknown> = {}) {
    setBusy(true)
    setProblem('')
    if (action === 'handoff') setHandoffError('')
    try {
      await creativeRequest('', { ...body, action, productId: product.id })
      if (action === 'handoff') setHandoffId(undefined)
      if (action === 'delete') {
        if (body.id === handoffId) setHandoffId(undefined)
        if (body.id === parent?.id) {
          setParent(undefined)
          setKind('pair')
          setChange('')
          setBrief(initialBrief(state, product))
        }
      }
      await refresh()
      if (action === 'generate') {
        setColor('')
        setUpload('')
        setConfirmed(false)
        if (fileInput.current) fileInput.current.value = ''
      }
    } catch (e) {
      if (action === 'handoff') setHandoffError(message(e))
      else setProblem(message(e))
    } finally {
      setBusy(false)
    }
  }
  const research = view.entries.findLast((e) => e.type === 'research' && e.productId === product.id)
  const sources = research?.sources || []
  const names = [...new Set(sources.flatMap((s) => s.facts.map((f) => f.name)))]
  const history = view.entries.filter((e) => e.type === 'asset').reverse()
  const historyById = new Map(history.map((entry) => [entry.id, entry]))
  const saved = view.entries.find((e) => e.type === 'selection' && e.productId === product.id)
  const chooseParent = (entry: Entry, scope: string) => {
    if (entry.kind === 'three-view') return
    setParent(entry)
    setKind(entry.kind)
    setChange(scope)
    setPrompt('')
    setBrief({ ...entry.brief, channel: '', landing: '' })
    setPurpose(entry.purpose)
    document.getElementById('creative-prompt')?.focus()
  }
  const references = state.evidence.filter((e) => e.productId === product.id)
  return (
    <div className="creative-desk">
      <div>
        <section className="creative-compose">
          <h3>{parent ? '修改素材' : product.name}</h3>
          <p role="status">
            {!research && !problem && '正在讀取素材來源…'}
            {research?.status === 'done' && sources.length > 0 &&
              `已整理同款來源 ${sources.filter(s => s.match === 'exact').length} 筆、相似品來源 ${sources.filter(s => s.match !== 'exact').length} 筆。`}
          </p>
          {research?.status === 'running' && <p>正在補查同款資料與廣告…</p>}
          {research?.status === 'failed' && (
            <p>
              {research.error}{' '}
              <button disabled={busy} onClick={() => act('retry', { id: research.id })}>
                重試補查
              </button>
            </p>
          )}
          {research?.status === 'done' && !sources.length && (
            <p>尚無可核實來源，可先製作概念稿。</p>
          )}
          {kind === 'pair' && <p>1:1 白底產品照 ＋ 4:5 工作情境照</p>}
          <label>
            生成描述{!parent && '（選填）'}
            <textarea
              id="creative-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="可補充產品配色或拍攝風格"
            />
          </label>
          <button
            className="generate"
            disabled={busy || (!!parent && (!change || !prompt.trim())) || (!!upload && !confirmed)}
            onClick={() =>
              act('generate', {
                prompt,
                kind,
                brief,
                color,
                purpose,
                id: parent?.id,
                change,
                uploadData: upload,
                confirmed,
              })
            }
          >
            生成{kind === 'pair' ? '兩張照片' : kind === 'product' ? '產品圖' : '廣告圖'}
          </button>
          <details key={parent?.id || 'new'} open={parent ? true : undefined}>
            <summary>調整生成設定</summary>
            <label>
              圖種
              <select
                value={kind}
                disabled={change === 'comparison'}
                onChange={(e) => setKind(e.target.value as typeof kind)}
              >
                {!parent && <option value="pair">預設兩張 · 1:1 白底產品照＋4:5 工作情境照</option>}
                <option value="product">產品圖 · 1:1</option>
                <option value="ad">廣告圖 · 4:5</option>
              </select>
            </label>
            {!parent && (
              <label>
                產品版本
                <select value={change || 'scene'} onChange={(e) => setChange(e.target.value)}>
                  <option value="scene">沿用原產品外觀</option>
                  <option value="product">建立品牌概念版本</option>
                </select>
              </label>
            )}
            {parent && (
              <>
                <label>
                  改動範圍
                  <select value={change} onChange={(e) => setChange(e.target.value)}>
                    <option value="">請選擇</option>
                    <option value="scene">畫面、文案或用途</option>
                    <option value="product">產品本體</option>
                    {parent.kind === 'ad' && <option value="comparison">G5b 對照呈現</option>}
                  </select>
                </label>
                <button
                  onClick={() => {
                    setParent(undefined)
                    setKind('pair')
                    setChange('')
                    setBrief(initialBrief(state, product))
                  }}
                >
                  改為新稿
                </button>
              </>
            )}
            {kind !== 'product' && (
              <details open={change === 'comparison' || undefined}>
                <summary>廣告內容</summary>
                {(Object.keys(briefLabels) as (keyof typeof briefLabels)[]).map((k) => (
                  <label key={k}>
                    {briefLabels[k]}
                    <input
                      disabled={change === 'comparison' && k !== 'copy'}
                      value={brief[k] || ''}
                      onChange={(e) => setBrief({ ...brief, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </details>
            )}
            <label>
              本次用色
              <input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder={view.brand.color || '沿用工作區規範'}
              />
            </label>
            <label>
              使用用途
              <input value={purpose} onChange={(e) => setPurpose(e.target.value)} />
            </label>
            <label>
              上傳實拍或 CAD 渲染圖
              <input
                ref={fileInput}
                key={upload ? 'selected' : 'new'}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (e) => {
                  setUpload('')
                  setConfirmed(false)
                  const file = e.target.files?.[0]
                  if (file) {
                    try {
                      if (file.size > 5800000) throw Error('請選擇小於 5.8 MB 的圖片。')
                      setUpload(await readFile(file))
                    } catch (err) {
                      setProblem(message(err))
                    }
                  }
                }}
              />
            </label>
            {upload && (
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                我確認此圖可供本次生成使用
              </label>
            )}
            {saved?.referenceId && (
              <p>已選參考圖 · {sources.find((s) => s.id === saved.referenceId)?.title}</p>
            )}
          </details>
        </section>
        <details>
          <summary>查看商品與素材來源</summary>
          {product.photo && (
            <img className="product-reference" src={product.photo.url} alt={product.photo.alt} />
          )}
          <p>{product.use}</p>
          {product.key?.startsWith('https://') && (
            <a href={product.key} target="_blank" rel="noreferrer">
              原商品頁 ↗
            </a>
          )}
          <details>
            <summary>既有研究 · {references.length}</summary>
            {references.map((e) => (
              <p key={e.id}>
                {e.note}{' '}
                {e.url && (
                  <a href={e.url} target="_blank" rel="noreferrer">
                    來源
                  </a>
                )}
              </p>
            ))}
          </details>
          {sources.map((s) => (
            <details key={s.id}>
              <summary>
                {s.match === 'exact' ? '同款' : '相似品'} · {s.title}
              </summary>
              <p>
                {s.kind} · {s.checkedAt.slice(0, 10)}
              </p>
              <p>{s.note}</p>
              <a href={s.url} target="_blank" rel="noreferrer">
                查看來源 ↗
              </a>
              {s.imageUrl && (
                <a href={s.imageUrl} target="_blank" rel="noreferrer">
                  {' '}
                  查看圖片 ↗
                </a>
              )}
            </details>
          ))}
          {names.map((name) => (
            <label key={name}>
              {name}
              <select
                value={choices[name] || ''}
                onChange={(e) => {
                  const next = { ...choices }
                  if (e.target.value) next[name] = e.target.value
                  else delete next[name]
                  setChoices(next)
                }}
              >
                <option value="">待確認</option>
                {sources
                  .filter((s) => s.facts.some((f) => f.name === name))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.facts.find((f) => f.name === name)?.value} · {s.title}
                    </option>
                  ))}
              </select>
            </label>
          ))}
          {!!sources.length && (
            <>
              <label>
                生成參考圖
                <select value={reference} onChange={(e) => setReference(e.target.value)}>
                  <option value="">僅供研究</option>
                  {sources
                    .filter((s) => s.imageUrl)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                </select>
              </label>
              <button
                disabled={busy}
                onClick={() => act('select', { referenceId: reference, choices, confirmed: true })}
              >
                確認規格與圖片生成用途
              </button>
            </>
          )}
        </details>
        <details>
          <summary>工作區品牌規範</summary>
          {(Object.keys(blankBrand) as (keyof Brand)[]).map((key) => (
            <label key={key}>
              {brandLabels[key]}
              <input
                value={key === 'logo' && brand.logo.startsWith('data:') ? '' : brand[key]}
                onChange={(e) => setBrand({ ...brand, [key]: e.target.value })}
              />
            </label>
          ))}
          <label>
            品牌標誌圖片
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                try {
                  if (file.size > 440000) throw Error('請選擇小於 440 KB 的標誌圖片。')
                  const logo = await readFile(file)
                  setBrand((previous) => ({ ...previous, logo }))
                } catch (error) {
                  setProblem(message(error))
                }
              }}
            />
          </label>
          {brand.logo.startsWith('data:') && (
            <>
              <img src={brand.logo} width={72} alt="工作區品牌標誌" />
              <button onClick={() => setBrand({ ...brand, logo: '' })}>移除標誌</button>
            </>
          )}
          <button disabled={busy} onClick={() => act('brand', { brand })}>
            儲存品牌規範
          </button>
        </details>

        {problem && <p role="alert">{problem}</p>}
        <section>
          <h3>素材紀錄 · {history.length}</h3>
          {history.length === 0 && <p>目前沒有素材。</p>}
          {history.map((e) => (
            <article key={e.id}>
              <h4>
                {assetLabels[e.kind]} ·{' '}
                {e.approvedAt
                  ? '已核准'
                  : e.status === 'done'
                    ? '草稿'
                    : e.status === 'failed'
                      ? '失敗'
                      : '生成中'}
              </h4>
              <p>{e.prompt}</p>
              {e.status === 'failed' && (
                <>
                  <p>{e.error}</p>
                  {e.parentId && !historyById.has(e.parentId) ? (
                    <p>原稿已無法取得。可選用其他素材重新生成。</p>
                  ) : (
                    <button disabled={busy} onClick={() => act('retry', { id: e.id })}>
                      重試生成
                    </button>
                  )}
                </>
              )}
              {e.status === 'done' && (
                <>
                  <CreativePreview
                    entry={e}
                    busy={busy}
                    onApprove={(png) => act('approve', { id: e.id, checked: true, png })}
                  />
                  {e.kind !== 'three-view' && (
                    <button onClick={() => chooseParent(e, '')}>修改素材</button>
                  )}
                  {e.kind === 'product' && !history.some((row) =>
                    row.kind === 'three-view' && row.parentId === e.id
                  ) && (
                    <button disabled={busy} onClick={() => act('three-view', { id: e.id })}>
                      生成三視圖
                    </button>
                  )}
                  {e.kind === 'ad' && (
                    <button onClick={() => chooseParent(e, 'comparison')}>建立 G5b 對照</button>
                  )}
                  <details>
                    <summary>生成與審核依據</summary>
                    {e.previousApproval && <p>舊版核准於 {e.previousApproval.at}，用途為「{e.previousApproval.purpose}」。重新核准後會保存本次 PNG。</p>}
                    <p>
                      產品版本 {e.version} · {e.purpose}
                    </p>
                    <p>
                      {Object.values(e.brand)
                        .filter(Boolean)
                        .map((v) => (v.startsWith('data:') ? '已儲存品牌標誌' : v))
                        .join(' · ')}
                    </p>
                    <p>{Object.values(e.brief).filter(Boolean).join(' · ')}</p>
                    {e.sources?.map((s, i) => (
                      <p key={i}>
                        <a href={s.url} target="_blank" rel="noreferrer">
                          {s.title}
                        </a>{' '}
                        · {s.match === 'exact' ? '同款' : '相似品'}
                      </p>
                    ))}
                    {e.referenceSource && <a href={e.referenceSource}>參考圖來源</a>}
                    {e.hasUpload && <p>已選用自有圖片</p>}
                    {Object.entries(e.facts || {}).map(([name, f]) => (
                      <p key={name}>
                        {name} · {f.value} <a href={f.url}>來源</a>
                      </p>
                    ))}
                    {e.parentId && <p>原稿 · {historyById.get(e.parentId)?.prompt || '已無法取得'}</p>}
                  </details>
                  {e.handoff ? (
                    <p>
                      供 G5b 使用 · {e.handoff.claim} · {e.handoff.channel} ·{' '}
                      <a href={e.handoff.landing}>預計落地頁</a>
                    </p>
                  ) : (
                    e.approvedAt &&
                    e.kind === 'ad' &&
                    stage(state, product) === 4 && (
                      (handoffId === e.id ? (
                        <form
                          aria-label="G5b 交接"
                          onSubmit={(event) => {
                            event.preventDefault()
                            const fields = new FormData(event.currentTarget)
                            void act('handoff', {
                              id: e.id,
                              channel: fields.get('channel'),
                              landing: fields.get('landing'),
                            })
                          }}
                        >
                          <label>
                            預計通路
                            <input
                              name="channel"
                              required
                              defaultValue={e.brief.channel}
                              readOnly={e.change === 'comparison' && !!e.brief.channel}
                            />
                          </label>
                          <label>
                            預計落地頁
                            <input
                              name="landing"
                              type="url"
                              required
                              defaultValue={e.brief.landing}
                              readOnly={e.change === 'comparison' && !!e.brief.landing}
                            />
                          </label>
                          {(!e.brief.audience || !e.brief.claim) && (
                            <p>此稿缺少目標客群或主要價值主張。請先修改素材並核准新稿。</p>
                          )}
                          {handoffError && <p role="alert">{handoffError}</p>}
                          <button disabled={busy || !e.brief.audience || !e.brief.claim}>
                            確認 G5b 交接
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setHandoffId(undefined)}
                          >
                            取消
                          </button>
                        </form>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => {
                            setHandoffError('')
                            setHandoffId(e.id)
                          }}
                        >
                          標為供 G5b 使用
                        </button>
                      ))
                    )
                  )}
                </>
              )}
              {e.status !== 'running' && (
                <button
                  className="delete-creative"
                  disabled={busy}
                  onClick={() => {
                    const note = e.handoff ? '這張圖的 G5b 交接紀錄也會一併刪除。' : ''
                    if (window.confirm(`確定刪除這張${assetLabels[e.kind]}？刪除後無法復原。${note}`))
                      void act('delete', { id: e.id })
                  }}
                >
                  刪除素材
                </button>
              )}
            </article>
          ))}
        </section>
      </div>
    </div>
  )
}

export function CreativeWorkspace({ legacy }: { legacy: React.ReactNode }) {
  const [state, setState] = useState<RadarState>(),
    [error, setError] = useState('')
  const [filter, setFilter] = useState('4'),
    [id, setId] = useState('')
  useEffect(() => {
    void readRadar()
      .then(setState)
      .catch((e) => setError(message(e)))
  }, [])
  const product = state?.items.find((p) => p.id === id)
  return (
    <div className="creative-workspace">
      <section>
        <label>
          選品階段
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setId('')
            }}
          >
            <option value="all">所有階段</option>
            {[4, 3, 2, 1, 0].map((n) => (
              <option key={n} value={String(n)}>
                {n ? 'G' + n + ' 通過' : 'G0／初篩'}
              </option>
            ))}
          </select>
        </label>
        <label>
          選擇產品
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">請選擇產品</option>
            {state?.items
              .filter((p) => filter === 'all' || stage(state, p) === Number(filter))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
      </section>
      {state && product ? (
        <ProductDesk key={product.id} state={state} product={product} />
      ) : (
        <details>
          <summary>手動合成 A/B 廣告</summary>
          {legacy}
        </details>
      )}
    </div>
  )
}
