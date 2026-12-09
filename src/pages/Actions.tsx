import { useMemo, useState } from 'react'
import { Ext, Pill, SegBar } from '../components/ui'
import { fmtAda, fmtDate, fmtUnit, govActionUrl } from '../lib/format'
import { adaEquivalent, projectSlug, snapshot, summarize, treasuryFlow, type Proposal, type ProposalStatus } from '../lib/model'

const LABEL: Record<ProposalStatus, string> = { enacted: 'Approved and enacted', ratified: 'Approved, awaiting enactment', voting: 'Voting open', not_approved: 'Not approved' }
const COLOR: Record<ProposalStatus, string> = { enacted: 'var(--c-paid)', ratified: 'var(--c-claim)', voting: 'var(--c-sched)', not_approved: 'var(--c-cancel)' }

function Delivery({ a }: { a: Proposal }) {
  const projects = a.projects.map((id) => snapshot.projects.find((p) => p.id === id)!).filter(Boolean)
  if (a.status !== 'enacted') return <span className="muted">n/a</span>
  if (!projects.length) {
    return <span className="muted small">{a.instance ? 'In a milestone contract, no schedule published under this title' : 'Paid outside the milestone contracts, no public delivery record'}</span>
  }
  const summary = summarize(projects.flatMap((p) => p.milestones), (x) => adaEquivalent(x, snapshot.adaUsd))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 200 }}>
      <SegBar summary={summary} fmt={(n) => '≈ ' + fmtUnit(n, 'ADA')} height={10} />
      <span className="small">
        {projects.map((p, i) => (
          <span key={p.id}>{i > 0 && ', '}<a href={'#' + projectSlug(p)}>{projects.length > 1 ? p.id : 'Open project'}</a></span>
        ))}
      </span>
    </div>
  )
}

export function Actions() {
  const [status, setStatus] = useState('all')
  const [route, setRoute] = useState('all')
  const [q, setQ] = useState('')
  const flow = useMemo(() => treasuryFlow(snapshot.proposals), [])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return snapshot.proposals
      .filter((a) => (status === 'all' || a.status === status) && (route === 'all' || (route === 'contract' ? !!a.instance : !a.instance)) && (!needle || a.title.toLowerCase().includes(needle)))
      .sort((a, b) => b.submitted - a.submitted)
  }, [status, route, q])
  const shownTotal = shown.reduce((s, a) => s + a.amount, 0)

  return (
    <div className="page">
      <header className="lede">
        <h1>Treasury withdrawal requests</h1>
        <p>
          Every on-chain request to take ada out of the treasury. {flow.enacted.count} were enacted for {fmtAda(flow.enacted.amount)}, {flow.notApproved.count} did
          not pass{flow.voting.count ? `, ${flow.voting.count} are open` : ''}.
        </p>
      </header>
      <section className="section">
        <div className="filters">
          <input id="a-q" type="search" placeholder="Search by title" aria-label="Search withdrawal requests" value={q} onChange={(e) => setQ(e.target.value)} />
          <select id="a-status" aria-label="Outcome" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">Any outcome</option>
            {(Object.keys(LABEL) as ProposalStatus[]).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}
          </select>
          <select id="a-route" aria-label="Where the money goes" value={route} onChange={(e) => setRoute(e.target.value)}>
            <option value="all">Any destination</option>
            <option value="contract">Milestone contract</option>
            <option value="direct">Straight to recipient</option>
          </select>
          <span className="count">{shown.length} requests · {fmtAda(shownTotal)}</span>
        </div>
        <div className="card">
          <div className="table-wrap flush" style={{ marginTop: -8 }}>
            <table>
              <thead><tr><th>Request</th><th className="r">Amount</th><th>Outcome</th><th>Destination</th><th>Delivery so far</th></tr></thead>
              <tbody>
                {shown.map((a) => (
                  <tr key={a.id}>
                    <td style={{ minWidth: 280, maxWidth: 420 }}>
                      <span className="cell-title">{a.title}</span>
                      <span className="cell-sub">Submitted {fmtDate(a.submitted)} · <Ext href={govActionUrl(a.txHash, a.index)}>governance record</Ext></span>
                    </td>
                    <td className="r">{fmtAda(a.amount)}</td>
                    <td>
                      <Pill color={COLOR[a.status]}>{LABEL[a.status]}</Pill>
                      {a.decided && <div className="cell-sub">{fmtDate(a.decided)}</div>}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{a.instance ? 'Milestone contract' : 'Straight to recipient'}</td>
                    <td><Delivery a={a} /></td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={5} className="muted">No request matches these filters.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  )
}
