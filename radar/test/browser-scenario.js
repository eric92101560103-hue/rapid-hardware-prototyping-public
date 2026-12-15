const panel = () => document.querySelector('[role="dialog"][data-state="open"]')
const label = node => node?.textContent?.trim() ?? ''

async function waitUntil(find, description) {
  for (let attempt = 0; attempt < 160; attempt++) {
    const found = find()
    if (found) return found
    await new Promise(resolve => setTimeout(resolve, 35))
  }
  throw new Error(description)
}

async function button(name, within = () => document) {
  const element = await waitUntil(() => [...(within()?.querySelectorAll('button') ?? [])]
    .find(button => !button.disabled && (label(button) === name || button.getAttribute('aria-label') === name)), name)
  element.click()
}

async function navigation(name) {
  const element = await waitUntil(() => [...document.querySelectorAll('a')].find(link => label(link) === name), name)
  element.click()
}

const see = (text, within = panel) => waitUntil(() => label(within()).includes(text), text)
async function closePanel() {
  await button('關閉', panel)
  await waitUntil(() => !panel(), '關閉側欄詳情')
}

async function runG0(partial) {
  await button('啟動研究任務')
  await button('確認並啟動', panel)
  await see('尚未查')
  await button(partial ? '模擬部分完成' : '模擬完成', panel)
  await see(partial ? '未能查' : '查過・有結果')
  await closePanel()
}

async function exerciseCreatives(setValue) {
  await navigation('廣告素材')
  await see('廣告素材', () => document.querySelector('h1'))
  const [product, background] = document.querySelectorAll('main input[type="file"]')
  const claim = document.querySelector('main input[placeholder^="例：讓半桌"]')
  async function upload(input, color, filename) {
    const sample = document.createElement('canvas')
    sample.width = sample.height = 40
    const context = sample.getContext('2d')
    context.fillStyle = color
    context.fillRect(0, 0, 40, 40)
    const blob = await new Promise(resolve => sample.toBlob(resolve))
    const selection = new DataTransfer()
    selection.items.add(new File([blob], filename, { type: 'image/png' }))
    input.files = selection.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  setValue.call(claim, '讓半桌攤位也能放上品牌橫幅')
  claim.dispatchEvent(new Event('input', { bubbles: true }))
  await upload(product, '#e02050', 'product.png')
  await upload(background, '#163db0', 'background.png')
  await see('目前背景 · background.png', () => document.querySelector('main'))
  const [a, b] = document.querySelectorAll('main canvas')
  const pixel = (canvas, x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data].join(',')
  if (a.width !== 1080 || b.height !== 1350) throw new Error('廣告畫布輸出尺寸')
  await waitUntil(() => pixel(a, 540, 440) === '224,32,80,255' && pixel(b, 540, 440) === '224,32,80,255', '兩版保留原產品顏色')
  if (pixel(b, 40, 40) !== '22,61,176,255' || pixel(a, 40, 40) === pixel(b, 40, 40)) throw new Error('只有 B 版使用上傳背景')

  const click = HTMLAnchorElement.prototype.click
  const downloads = []
  HTMLAnchorElement.prototype.click = function () {
    downloads.push({ filename: this.download, response: fetch(this.href) })
  }
  try {
    await button('下載 A 版 PNG')
    await button('下載 B 版 PNG')
    await waitUntil(() => downloads.length === 2, '兩版皆觸發下載')
    for (const [index, download] of downloads.entries()) {
      const blob = await (await download.response).blob()
      if (download.filename !== ['creative-a.png', 'creative-b.png'][index] || blob.type !== 'image/png') throw new Error('廣告 PNG 下載')
    }
  } finally {
    HTMLAnchorElement.prototype.click = click
  }
}

async function exercise() {
  await see('狀態中心', () => document.querySelector('h1'))
  await button('還原')
  const file = await waitUntil(() => panel()?.querySelector('input[type="file"]'), '選取備份檔案')
  const backup = await (await fetch('/assets/browser-backup.json')).text()
  const selection = new DataTransfer()
  selection.items.add(new File([backup], 'backup.json', { type: 'application/json' }))
  file.files = selection.files
  file.dispatchEvent(new Event('change', { bubbles: true }))
  await button('確認還原', panel)
  await see('工作區已還原', () => document.querySelector('main'))
  await waitUntil(() => !panel(), '還原視窗關閉')
  await runG0(true)
  await navigation('研究任務')
  await see('部分完成', () => document.querySelector('tbody'))
  await navigation('狀態中心')
  await runG0(false)
  await navigation('產品漏斗')
  const search = await waitUntil(() => document.querySelector('input[aria-label="搜尋名稱或編號…"]'), '搜尋欄')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  setter.call(search, '薄桌沿')
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await waitUntil(() => document.querySelectorAll('tbody tr').length === 1, '搜尋後只剩一筆')
  await button('清除篩選')
  await button('選取 薄桌沿可換牌夾')
  await button('選取 低位防倒樣品架')
  await button('啟動第二輪')
  await see('薄桌沿可換牌夾')
  await see('低位防倒樣品架')
  await button('確認並啟動', panel)
  await button('模擬完成', panel)
  await see('查過・有結果')
  await closePanel()
  await button('薄桌沿可換牌夾')
  await see('證據明細')
  await button('核准第二輪', panel)
  await see('使用者核准第二輪')
  await closePanel()
  await button('低位防倒樣品架')
  await button('退回補證', panel)
  await see('使用者退回補證')
  await closePanel()
  await navigation('封存')
  await button('需連手機的展示燈')
  await button('重開為觀察', panel)
  await see('使用者重開封存')
  await closePanel()
  await navigation('觀察')
  await button('門邊可換營業牌夾')
  await button('合併來源', panel)
  await see('原始產品 門邊可換營業牌夾')
  await see('使用者確認合併來源')
  await closePanel()
  const download = await waitUntil(() => document.querySelector('a[download][href="/api/workspace/export"]'), '工作區匯出入口')
  let downloaded
  download.addEventListener('click', event => {
    event.preventDefault()
    downloaded = fetch(download.href)
  }, { once: true })
  download.click()
  const response = await downloaded
  if (!response.ok || !response.headers.get('content-disposition')?.includes('attachment')) throw new Error('匯出回應')
  const exported = await response.json()
  if (exported.version !== 1 || !exported.data.decisions.some(decision => decision.action === 'approve')) throw new Error('匯出內容')
  await exerciseCreatives(setter)
}

exercise().then(() => { document.body.dataset.qa = 'passed' }).catch(error => {
  document.body.dataset.qa = 'failed'
  document.body.dataset.problem = error.message
})
