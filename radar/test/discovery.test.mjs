import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createRadarServer } from '../server/http.mjs'
import { identity, listingUrl } from '../server/research-scope.mjs'

test('market selection constrains sources and accepts regional retail and project listings', async t=>{
  const listings={
    'Kickstarter':'https://www.kickstarter.com/projects/acme/desk-clip',
    'Amazon US':'https://www.amazon.com/Desk-Clip/dp/B012345678/ref=sr_1_1',
    'eBay US':'https://www.ebay.com/itm/123456789012',
    'Target US':'https://www.target.com/p/-/A-1234567890',
    'TikTok Shop US':'https://shop.tiktok.com/us/pdp/1234567890123456789',
    'Walmart US':'https://www.walmart.com/ip/sport-tool/123456789',
    'Makuake':'https://www.makuake.com/project/sample_clip/',
    'Amazon JP':'https://www.amazon.co.jp/dp/B012345678',
    'Amazon UK':'https://www.amazon.co.uk/dp/B012345678',
    'eBay UK':'https://www.ebay.co.uk/itm/123456789012',
    'Lazada MY':'https://www.lazada.com.my/products/clip-i123456-s112233.html',
    'Lazada SG':'https://www.lazada.sg/products/i123456-s112233.html',
    'Amazon SG':'https://www.amazon.sg/dp/B012345678',
  }
  const server=createRadarServer({databasePath:':memory:',mode:'pilot',researchSource:async({platform})=>({
    status:'found',note:'測試來源',items:[{name:'Clip',url:listings[platform],use:'定位'}]
  })})
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
  const api='http://127.0.0.1:'+server.address().port+'/api/'
  const view=async()=> (await fetch(api+'radar')).json()
  const start=(market,sources)=>fetch(api+'research',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({market,sources,category:'定位工具',keywords:'',exclusions:[],days:90,limit:10})})
  const {researchMarkets}=await view()
  for(const [market,sources] of Object.entries({'美國':['Kickstarter','Amazon US','eBay US','Target US','TikTok Shop US','Walmart US'],'日本':['Amazon JP','Makuake'],
      '英國':['Amazon UK','eBay UK'],'新加坡':['Lazada SG','Amazon SG'],'馬來西亞':['Lazada MY']})){
    for(const p of sources) assert.ok(researchMarkets[market]?.includes(p),market+' '+p)
    assert.equal((await start(market,sources)).status,202)
  }
  assert.equal((await start('美國',['Amazon JP'])).status,400)
  assert.equal((await start('日本',['TikTok Shop US'])).status,400)
  assert.equal((await start('英國',['Walmart US'])).status,400)
  const review=listingUrl('https://www.walmart.com/reviews/product/123456789','Walmart US')
  assert.equal(identity(listings['Walmart US'],'Walmart US'),identity(review,'Walmart US'))
  assert.equal(listingUrl('https://www.walmart.ca/en/ip/sport-tool/123456789','Walmart US'),null)
  assert.equal((await view()).products.length,Object.keys(listings).length)
})

test('a research task preserves partial G0 evidence on stop, retry and restore', async t => {
  const url = 'https://shopee.com.my/Disc-i.123.456'
  const item = {name:'Field disc', url, use:'Training grid', fit:'fits', fitNote:'80 mm printable disc',
    hypothesis:{audience:'台灣球隊',scenario:'小場練習',test:'比較布置時間'}, signal:null}
  const source = async ({platform, url:retryUrl, signal}) => {
    if (platform === 'Shopee MY') return {status:'found',note:'商品頁有品項，無交易日期。',items:[item,item]}
    if (retryUrl) return {status:'found',note:'單品補查',items:[{...item,url:retryUrl}]}
    await once(signal,'abort')
    throw Error('stopped')
  }
  async function serve() {
    const server=createRadarServer({databasePath:':memory:',mode:'pilot',researchSource:source})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    t.after(()=>server.close())
    return (path,body)=>fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,
      body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  }
  const api=await serve()
  const scope={market:'馬來西亞',sources:['Shopee MY','Decathlon MY'],category:'運動小物',days:90,limit:4,keywords:'',exclusions:[]}
  const res=await api('research',scope)
  assert.equal(res.status,202)
  const {id}=await res.json()
  async function until(predicate) {
    for(let n=0;n<100;n++){const v=await (await api('radar')).json();if(predicate(v))return v;await wait(15)}
    assert.fail('waiting for persisted research result')
  }
  const first=await until(v=>v.products.length===1)
  assert.equal(first.runs[0].status,'running')
  assert.equal(first.products[0].status,'observe')
  assert.equal((await api('research/'+id+'/stop',{})).status,200)
  const stopped=await (await api('radar')).json()
  assert.equal(stopped.runs[0].status,'partial')
  assert.equal(stopped.evidence.length,1)
  const retry='research/'+id+'/retry'
  assert.equal((await api(retry,{platform:'Decathlon MY',url})).status,400)
  assert.equal((await api(retry,{platform:'Decathlon MY',url:'https://www.decathlon.my/p/disc-1234501.html'})).status,202)
  const done=await until(v=>v.runs[0].status==='done')
  assert.equal(done.products.length,2)
  assert.equal(done.runs.length,1)
  const backup=await (await api('workspace/export')).json()
  const restored=await serve()
  const restore=await restored('workspace/import',backup)
  assert.equal(restore.status,201,await restore.text())
  assert.equal((await (await restored('radar')).json()).evidence.length,2)
})

test('matching SKU and price gate preorders, and findings survive a later blocked page', async t=>{
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei'}).format(new Date())
  const link=id=>'https://www.decathlon.my/p/disc-'+id+'.html'
  const sample=id=>({name:'Disc '+id,use:'訓練定位',url:link(id),fit:'fits',fitNote:'80 mm',
    productForm:'printable-core',corePart:'定位座固定標記的位置',
    makingFeasible:true,hypothesis:{audience:'台灣教練',scenario:'場地定位',test:'比較布置秒數'},
    signal:{url:link(id),note:'頁面顯示預購 MYR 12 並可下單',sameConfiguration:true,sameMarket:true,sameUse:true,
      type:'open-preorder',orderable:true,date:day,price:12,currency:'MYR'}})
  const server=createRadarServer({databasePath:':memory:',mode:'pilot',researchSource:async({onItem})=>{
    const a=sample(1234501), b=sample(1234502), c=sample(1234503)
    b.signal.url=a.url
    delete c.signal.price
    for(const item of [a,{...a,url:a.url+'?ref=search'},b,c]) onItem(item,['site:decathlon.my disc'])
    throw Error('下一頁無法讀取。')
  }})
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close())
  const api='http://127.0.0.1:'+server.address().port+'/api/'
  await fetch(api+'research',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    market:'馬來西亞',sources:['Decathlon MY'],category:'運動',exclusions:[],keywords:'disc',days:90,limit:8})})
  const view=await (await fetch(api+'radar')).json()
  assert.equal(view.runs[0].status,'partial')
  assert.deepEqual(view.products.map(p=>p.status),['candidate','observe','observe'])
  assert.equal(view.evidence.filter(e=>e.kind==='purchase').length,1)
  assert.ok(view.runs[0].sources[0].searches.includes('site:decathlon.my disc'))
})
