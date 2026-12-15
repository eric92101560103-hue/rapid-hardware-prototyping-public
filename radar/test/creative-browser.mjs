import assert from 'node:assert/strict'
import test from 'node:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { withBrowser } from './browser-harness.mjs'
import { createStore } from '../server/store.mjs'
import { exportWorkspace } from '../server/backup.mjs'
import { confirmPilot } from '../server/pilot.mjs'
import { pilotBatch } from '../server/pilot-batch.mjs'
import { writeGate, gatePolicy } from '../server/gates.mjs'

const portrait = jpeg.encode({
  width: 120,
  height: 180,
  data: Buffer.alloc(120 * 180 * 4, Buffer.from([55, 136, 103, 255])),
}).data.toString('base64')

const sheetPixels = Buffer.alloc(150 * 100 * 4, 255)
for (let y = 25; y < 75; y++) {
  for (const [start, end] of [[8, 29], [41, 100], [118, 143]]) {
    sheetPixels.fill(90, (y * 150 + start) * 4, (y * 150 + end) * 4)
  }
}
const sheet = jpeg.encode({ width: 150, height: 100, data: sheetPixels }).data.toString('base64')

test('從 G4 選品生成、下載、核准並交接對照素材', () =>
  withBrowser({
    mode: 'pilot',
    scenario: 'creative-browser-scenario.js',
    creativeProvider: {
      findSources: async () => [],
      generateImage: async (job) => job.kind === 'three-view' ? sheet : portrait,
    },
    async prepare({ assets }) {
      const store = createStore(':memory:', 'pilot')
      try {
        const state = store.read(),
          now = new Date().toISOString()
        confirmPilot(state, { batchId: pilotBatch.id }, now)
        const item = state.products[0]
        item.status = 'approved'
        item.program = { batch: gatePolicy.batch, configuration: '桌沿牌夾', studies: [] }
        let previous = null
        for (const stage of [2, 3, 4]) {
          const report = {
            stage,
            verdict: 'pass',
            summary: '符合條件',
            detail: '已確認證據',
            sources: [{ label: '來源', url: 'https://example.org/product' }],
          }
          if (stage === 4)
            report.economics = {
              price: 500,
              batch: 20,
              variable: 100,
              cac: 10,
              fixed: 100,
              prepayment: 100,
              refundReserve: 100,
              downsideLoss: 200,
            }
          previous = writeGate(state, item.id, { stage, action: 'start', previous }, now).id
          previous = writeGate(
            state,
            item.id,
            { stage, action: 'report', previous, report },
            now
          ).id
        }
        await writeFile(
          join(assets, 'creative-fixture.json'),
          JSON.stringify(exportWorkspace(state, 'pilot', store))
        )
      } finally {
        store.close()
      }
    },
    verify(view) {
      assert.ok(view.products.length)
    },
  }))
