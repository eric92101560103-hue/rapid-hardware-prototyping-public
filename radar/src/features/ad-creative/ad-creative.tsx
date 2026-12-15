import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Download, Sparkles } from 'lucide-react'
import { CreativeWorkspace } from './creative-workspace'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createJob, imageUrl, readJobs, readAdBackgroundStatus } from '@/radar-api'
import { drawCreative, HEIGHT, WIDTH, type Creative } from './draw-creative'

const imageTypes = 'image/png,image/jpeg,image/webp'
const fieldClass = 'flex flex-col gap-2 text-sm font-medium'

async function fileImage(file: File): Promise<HTMLImageElement> {
  if (!imageTypes.split(',').includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('請選擇 10 MB 以下的 PNG、JPEG 或 WebP。')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = await loadImage(url)
    image.alt = file.name
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function loadImage(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

function downloadCanvas(canvas: HTMLCanvasElement, filename: string, onError: () => void) {
  canvas.toBlob((blob) => {
    if (!blob) { onError(); return }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }, 'image/png')
}

function Preview({ variant, creative, ready }: { variant: 'A' | 'B'; creative: Creative; ready: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [exportError, setExportError] = useState(false)
  const title = variant === 'A' ? 'A · 素色對照' : 'B · 情境背景'
  useEffect(() => {
    if (canvas.current) drawCreative(canvas.current, creative)
  }, [creative])

  return (
    <section className='space-y-3'>
      <h2 className='text-sm font-semibold'>{title}</h2>
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} role='img' aria-label={title + '預覽'}
        className='block h-auto w-full rounded-md border' />
      <Button type='button' variant='outline' className='w-full' disabled={!ready}
        onClick={() => {
          setExportError(false)
          if (canvas.current) downloadCanvas(canvas.current, `creative-${variant.toLowerCase()}.png`, () => setExportError(true))
        }}>
        <Download /> 下載 {variant} 版 PNG
      </Button>
      {exportError && <p role='alert' className='text-sm'>匯出失敗，請重試。</p>}
    </section>
  )
}

export function AdCreative() {
  return <CreativeWorkspace legacy={<ManualCreative />}/>
}

function ManualCreative() {
  const [product, setProduct] = useState<HTMLImageElement>()
  const [background, setBackground] = useState<{ image: HTMLImageElement; label: string }>()
  const [claim, setClaim] = useState('')
  const [price, setPrice] = useState('')
  const [scene, setScene] = useState('')
  const [availability, setAvailability] = useState<'checking' | 'enabled' | 'disabled' | 'unavailable'>('checking')
  const [pending, setPending] = useState(false)
  const [loadingProduct, setLoadingProduct] = useState(false)
  const [problem, setProblem] = useState('')
  const loadingBackground = useRef(false)
  const productVersion = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    let active = true
    void readAdBackgroundStatus().then(({ enabled }) => {
      if (active) setAvailability(enabled ? 'enabled' : 'disabled')
    }).catch(() => {
      if (active) setAvailability('unavailable')
    })
    return () => { active = false; mounted.current = false }
  }, [])

  async function uploadProduct(file?: File) {
    if (!file) return
    const version = ++productVersion.current
    setLoadingProduct(true)
    setProblem('')
    try {
      const image = await fileImage(file)
      if (version === productVersion.current) setProduct(image)
    } catch (error) {
      if (version === productVersion.current) setProblem(`產品圖載入失敗。 ${error instanceof Error ? error.message : ''}`)
    } finally {
      if (version === productVersion.current) setLoadingProduct(false)
    }
  }

  async function replaceBackground(getBackground: () => Promise<{ image: HTMLImageElement; label: string }>) {
    if (loadingBackground.current) return
    loadingBackground.current = true
    setPending(true)
    setProblem('')
    try {
      setBackground(await getBackground())
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '背景載入失敗，請重試。')
    } finally {
      setPending(false)
      loadingBackground.current = false
    }
  }

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (availability !== 'enabled' || !scene.trim()) return
    void replaceBackground(async () => {
      const { id } = await createJob(scene)
      while (mounted.current) {
        const job = (await readJobs()).find(entry => entry.id === id)
        if (!job) throw new Error('找不到背景任務。')
        if (job.status === 'done') return { image: await loadImage(imageUrl(id)), label: 'AI 生成 · ' + job.model }
        if (job.status !== 'running') throw new Error(job.error ?? '生成中斷，請至狀態中心查看。')
        await new Promise(resolve => setTimeout(resolve, 1500))
      }
      throw new Error('已移至狀態中心繼續追蹤。')
    })
  }

  const ready = Boolean(product && claim.trim() && !loadingProduct)
  const creative = { product, claim: claim.trim(), price: price.trim() }

  return (
    <div className='grid items-start gap-6 xl:grid-cols-[minmax(19rem,24rem)_minmax(0,1fr)]'>
      <form onSubmit={generate} className='min-w-0 space-y-4 rounded-lg border p-4 sm:p-5'>
        <label className={fieldClass}>
          產品原圖
          <Input type='file' accept={imageTypes} onChange={(event) => {
            void uploadProduct(event.target.files?.[0])
            event.target.value = ''
          }} />
          <span className='text-muted-foreground break-all font-normal'>
            {loadingProduct ? '讀取產品圖…' : product?.alt || '透明 PNG 或 WebP 能讓背景顯示在產品周圍。'}
          </span>
        </label>
        <label className={fieldClass}>
          主要價值主張
          <Input value={claim} maxLength={48} placeholder='例：讓半桌攤位也能放上品牌橫幅'
            onChange={(event) => setClaim(event.target.value)} />
        </label>
        <label className={fieldClass}>
          預計售價（選填）
          <Input value={price} maxLength={22} placeholder='例：NT$ 690' onChange={(event) => setPrice(event.target.value)} />
        </label>
        <label className={fieldClass}>
          B 版的背景情境
          <Input value={scene} maxLength={300} placeholder='例：白天的文創市集，留白的淺木桌面'
            onChange={(event) => setScene(event.target.value)} />
        </label>
        <Button type='submit' disabled={pending || !scene.trim() || availability !== 'enabled'}>
          <Sparkles /> {pending ? '處理背景中…' : '生成 AI 背景'}
        </Button>
        <p className='text-muted-foreground text-xs'>
          {availability === 'enabled' && '背景描述會送到 OpenAI，產品圖與文案在本機合成。'}
          {availability === 'disabled' && '啟動服務時設定 OPENAI_API_KEY 即可啟用生成。'}
          {availability === 'checking' && '確認圖片服務設定中…'}
          {availability === 'unavailable' && '目前無法讀取圖片服務設定。'}
        </p>
        <label className={fieldClass}>
          上傳 B 版背景
          <Input type='file' accept={imageTypes} disabled={pending} onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void replaceBackground(async () => ({ image: await fileImage(file), label: file.name }))
            event.target.value = ''
          }} />
        </label>
        {background && <p role='status' className='text-muted-foreground break-all text-sm'>目前背景 · {background.label}</p>}
        {problem && <p role='alert' className='text-destructive text-sm'>{problem}</p>}
      </form>
      <div className='min-w-0 space-y-3'>
        <div className='grid gap-4 sm:grid-cols-2'>
          <Preview variant='A' creative={creative} ready={ready} />
          <Preview variant='B' creative={{ ...creative, background: background?.image }} ready={ready && !!background && !pending} />
        </div>
        <p className='text-muted-foreground text-sm'>兩版共用產品、文案、價格和行動按鈕。投放前核對畫面、宣稱與素材權利，再固定受眾及落地頁比較有效意向。</p>
      </div>
    </div>
  )
}
