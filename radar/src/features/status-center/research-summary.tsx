import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { RUN, showTime, type ResearchRun } from '@/radar-api'
import { ResearchTime } from './research-time'

export function ResearchSummary({runs, openRun}: {runs:ResearchRun[]; openRun:(id:string)=>void}) {
  const research = runs.filter(run => run.scope.research)
  const active = research.filter(run => run.status === 'running').reverse()
  const recent = research.filter(run => run.status !== 'running')
    .sort((a,b) => (b.completedAt ?? b.createdAt).localeCompare(a.completedAt ?? a.createdAt)).slice(0,3)

  function row(run:ResearchRun) {
    const running = run.status === 'running'
    const platforms = run.sources.filter(source => !source.productId)
    const reported = platforms.filter(source => source.state !== 'pending').length
    const blocked = platforms.filter(source => source.state === 'blocked').length
    const products = new Map(run.sources.filter(source => source.productId && source.verdict)
      .map(source => [source.productId, source.verdict]))
    const candidates = [...products.values()].filter(verdict => verdict === 'candidate').length
    return <button key={run.id} className="researchSummaryRow" onClick={()=>openRun(run.id)}>
      <span><strong>{run.scope.market} · {run.scope.category}</strong>
        <small>{running ? <>平台已回報 {reported}/{platforms.length} · 已執行 <ResearchTime run={run}/></>
          : <>{showTime(run.completedAt ?? run.createdAt)} · 初篩 {products.size} 款 · 候選 {candidates}</>}
        </small></span>
      <span className={blocked ? 'amber' : 'summaryStatus'}>{blocked ? `${blocked} 個平台受阻` : RUN[run.status]}</span>
      <ChevronRight aria-hidden="true"/>
    </button>
  }
  return <section className="box researchSummary" aria-label="研究任務摘要">
    <header><h2>研究任務</h2><Link to="/runs">全部任務 <ArrowRight size={15} aria-hidden="true"/></Link></header>
    <h3>執行中 · {active.length}</h3>{active.map(row)}
    {recent.length>0 && <><h3>最近結束</h3>{recent.map(row)}</>}
    {!research.length && <p className="empty">尚無研究紀錄</p>}
  </section>
}
