import { useMemo } from 'react'
import { Legend, SegBar } from '../components/ui'
import { fmtAmount, fmtUnit, pct } from '../lib/format'
import { adaEquivalent, projectTotal, addAmount, realProjects, recipients, snapshot, type Amount } from '../lib/model'
import { entityRoute } from '../lib/track'
import type { Patch } from '../lib/url'

export function Recipients({ params, setParams }: { params: Record<string, string>; setParams: (p: Patch) => void }) {
  const q = params.q ?? ''
  const rows = useMemo(() => {
    const price = snapshot.adaUsd
    return recipients(realProjects(snapshot), (a) => adaEquivalent(a, price)).map((r) => ({
      ...r,
      total: r.projects.reduce((a, p) => addAmount(a, projectTotal(p)), {} as Amount),
      held: r.projects.flatMap((p) => p.milestones).filter((m) => m.status === 'paused').length,
    }))
  }, [])
  const shown = rows.filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()))
  const max = rows[0]?.summary.total ?? 1
  const sizeFmt = (n: number) => '≈ ' + fmtUnit(n, 'ADA')
  const go = (name: string) => { location.hash = entityRoute({ kind: 'recipient', name }) }

  return (
    <div className="page">
      <header className="lede">
        <h1>Who received treasury money</h1>
        <p>Every organisation with a project that is paid in stages, largest first. The bar shows how much of its money is paid, waiting or on hold. Select a name to see its projects, payments and delivery reports.</p>
      </header>
      <section className="section">
        <div className="filters">
          <input type="search" placeholder="Find a recipient" aria-label="Find a recipient" value={q} onChange={(e) => setParams({ q: e.target.value })} />
          <span className="count">{shown.length} of {rows.length} recipients</span>
        </div>
        <div className="card">
          <Legend />
          <div className="table-wrap flush" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr><th>Recipient</th><th className="r">Promised</th><th style={{ minWidth: 220 }}>Where the money stands</th><th className="r">Paid</th><th className="r">On hold</th></tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.name} className="click" onClick={() => go(r.name)}>
                    <td style={{ minWidth: 220 }}>
                      <a className="cell-title" href={'#' + entityRoute({ kind: 'recipient', name: r.name })} onClick={(e) => e.stopPropagation()}>{r.name}</a>
                      <span className="cell-sub">{r.projects.length} project{r.projects.length === 1 ? '' : 's'}</span>
                    </td>
                    <td className="r">{fmtAmount(r.total)}</td>
                    <td><SegBar summary={r.summary} fmt={sizeFmt} height={12} scale={Math.max(r.summary.total / max, 0.02)} /></td>
                    <td className="r">{pct(r.summary.paidShare)}</td>
                    <td className="r">{r.held ? `${r.held} payment${r.held === 1 ? '' : 's'}` : <span className="muted">None</span>}</td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={5} className="muted">No recipient matches.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <p className="small muted prose">
          Bars share one scale. To compare sizes across currencies, dollar amounts are converted at today's ada price for the bar length only.
          Money that was approved without milestones has no recipient record here. It is listed under <a href="#money">Other money</a>.
        </p>
      </section>
    </div>
  )
}
