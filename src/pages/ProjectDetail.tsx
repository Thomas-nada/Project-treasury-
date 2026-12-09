import { Ext, Legend, Pill, SegBar, Tile, statusColor } from '../components/ui'
import { fmtAda, fmtAmount, fmtDate, fmtUnit, govActionUrl, pct, safeUrl, txUrl } from '../lib/format'
import { adaEquivalent, projectCycle, projectState, projectTotal, snapshot, summarize, type Milestone, type Project } from '../lib/model'
import { StatePill } from './Projects'

const STATUS_LABEL: Record<string, string> = { paid: 'Paid', claimable: 'Unlocked, not claimed', scheduled: 'Scheduled', paused: 'Paused', cancelled: 'Cancelled', unknown: 'Unknown' }

function MilestoneRow({ m, last }: { m: Milestone; last: boolean }) {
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
          {m.status === 'paused' ? <Pill tone="warn">Paused</Pill> : <Pill color={statusColor(m.status)}>{STATUS_LABEL[m.status]}</Pill>}
          <span>Unlocks {fmtDate(m.due)}</span>
          {m.paidAt && m.paidTx && <span>Paid {fmtDate(m.paidAt)} · <Ext href={txUrl(m.paidTx)}>payout transaction</Ext></span>}
          {m.cancelTx && <span><Ext href={txUrl(m.cancelTx)}>cancellation transaction</Ext></span>}
        </div>
        {m.status === 'paused' && m.pauseReason && <div className="note-box">Reason on record: {m.pauseReason}</div>}
        {evidence.length > 0 ? (
          <div className="ms-meta">
            <span>Evidence:</span>
            {evidence.map((e, i) => (
              <span key={i}>{e.href ? <Ext href={e.href}>{e.label || 'document'}</Ext> : e.label} <span className="muted">({fmtDate(e.date)})</span></span>
            ))}
          </div>
        ) : m.status === 'paid' ? (
          <div className="ms-meta"><span>{m.requiresEvidence ? 'No evidence linked in the contract record.' : 'This milestone does not require evidence.'}</span></div>
        ) : null}
        {(m.description && m.description !== m.title) || m.acceptance ? (
          <details>
            <summary>Deliverables and acceptance criteria</summary>
            {m.description && <p>{m.description}</p>}
            {m.acceptance && <p><b>Acceptance criteria.</b> {m.acceptance}</p>}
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
  const ordered = [...p.milestones].sort((a, b) => a.due - b.due || a.n - b.n)

  return (
    <div className="page">
      <header className="detail-head">
        <a className="crumbs" href="#projects">← All projects</a>
        <h1>{p.label}</h1>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <StatePill state={projectState(p)} />
          <span className="muted">{p.vendor} · {projectCycle(p)} budget · <span className="mono">{p.id}</span></span>
        </div>
        {p.description && <p className="prose muted">{p.description}</p>}
      </header>

      <section className="section">
        <div className="grid g-4">
          <Tile label="Scheduled" value={fmtAmount(total)} note={`${p.milestones.length} milestones`} />
          <Tile label="Paid" value={fmtAmount(paidTotal)} note={`${paid.length} of ${live} live milestones, ${pct(summary.paidShare)} of value`} />
          <Tile label="Evidence on record" value={paid.length ? `${withEvidence}/${paid.length}` : 'n/a'} note="paid milestones with a document linked" />
          <Tile label="Paused or cancelled" value={`${summary.buckets.paused.count} / ${summary.buckets.cancelled.count}`} note="milestones paused / cancelled" />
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
            <dt>Approved by</dt>
            <dd>
              {actions.length === 0 && <span className="muted">No governance action linked yet.</span>}
              {actions.map((a) => (
                <div key={a.id}><Ext href={govActionUrl(a.txHash, a.index)}>{a.title}</Ext> <span className="muted">· {fmtAda(a.amount)} · enacted {fmtDate(a.decided)}</span></div>
              ))}
            </dd>
            <dt>Held in</dt>
            <dd>{instance?.label ?? 'Unknown contract'}</dd>
          </dl>
          {actions.length > 0 && (
            <p className="small muted" style={{ marginTop: 10 }}>
              Links between governance actions and projects are matched by title and checked by hand. One action can fund several projects, and
              stablecoin milestones were bought with the approved ada, so the two figures are not expected to be equal.
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <h2>Milestones</h2>
        <div className="card">
          {ordered.map((m, i) => <MilestoneRow key={m.id + i} m={m} last={i === ordered.length - 1} />)}
        </div>
      </section>
    </div>
  )
}
