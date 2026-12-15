import { useEffect, useRef, useState } from 'react'
import type { Entry } from './creative-types'

function draw(canvas: HTMLCanvasElement, img: HTMLImageElement, kind: Entry['kind'], approved: boolean) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  if (approved) {
    ctx.drawImage(img, 0, 0, width, height)
    return
  }
  const fit = kind === 'ad' ? Math.max : Math.min
  const ratio = fit(width / img.width, height / img.height)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(
    img,
    (width - img.width * ratio) / 2,
    (height - img.height * ratio) / 2,
    img.width * ratio,
    img.height * ratio
  )
}

function splitViews(canvas: HTMLCanvasElement) {
  const { width, height } = canvas
  const pixels = canvas.getContext('2d')?.getImageData(0, 0, width, height).data
  if (!pixels) return []
  const gutters: { start: number; width: number }[] = []
  let start = 0
  let seenProduct = false
  for (let x = 0; x < width; x++) {
    let dark = 0
    for (let y = 0; y < height && dark < 4; y++) {
      const offset = (y * width + x) * 4
      if (Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]) < 230) dark++
    }
    if (dark < 4) continue
    if (seenProduct && x - start >= 24) gutters.push({ start, width: x - start })
    seenProduct = true
    start = x + 1
  }
  if (gutters.length < 2) return []
  const cuts = gutters.sort((a, b) => b.width - a.width).slice(0, 2)
    .map((gap) => gap.start + Math.floor(gap.width / 2)).sort((a, b) => a - b)
  return [0, ...cuts].map((x, index) => ({ x, width: (cuts[index] ?? width) - x }))
}

export function CreativePreview({
  entry,
  busy,
  onApprove,
}: {
  entry: Entry
  busy: boolean
  onApprove: (png: string) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [img, setImage] = useState<HTMLImageElement>()
  const [checked, setChecked] = useState(false)
  const [panels, setPanels] = useState<ReturnType<typeof splitViews>>([])
  const { kind, approvedAt } = entry
  const threeView = kind === 'three-view'
  const url = '/api/creative/' + (entry.approvedAt ? 'approved/' : 'images/') + entry.id
  useEffect(() => {
    let active = true
    const image = new Image()
    setImage(undefined)
    image.onload = () => {
      if (active) setImage(image)
    }
    image.src = url
    return () => {
      active = false
    }
  }, [url])
  useEffect(() => {
    if (!img || !ref.current) return
    draw(ref.current, img, kind, !!approvedAt)
    if (threeView) setPanels(splitViews(ref.current))
  }, [img, kind, approvedAt, threeView])
  const link = (href: string, view?: string) => {
    const a = document.createElement('a')
    a.href = href
    a.download = [entry.name, entry.id, view].filter(Boolean).join('-') + '.png'
    a.click()
  }
  function download(view?: string, index = 0) {
    if (entry.approvedAt && !view) {
      link(url)
      return
    }
    let canvas = ref.current
    const crop = panels[index]
    if (canvas && view && crop) {
      const panel = document.createElement('canvas')
      panel.width = crop.width
      panel.height = canvas.height
      panel.getContext('2d')?.drawImage(
        canvas, crop.x, 0, panel.width, panel.height, 0, 0, panel.width, panel.height
      )
      canvas = panel
    }
    canvas?.toBlob((blob) => {
      if (!blob) return
      const href = URL.createObjectURL(blob)
      link(href, view)
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    }, 'image/png')
  }
  function approve() {
    if (!ref.current || !img || !checked) return
    const canvas = document.createElement('canvas')
    canvas.width = ref.current.width
    canvas.height = ref.current.height
    draw(canvas, img, kind, !!approvedAt)
    onApprove(canvas.toDataURL('image/png').split(',')[1])
  }
  return (
    <>
      <canvas
        ref={ref}
        className={threeView ? 'three-view-preview' : undefined}
        aria-label={entry.name + (threeView ? '正視、右側視、俯視' : '素材預覽')}
        width={threeView ? 1536 : 1080}
        height={threeView ? 1024 : entry.kind === 'ad' ? 1350 : 1080}
      />
      <button disabled={!img} onClick={() => download()}>
        下載 PNG
      </button>
      {threeView && img && panels.length === 0 && <p>視角間距不足，請下載整組三視圖。</p>}
      {panels.length === 3 && ['正視', '右側視', '俯視'].map((view, index) => (
        <button key={view} disabled={!img} onClick={() => download(view, index)}>
          下載{view}
        </button>
      ))}
      {!entry.approvedAt && (
        <>
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />
            {threeView
              ? '已核對三張圖的比例、零件、孔位與刻印位置'
              : '已核對產品版本、宣稱、權利、上市狀態與用途'}
          </label>
          <button disabled={!checked || busy || !img} onClick={approve}>
            核准此稿
          </button>
        </>
      )}
    </>
  )
}
