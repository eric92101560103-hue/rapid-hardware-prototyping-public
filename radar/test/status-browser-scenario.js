const originalFetch = window.fetch.bind(window)
let unavailable = false
window.fetch = (...args) => unavailable && args[0] === '/api/background-jobs' && !args[1]?.method
  ? Promise.resolve(new Response('{}', {status:503})) : originalFetch(...args)
const dialog = () => document.querySelector('[role=dialog][data-state=open]')
const text = el => el?.textContent.trim() ?? ''
const wait = async (predicate, name) => {
  for(let n=0;n<500;n++) {
    const value=predicate()
    if(value)return value
    await new Promise(resolve=>setTimeout(resolve,35))
  }
  throw new Error(name)
}
const click = async (name, root=()=>document) => (await wait(()=>[...root().querySelectorAll('button')].find(b=>!b.disabled && text(b)===name),name)).click()
const see = (name,root=()=>document.body)=>wait(()=>text(root()).includes(name),name)
const post = async (path,body) => {
  const response=await originalFetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!response.ok)throw new Error('POST '+path)
  return response.json()
}
async function check() {
  await click('核對來源')
  await click('確認來源並執行 G0',dialog)
  const product = (await (await originalFetch('/api/radar')).json()).products[0]
  const running = await post('background-jobs',{scene:'等待中',productId:product.id})
  await see('生成中 · 已過')
  const row = [...document.querySelectorAll('.gateProduct')].find(b=>text(b).includes(product.name))
  row.click()
  await click('完整產品紀錄 ↗')
  await see(product.name,dialog)
  await wait(()=>document.querySelector('img[src*="'+running.id+'"]'),'完成並顯示縮圖')
  if(!text(dialog()).includes(product.name))throw new Error('更新打斷詳情')
  await click('關閉',dialog)
  unavailable=true
  await see('素材更新中斷')
  if(!document.querySelector('img[src*="'+running.id+'"]'))throw new Error('更新失敗時遺失快照')
  unavailable=false
  await click('重試讀取')
  await post('background-jobs',{scene:'故障'})
  await click('查看原因')
  await click('修改描述',dialog)
  const input=dialog().querySelector('textarea')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'已修正')
  input.dispatchEvent(new Event('input',{bubbles:true}))
  await click('送出新描述',dialog)
  await see('已完成',dialog)
  await click('查看上一次生成紀錄',dialog)
  await see('已處理',dialog)
  await click('關閉',dialog)
  await post('background-jobs',{scene:'故障'})
  await click('查看原因')
  await click('略過這次',dialog)
  await see('目前沒有待你處理的事項')
}
check().then(()=>document.body.dataset.qa='passed').catch(error=>{document.body.dataset.qa='failed';document.body.dataset.error=error.message})
