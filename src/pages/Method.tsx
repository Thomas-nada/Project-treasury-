import { useEffect, useState } from 'react'
import { Ext } from '../components/ui'
import { fmtDate } from '../lib/format'
import { BUCKETS, BUCKET_HELP, BUCKET_LABEL, snapshot } from '../lib/model'

export function Method() {
  // The CSV files ship with the hosted site. Embedded previews may not include them.
  const [hasCsv, setHasCsv] = useState(false)
  useEffect(() => {
    fetch('data/milestones.csv', { method: 'HEAD' }).then((r) => setHasCsv(r.ok)).catch(() => setHasCsv(false))
  }, [])
  return (
    <div className="page">
      <header className="lede">
        <h1>How this is put together</h1>
        <p>Everything here is read from public records and can be checked against them. The hand-made parts are a short list that links funding requests to projects, and the summaries for requests that have no milestone record.</p>
      </header>

      <section className="section">
        <h2>Sources</h2>
        <div className="card">
          <ul className="plain prose">
            <li><b>Withdrawal requests and treasury balance.</b> On-chain governance data through the <Ext href="https://koios.rest">Koios</Ext> public API.</li>
            <li><b>Projects, milestones, payouts, pauses and evidence.</b> The public API of the treasury milestone contracts that Intersect administers, the same data behind <Ext href="https://treasury.sundae.fi">treasury.sundae.fi</Ext>.</li>
            <li><b>Recipient-run contracts.</b> Some recipients run their own copy of the milestone contract. Their schedule and payouts are read from transaction metadata on chain. Blink Labs' Dingo grant is the first one included.</li>
            <li><b>Transfers that are not milestone payments.</b> The contracts log every move to a custody account, between contracts, or back to the treasury. These are read from the chain and listed on the overview.</li>
            <li><b>Spending caps.</b> The net change limits agreed by on-chain info actions, compared with the requests approved in each period.</li>
            <li><b>Requests without a milestone record.</b> Summarised by hand from the request text and from public reports, each with its source linked on the overview.</li>
            <li><b>Payout dates.</b> Block time of each payout transaction, from Koios.</li>
            <li><b>Ada price.</b> CoinGecko. Used for the dollar notes at the top of the overview, and to size bars that mix ada and stablecoin milestones.</li>
          </ul>
          <p className="small muted" style={{ marginTop: 12 }}>
            Snapshot taken {fmtDate(snapshot.generatedAt)} in epoch {snapshot.epoch}. A scheduled job can refresh it daily.
            {hasCsv && <> Download the numbers: <a href="data/milestones.csv" download>milestones.csv</a>, <a href="data/funding-requests.csv" download>funding-requests.csv</a>.</>}
          </p>
        </div>
      </section>

      <section className="section">
        <h2>What each status means</h2>
        <div className="card defs">
          {BUCKETS.map((b) => (
            <div key={b}>
              <b><i className={`swatch b-${b}`} />{BUCKET_LABEL[b]}</b>
              <span className="muted">{BUCKET_HELP[b]}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <h2>What this does not tell you</h2>
        <div className="card">
          <ul className="plain prose">
            <li><b>Paid is not the same as delivered well.</b> A payout shows that the oversight process signed off. The linked report is the place to judge the work itself, and nobody has rated it here.</li>
            <li><b>A missing report is a gap in the record, not proof that nothing was delivered.</b> A report can be accepted without ever being linked in the contract.</li>
            <li><b>Some approved money has no shared milestone record.</b> For those requests the overview says who oversees the money and links what they publish. That is a summary of their own statements, not a check of the work.</li>
            <li><b>Approved ada and milestone totals do not match one to one.</b> The overview breaks the difference down from on-chain transfers. What happens to ada after it reaches a custody account is not followed.</li>
            <li><b>Recipient names are read from contract labels.</b> Projects paid to the same address are grouped under one name. Two projects carry only a project title, so that title stands in for the recipient.</li>
            <li><b>Ada and stablecoins are never summed.</b> Pick the currency with the toggle on the overview.</li>
          </ul>
        </div>
      </section>

      <section className="section">
        <h2>Open questions for feedback</h2>
        <div className="card">
          <ul className="plain prose">
            <li>Should delivery be rated beyond having a report on record, for example reviewed, accepted, disputed?</li>
            <li>Amaru and Harmonic Laboratories run their own contracts. Should their payments be read from the chain the way Dingo is?</li>
          </ul>
        </div>
      </section>
    </div>
  )
}
