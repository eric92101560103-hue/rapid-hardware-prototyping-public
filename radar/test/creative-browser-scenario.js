async function scenario() {
  const until = async (check, label) => {
    for (let n = 0; n < 450; n++) {
      const result = check()
      if (result) return result
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    throw Error(label)
  }
  const set = (el, value) => {
    const proto = Object.getPrototypeOf(el)
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const label = (text) =>
    [...document.querySelectorAll('.creative-workspace label')]
      .find((el) => el.firstChild?.textContent.trim() === text)
      ?.querySelector('input,textarea,select')
  const click = async (text) =>
    (
      await until(
        () =>
          [...document.querySelectorAll('.creative-workspace button')].find(
            (el) => el.textContent === text && !el.disabled
          ),
        text
      )
    ).click()
  const fixture = await (await fetch('/assets/creative-fixture.json')).json()
  const response = await fetch('/api/workspace/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fixture),
  })
  if (!response.ok) throw Error('還原 ' + JSON.stringify(await response.json()))
  ;(
    await until(
      () => [...document.querySelectorAll('a')].find((a) => a.textContent.trim() === '廣告素材'),
      '素材入口'
    )
  ).click()
  const picker = await until(
    () => label('選擇產品')?.options.length === 2 && label('選擇產品'),
    'G4 產品'
  )
  set(picker, picker.options[1].value)
  const kind = await until(() => label('圖種'), '圖種')
  if (kind.value !== 'pair' || document.querySelector('.creative-desk .generate').disabled)
    throw Error('選品後應能直接生成預設兩張照片')
  if (kind.closest('details').open || document.querySelector('.creative-desk .generate').closest('details'))
    throw Error('預設應收起進階設定並顯示生成按鈕')
  kind.closest('details').querySelector('summary').click()
  set(kind, 'ad')
  label('目標客群').closest('details').querySelector('summary').click()
  set(label('生成描述'), '暖色產品情境圖')
  set(label('目標客群'), '攤商')
  set(label('主要價值主張'), '保留桌面空間')
  set(label('廣告文案'), '為攤位留出找零空間')
  set(label('本次用色'), '橘色')
  if (label('預計通路') || label('預計落地頁')) throw Error('生成時不應顯示交接欄位')
  await click('生成廣告圖')
  await until(() => document.querySelector('.creative-desk article canvas'), '草稿')
  if (label('本次用色').value !== '') throw Error('單次用色應在成功送出後清除')
  const download = await until(
    () =>
      [...document.querySelectorAll('button')].find(
        (b) => b.textContent === '下載 PNG' && !b.disabled
      ),
    'PNG'
  )
  function assertFullBleed(canvas) {
    if (canvas.width !== 1080 || canvas.height !== 1350) throw Error('廣告圖尺寸應為 4:5')
    const context = canvas.getContext('2d')
    const photoPixels = [[0, 400], [1079, 400], [540, 1100], [1079, 1349], [24, 24], [24, 1290]]
    for (const [x, y] of photoPixels) {
      const rgb = context.getImageData(x, y, 1, 1).data.subarray(0, 3)
      if (rgb.some((channel, i) => Math.abs(channel - [55, 136, 103][i]) > 3))
        throw Error('4:5 廣告圖應全幅顯示照片，包含原有角標位置')
    }
  }
  assertFullBleed(document.querySelector('.creative-desk article canvas'))
  let downloaded
  HTMLAnchorElement.prototype.click = function () {
    if (this.download.endsWith('.png')) downloaded = fetch(this.href).then((res) => res.blob())
  }
  download.click()
  const png = await until(() => downloaded, '草稿下載')
  const bitmap = await createImageBitmap(png)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  assertFullBleed(canvas)
  bitmap.close()
  document.querySelector('article input[type=checkbox]').click()
  await click('核准此稿')
  await click('標為供 G5b 使用')
  await click('取消')
  if (label('預計通路') || label('預計落地頁')) throw Error('取消後應關閉交接表單')
  await click('標為供 G5b 使用')
  set(label('預計通路'), '社群')
  set(label('預計落地頁'), 'http://example.org/landing')
  await click('確認 G5b 交接')
  await until(
    () => document.querySelector('article form [role="alert"]')?.textContent.includes('HTTPS'),
    '落地頁必須為 HTTPS'
  )
  set(label('預計落地頁'), 'https://example.org/landing')
  await click('確認 G5b 交接')
  await until(
    () =>
      document.querySelector('article').textContent.includes('供 G5b 使用 · 保留桌面空間 · 社群'),
    '交接'
  )
  await click('建立 G5b 對照')
  set(label('生成描述'), '改用白底')
  if (!label('目標客群').disabled || label('預計通路') || label('預計落地頁'))
    throw Error('生成對照稿時應固定客群並隱藏交接欄位')
  await click('生成廣告圖')
  await until(
    () => document.querySelectorAll('.creative-desk article canvas').length === 2,
    '對照圖'
  )
  if (document.querySelector('article').textContent.includes('已核准'))
    throw Error('新稿須重新審核')
  document.querySelector('article input[type=checkbox]').click()
  await click('核准此稿')
  await click('標為供 G5b 使用')
  if (label('預計通路').value !== '社群' || !label('預計通路').readOnly ||
      label('預計落地頁').value !== 'https://example.org/landing' || !label('預計落地頁').readOnly)
    throw Error('對照稿應沿用原稿的通路和落地頁')
  await click('取消')

  await click('改為新稿')
  label('圖種').closest('details').querySelector('summary').click()
  set(label('圖種'), 'product')
  set(label('生成描述'), '白底產品照')
  await click('生成產品圖')
  const productCanvas = await until(
    () => document.querySelector('.creative-desk article canvas[height="1080"]'),
    '產品照預覽'
  )
  const productDownload = await until(
    () => [...productCanvas.closest('article').querySelectorAll('button')].find(
      (b) => b.textContent === '下載 PNG' && !b.disabled
    ),
    '產品照 PNG'
  )
  function assertWhiteProductPhoto(canvas) {
    if (canvas.width !== 1080 || canvas.height !== 1080) throw Error('產品照應為正方形')
    const context = canvas.getContext('2d')
    for (const [x, y] of [[24, 24], [24, 1020]]) {
      if (context.getImageData(x, y, 1, 1).data.some((channel) => channel !== 255))
        throw Error('產品照的原角標位置應為白底')
    }
    const center = context.getImageData(540, 540, 1, 1).data
    if (Math.abs(center[1] - 136) > 3) throw Error('產品照須顯示來源影像')
  }
  assertWhiteProductPhoto(productCanvas)
  downloaded = undefined
  productDownload.click()
  const productBitmap = await createImageBitmap(await until(() => downloaded, '下載產品照'))
  canvas.width = productBitmap.width
  canvas.height = productBitmap.height
  canvas.getContext('2d').drawImage(productBitmap, 0, 0)
  assertWhiteProductPhoto(canvas)
  productBitmap.close()

  await click('生成三視圖')
  const sheet = await until(
    () => document.querySelector('.creative-desk canvas.three-view-preview'),
    '三視圖預覽'
  )
  if (sheet.width !== 1536 || sheet.height !== 1024) throw Error('三視圖整組尺寸錯誤')
  let totalWidth = 0
  for (const view of ['正視', '右側視', '俯視']) {
    downloaded = undefined
    await click('下載' + view)
    const panel = await createImageBitmap(await until(() => downloaded, view))
    if (panel.width >= sheet.width || panel.height !== 1024) throw Error(view + '下載尺寸錯誤')
    totalWidth += panel.width
    panel.close()
  }
  if (totalWidth !== sheet.width) throw Error('獨立視圖應沿空白分隔完整切分')
  const remove = sheet.closest('article').querySelector('.delete-creative')
  let confirmed = false
  window.confirm = (text) => {
    if (!text.includes('產品三視圖')) throw Error('刪除確認應指出所選素材')
    return confirmed
  }
  remove.click()
  if (!sheet.isConnected) throw Error('取消後應保留素材')
  confirmed = true
  remove.click()
  await until(() => !sheet.isConnected && productCanvas.isConnected, '只刪除指定三視圖')
  if (!productCanvas.closest('article').textContent.includes('生成三視圖'))
    throw Error('刪除三視圖後應可重新生成')
}
scenario()
  .then(() => (document.body.dataset.qa = 'passed'))
  .catch((e) => {
    document.body.dataset.qa = 'failed'
    document.body.dataset.error = e.message
  })
