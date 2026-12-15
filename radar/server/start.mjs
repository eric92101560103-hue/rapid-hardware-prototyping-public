import { mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'
import { createRadarServer } from './http.mjs'

try {
  loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

const pilot = process.argv.includes('--pilot')
const defaultPath = fileURLToPath(new URL(pilot ? '../.local/pilot.sqlite' : '../.local/workspace.sqlite', import.meta.url))
const databasePath = resolve((pilot ? process.env.RADAR_PILOT_DB : process.env.RADAR_DB) ?? defaultPath)
const webRoot = fileURLToPath(new URL('../dist', import.meta.url))
const port = Number((pilot ? process.env.RADAR_PILOT_PORT : process.env.RADAR_PORT) ?? (pilot ? 4174 : 4173))
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('RADAR_PORT 必須是有效的本機連接埠。')
mkdirSync(dirname(databasePath), { recursive: true })
const server = createRadarServer({ databasePath, webRoot, mode: pilot ? 'pilot' : 'demo' })
server.listen(port, '127.0.0.1', () => console.log(`海外產品雷達：http://127.0.0.1:${port}`))
