import { useMemo } from 'react'
import { Ext } from '../components/ui'
import { fmtAda, fmtAmount, fmtDate, fmtUnit, pct, txUrl } from '../lib/format'
import { projectSlug, realProjects, reconcile, snapshot, treasuryReturns, type Ledger } from '../lib/model'

const SECTIONS = [['exchanged', 'Exchanged and held'], ['returned', 'Handed back'], ['no-milestones', 'Approved without milestones']] as const

/** Approved money that is not a milestone payment: exchanges, custody, returns, and requests without milestones. */
export function Money() {
  const rec = useMemo(() => reconcile(snapshot), [])
  const ret = useMemo(() => treasuryReturns(snapshot), [])
  const moves = useMemo(() => [...snapshot.movements].sort((a, b) => b.amount - a.amount), [])
  const untracked = useMemo(() => snapshot.proposals.filter((p) => p.status === 'enacted' && !p.projects.length).sort((a, b) => b.amount - a.amount), [])
  const untrackedTotal = untracked.reduce((a, p) => a + p.amount, 0)

  return (
    <div className="page">
      <header className="lede">
        <h1>Money that is not a milestone payment</h1>
        <p>
          Not all approved ada ends up as a scheduled payment to a recipient. Some is exchanged for stablecoins first, some is handed
          back to the treasury, and some was approved without any milestones. This page accounts for all of it.
        </p>
        <p className="small">
          On this page:{' '}
          {SECTIONS.map(([id, label], i) => (
            <span key={id}>{i > 0 && ' · '}<button type="button" className="linkish accent" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })}>{label}</button></span>
          ))}
        </p>
      </header>

      <section className="section" id="exchanged">
        <h2>Exchanged, held in custody, or waiting in a contract</h2>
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
      </section>

      <section className="section" id="returned">
        <h2>Handed back to the treasury</h2>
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
      </section>

      <section className="section" id="no-milestones">
        <h2>Approved without milestones</h2>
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
