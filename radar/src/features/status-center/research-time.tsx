import { useEffect, useState } from 'react'
import type { ResearchRun } from '@/radar-api'

export function ResearchTime({ run }: { run: ResearchRun }) {
  const running = run.status === 'running'
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [running])

  // Older research records store lifecycle transitions in the event notes.
  let started: number | null = Date.parse(run.createdAt)
  let elapsed = 0
  for (const event of run.events ?? []) {
    const at = Date.parse(event.at)
    if (started !== null && ['已保存部分結果。', '平台查核完成。'].includes(event.note)) {
      elapsed += Math.max(0, at - started)
      started = null
    } else if (started === null && event.note.startsWith('指定商品連結重試 ')) {
      started = at
    }
  }
  if (started !== null) {
    const end = running ? now : Date.parse(run.completedAt ?? '')
    elapsed += Math.max(0, end - started)
  }
  const seconds = Math.floor(elapsed / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const value = Number.isFinite(seconds)
    ? [hours > 0 && `${hours} 小時`, (minutes > 0 || hours > 0) && `${minutes} 分`, `${seconds % 60} 秒`].filter(Boolean).join(' ')
    : '未記錄'
  return <span className="researchTime" title="各次執行的累計時間，扣除補查前的等待">{value}</span>
}
