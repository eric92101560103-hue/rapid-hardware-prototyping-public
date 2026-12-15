import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRadarServer } from '../server/http.mjs'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const chromium = process.env.CHROME_BIN ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
export const address = server => `http://127.0.0.1:${server.address().port}`

export async function withBrowser({ scenario, mode, adBackgrounds, researchSource, creativeProvider, prepare, verify }) {
  const temp = await mkdtemp(join(tmpdir(), 'radar-browser-'))
  const webRoot = join(temp, 'web')
  let server
  let browser
  try {
    await cp(dist, webRoot, { recursive: true })
    const index = join(webRoot, 'index.html')
    const assets = join(webRoot, 'assets')
    const harness = await readFile(new URL(scenario, import.meta.url), 'utf8')
    await writeFile(join(assets, scenario), harness)
    const html = await readFile(index, 'utf8')
    await writeFile(index, html.replace('</body>', `<script src="/assets/${scenario}"></script></body>`))
    server = createRadarServer({ databasePath: join(temp, 'workspace.sqlite'), webRoot, mode, adBackgrounds, researchSource, creativeProvider })
    const fixture = await prepare?.({ temp, assets, server })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = address(server)
    browser = spawn(chromium, [
      '--headless', '--no-sandbox', '--disable-gpu', '--no-first-run', '--disable-background-networking',
      `--user-data-dir=${join(temp, 'browser')}`, '--window-size=1365,900',
      '--virtual-time-budget=20000', '--dump-dom', url,
    ], { windowsHide: true, signal: AbortSignal.timeout(40_000) })
    let dom = ''
    let errors = ''
    browser.stdout.setEncoding('utf8').on('data', text => { dom += text })
    browser.stderr.setEncoding('utf8').on('data', text => { errors += text })
    const [exitCode] = await once(browser, 'close')
    assert.equal(exitCode, 0, errors)
    assert.match(dom, /<body[^>]*data-qa="passed"/, dom.match(/<body[^>]*>/)?.[0] ?? errors)
    const view = await (await fetch(url + '/api/radar')).json()
    await verify(view, fixture)
  } finally {
    if (browser && browser.exitCode === null && browser.signalCode === null) browser.kill()
    if (server) await new Promise(resolve => server.close(resolve))
    await rm(temp, { recursive: true, force: true, maxRetries: 4 })
  }
}
