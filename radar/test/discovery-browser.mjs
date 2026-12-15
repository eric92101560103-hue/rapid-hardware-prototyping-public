import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withBrowser } from './browser-harness.mjs'

test('正式首頁啟動前置研究、查看 G0 與複製條件', async()=>{
  await withBrowser({mode:'pilot',scenario:'discovery-browser-scenario.js',
    researchSource:async({platform})=>platform==='Shopee MY'?
      {status:'blocked',note:'平台未回傳買家紀錄。',items:[]}:
      {status:'found',note:'一款定位碟。',items:[{
        name:'驗收用場地定位碟',use:'球場定位',url:'https://www.decathlon.my/p/disc-1234501.html',
        productForm:'printable-core',corePart:'可列印的圓盤本體用於標示球場上的位置',
        fit:'unknown',signal:null
      }]},
    verify(view){assert.equal(view.runs.length,1); assert.equal(view.products[0].status,'observe')}
  })
})

test('同時建立兩批研究、切換任務與獨立停止計時', async()=>{
  await withBrowser({mode:'pilot',scenario:'parallel-research-scenario.js',
    researchSource:({signal})=>new Promise(resolve=>signal.addEventListener('abort',
      ()=>resolve({status:'blocked',note:'停止',items:[]}),{once:true})),
    verify(view){
      assert.deepEqual(view.runs.map(r=>r.status),['partial','running'])
      assert.ok(view.runs[0].completedAt)
      assert.ok(view.runs[1].sources.every(q=>q.state==='pending'))
    }
  })
})
