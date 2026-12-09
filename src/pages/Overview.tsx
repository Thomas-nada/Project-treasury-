import { useMemo } from 'react'
import { LineChart } from '../components/LineChart'
import { Legend, SegBar, Tile, UnitToggle } from '../components/ui'
import { fmtAda, fmtAmount, fmtUnit, pct } from '../lib/format'
import {
  BUCKETS, BUCKET_LABEL, inUnit, medianPayoutLagDays, projectSlug, realProjects, recipients, scheduleSeries, snapshot, summarize, treasuryFlow,
  type Milestone, type Project, type Unit,
} from '../lib/model'

interface Flagged { p: Project; m: Milestone }

function WatchList({ title, blurb, items, why }: { title: string; blurb: string; items: Flagged[]; why: (f: Flagged) => string }) {
  const top = items.slice(0, 5)
  return (
    <div className="card watch">
      <div>
        <h3>{title} <span className="muted">({items.length})</span></h3>
        <p className="small muted">{blurb}</p>
      </div>
      {items.length === 0 ? <p className="small muted">None right now.</p> : (
        <ul>
          {top.map(({ p, m }) => (
            <li key={p.id + m.id}>
              <a href={'#' + projectSlug(p)}>{p.label}</a>
              <span className="num">{fmtAmount(m.amount)}</span>
              <span className="why">{why({ p, m })}</span>
            </li>
          ))}
        </ul>
      )}
      {items.length > top.length && <span className="more muted">Largest five shown. Open a project to see the rest.</span>}
    </div>
  )
}

