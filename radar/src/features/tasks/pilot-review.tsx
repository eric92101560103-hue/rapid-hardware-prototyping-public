import { ArrowUpRight, Check, ClipboardCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SOURCE, showTime, type PilotBatch } from '@/radar-api'

export function SourceLink({ url, label = '開啟原頁' }: { url: string; label?: string }) {
  return <a href={url} target='_blank' rel='noreferrer' className='text-primary inline-flex items-center gap-1 underline underline-offset-4'>
    {label}<ArrowUpRight aria-hidden='true' className='size-3' />
  </a>
}

export function PilotReview({ batch, busy, onConfirm, onOpenRun }: {
  batch: PilotBatch
  busy: boolean
  onConfirm: () => void
  onOpenRun: (id: string) => void
}) {
  if (batch.runId) {
    const id = batch.runId
    return <section className='bg-muted/35 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3'>
      <div><h2 className='flex items-center gap-2 font-medium'><Check className='size-4' /> 已確認來源並完成 G0 初篩</h2>
        <p className='text-muted-foreground text-sm'>{batch.items.length} 個專案 · {batch.window.join(' 至 ')}</p></div>
      <Button variant='outline' onClick={() => onOpenRun(id)}>回查本批研究任務 <ArrowUpRight /></Button>
    </section>
  }

  return <section aria-labelledby='pilot-title' className='space-y-4 rounded-md border p-4 sm:p-5'>
    <div className='flex flex-wrap items-start justify-between gap-3'>
      <div className='space-y-1'>
        <h2 id='pilot-title' className='flex items-center gap-2 text-lg font-semibold'><ClipboardCheck className='size-5' /> 首批來源覆核</h2>
        <p className='text-muted-foreground text-sm'>{batch.items.length} 個 Kickstarter 專案 · {batch.window.join(' 至 ')}（台灣時間）</p>
      </div>
      <Badge variant='outline'>待你確認</Badge>
    </div>
    <p className='text-muted-foreground text-sm'>這批使用虛構資料與示例網址。確認後將寫入目前工作區。實際搜尋請使用「研究任務」。</p>
    <div className='divide-y rounded-md border'>
      {batch.items.map(item => <details className='px-4 py-3 text-sm' key={item.id}>
        <summary className='cursor-pointer font-medium'>{item.name} <span className='text-muted-foreground ms-2 text-xs'>{item.category}</span></summary>
        <div className='space-y-3 pt-3'>
          <p>{item.use}</p>
          <dl className='grid gap-2 sm:grid-cols-2'>
            <div><dt className='font-medium'>可能的付費動機</dt><dd className='text-muted-foreground'>{item.why}</dd></div>
            <div><dt className='font-medium'>台灣切入假設</dt><dd className='text-muted-foreground'>{item.opportunity}</dd></div>
            <div><dt className='font-medium'>製作路徑</dt><dd className='text-muted-foreground'>{item.making}</dd></div>
            <div><dt className='font-medium'>待補證據</dt><dd className='text-muted-foreground'>{item.gap}</dd></div>
          </dl>
          <ul className='space-y-2'>
            {item.sources.map(source => <li className='bg-muted/35 space-y-1 rounded-md p-3' key={source.name}>
              <div className='flex flex-wrap justify-between gap-2'><strong>{source.name}</strong><Badge variant='outline'>{SOURCE[source.state]}</Badge></div>
              <p>{source.note}</p>
              <p className='text-muted-foreground'>查詢 {source.query}{source.checkedAt && <> · 紀錄時間 {showTime(source.checkedAt)}</>}</p>
              {source.url && <SourceLink url={source.url} label={source.name + '原頁'} />}
            </li>)}
          </ul>
        </div>
      </details>)}
    </div>
    <Button disabled={busy} onClick={onConfirm}>確認來源並執行 G0</Button>
  </section>
}
