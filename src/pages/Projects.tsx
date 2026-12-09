import { useMemo } from 'react'
import { Legend, Pill, SegBar } from '../components/ui'
import { fmtAmount, fmtDate, fmtUnit } from '../lib/format'
import {
  adaEquivalent, nextUnlock, projectCycle, projectSlug, projectState, projectTotal, PROJECT_STATE_LABEL, realProjects, snapshot, summarize,
  type ProjectState,
} from '../lib/model'

export interface ProjectFilters { q: string; cycle: string; state: string; vendor: string; sort: 'size' | 'paid' | 'next' | 'name'; }
export const defaultFilters: ProjectFilters = { q: '', cycle: 'all', state: 'all', vendor: 'all', sort: 'size' }

export function StatePill({ state }: { state: ProjectState }) {
  if (state === 'paused') return <Pill tone="warn">{PROJECT_STATE_LABEL[state]}</Pill>
  const color = state === 'complete' ? 'var(--c-paid)' : state === 'cancelled' ? 'var(--c-cancel)' : 'var(--c-sched)'
  return <Pill color={color}>{PROJECT_STATE_LABEL[state]}</Pill>
}

export function Projects({ filters, setFilters }: { filters: ProjectFilters; setFilters: (f: ProjectFilters) => void }) {
  const price = snapshot.adaUsd
  const rows = useMemo(
    () =>
      realProjects(snapshot).map((p) => {
        const size = (a: Parameters<typeof adaEquivalent>[0]) => adaEquivalent(a, price)
        const summary = summarize(p.milestones, size)
        return { p, summary, state: projectState(p), total: projectTotal(p), next: nextUnlock(p), cycle: projectCycle(p) }
      }),
    [price],
  )
  const vendors = useMemo(() => [...new Set(rows.map((r) => r.p.vendor))].sort((a, b) => a.localeCompare(b)), [rows])
  const set = (patch: Partial<ProjectFilters>) => setFilters({ ...filters, ...patch })

  const shown = useMemo(() => {
    const q = filters.q.trim().toLowerCase()
    const list = rows.filter(
      (r) =>
        (filters.cycle === 'all' || String(r.cycle) === filters.cycle) &&
        (filters.state === 'all' || r.state === filters.state) &&
        (filters.vendor === 'all' || r.p.vendor === filters.vendor) &&
        (!q || `${r.p.label} ${r.p.vendor} ${r.p.id}`.toLowerCase().includes(q)),
    )
    const by = {
      size: (a: typeof list[0], b: typeof list[0]) => b.summary.total - a.summary.total,
      paid: (a: typeof list[0], b: typeof list[0]) => b.summary.paidShare - a.summary.paidShare || b.summary.total - a.summary.total,
      next: (a: typeof list[0], b: typeof list[0]) => (a.next ?? Infinity) - (b.next ?? Infinity),
      name: (a: typeof list[0], b: typeof list[0]) => a.p.label.localeCompare(b.p.label),
    }[filters.sort]
    return [...list].sort(by)
  }, [rows, filters])

  const go = (slug: string) => { location.hash = slug }
  // Bars compare size across currencies, so stablecoin amounts are converted at today's ada price for bar length only.
  const sizeFmt = (n: number) => '≈ ' + fmtUnit(n, 'ADA')

  return (
    <div className="page">
      <header className="lede">
        <h1>Funded projects</h1>
        <p>Every project that is paid in stages. The bar shows how much of its money is paid, waiting or on hold. Select a project to see each milestone, payment and delivery report.</p>
      </header>
      <section className="section">
        <div className="filters">
          <input id="f-q" type="search" placeholder="Search project, recipient or ID" aria-label="Search projects" value={filters.q} onChange={(e) => set({ q: e.target.value })} />
          <select id="f-cycle" aria-label="Budget cycle" value={filters.cycle} onChange={(e) => set({ cycle: e.target.value })}>
            <option value="all">All budget cycles</option>
            <option value="2025">2025 budget</option>
            <option value="2026">2026 budget</option>
          </select>
          <select id="f-state" aria-label="Project status" value={filters.state} onChange={(e) => set({ state: e.target.value })}>
            <option value="all">Any status</option>
            {(Object.keys(PROJECT_STATE_LABEL) as ProjectState[]).map((s) => <option key={s} value={s}>{PROJECT_STATE_LABEL[s]}</option>)}
          </select>
          <select id="f-vendor" aria-label="Recipient" value={filters.vendor} onChange={(e) => set({ vendor: e.target.value })}>
            <option value="all">All recipients</option>
            {vendors.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <select id="f-sort" aria-label="Sort by" value={filters.sort} onChange={(e) => set({ sort: e.target.value as ProjectFilters['sort'] })}>
            <option value="size">Largest first</option>
            <option value="paid">Most paid first</option>
            <option value="next">Next payment first</option>
            <option value="name">Name</option>
          </select>
          <span className="count">{shown.length} of {rows.length} projects</span>
        </div>
        <div className="card">
          <Legend />
          <div className="table-wrap flush" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr><th>Project</th><th className="r">Promised</th><th style={{ minWidth: 200 }}>Where the money stands</th><th className="r">Paid</th><th className="r">Reports</th><th>Next payment due</th><th>Status</th></tr>
              </thead>
              <tbody>
                {shown.map(({ p, summary, state, total, next }) => {
                  const paidN = summary.buckets.paidEvidence.count + summary.buckets.paidNoEvidence.count
                  const live = summary.count - summary.buckets.cancelled.count
                  return (
                    <tr key={p.id} className="click" onClick={() => go(projectSlug(p))}>
                      <td style={{ minWidth: 260 }}>
                        <a className="cell-title" href={'#' + projectSlug(p)} onClick={(e) => e.stopPropagation()}>{p.label}</a>
                        <span className="cell-sub">{p.vendor} · {projectCycle(p)} budget</span>
                      </td>
                      <td className="r">{fmtAmount(total)}</td>
                      <td><SegBar summary={summary} fmt={sizeFmt} height={12} /></td>
                      <td className="r">{paidN}/{live}</td>
                      <td className="r">{paidN ? `${summary.buckets.paidEvidence.count}/${paidN}` : 'n/a'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{next ? fmtDate(next) : <span className="muted">None</span>}</td>
                      <td><StatePill state={state} /></td>
                    </tr>
                  )
                })}
                {!shown.length && <tr><td colSpan={7} className="muted">No project matches these filters.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <p className="small muted">Paid counts milestones paid out of those not cancelled. Reports counts paid milestones that link a delivery report.</p>
      </section>
    </div>
  )
}