export function Overview({ unit, setUnit }: { unit: Unit; setUnit: (u: Unit) => void }) {
  const now = snapshot.generatedAt
  const projects = useMemo(() => realProjects(snapshot), [])
  const milestones = useMemo(() => projects.flatMap((p) => p.milestones), [projects])
  const flow = useMemo(() => treasuryFlow(snapshot.proposals), [])
  const value = (a: Parameters<typeof inUnit>[0]) => inUnit(a, unit)
  const inThisUnit = useMemo(() => milestones.filter((m) => inUnit(m.amount, unit) > 0), [milestones, unit])
  const sum = useMemo(() => summarize(inThisUnit, value), [inThisUnit, unit])
  const fmt = (n: number) => fmtUnit(n, unit)
  const series = useMemo(() => scheduleSeries(inThisUnit, value, now), [inThisUnit, unit, now])
  const ranked = useMemo(() => recipients(projects, value), [projects, unit])
  const top = ranked.slice(0, 12)
  const maxTotal = top[0]?.summary.total ?? 1
  const lag = useMemo(() => medianPayoutLagDays(milestones), [milestones])

  const flagged = useMemo(() => {
    const all: Flagged[] = projects.flatMap((p) => p.milestones.map((m) => ({ p, m })))
    const bySize = (a: Flagged, b: Flagged) => (b.m.amount.ADA ?? 0) + (b.m.amount.USDM ?? 0) + (b.m.amount.USDCx ?? 0) - ((a.m.amount.ADA ?? 0) + (a.m.amount.USDM ?? 0) + (a.m.amount.USDCx ?? 0))
    return {
      paused: all.filter((f) => f.m.status === 'paused').sort(bySize),
      claimable: all.filter((f) => f.m.status === 'claimable').sort(bySize),
      noEvidence: all.filter((f) => f.m.status === 'paid' && f.m.requiresEvidence && !f.m.evidence.length).sort(bySize),
    }
  }, [projects])

  const paidCount = sum.buckets.paidEvidence.count + sum.buckets.paidNoEvidence.count
  const liveCount = sum.count - sum.buckets.cancelled.count
  const unlockedNow = series.find((p) => p.t === now)

  return (
    <div className="page">
      <header className="lede">
        <h1>Where Cardano treasury money goes, and what came back for it</h1>
        <p>
          Every withdrawal the community approved, followed from the governance vote to the milestone payout. Paid means the
          money left the contract. Evidence means a delivery document is on the public record.
        </p>
      </header>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Step 1 · Approval</span>
            <h2>{fmtAda(flow.enacted.amount)} approved out of the treasury</h2>
            <p className="muted">
              {flow.enacted.count} of {snapshot.proposals.length} withdrawal requests passed the on-chain vote. {pct(flow.toContracts.amount / flow.enacted.amount)} of
              the approved ada went into contracts that release it milestone by milestone.
            </p>
          </div>
        </div>
        <div className="grid g-2">
          <div className="card flow">
            {[
              { name: 'Treasury balance today', sub: `epoch ${snapshot.epoch}`, v: snapshot.treasury.balance, cls: 'ghost', n: null as number | null },
              { name: 'Approved withdrawals', sub: 'enacted on chain', v: flow.enacted.amount, cls: '', n: flow.enacted.count },
              { name: 'Into milestone contracts', sub: 'paid out per milestone', v: flow.toContracts.amount, cls: '', n: flow.toContracts.count, indent: true },
              { name: 'Paid straight to recipients', sub: 'no public milestone record', v: flow.direct.amount, cls: 'alt', n: flow.direct.count, indent: true },
              { name: 'Requests not approved', sub: 'expired or dropped', v: flow.notApproved.amount, cls: 'ghost', n: flow.notApproved.count },
            ].map((r) => (
              <div className={`flow-row ${r.indent ? 'indent' : ''}`} key={r.name}>
                <div className="name">{r.name}<small>{r.sub}</small></div>
                <div className="flow-track">
                  <div className={`flow-bar ${r.cls}`} style={{ width: `${(r.v / snapshot.treasury.balance) * 78}%` }} />
                  <span className="flow-val num">{fmtAda(r.v)}{r.n !== null && <small>{r.n} actions</small>}</span>
                </div>
              </div>
            ))}
            <p className="small muted">
              Bars share one scale. {flow.voting.count > 0 && <>A further {fmtAda(flow.voting.amount)} across {flow.voting.count} requests is being voted on now. </>}
              <a href="#actions">See every withdrawal request</a>
            </p>
          </div>
          <div className="card">
            <h3>Treasury balance</h3>
            <p className="small muted">Ada held by the treasury at the start of each epoch, since epoch 500.</p>
            <LineChart
              height={230}
              zeroBased={false}
              exactDates
              fmt={fmtAda}
              series={[{ name: 'Treasury balance', color: 'var(--c-paid)', points: snapshot.treasury.history.map((h) => ({ t: h.t, v: h.balance })) }]}
            />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Step 2 · Payout</span>
            <h2>{pct(sum.paidShare)} of the milestone money has been paid out</h2>
            <p className="muted">
              The contracts hold {projects.length} projects and {milestones.length} milestones. Some milestones pay in ada, others in USD
              stablecoins bought with treasury ada. The two are shown separately and never added together.
            </p>
          </div>
          <UnitToggle unit={unit} onChange={setUnit} />
        </div>
        <div className="grid g-4">
          <Tile label="Scheduled across milestones" value={fmt(sum.total)} note={`${sum.count} milestones`} />
          <Tile label="Paid to recipients" value={fmt(sum.paid)} note={`${paidCount} of ${liveCount} live milestones`} />
          <Tile
            label="Paid with evidence on record"
            value={pct(sum.paid ? sum.buckets.paidEvidence.value / sum.paid : 0)}
            note={`${sum.buckets.paidEvidence.count} of ${paidCount} paid milestones`}
          />
          <Tile label="Paused by oversight" value={fmt(sum.buckets.paused.value)} note={`${sum.buckets.paused.count} milestones on hold`} />
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3>Milestone value by state</h3>
          <SegBar summary={sum} fmt={fmt} height={28} />
          <div className="table-wrap">
            <table>
              <thead><tr><th>State</th><th className="r">Milestones</th><th className="r">Value</th><th className="r">Share</th></tr></thead>
              <tbody>
                {BUCKETS.map((b) => (
                  <tr key={b}>
                    <td><span style={{ display: 'inline-flex', alignItems: 'center' }}><i className={`swatch b-${b}`} />{BUCKET_LABEL[b]}</span></td>
                    <td className="r">{sum.buckets[b].count}</td>
                    <td className="r">{fmt(sum.buckets[b].value)}</td>
                    <td className="r">{sum.total ? pct(sum.buckets[b].value / sum.total) : 'n/a'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <h3>Unlocked by the schedule against actually paid</h3>
          <p className="small muted">
            Running totals. A milestone unlocks on its scheduled date. It is paid when the recipient withdraws, which needs sign-off.
            {unlockedNow && unlockedNow.paid !== null && <> Today {fmt(unlockedNow.unlocked - unlockedNow.paid)} has unlocked but is not paid.</>}
            {lag !== null && <> Across all currencies the median payout comes {Math.round(lag)} days after the unlock date.</>}
          </p>
          <div className="legend" style={{ margin: '10px 0 4px' }}>
            <span><i className="swatch" style={{ background: 'var(--c-cancel)' }} />Unlocked by schedule</span>
            <span><i className="swatch" style={{ background: 'var(--c-paid)' }} />Paid</span>
          </div>
          <LineChart
            fmt={fmt}
            today={now}
            series={[
              { name: 'Unlocked by schedule', color: 'var(--c-cancel)', points: series.map((p) => ({ t: p.t, v: p.unlocked })) },
              { name: 'Paid', color: 'var(--c-paid)', fill: true, points: series.map((p) => ({ t: p.t, v: p.paid })) },
            ]}
          />
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Step 3 · Follow-up</span>
            <h2>Milestones worth a closer look</h2>
            <p className="muted">Not accusations. These are the places where the public record is incomplete or a payout is on hold.</p>
          </div>
        </div>
        <div className="grid g-3">
          <WatchList title="Paused" blurb="Payout held back by the oversight committee." items={flagged.paused} why={({ m }) => m.pauseReason ?? 'No reason recorded'} />
          <WatchList title="Paid, no evidence linked" blurb="Evidence was required, none is linked in the contract record." items={flagged.noEvidence} why={({ m }) => m.title} />
          <WatchList title="Unlocked, not claimed" blurb="Ready to be paid, recipient has not withdrawn." items={flagged.claimable} why={({ m }) => m.title} />
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Recipients</span>
            <h2>Who the milestone money is scheduled for</h2>
            <p className="muted">
              Largest {top.length} of {ranked.length} recipients with milestones in {unit === 'ADA' ? 'ada' : 'USD stablecoins'}. Bar length is total scheduled value. <a href="#projects">See all projects</a>
            </p>
          </div>
          <UnitToggle unit={unit} onChange={setUnit} />
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Legend />
          <div className="rank">
            {top.map((r) => (
              <div className="rank-row" key={r.name}>
                <span className="name" title={r.name}>{r.name}</span>
                <SegBar summary={r.summary} fmt={fmt} height={14} scale={r.summary.total / maxTotal} />
                <span className="val">{fmt(r.summary.total)}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
