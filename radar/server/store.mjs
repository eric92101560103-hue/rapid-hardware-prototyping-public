import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const records = {
  runs: 'runs',
  queries: 'source_queries',
  products: 'products',
  links: 'product_runs',
  evidence: 'evidence',
  decisions: 'decisions',
  jobs: 'background_jobs',
  creatives: 'product_creatives',
}

export function createStore(databasePath, mode = 'demo') {
  // SQLite releases this lock when the server exits, including an unexpected exit.
  // Only the owner of this workspace runs recovery or starts background work.
  const lease = new DatabaseSync(databasePath === ':memory:' ? ':memory:' : databasePath + '.worker')
  try { lease.exec('BEGIN IMMEDIATE') } catch (error) {
    lease.close()
    throw new Error('這個工作區已有服務執行中。', { cause: error })
  }
  const db = new DatabaseSync(databasePath)
  try {
    db.exec('CREATE TABLE IF NOT EXISTS radar_mode (singleton INTEGER PRIMARY KEY CHECK(singleton = 1), mode TEXT NOT NULL)')
    // Existing SQLite files predate pilot mode and belong to the demo.
    const legacy = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workspace'").get()
    db.prepare('INSERT OR IGNORE INTO radar_mode VALUES (1, ?)').run(legacy ? 'demo' : mode)
    if (db.prepare('SELECT mode FROM radar_mode WHERE singleton = 1').get().mode !== mode) {
      throw new Error('真實試跑和示例必須使用各自的 SQLite 資料庫。')
    }
  } catch (error) {
    db.close()
    lease.close()
    throw error
  }
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS workspace (id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS background_images (id TEXT PRIMARY KEY, image BLOB NOT NULL);
    ${Object.values(records).map(table => `
      CREATE TABLE IF NOT EXISTS ${table} (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id),
        data TEXT NOT NULL CHECK(json_valid(data))
      );
      CREATE INDEX IF NOT EXISTS ${table}_workspace ON ${table}(workspace_id);
    `).join('\n')}
  `)
  if (!db.prepare('SELECT id FROM workspace LIMIT 1').get()) {
    db.prepare('INSERT INTO workspace VALUES (?, ?)').run(randomUUID(), new Date().toISOString())
  }

  function read() {
    const workspace = db.prepare('SELECT id, created_at AS createdAt FROM workspace').get()
    const snapshot = { workspace }
    for (const [key, table] of Object.entries(records)) {
      const rows = db.prepare(`SELECT data FROM ${table} WHERE workspace_id = ? ORDER BY rowid`).all(workspace.id)
      snapshot[key] = rows.map(row => JSON.parse(row.data))
    }
    return snapshot
  }

  function transaction(change) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const before = read()
      const after = structuredClone(before)
      const result = change(after)
      if (before.workspace.id !== after.workspace.id || before.workspace.createdAt !== after.workspace.createdAt) {
        db.prepare('DELETE FROM workspace WHERE id = ?').run(before.workspace.id)
        db.prepare('INSERT INTO workspace VALUES (?, ?)').run(after.workspace.id, after.workspace.createdAt)
      }
      for (const [key, table] of Object.entries(records)) {
        const existing = new Map(before[key].map(record => [record.id, JSON.stringify(record)]))
        const upsert = db.prepare(`
          INSERT INTO ${table} (id, workspace_id, data) VALUES (?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET data=excluded.data
        `)
        for (const record of after[key]) {
          const encoded = JSON.stringify(record)
          if (existing.get(record.id) !== encoded) upsert.run(record.id, after.workspace.id, encoded)
          existing.delete(record.id)
        }
        if (existing.size) {
          const remove = db.prepare(`DELETE FROM ${table} WHERE id = ? AND workspace_id = ?`)
          for (const id of existing.keys()) remove.run(id, before.workspace.id)
        }
      }
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const putImage = (id, bytes) => db.prepare('INSERT INTO background_images VALUES (?, ?)').run(id, bytes)
  const getImage = id => db.prepare('SELECT image FROM background_images WHERE id = ?').get(id)?.image
  const hasImage = id => Boolean(db.prepare('SELECT 1 FROM background_images WHERE id = ?').get(id))
  const deleteImage = id => db.prepare('DELETE FROM background_images WHERE id = ?').run(id)
  return { read, transaction, putImage, getImage, hasImage, deleteImage, close: () => { try { db.close() } finally { lease.close() } } }
}
