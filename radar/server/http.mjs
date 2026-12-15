import { constants as bufferLimits } from 'node:buffer'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { createStore } from './store.mjs'
import { finishRun, productAction, RadarError, radarView, startRun } from './domain.mjs'
import { exportWorkspace, importWorkspace } from './backup.mjs'
import { startVerification, submitVerification } from './verification.mjs'
import { gatePolicy, writeGate } from './gates.mjs'
import { confirmPilot, pilotView } from './pilot.mjs'
import { createAdBackgrounds } from './ad-background.mjs'
import { createBackgroundJobs } from './background-jobs.mjs'
import { createCreative } from './creative.mjs'
import { createDiscovery } from './discovery.mjs'
import { researchSource as liveResearch } from './research-source.mjs'
import { markets } from './research-scope.mjs'

const MAX_BODY = 10 * 1024 * 1024
const formats = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }

function json(response, status, data, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  response.end(JSON.stringify(data))
}

async function readJson(request, backup = false) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new RadarError(415, '請使用 JSON。')
  }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let contents = ''
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (!backup && size > MAX_BODY) throw new RadarError(413, '資料超過 10 MB。')
    const part = decoder.decode(chunk, { stream: true })
    if (contents.length + part.length > bufferLimits.MAX_STRING_LENGTH) throw new RadarError(413, '備份超過本機 JSON 容量。')
    contents += part
  }
  try {
    return JSON.parse(contents + decoder.decode())
  } catch {
    throw new RadarError(400, 'JSON 格式錯誤。')
  }
}

async function serveFile(response, pathname, webRoot) {
  if (!webRoot) throw new RadarError(404, '找不到頁面。')
  const asset = pathname.startsWith('/assets/')
  const file = asset ? resolve(webRoot, '.' + decodeURIComponent(pathname)) : resolve(webRoot, 'index.html')
  if (asset && !file.startsWith(resolve(webRoot, 'assets') + sep)) throw new RadarError(404, '找不到檔案。')
  let content
  try {
    content = await readFile(file)
  } catch (error) {
    if (error.code === 'ENOENT') throw new RadarError(404, '找不到檔案。')
    throw error
  }
  response.writeHead(200, { 'Content-Type': (formats[extname(file)] ?? 'application/octet-stream') + '; charset=utf-8' })
  response.end(content)
}

