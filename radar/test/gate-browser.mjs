import assert from 'node:assert/strict'
import { test } from 'node:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withBrowser } from './browser-harness.mjs'
import { createStore } from '../server/store.mjs'
import { exportWorkspace } from '../server/backup.mjs'
import { confirmPilot } from '../server/pilot.mjs'
import { pilotBatch } from '../server/pilot-batch.mjs'
import { writeGate, gatePolicy } from '../server/gates.mjs'

test('首頁關卡流程圖能篩選、查證並覆核，缺口保留至人工處理', async ()=>{
  await withBrowser({mode:'pilot',scenario:'gate-browser-scenario.js',async prepare({assets}){
    const s=createStore(':memory:','pilot')
    try {
      const state=s.read(), now=new Date().toISOString()
      confirmPilot(state,{batchId:pilotBatch.id},now)
      const item=state.products[0]
      item.status='approved'
      item.program={batch:gatePolicy.batch,configuration:'測試用獨立定位件',studies:[]}
      const start=writeGate(state,item.id,{stage:2,action:'start',previous:null},now)
      writeGate(state,item.id,{stage:2,action:'report',previous:start.id,
        report:{stage:2,verdict:'review',summary:'待釐清產品分類',detail:'已核對品項，請補充用途。',sources:[{label:'測試來源',url:'https://example.org/source'}]}},now)
      await writeFile(join(assets,'gate-fixture.json'),JSON.stringify(exportWorkspace(state,'pilot',s)))
      return item.id
    } finally {s.close()}
  }, verify(view,id){assert.equal(view.decisions.findLast(d=>d.productId===id && d.gate).gate.status,'needs-evidence')}})
})
