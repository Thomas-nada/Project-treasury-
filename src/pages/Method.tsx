import { Ext } from '../components/ui'
import { fmtDate } from '../lib/format'
import { BUCKETS, BUCKET_HELP, BUCKET_LABEL, snapshot } from '../lib/model'

export function Method() {
  return (
    <div className="page">
      <header className="lede">
        <h1>How this is put together</h1>
        <p>Everything here is read from public sources and can be checked against them. Nothing is entered by hand except the list that links governance actions to projects.</p>
      </header>

      <section className="section">
        <h2>Sources</h2>
        <div className="card">
          <ul className="plain prose">
            <li><b>Withdrawal requests and treasury balance.</b> On-chain governance data through the <Ext href="https://koios.rest">Koios</Ext> public API.</li>
            <li><b>Projects, milestones, payouts, pauses and evidence.</b> The public API of the treasury milestone contracts that Intersect administers, the same data behind <Ext href="https://treasury.sundae.fi">treasury.sundae.fi</Ext>.</li>
            <li><b>Payout dates.</b> Block time of each payout transaction, from Koios.</li>
            <li><b>Ada price.</b> CoinGecko, used only to size bars that mix ada and stablecoin milestones. It never appears in a figure.</li>
          </ul>
          <p className="small muted" style={{ marginTop: 12 }}>Snapshot taken {fmtDate(snapshot.generatedAt)} in epoch {snapshot.epoch}. A scheduled job can refresh it daily.</p>
        </div>
      </section>

      <section className="section">
        <h2>What each state means</h2>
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
            <li><b>Paid is not the same as delivered well.</b> A payout shows that the oversight process signed off. The linked evidence is the place to judge the work itself, and nobody has rated it here.</li>
            <li><b>Missing evidence is a gap in the record, not proof of a missing deliverable.</b> Early milestones were often accepted through forms that were never linked in the contract.</li>
            <li><b>Money paid straight to a recipient has no public milestone record.</b> Those withdrawals show as approved and stop there.</li>
            <li><b>Approved ada and milestone totals do not reconcile one to one.</b> Some ada was converted into stablecoins, some contracts pay out without a milestone schedule, and cancelled funds can return to the treasury.</li>
            <li><b>Recipient names are read from contract labels.</b> Projects paid to the same address are grouped under one name. A few labels carry only a project title.</li>
            <li><b>Ada and stablecoins are never summed.</b> Pick the currency with the toggle on the overview.</li>
          </ul>
        </div>
      </section>

      <section className="section">
        <h2>Open questions for feedback</h2>
        <div className="card">
          <ul className="plain prose">
            <li>Should delivery be rated beyond evidence on record, for example reviewed, accepted, disputed?</li>
            <li>Which recipients paid directly publish milestone reports that could be pulled in?</li>
            <li>Is a per-recipient page useful, with all their projects across budget cycles?</li>
            <li>Should Catalyst funds and the net change limit per budget period be shown next to these withdrawals?</li>
          </ul>
        </div>
      </section>
    </div>
  )
}
