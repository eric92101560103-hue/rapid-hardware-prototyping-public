async function inspect() {
  async function wait(find, message) {
    for (let n=0; n<250; n++) {
      const value=find()
      if (value) return value
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    throw Error(message)
  }
  const overview = await wait(()=>document.querySelector('.researchSummary'), '缺少研究摘要')
  if(overview.querySelector('.researchResults,form')) throw Error('首頁展開了研究細節')
  overview.querySelector('a').click()
  const panel=await wait(()=>document.querySelector('.researchPanel'),'缺少研究工作區')
  const button=(name)=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===name)
  const active=()=>[...panel.querySelectorAll('.queueRow')]
  async function launch(trigger,market) {
    button(trigger).click()
    const form=await wait(()=>document.querySelector('[role="dialog"][data-state="open"] form'),'缺少範圍表單')
    const select=form.querySelector('select')
    select.value=market
    select.dispatchEvent(new Event('change',{bubbles:true}))
    await wait(()=>form.querySelector('legend').textContent.includes(market),'平台未切換')
    button('確認並開始研究').click()
    await wait(()=>panel.querySelector('.researchHeading')?.textContent.includes(market),'新任務未選取')
  }
  await launch('啟動研究任務','馬來西亞')
  await launch('再開一個研究任務','日本')
  await wait(()=>active().length===2,'應可同時監看兩批')
  const first=active().find(row=>row.textContent.includes('馬來西亞'))
  first.click()
  await wait(()=>first.getAttribute('aria-pressed')==='true','無法切換批次')
  const clock=()=>first.querySelector('.researchTime').textContent
  const before=clock()
  await wait(()=>clock()!==before,'執行中的時間沒有更新')
  button('停止並保留結果').click()
  await wait(()=>active().length===1 && panel.querySelector('.researchHeading').textContent.includes('部分完成'),'停止了錯誤的批次')
  const finished=()=>panel.querySelector('.researchHeading + small .researchTime').textContent
  const ended=finished()
  const live=()=>active()[0].querySelector('.researchTime').textContent
  const other=live()
  await wait(()=>live()!==other,'另一批沒有繼續計時')
  if(finished()!==ended) throw Error('結束後仍在計時')
}
inspect().then(()=>document.body.dataset.qa='passed').catch(e=>{document.body.dataset.qa='failed';document.body.dataset.error=e.message})
