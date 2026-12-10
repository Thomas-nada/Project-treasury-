import { useMemo } from 'react'
import { VoteLine } from '../components/Votes'
import { Ext, Pill, SegBar } from '../components/ui'
import { fmtAda, fmtDate, fmtUnit, govActionUrl } from '../lib/format'
import { entityRoute } from '../lib/track'
import type { Patch } from '../lib/url'
import { adaEquivalent, projectSlug, snapshot, summarize, treasuryFlow, type Proposal, type ProposalStatus } from '../lib/model'

const LABEL: Record<ProposalStatus, string> = { enacted: 'Approved', ratified: 'Approved, payment pending', voting: 'Vote open', not_approved: 'Did not pass' }
const COLOR: Record<ProposalStatus, string> = { enacted: 'var(--c-paid)', ratified: 'var(--c-claim)', voting: 'var(--c-sched)', not_approved: 'var(--c-cancel)' }

function Delivery({ a }: { a: Proposal }) {
  const projects = a.projects.map((id) => snapshot.projects.find((p) => p.id === id)!).filter(Boolean)
  if (a.status !== 'enacted') return <span className="muted">n/a</span>
  if (!projects.length) {
    return (
      <div className="small" style={{ maxWidth: 360 }}>
        <span className="muted">{a.reporting?.how ?? (a.instance ? 'In a milestone contract, but no milestone schedule is published.' : 'Paid straight to the recipient. No public delivery record found.')}</span>
        {a.reporting?.links.map((l) => <span key={l.url}> <Ext href={l.url}>{l.label}</Ext></span>)}
      </div>
    )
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

export function Actions({ params, setParams }: { params: Record<string, string>; setParams: (p: Patch) => void }) {
  const status = params.status && params.status in LABEL ? params.status : 'all'
  const route = params.paid === 'contract' || params.paid === 'direct' ? params.paid : 'all'
  const q = params.q ?? ''
  const all = (v: string) => (v === 'all' ? undefined : v)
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
        <h1>Funding requests</h1>
        <p>
          Every request to take ada out of the treasury, newest first. {flow.enacted.count} passed the vote for a total of {fmtAda(flow.enacted.amount)}, {flow.notApproved.count} did
          not pass{flow.voting.count ? `, ${flow.voting.count} are open` : ''}. For approved requests, the last column shows how much has been paid and reported so far. Select a request to see how the vote went and where its money is now.
        </p>
      </header>
      <section className="section">
        <div className="filters">
          <input id="a-q" type="search" placeholder="Search by title" aria-label="Search funding requests" value={q} onChange={(e) => setParams({ q: e.target.value })} />
          <select id="a-status" aria-label="Outcome" value={status} onChange={(e) => setParams({ status: all(e.target.value) })}>
            <option value="all">Any outcome</option>
            {(Object.keys(LABEL) as ProposalStatus[]).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}
          </select>
          <select id="a-route" aria-label="Where the money goes" value={route} onChange={(e) => setParams({ paid: all(e.target.value) })}>
            <option value="all">Any destination</option>
            <option value="contract">Paid in stages</option>
            <option value="direct">Paid straight to recipient</option>
          </select>
          <span className="count">{shown.length} requests · {fmtAda(shownTotal)}</span>
        </div>
        <div className="card">
          <div className="table-wrap flush" style={{ marginTop: -8 }}>
            <table>
              <thead><tr><th>Request</th><th className="r">Amount</th><th>Outcome</th><th>How it is paid</th><th>Paid and reported so far</th></tr></thead>
              <tbody>
                {shown.map((a) => (
                  <tr key={a.id}>
                    <td style={{ minWidth: 280, maxWidth: 420 }}>
                      <a className="cell-title" href={'#' + entityRoute({ kind: 'request', proposal: a })}>{a.title}</a>
                      <span className="cell-sub">Submitted {fmtDate(a.submitted)} · <Ext href={govActionUrl(a.id)}>voting record</Ext></span>
                    </td>
                    <td className="r">{fmtAda(a.amount)}</td>
                    <td>
                      <Pill color={COLOR[a.status]}>{LABEL[a.status]}</Pill>
                      {a.decided && <div className="cell-sub">{fmtDate(a.decided)}</div>}
                      <VoteLine votes={a.votes} />
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{a.instance ? 'In stages' : 'Straight to recipient'}</td>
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
