import { FollowButton } from '../components/Follow'
import { ReportView, useReports } from '../components/Report'
import { followKey } from '../lib/follow'
import { entityRoute } from '../lib/track'
import { Ext, Legend, Pill, SegBar, Tile, statusColor } from '../components/ui'
import { fmtAda, fmtAmount, fmtDate, fmtUnit, govActionUrl, pct, safeUrl, txUrl } from '../lib/format'
import { adaEquivalent, projectCycle, projectState, projectTotal, snapshot, summarize, type Milestone, type Project } from '../lib/model'
import { StatePill } from './Projects'

const STATUS_LABEL: Record<string, string> = { paid: 'Paid', claimable: 'Ready to collect', scheduled: 'Not due yet', paused: 'On hold', cancelled: 'Cancelled', unknown: 'Unknown' }

function MilestoneRow({ m, last, recordsEvidence }: { m: Milestone; last: boolean; recordsEvidence: boolean }) {
  const extracts = useReports()
  const evidence = m.evidence.map((e) => ({ ...e, href: safeUrl(e.url) }))
  return (
    <div className="ms">
      <div className="ms-rail">
        <span className="ms-dot" style={{ background: statusColor(m.status) }} />
        {!last && <span className="ms-line" />}
      </div>
      <div className="ms-body">
        <div className="ms-top">
          <h3>{m.title}</h3>
          <span className="ms-amt">{fmtAmount(m.amount, true)}</span>
        </div>
        <div className="ms-meta">
          {m.status === 'paused' ? <Pill tone="warn">On hold</Pill> : <Pill color={statusColor(m.status)}>{STATUS_LABEL[m.status]}</Pill>}
          <span>Due {fmtDate(m.due)}</span>
          {m.paidAt && m.paidTx && <span>Paid {fmtDate(m.paidAt)} · <Ext href={txUrl(m.paidTx)}>payment record</Ext></span>}
          {m.cancelTx && <span><Ext href={txUrl(m.cancelTx)}>cancellation record</Ext></span>}
        </div>
        {m.status === 'paused' && m.pauseReason && <div className="note-box">Reason given by reviewers: {m.pauseReason}</div>}
        {evidence.length > 0 ? (
          <div className="ms-meta">
            <span>Delivery report:</span>
            {evidence.map((e, i) => (
              <span key={i}>{e.href ? <Ext href={e.href}>{e.label || 'document'}</Ext> : e.label} <span className="muted">({fmtDate(e.date)})</span></span>
            ))}
            {evidence.map((e, i) => <div className="ms-report" key={i}><ReportView report={extracts?.[e.url]} /></div>)}
          </div>
        ) : m.status === 'paid' ? (
          <div className="ms-meta"><span>{!recordsEvidence ? 'This contract does not keep delivery reports. Payments are signed off by its oversight board.' : m.requiresEvidence ? 'No delivery report is linked in the public record.' : 'This milestone does not require a report.'}</span></div>
        ) : null}
        {(m.description && m.description !== m.title) || m.acceptance ? (
          <details>
            <summary>What was promised for this milestone</summary>
            {m.description && <p>{m.description}</p>}
            {m.acceptance && <p><b>How it is judged.</b> {m.acceptance}</p>}
          </details>
        ) : null}
      </div>
    </div>
  )
}