export function createRadarServer({ databasePath, webRoot, mode = 'demo', adBackgrounds = createAdBackgrounds(), researchSource = liveResearch, creativeProvider }) {
  const pilot = mode === 'pilot'
  const store = createStore(databasePath, mode)
  const jobs = createBackgroundJobs(store, adBackgrounds)
  const creative = createCreative(store, creativeProvider)
  const discovery = pilot && createDiscovery(store, researchSource)
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
    response.setHeader('Referrer-Policy', 'no-referrer')
    try {
      const port = request.socket.localPort
      const suffix = port === 80 ? '' : ':' + port
      const host = request.headers.host?.toLowerCase()
      if (host !== '127.0.0.1' + suffix && host !== 'localhost' + suffix && host !== '[::1]' + suffix) {
        throw new RadarError(403, '僅接受本機主機名稱。')
      }
      const pathname = new URL(request.url, 'http://localhost').pathname
      if (!pathname.startsWith('/api/')) {
        if (request.method !== 'GET') throw new RadarError(405, '此頁面只接受讀取。')
        await serveFile(response, pathname, webRoot)
        return
      }
      const now = new Date().toISOString()
      const asset = pathname.match(/^\/api\/creative\/(images|approved)\/([a-f0-9-]+)$/)
      if (request.method === 'GET' && asset) {
        const approved=asset[1]==='approved'
        const bytes=store.getImage(asset[2]+(approved?'.approved':''))
        if(!bytes) throw new RadarError(404,'尚無完成的素材。')
        response.writeHead(200,{'Content-Type':approved?'image/png':'image/jpeg','Cache-Control':'private, no-cache'})
        return response.end(bytes)
      }
      if (request.method === 'GET' && pathname === '/api/creative')
        return json(response, 200, creative.view(new URL(request.url,'http://localhost').searchParams.get('productId')))
      const jobRoute = pathname.match(/^\/api\/background-jobs\/([a-f0-9-]+)\/(retry|dismiss|image)$/)
      if (request.method === 'GET' && pathname === '/api/background-jobs') {
        return json(response, 200, store.read().jobs.map(({ owner, ...job }) => job))
      }
      if (request.method === 'GET' && jobRoute?.[2] === 'image') {
        const bytes = store.getImage(jobRoute[1])
        if (!bytes) throw new RadarError(404, '尚無完成的背景圖。')
        response.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' })
        return response.end(bytes)
      }
      if (request.method === 'GET' && pathname === '/api/ad-background') {
        json(response, 200, { enabled: adBackgrounds.enabled })
        return
      }
      if (request.method === 'GET' && pathname === '/api/radar') {
        const state = store.read()
        json(response, 200, { ...radarView(state), ...(pilot && { pilot: pilotView(state), gatePolicy,
          researchMarkets:Object.fromEntries(Object.entries(markets).map(([market,sources])=>[market,Object.keys(sources)])) }) })
        return
      }
      if (request.method === 'GET' && pathname === '/api/workspace/export') {
        const filename = pilot ? 'radar-pilot.json' : 'radar-workspace.json'
        json(response, 200, exportWorkspace(store.read(), mode, store), { 'Content-Disposition': `attachment; filename="${filename}"` })
        return
      }
      if (request.method === 'POST') {
        const origin = request.headers.origin
        if (origin && origin !== `http://${request.headers.host}`) throw new RadarError(403, '僅接受本機介面的操作。')
        const input = await readJson(request, pathname === '/api/workspace/import')
        if (pathname === '/api/creative') return json(response, 200, creative.act(input))
        if (discovery && pathname === '/api/research') return json(response, 202, discovery.start(input))
        const research = pathname.match(/^\/api\/research\/([a-f0-9-]+)\/(stop|retry)$/)
        if (discovery && research) return research[2] === 'stop'
          ? json(response, 200, discovery.stop(research[1]))
          : json(response, 202, discovery.retry(research[1], input))
        const gateRoute = pathname.match(/^\/api\/products\/([^/]+)\/gate$/)
        if (pilot && gateRoute) return json(response, 200, store.transaction(state => writeGate(state, gateRoute[1], input, now)))
        if (pathname === '/api/background-jobs') return json(response, 202, jobs.start(input))
        if (jobRoute?.[2] === 'retry') return json(response, 202, jobs.start(input, jobRoute[1]))
        if (jobRoute?.[2] === 'dismiss') return json(response, 200, jobs.dismiss(jobRoute[1]))
        if (pilot && pathname === '/api/pilot/confirm') {
          json(response, 200, store.transaction(state => confirmPilot(state, input, now)))
          return
        }
        if (pilot && pathname === '/api/runs' && input?.stage === 1)
          return json(response, 201, store.transaction(state => startVerification(state, input, now)))
        const report = pathname.match(/^\/api\/runs\/([^/]+)\/report$/)
        if (pilot && report) return json(response, 200, store.transaction(state => submitVerification(state, report[1], input, now)))
        if (pilot && (pathname === '/api/runs' || pathname.startsWith('/api/runs/'))) {
          throw new RadarError(409, '真實試跑只接受來源覆核，示例任務請在示例工作區操作。')
        }
        if (pathname === '/api/ad-background') {
          json(response, 200, await adBackgrounds.generate(input))
          return
        }
        if (pathname === '/api/workspace/import') {
          const restored = store.transaction(state => importWorkspace(state, input, mode, store))
          if (discovery) discovery.recover()
          json(response, 201, restored)
          return
        }
        if (pathname === '/api/runs') {
          json(response, 201, store.transaction(state => startRun(state, input, now)))
          return
        }
        const finish = pathname.match(/^\/api\/runs\/([^/]+)\/finish$/)
        if (finish) {
          if (typeof input?.partial !== 'boolean') throw new RadarError(400, '請選擇模擬完成方式。')
          json(response, 200, store.transaction(state => finishRun(state, finish[1], input.partial, now)))
          return
        }
        const action = pathname.match(/^\/api\/products\/([^/]+)\/actions$/)
        if (action) {
          json(response, 200, store.transaction(state => productAction(state, action[1], input, now)))
          return
        }
      }
      throw new RadarError(404, '找不到這項操作。')
    } catch (error) {
      if (!(error instanceof RadarError)) console.error(error)
      json(response, error.status ?? 500, { message: error instanceof RadarError ? error.message : '本機服務發生錯誤。' })
    }
  })
  server.on('close', () => { creative.close(); if (discovery) discovery.close(); jobs.close(); store.close() })
  return server
}
