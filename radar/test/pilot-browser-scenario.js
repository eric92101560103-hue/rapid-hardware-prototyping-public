const text = element => element?.textContent?.trim() ?? ''
const dialog = () => document.querySelector('[role="dialog"][data-state="open"]')

async function waitFor(find, description) {
  for (let attempt = 0; attempt < 160; attempt++) {
    const element = find()
    if (element) return element
    await new Promise(resolve => setTimeout(resolve, 35))
  }
  throw new Error(description)
}

const see = (value, within = () => document.body) => waitFor(() => text(within()).includes(value), value)
const findByText = (selector, value, within = () => document) =>
  waitFor(() => [...(within()?.querySelectorAll(selector) ?? [])].find(element => text(element) === value), value)
const click = async (...selection) => (await findByText(...selection)).click()

async function exercisePilot() {
  await click('button', '核對來源')
  await see('首批來源覆核')
  const first = await waitFor(() => dialog()?.querySelector('summary'), '來源草稿')
  first.click()
  const original = await findByText('details[open] a', 'Kickstarter原頁')
  if (!original.href.startsWith('https://example.org/projects/')) throw new Error('缺少 Kickstarter 原頁')
  const draft = await (await fetch('/api/radar')).json()
  if (draft.products.length || draft.runs.length) throw new Error('來源未確認就已入庫')

  await click('button', '確認來源並執行 G0')
  await see('已確認來源並完成 G0 初篩')
  await click('button', '回查本批研究任務')
  await see('G0 研究任務', dialog)
  await see('待補查', dialog)
  await click('button', '示例紙張定位夾', dialog)
  await see('可能的付費動機', dialog)
  await see('決策紀錄', dialog)
  await findByText('a', '開啟原頁', dialog)
  const close = await waitFor(() => dialog()?.querySelector('button:has(.sr-only)'), '關閉側欄詳情')
  close.click()
  await waitFor(() => !dialog(), '關閉側欄詳情')
  await see('示例刻度環')
}

exercisePilot().then(() => {
  document.body.dataset.qa = 'passed'
}).catch(error => {
  document.body.dataset.qa = 'failed'
  document.body.dataset.error = error.message
})