export function ProjectDetail({ project: p }: { project: Project }) {
  const price = snapshot.adaUsd
  const summary = summarize(p.milestones, (a) => adaEquivalent(a, price))
  const total = projectTotal(p)
  const paid = p.milestones.filter((m) => m.status === 'paid')
  const paidTotal = paid.reduce<typeof total>((a, m) => ({ ADA: (a.ADA ?? 0) + (m.amount.ADA ?? 0), USDM: (a.USDM ?? 0) + (m.amount.USDM ?? 0), USDCx: (a.USDCx ?? 0) + (m.amount.USDCx ?? 0) }), {})
  const live = p.milestones.filter((m) => m.status !== 'cancelled').length
  const withEvidence = paid.filter((m) => m.evidence.length).length
  const actions = p.proposals.map((id) => snapshot.proposals.find((x) => x.id === id)!).filter(Boolean)
  const instance = snapshot.instances.find((i) => i.id === p.instance)
  const siblings = snapshot.projects.filter((x) => x.conversion?.tx === p.conversion?.tx && p.conversion).length
  const ordered = [...p.milestones].sort((a, b) => a.due - b.due || a.n - b.n)

  return (
    <div className="page">
      <header className="detail-head">
        <a className="crumbs" href="#projects">← All projects</a>
        <h1>{p.label}</h1>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <FollowButton what="project" id={followKey.project(p.id)} />
          <StatePill state={projectState(p)} />
          <span className="muted"><a href={'#' + entityRoute({ kind: 'recipient', name: p.vendor })}>{p.vendor}</a> · {projectCycle(p)} budget · <span className="mono">{p.id}</span></span>
        </div>
        {p.description && <p className="prose muted">{p.description}</p>}
      </header>

      <section className="section">
        <div className="grid g-4">
          <Tile label="Promised" value={fmtAmount(total)} note={`${p.milestones.length} milestones`} />
          <Tile label="Paid" value={fmtAmount(paidTotal)} note={`${paid.length} of ${live} milestones, ${pct(summary.paidShare)} of the money`} />
          <Tile label="Delivery reports" value={p.recordsEvidence === false ? 'n/a' : paid.length ? `${withEvidence}/${paid.length}` : 'n/a'} note={p.recordsEvidence === false ? 'this contract keeps no reports' : 'paid milestones that link a report'} />
          <Tile label="On hold / cancelled" value={`${summary.buckets.paused.count} / ${summary.buckets.cancelled.count}`} note="milestones" />
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <SegBar summary={summary} fmt={(n) => '≈ ' + fmtUnit(n, 'ADA')} height={20} />
          <Legend />
        </div>
      </section>

      <section className="section">
        <h2>Where the money came from</h2>
        <div className="card">
          <dl className="kv">
            <dt>Approved in</dt>
            <dd>
              {actions.length === 0 && <span className="muted">No funding request linked yet.</span>}
              {actions.map((a) => (
                <div key={a.id}><Ext href={govActionUrl(a.id)}>{a.title}</Ext> <span className="muted">· {fmtAda(a.amount)} · approved {fmtDate(a.decided)}</span></div>
              ))}
            </dd>
            <dt>Held in</dt>
            <dd>{instance?.label ?? 'Unknown contract'}</dd>
            <dt>Released by</dt>
            <dd>{p.administrator ?? 'Intersect, with an independent oversight committee'}</dd>
            {p.conversion && (
              <>
                <dt>Exchanged</dt>
                <dd>
                  Approved as {fmtAda(p.conversion.approvedAda)}, paid in dollars. Intersect exchanged the ada through its custody account and{' '}
                  <Ext href={txUrl(p.conversion.tx)}>{fmtUnit(p.conversion.usd, 'USD')} arrived in the contract</Ext> on {fmtDate(p.conversion.date)}.
                  That is ${(p.conversion.usd / p.conversion.approvedAda).toFixed(3)} for each ada approved, after Intersect's fee.
                  {siblings > 1 && ' The figures cover all projects under this request.'}
                </dd>
              </>
            )}
            {p.reporting && (
              <>
                <dt>Also reported</dt>
                <dd>{p.reporting.how} {p.reporting.links.map((l) => <span key={l.url}><Ext href={l.url}>{l.label}</Ext> </span>)}</dd>
              </>
            )}
          </dl>
          {actions.length > 0 && (
            <p className="small muted" style={{ marginTop: 10 }}>
              Requests and projects are matched by title and checked by hand. One request can fund several projects, and
              stablecoin milestones were bought with the approved ada, so the two amounts are not expected to be equal.
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <h2>Milestones</h2>
        <div className="card">
          {ordered.map((m, i) => <MilestoneRow key={m.id + i} m={m} last={i === ordered.length - 1} recordsEvidence={p.recordsEvidence !== false} />)}
        </div>
      </section>
    </div>
  )
}
