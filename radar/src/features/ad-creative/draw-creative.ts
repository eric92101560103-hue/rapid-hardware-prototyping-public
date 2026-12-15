export const WIDTH = 1080
export const HEIGHT = 1350

export type Creative = {
  product?: HTMLImageElement
  background?: HTMLImageElement
  claim: string
  price: string
}

const font = 'system-ui, "Microsoft JhengHei", sans-serif'

function drawImage(ctx: CanvasRenderingContext2D, image: HTMLImageElement, width: number, height: number, top: number, cover: boolean) {
  const fit = cover ? Math.max : Math.min
  const scale = fit(width / image.naturalWidth, height / image.naturalHeight)
  const drawWidth = image.naturalWidth * scale
  const drawHeight = image.naturalHeight * scale
  ctx.drawImage(image, (WIDTH - drawWidth) / 2, top + (height - drawHeight) / 2, drawWidth, drawHeight)
}

function drawClaim(ctx: CanvasRenderingContext2D, text: string) {
  const width = 936
  ctx.font = `700 50px ${font}`
  const lines: string[] = []
  let line = ''
  for (const char of text) {
    if (ctx.measureText(line + char).width > width && line) {
      lines.push(line.trimEnd())
      line = ''
    }
    if (line || char.trim()) line += char
  }
  if (line) lines.push(line)
  lines.forEach((value, index) => ctx.fillText(value, 72, 953 + index * 68, width))
}

export function drawCreative(canvas: HTMLCanvasElement, creative: Creative) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { product, background, claim, price } = creative

  ctx.fillStyle = '#e8ebe8'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  if (background) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, WIDTH, 820)
    ctx.clip()
    drawImage(ctx, background, WIDTH, 820, 0, true)
    ctx.restore()
  }
  if (product) {
    drawImage(ctx, product, 880, 630, 130, false)
  } else {
    ctx.fillStyle = '#44534c'
    ctx.font = `500 40px ${font}`
    ctx.textAlign = 'center'
    ctx.fillText('上傳產品原圖', WIDTH / 2, 432)
    ctx.textAlign = 'start'
  }

  ctx.fillStyle = '#fcfbf6'
  ctx.fillRect(0, 820, WIDTH, HEIGHT - 820)
  ctx.fillStyle = '#446254'
  ctx.font = `600 31px ${font}`
  ctx.fillText('概念示意｜尚未上市', 72, 875)
  ctx.fillStyle = '#192820'
  drawClaim(ctx, claim || '你的主要價值主張')
  if (price) {
    ctx.font = `600 33px ${font}`
    ctx.fillText(`預計售價 ${price}`, 72, 1144, 936)
  }
  ctx.fillStyle = '#214d3d'
  ctx.beginPath()
  ctx.roundRect(72, 1182, 346, 85, 15)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.font = `600 35px ${font}`
  ctx.fillText('登記購買意向', 140, 1236)
}
