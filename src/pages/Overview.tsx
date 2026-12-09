import { useMemo } from 'react'
import { LineChart } from '../components/LineChart'
import { Ext, Legend, SegBar, Tile, UnitToggle } from '../components/ui'
import { fmtAda, fmtAmount, fmtDate, fmtUnit, pct, txUrl } from '../lib/format'
import type { Ledger } from '../lib/model'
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

export function Overview({ unit, setUnit, onRecipient, onTrack }: { unit: Unit; setUnit: (u: Unit) => void; onRecipient: (name: string) => void; onTrack: (query: string) => void }) {
  const now = snapshot.generatedAt
  const price = snapshot.adaUsd
  const projects = useMemo(() => realProjects(snapshot), [])
  const milestones = useMemo(() => projects.flatMap((p) => p.milestones), [projects])
  const flow = useMemo(() => treasuryFlow(snapshot.proposals), [])
  const rec = useMemo(() => reconcile(snapshot), [])
  const ret = useMemo(() => treasuryReturns(snapshot), [])
  const moves = useMemo(() => [...snapshot.movements].sort((a, b) => b.amount - a.amount), [])
  const untracked = useMemo(() => snapshot.proposals.filter((p) => p.status === 'enacted' && !p.projects.length).sort((a, b) => b.amount - a.amount), [])
  const untrackedTotal = untracked.reduce((a, p) => a + p.amount, 0)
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
        <details className="card terms">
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
                  <tr>
                    <td>Moved to custody accounts and not returned as ada
                      <div className="cell-sub">
                        {fmtAda(rec.exchangedAda)} was exchanged into {fmtUnit(rec.backUsd, 'USD')} of stablecoins for {rec.exchangedCount} budgets with dollar milestones.
                        {' '}{fmtAda(rec.noMilestones)} belongs to requests that never had milestones (Critical Integrations, the 2025 Tweag budget and the DeFi liquidity budget).
                        {' '}The rest is fees and small direct payments. A further {fmtAda(rec.backAda)} went out and came back as ada.
                      </div>
                    </td>
                    <td className="r">{fmtAda(rec.custody)}</td>
                  </tr>
                  <tr><td>Returned to the treasury</td><td className="r">{fmtAda(rec.returned)}</td></tr>
                  <tr><td>In the contracts, not assigned to a milestone</td><td className="r">{fmtAda(rec.idle)}</td></tr>
                  <tr><td>Not explained by the lines above<div className="cell-sub">{pct(Math.abs(rec.difference) / rec.approved)} of the total.</div></td><td className="r">{fmtAda(rec.difference)}</td></tr>
                </tbody>
              </table>
            </div>
            <details className="moves">
              <summary>Every transfer out of the contracts that was not a milestone payment ({moves.length})</summary>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>What the record says</th><th>Sent to</th><th className="r">Ada</th></tr></thead>
                  <tbody>
                    {moves.map((m) => (
                      <tr key={m.tx}>
                        <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(m.date)}</td>
                        <td><Ext href={txUrl(m.tx)}>{m.label}</Ext></td>
                        <td>{m.to}</td>
                        <td className="r">{fmtAda(m.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <details className="moves">
              <summary>Everything that came back into the contracts from custody ({snapshot.arrivals.length})</summary>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Budget it funds</th><th className="r">Amount</th><th className="r">Approved</th></tr></thead>
                  <tbody>
                    {snapshot.arrivals.map((x) => (
                      <tr key={x.tx}>
                        <td style={{ whiteSpace: 'nowrap' }}><Ext href={txUrl(x.tx)}>{fmtDate(x.date)}</Ext></td>
                        <td>{x.projects ? <a href={'#' + projectSlug(realProjects(snapshot).find((p) => p.id === x.projects![0])!)}>{x.label}</a> : <span className="muted">Not matched to a budget</span>}</td>
                        <td className="r" style={{ whiteSpace: 'nowrap' }}>{fmtAmount(x.amount)}</td>
                        <td className="r" style={{ whiteSpace: 'nowrap' }}>{x.approvedAda ? fmtAda(x.approvedAda) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p className="small muted">
              Each amount that came back matches one budget, so the exchange can be checked per project: vendors received between
              ${rec.rate[0].toFixed(3)} and ${rec.rate[1].toFixed(3)} for each ada approved, after Intersect's fee. The exchange itself is not visible.
              Intersect's custody address passes everything on the same day to a wallet with thousands of other transactions since 2023,
              which looks like a shared account at a custody or exchange provider.
            </p>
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
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3>Money handed back to the treasury: {fmtAda(ret.total)}</h3>
          <p className="small muted prose">
            Every transfer of ada back into the treasury since on-chain governance began, from any sender. {fmtAda(ret.identified)} can be tied to a sender.
            The last column says how: from the contract's own record, by following the ada back through earlier transactions, from a public statement, or only from a note the sender attached. Not every row is a refund: anyone can give ada to the treasury.
          </p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Came from</th><th>What is known</th><th>How we know</th><th className="r">Returned</th></tr></thead>
              <tbody>
                {ret.rows.map((r) => (
                  <tr key={r.tx}>
                    <td style={{ whiteSpace: 'nowrap' }}><Ext href={txUrl(r.tx)}>{fmtDate(r.date)}</Ext></td>
                    <td>{r.projectRef ? <a href={'#' + projectSlug(r.projectRef)}>{r.from}</a> : r.from}</td>
                    <td className="small muted">{r.reason}</td>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>{BASIS[r.basis]}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>{fmtAda(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ret.pending.length > 0 && (
            <>
              <h3 style={{ marginTop: 10 }}>Cancelled, but not returned yet: {fmtAda(ret.pendingTotal)}</h3>
              <p className="small muted prose">
                When milestones are cancelled, their ada goes back into the contract Intersect administers. It stays there until Intersect sends it on to the treasury.
                None of this ada has been reassigned to other work.
              </p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Cancelled</th><th>Project</th><th>Reason on record</th><th>Where the ada is now</th><th className="r">Amount</th></tr></thead>
                  <tbody>
                    {ret.pending.map((c) => (
                      <tr key={c.tx}>
                        <td style={{ whiteSpace: 'nowrap' }}><Ext href={txUrl(c.tx)}>{fmtDate(c.date)}</Ext></td>
                        <td><a href={'#' + projectSlug(c.projectRef)}>{c.projectRef.vendor}: {c.projectRef.label}</a><div className="cell-sub">{c.milestones} milestone{c.milestones === 1 ? '' : 's'}</div></td>
                        <td className="small muted"><Clamp text={c.reason} /></td>
                        <td className="small">{c.state === 'idle' ? `In the contract, untouched for ${Math.round((snapshot.generatedAt - c.date) / 864e5)} days` : 'Moved inside the contract'}</td>
                        <td className="r" style={{ whiteSpace: 'nowrap' }}>{fmtAda(c.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h3>Approved money this site cannot follow milestone by milestone: {fmtAda(untrackedTotal)}</h3>
          <p className="small muted prose">
            These {untracked.length} requests are not in the shared milestone record. Some were paid straight to the recipient, others sit in a contract
            without a published schedule. This is what their own requests and public reports say about oversight, plus the payments that can be read from the chain.
          </p>
          <div className="untracked">
            {untracked.map((a) => (
              <div key={a.id}>
                <div className="untracked-head">
                  <span style={{ fontWeight: 500 }}>{a.title.replace(/\.+$/, '')}</span>
                  <span className="num" style={{ fontWeight: 600 }}>{fmtAda(a.amount)}</span>
                </div>
                <p className="small muted">{a.reporting?.how ?? 'Nothing found beyond the request itself.'}</p>
                {a.reporting?.ledger && <LedgerView l={a.reporting.ledger} />}
                {a.reporting?.remaining !== undefined && (
                  <p className="small"><b>{fmtAda(a.amount - a.reporting.remaining)} paid out so far</b>, {fmtAda(a.reporting.remaining)} still in the contract.</p>
                )}
                {a.reporting && a.reporting.links.length > 0 && (
                  <p className="small">{a.reporting.links.map((l, i) => <span key={l.url}>{i > 0 && ' · '}<Ext href={l.url}>{l.label}</Ext></span>)}</p>
                )}
              </div>
            ))}
          </div>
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
                <button type="button" className="name linkish" title={`See projects for ${r.name}`} onClick={() => onRecipient(r.name)}>{r.name}</button>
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

/** Long contract text, shortened to its first sentences with the rest one click away. */
function Clamp({ text }: { text: string }) {
  if (text.length <= 260) return <>{text}</>
  const cut = text.slice(0, 240).replace(/\s+\S*$/, '')
  return <details className="clamp"><summary>{cut}… <span className="more">more</span></summary>{text.slice(cut.length)}</details>
}

const BASIS = { record: 'Contract record', traced: 'Traced on chain', reported: 'Public statement', label: 'Sender\'s note', unknown: 'Not known' } as const

function LedgerView({ l }: { l: Ledger }) {
  const usd = l.boughtUsd > 0
  return (
    <>
      <p className="small">
        <b>{fmtAda(l.paid.ADA)}{usd && <> and {fmtUnit(l.paid.USD, 'USD')}</>} paid out</b> in {l.payments.length} payments.
        {usd && <> {fmtAda(l.swappedAda)} was exchanged for {fmtUnit(l.boughtUsd, 'USD')} of stablecoins.</>}
        {l.returned > 0 && <> {fmtAda(l.returned)} was returned to the treasury unspent.</>}
        {' '}{fmtAda(l.left.ADA)}{usd && <> and {fmtUnit(l.left.USD, 'USD')}</>} is still in the contract.
      </p>
      <details className="moves">
        <summary>All {l.payments.length} payments</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Paid to</th><th>For</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {[...l.payments].reverse().map((x) => (
                <tr key={x.tx}>
                  <td style={{ whiteSpace: 'nowrap' }}><Ext href={txUrl(x.tx)}>{fmtDate(x.date)}</Ext></td>
                  <td>{x.to || 'Not named'}</td>
                  <td>{x.what}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>{fmtAmount(x.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
