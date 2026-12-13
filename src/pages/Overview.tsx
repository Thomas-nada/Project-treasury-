import { useMemo } from 'react'
import { ActivityList } from '../components/ActivityList'
import { LineChart } from '../components/LineChart'
import { MoneyMap } from '../components/MoneyMap'
import { Legend, SegBar, Tile, UnitToggle } from '../components/ui'
import { allActivity } from '../lib/activity'
import { flowGraph, pieces } from '../lib/flow'
import { lastSeen } from '../lib/follow'
import { byPillar } from '../lib/vision'
import type { Patch } from '../lib/url'
import { fmtAda, fmtAmount, fmtDate, fmtUnit, pct } from '../lib/format'
import {
  BUCKETS, BUCKET_LABEL, addAmount, inUnit, medianPayoutLagDays, projectSlug, realProjects, recipients, reconcile, treasuryReturns, scheduleSeries, snapshot, summarize, treasuryFlow,
  type Amount, type Milestone, type Project, type Unit,
} from '../lib/model'

interface Flagged { p: Project; m: Milestone }
const size = (m: Milestone) => (m.amount.ADA ?? 0) + ((m.amount.USDM ?? 0) + (m.amount.USDCx ?? 0)) / (snapshot.adaUsd ?? 1)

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

export function Overview({ unit, setUnit, onRecipient, onTrack, params, setParams }: { unit: Unit; setUnit: (u: Unit) => void; onRecipient: (name: string) => void; onTrack: (query: string) => void; params: Record<string, string>; setParams: (p: Patch) => void }) {
  const now = snapshot.generatedAt
  const price = snapshot.adaUsd
  const projects = useMemo(() => realProjects(snapshot), [])
  const milestones = useMemo(() => projects.flatMap((p) => p.milestones), [projects])
  const flow = useMemo(() => treasuryFlow(snapshot.proposals), [])
  const rec = useMemo(() => reconcile(snapshot), [])
  const ret = useMemo(() => treasuryReturns(snapshot), [])
  const untrackedTotal = useMemo(() => snapshot.proposals.filter((p) => p.status === 'enacted' && !p.projects.length).reduce((a, p) => a + p.amount, 0), [])
  // The newest entries a reader is likely to care about. Routine transfers between accounts are left to the full list.
  const recent = useMemo(() => allActivity().filter((e) => e.date <= now && e.kind !== 'moved' && e.kind !== 'exchanged' && e.kind !== 'requested').slice(0, 8), [now])
  const value = (a: Amount) => inUnit(a, unit)
  const inThisUnit = useMemo(() => milestones.filter((m) => inUnit(m.amount, unit) > 0), [milestones, unit])
  const sum = useMemo(() => summarize(inThisUnit, value), [inThisUnit, unit])
  const fmt = (n: number) => fmtUnit(n, unit)
  const series = useMemo(() => scheduleSeries(inThisUnit, value, now), [inThisUnit, unit, now])
  const ranked = useMemo(() => recipients(projects, value), [projects, unit])
  const top = ranked.slice(0, 12)
  const maxTotal = top[0]?.summary.total ?? 1
  const lag = useMemo(() => medianPayoutLagDays(milestones), [milestones])

  // The gist counts every milestone, in both currencies.
  const gist = useMemo(() => {
    const live = milestones.filter((m) => m.status !== 'cancelled')
    const paid = milestones.filter((m) => m.status === 'paid')
    return {
      live: live.length,
      paid: paid.length,
      paidAmount: paid.reduce((a, m) => addAmount(a, m.amount), {} as Amount),
      reported: paid.filter((m) => m.evidence.length).length,
    }
  }, [milestones])

  const flagged = useMemo(() => {
    const all: Flagged[] = projects.flatMap((p) => p.milestones.map((m) => ({ p, m })))
    const bySize = (a: Flagged, b: Flagged) => size(b.m) - size(a.m)
    return {
      paused: all.filter((f) => f.m.status === 'paused').sort(bySize),
      claimable: all.filter((f) => f.m.status === 'claimable').sort(bySize),
      noEvidence: all.filter((f) => f.m.status === 'paid' && f.m.requiresEvidence && !f.m.evidence.length).sort(bySize),
    }
  }, [projects])

  // Where all the approved ada stands, counted the way the map counts it.
  const stand = useMemo(() => {
    const o = Object.fromEntries(flowGraph(pieces(), {}, now, now).outs.map((x) => [x.id, x.value])) as Record<string, number>
    const v = (k: string) => o[k] ?? 0
    return { total: Object.values(o).reduce((a, x) => a + x, 0) || 1, paid: v('paidEvidence') + v('paidNoEvidence'), coming: v('claimable') + v('paused') + v('scheduled'), held: v('paused'), none: v('none') }
  }, [now])
  const seenBefore = lastSeen !== null
  const vision = useMemo(() => byPillar(), [])

  const paidCount = sum.buckets.paidEvidence.count + sum.buckets.paidNoEvidence.count
  const liveCount = sum.count - sum.buckets.cancelled.count
  const unlockedNow = series.find((p) => p.t === now)
  const usd = (ada: number) => (price ? `about $${Math.round((ada * price) / 1e6)}M at today's price` : null)
  const open = flow.voting.count

  return (
    <div className="page">
      <header className="lede">
        <h1>What happens to Cardano's treasury money</h1>
        <p>
          Cardano has a shared fund called the treasury. Anyone can ask for money from it, and holders of ada, Cardano's currency, vote on
          each request. This site follows the approved money: how much was promised, how much has been paid, and whether there is a
          public report of what was delivered.
        </p>
        <form className="track-entry" onSubmit={(e) => { e.preventDefault(); onTrack(String(new FormData(e.currentTarget).get('q') ?? '')) }}>
          <input name="q" type="search" placeholder="Track one thing: a name, an address or a transaction id" aria-label="Track one thing" />
          <button type="submit">Track</button>
        </form>
      </header>

      <section className="section" aria-label="The short version">
        <p className="verdict">
          <b>The short answer.</b> Of the {fmtAda(stand.total)} approved so far, {pct(stand.paid / stand.total)} has been paid out and {pct(stand.coming / stand.total)} is
          still to come. {pct(gist.paid ? gist.reported / gist.paid : 0)} of the payments made link a public delivery report.
          {stand.held > 0 && <> {fmtAda(stand.held)} is on hold.</>}
          {stand.none > 0 && <> {fmtAda(stand.none)} was approved without milestones, so this site cannot follow it stage by stage.</>}
        </p>
        <ol className="gist">
          <li className="card">
            <span className="gist-step">1 · The fund</span>
            <span className="gist-value">{fmtAda(snapshot.treasury.balance)}</span>
            <span className="gist-label">is in the treasury today</span>
            <span className="gist-note">{usd(snapshot.treasury.balance)}</span>
          </li>
          <li className="card">
            <span className="gist-step">2 · Approved</span>
            <span className="gist-value">{fmtAda(flow.enacted.amount)}</span>
            <span className="gist-label">has been approved for spending</span>
            <span className="gist-note">{flow.enacted.count} requests passed the vote, {flow.notApproved.count} did not{open ? `, ${open} are open` : ''}</span>
          </li>
          <li className="card">
            <span className="gist-step">3 · Paid</span>
            <span className="gist-value">{fmtAmount(gist.paidAmount)}</span>
            <span className="gist-label">has been paid out in stages</span>
            <span className="gist-note">{gist.paid} of {gist.live} planned payments made</span>
          </li>
          <li className="card">
            <span className="gist-step">4 · Reported</span>
            <span className="gist-value">{pct(gist.paid ? gist.reported / gist.paid : 0)}</span>
            <span className="gist-label">of payments have a delivery report</span>
            <span className="gist-note">{gist.reported} of {gist.paid} payments link a public document</span>
          </li>
        </ol>
        <details className="card terms" open={!seenBefore}>
          <summary>New to this? Six terms that explain the rest of the page</summary>
          <dl>
            <div><dt>Ada (₳)</dt><dd>Cardano's currency.{price ? ` One ada is worth about $${price.toFixed(2)} today.` : ''}</dd></div>
            <div><dt>Treasury</dt><dd>A shared fund that fills up automatically from network fees and newly issued ada. No company controls it.</dd></div>
            <div><dt>Funding request</dt><dd>A public proposal to take a set amount out of the treasury. It only goes through if it passes an on-chain vote.</dd></div>
            <div><dt>Milestone</dt><dd>One stage of a project with its own payment and due date. Most approved money is locked in a contract and released one milestone at a time.</dd></div>
            <div><dt>Delivery report</dt><dd>A document the recipient submits to show what was done for a milestone. Reviewers check it before the payment is released.</dd></div>
            <div><dt>On hold</dt><dd>The reviewers have paused a payment, usually because a report or acceptance form is missing.</dd></div>
          </dl>
        </details>
      </section>

      <section className="section" aria-label="Where every approved ada is">
        <div className="section-head">
          <div>
            <h2>Follow the money</h2>
            <p className="muted">Every ada the votes approved, from the treasury to who it was approved for and where it stands. Select any name to look inside it, or drag the date back to watch it happen.</p>
          </div>
        </div>
        <MoneyMap params={params} setParams={setParams} />
      </section>

      <section className="section" aria-label="By Cardano's 2030 goals">
        <h2>The same money, by Cardano's 2030 goals</h2>
        <p className="muted">Cardano's 2030 strategy sets five goals. This is how the approved ada divides between them, by this site's reading of each project.</p>
        <a className="card vision-strip" href="#vision">
          {vision.pillars.map((p) => (
            <span key={p.id}><b>{fmtAda(p.ada)}</b>{p.name}<span className="cell-sub">{pct(p.ada / (vision.total || 1))} of approved</span></span>
          ))}
        </a>
        <p className="small"><a href="#vision">See what has been paid and delivered for each goal →</a></p>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Step 2 in detail</span>
            <h2>How much was approved, and where it went</h2>
            <p className="muted">
              {pct(flow.toContracts.amount / flow.enacted.amount)} of the approved ada went into contracts that pay out milestone by milestone. The rest
              was paid straight to the recipient, who reports on it in their own way.
            </p>
          </div>
        </div>
        <div className="grid g-2">
          <div className="card flow">
            {[
              { name: 'In the treasury today', sub: `epoch ${snapshot.epoch}`, v: snapshot.treasury.balance, cls: 'ghost', n: null as number | null },
              { name: 'Approved for spending', sub: 'passed the vote', v: flow.enacted.amount, cls: '', n: flow.enacted.count },
              { name: 'Paid out in stages', sub: 'locked in milestone contracts', v: flow.toContracts.amount, cls: '', n: flow.toContracts.count, indent: true },
              { name: 'Paid straight to the recipient', sub: 'they report on it themselves', v: flow.direct.amount, cls: 'alt', n: flow.direct.count, indent: true },
              { name: 'Requests that did not pass', sub: 'voted down or expired', v: flow.notApproved.amount, cls: 'ghost', n: flow.notApproved.count },
            ].map((r) => (
              <div className={`flow-row ${r.indent ? 'indent' : ''}`} key={r.name}>
                <div className="name">{r.name}<small>{r.sub}</small></div>
                <div className="flow-track">
                  <div className={`flow-bar ${r.cls}`} style={{ width: `${(r.v / snapshot.treasury.balance) * 78}%` }} />
                  <span className="flow-val num">{fmtAda(r.v)}{r.n !== null && <small>{r.n} requests</small>}</span>
                </div>
              </div>
            ))}
            <p className="small muted">
              Bars share one scale. {open > 0 && <>A further {fmtAda(flow.voting.amount)} across {open} requests is being voted on now. </>}
              <a href="#requests">See every funding request</a>
            </p>
          </div>
          <div className="card">
            <h3>Treasury balance over time</h3>
            <p className="small muted">Ada in the treasury since mid 2024. It rises steadily and drops when approved money leaves.</p>
            <LineChart
              height={230}
              zeroBased={false}
              exactDates
              fmt={fmtAda}
              series={[{ name: 'Treasury balance', color: 'var(--c-paid)', points: snapshot.treasury.history.map((h) => ({ t: h.t, v: h.balance })) }]}
            />
          </div>
        </div>
        <div className="grid g-2">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h3>Where the {fmtAda(rec.approved)} in milestone contracts is now</h3>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr><td>Scheduled as ada milestones<div className="cell-sub">Paid, waiting or on hold. Cancelled ones left out.</div></td><td className="r">{fmtAda(rec.adaMilestones)}</td></tr>
                  <tr><td>Moved to custody accounts<div className="cell-sub">Mostly exchanged for {fmtUnit(rec.backUsd, 'USD')} of stablecoins to pay dollar milestones.</div></td><td className="r">{fmtAda(rec.custody)}</td></tr>
                  <tr><td>Returned to the treasury</td><td className="r">{fmtAda(rec.returned)}</td></tr>
                  <tr><td>In the contracts, not assigned to a milestone</td><td className="r">{fmtAda(rec.idle)}</td></tr>
                  <tr><td>Not explained by the lines above<div className="cell-sub">{pct(Math.abs(rec.difference) / rec.approved)} of the total.</div></td><td className="r">{fmtAda(rec.difference)}</td></tr>
                </tbody>
              </table>
            </div>
            <p className="small muted">
              Also on record: {fmtAda(ret.total)} handed back to the treasury from any sender, {fmtAda(ret.pendingTotal)} cancelled but not returned yet,
              and {fmtAda(untrackedTotal)} approved without milestones.
            </p>
            <p className="small"><a href="#money">See every exchange, transfer and return</a></p>
          </div>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <h3>Is spending within the agreed cap?</h3>
              <p className="small muted">Voters set a ceiling on how much ada may leave the treasury in each period. Only approved requests count towards it.</p>
            </div>
            {snapshot.ncl.map((n) => (
              <div key={n.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 500 }}>{n.label}</span>
                  <span className="num">{fmtAda(n.used)} of {fmtAda(n.limit)} used · {fmtAda(Math.max(n.limit - n.used, 0))} left</span>
                </div>
                <div className="cap" role="img" aria-label={`${pct(n.used / n.limit)} of the cap used`}>
                  <span style={{ width: `${Math.min(n.used / n.limit, 1) * 100}%` }} />
                </div>
                <span className="small muted">{n.count} requests, {fmtDate(n.from)} to {fmtDate(n.to)}. {n.note}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Latest</span>
            <h2>What happened most recently</h2>
            <p className="muted">The newest payments, reports, votes, holds and returns on record.</p>
          </div>
          <a href="#latest">See everything that has happened</a>
        </div>
        <div className="card trail">
          <ActivityList items={recent} />
        </div>
      </section>


      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Steps 3 and 4 in detail</span>
            <h2>How much has been paid, and is there a report for it</h2>
            <p className="muted">
              The contracts hold {projects.length} projects split into {milestones.length} milestones. Some milestones pay in ada, others in US dollar
              stablecoins bought with treasury ada. Pick one to look at. The two are never added together.
            </p>
          </div>
          <UnitToggle unit={unit} onChange={setUnit} />
        </div>
        <div className="grid g-4">
          <Tile label="Promised across milestones" value={fmt(sum.total)} note={`${sum.count} milestones`} />
          <Tile label="Paid so far" value={fmt(sum.paid)} note={`${pct(sum.paidShare)} of the money, ${paidCount} of ${liveCount} milestones`} />
          <Tile
            label="Paid money with a delivery report"
            value={pct(sum.paid ? sum.buckets.paidEvidence.value / sum.paid : 0)}
            note={`${sum.buckets.paidEvidence.count} of ${paidCount} paid milestones`}
          />
          <Tile label="On hold" value={fmt(sum.buckets.paused.value)} note={`${sum.buckets.paused.count} payments paused by reviewers`} />
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3>Where every milestone payment stands</h3>
          <SegBar summary={sum} fmt={fmt} height={28} />
          <div className="table-wrap">
            <table>
              <thead><tr><th>Status</th><th className="r">Milestones</th><th className="r">Money</th><th className="r">Share</th></tr></thead>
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
          <h3>Are payments keeping up with the plan?</h3>
          <p className="small muted">
            The grey line is money that has come due under the plan. The blue line is money actually paid. A gap means payments are waiting on a
            report, a sign-off, or the recipient.
            {unlockedNow && unlockedNow.paid !== null && <> Today the gap is {fmt(unlockedNow.unlocked - unlockedNow.paid)}.</>}
            {lag !== null && <> A typical payment arrives {Math.round(lag)} days after its due date.</>}
          </p>
          <div className="legend" style={{ margin: '10px 0 4px' }}>
            <span><i className="swatch" style={{ background: 'var(--c-cancel)' }} />Due under the plan</span>
            <span><i className="swatch" style={{ background: 'var(--c-paid)' }} />Paid</span>
          </div>
          <LineChart
            fmt={fmt}
            today={now}
            series={[
              { name: 'Due under the plan', color: 'var(--c-cancel)', points: series.map((p) => ({ t: p.t, v: p.unlocked })) },
              { name: 'Paid', color: 'var(--c-paid)', fill: true, points: series.map((p) => ({ t: p.t, v: p.paid })) },
            ]}
          />
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Worth a closer look</span>
            <h2>Where the record is incomplete or a payment is stuck</h2>
            <p className="muted">These are not accusations. A missing report can simply mean the document was accepted but never linked.</p>
          </div>
        </div>
        <div className="grid g-3">
          <WatchList title="On hold" blurb="Reviewers have paused the payment." items={flagged.paused} why={({ m }) => 'Reason given: ' + (m.pauseReason ?? 'none recorded')} />
          <WatchList title="Paid, no report linked" blurb="A report was required, and none is linked in the public record." items={flagged.noEvidence} why={({ m }) => m.title} />
          <WatchList title="Ready to collect" blurb="Due and approved. The recipient has not collected it yet." items={flagged.claimable} why={({ m }) => m.title} />
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <span className="step">Recipients</span>
            <h2>Who the money is going to</h2>
            <p className="muted">
              The {top.length} largest of {ranked.length} recipients with milestones in {unit === 'ADA' ? 'ada' : 'US dollar stablecoins'}. A longer bar means more
              money promised. Select a name to see their projects.
            </p>
          </div>
          <UnitToggle unit={unit} onChange={setUnit} />
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Legend />
          <div className="rank">
            {top.map((r) => (
              <div className="rank-row" key={r.name}>
                <button type="button" className="name linkish" title={`See everything about ${r.name}`} onClick={() => onRecipient(r.name)}>{r.name}</button>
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

