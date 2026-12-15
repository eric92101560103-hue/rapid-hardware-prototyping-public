import test from 'node:test'
import assert from 'node:assert/strict'
import { applyResearch } from '../server/apply-research.mjs'
import { evaluateCosts, sportsBatch, writeGate } from '../server/gates.mjs'

const sources=[{label:'試驗來源',url:'https://example.org/reference'}]
const costs={batch:10,price:500,variable:220,cac:80,fixed:1500,prepayment:11000,refundReserve:1000,downsideLoss:24000}
const report=(stage,verdict='pass')=>({stage,verdict,summary:'查證結論',detail:'配置、計算與資料限制',sources,...(stage===4 && {economics:costs})})
test('關卡依序送審、保留缺口、避免舊畫面重複核准；G4 上限含準備金',()=>{
  const item={id:'p',status:'approved',program:{batch:'sample-g4',configuration:'版本一',studies:[report(3),report(4)]}}
  const state={products:[item],decisions:[]}, now=new Date().toISOString()
  const act=(stage,action,more={})=>writeGate(state,'p',{stage,previous:state.decisions.at(-1)?.id??null,action,...more},now)
  assert.throws(()=>act(3,'start'))
  act(2,'start')
  assert.equal(act(2,'report',{report:report(2,'review')}).status,'review')
  assert.throws(()=>act(2,'approve',{note:'確認'}))
  const prev=state.decisions.at(-1).id
  act(2,'return',{note:'查權利項'})
  assert.throws(()=>act(2,'approve',{previous:prev,note:'過期',source:sources[0]}))
  act(2,'start')
  act(2,'report',{report:report(2,'review')})
  assert.equal(act(2,'approve',{note:'用途及分類已核實',source:sources[0]}).status,'passed')
  assert.equal(act(3,'submit-study').status,'passed')
  act(4,'start')
  assert.equal(act(4,'report',{report:{...report(4),economics:{...costs,refundReserve:1001}}}).status,'review')
  assert.throws(()=>act(4,'approve',{note:'接受',source:sources[0]}))
  assert.equal(evaluateCosts(costs).eligible,true)
  assert.equal(evaluateCosts({...costs,downsideLoss:24001}).eligible,false)
  assert.equal(evaluateCosts({...costs,price:300}).eligible,false)
  assert.throws(()=>evaluateCosts({...costs,price:-50}))
})

test('運動小物批次需要正式漏斗紀錄，並保留首批的既有歸屬',()=>{
  const now=new Date().toISOString()
  const item={id:'sports-1',key:'sports',category:'運動小物',status:'review',
    judgment:'建議通過 G1',reviewRunId:'g1'}
  const old={id:'old-1',key:'old',category:'運動小物',program:{batch:'sample-g4'}}
  const state={products:[item,old],runs:[{id:'g0',scope:{stage:0}}],decisions:[
    {productId:item.id,runId:'g1',action:'verify-result',evidenceIds:['purchase']},
  ]}
  const row={key:item.key,configuration:'台灣配置',reports:[report(2),report(3,'review')]}
  assert.throws(()=>applyResearch(state,[row],now,sportsBatch),/正式 G0/)
  assert.throws(()=>applyResearch(state,[{...row,key:old.key}],now,sportsBatch),/其他批次/)
  state.decisions.unshift({productId:item.id,runId:'g0',action:'screen',to:'candidate'})
  applyResearch(state,[row],now,sportsBatch)
  assert.equal(item.status,'approved')
  assert.equal(item.program.batch,sportsBatch)
  assert.equal(old.program.batch,'sample-g4')
  assert.deepEqual(state.decisions.filter(d=>d.gate).map(d=>d.gate.status),['running','passed','running','review'])
  const count=state.decisions.length
  applyResearch(state,[row],now,sportsBatch)
  assert.equal(state.decisions.length,count)
})
