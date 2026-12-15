export const markets = {
  '馬來西亞': {'Shopee MY':'shopee.com.my', 'Decathlon MY':'decathlon.my', 'Lazada MY':'lazada.com.my'},
  '新加坡': {'Shopee SG':'shopee.sg', 'Decathlon SG':'decathlon.sg', 'Lazada SG':'lazada.sg', 'Amazon SG':'amazon.sg'},
  '美國': {'Kickstarter':'kickstarter.com','Amazon US':'amazon.com','eBay US':'ebay.com','Target US':'target.com','TikTok Shop US':'shop.tiktok.com','Walmart US':'walmart.com'},
  '日本': {'Makuake':'makuake.com','Amazon JP':'amazon.co.jp'},
  '英國': {'Amazon UK':'amazon.co.uk','eBay UK':'ebay.co.uk'},
}
const hosts=Object.assign({},...Object.values(markets))
const skuPattern=/(?:-|\/)([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|\d{6,})\.html$/i

// Capture the platform's stable listing ID so that tracking links share a history.
const itemPaths = {
  Amazon: /^\/(?:[^/]+\/dp|dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/ref=[^/]+)?\/?$/i,
  eBay: /^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/i,
  Target: /^\/p\/[^/]+\/A-(\d+)\/?$/i,
  Walmart: /^\/(?:ip\/(?:[^/]+\/)?|reviews\/product\/)(\d+)\/?$/i,
  TikTok: /^\/us\/pdp\/(?:[^/]+\/)?(\d{15,22})\/?$/i,
  Kickstarter: /^\/projects\/([\w-]+\/[\w-]+)(?:\/(?:rewards|description|faqs|posts|comments))?\/?$/i,
  Makuake: /^\/project\/([\w-]+)\/?$/i,
  Lazada: /^\/products\/(?:[^/]*-)?i(\d+)(?:-s(\d+))?\.html$/i,
  Shopee: /(?:-i\.|^\/product\/)(\d+)[./](\d+)\/?$/i,
  Decathlon: /^(?:\/[a-z]{2}-[a-z]{2})?\/p\/[^/]+\.html$/i,
}
function listingId(u,platform) {
  const brand=platform.split(' ')[0]
  const match=itemPaths[brand]?.exec(u.pathname)
  if (!match) return null
  if (brand==='Decathlon') return u.pathname.match(skuPattern)?.[1] ?? null
  return match.slice(1).filter(Boolean).join('/').toLowerCase()
}

export function validResearchScope(s) {
  const platforms = markets[s?.market]
  return Object.hasOwn(markets,s?.market) && s.mode === 'pilot' && s.stage === 0 && s.research === true &&
    typeof s.category === 'string' && s.category.trim().length > 0 && s.category.length <= 150 &&
    typeof s.keywords === 'string' && s.keywords.length <= 300 &&
    Number.isInteger(s.limit) && s.limit >= 1 && s.limit <= 20 &&
    Number.isInteger(s.days) && s.days >= 1 && s.days <= 90 && s.window === '近 ' + s.days + ' 天' &&
    Array.isArray(s.sources) && s.sources.length > 0 && new Set(s.sources).size === s.sources.length &&
    s.sources.every(p => Object.hasOwn(platforms,p)) && Array.isArray(s.exclusions) &&
    s.exclusions.length <= 12 && s.exclusions.every(v => typeof v === 'string' && v.trim() && v.length <= 100)
}

export function listingUrl(value, platform) {
  if (!Object.hasOwn(hosts,platform) || !URL.canParse(value)) return null
  const u = new URL(value)
  const domain = hosts[platform]
  if (!domain || u.protocol !== 'https:' || u.port || u.username || u.password ||
      ![domain,'www.' + domain].includes(u.hostname)) return null
  if (!listingId(u,platform)) return null
  u.hash = ''
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|sp_atk|xptdk|spm|enter_method$)/i.test(k)) u.searchParams.delete(k)
  return u.href
}

export function identity(url, platform) {
  const u = new URL(url)
  const variant=['modelid','variation','variant','size','var','sku_id','reward'].map(k=>u.searchParams.get(k) || '').join('/')
  return [platform,listingId(u,platform),variant].join('/')
}
