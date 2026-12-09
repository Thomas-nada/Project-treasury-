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
        <p>Everything here is read from public records and can be checked against them. The only hand-made part is a short list that links funding requests to projects.</p>
      </header>

      <section className="section">
        <h2>Sources</h2>
        <div className="card">
          <ul className="plain prose">
            <li><b>Withdrawal requests and treasury balance.</b> On-chain governance data through the <Ext href="https://koios.rest">Koios</Ext> public API.</li>
            <li><b>Projects, milestones, payouts, pauses and evidence.</b> The public API of the treasury milestone contracts that Intersect administers, the same data behind <Ext href="https://treasury.sundae.fi">treasury.sundae.fi</Ext>.</li>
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
            <li><b>Money paid straight to a recipient has no public milestone record.</b> Those withdrawals show as approved and stop there.</li>
            <li><b>Approved ada and milestone totals do not match one to one.</b> The overview breaks the difference down. The part exchanged for stablecoins is estimated, not traced transaction by transaction.</li>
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
            <li>Which recipients paid directly publish milestone reports that could be pulled in?</li>
            <li>Should Catalyst funds and the net change limit per budget period be shown next to these withdrawals?</li>
          </ul>
        </div>
      </section>
    </div>
  )
}
