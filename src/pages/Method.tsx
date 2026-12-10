import { useEffect, useState } from 'react'
import { Ext } from '../components/ui'
import { fmtDate } from '../lib/format'
import { BUCKETS, BUCKET_HELP, BUCKET_LABEL, snapshot } from '../lib/model'
import { CHANGES_SINCE, correctionsHref } from '../lib/site'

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
            <li><b>Transfers that are not milestone payments.</b> The contracts log every move to a custody account, between contracts, or back to the treasury. These are read from the chain and listed on the <a href="#money">Other money</a> page, together with the ada and stablecoins that came back.</li>
            <li><b>Returns to the treasury.</b> Every transfer back into the treasury is read from the chain. Returns made by a contract name their project and reason. Returns from ordinary wallets were traced by hand by following the ada back to a milestone payout, or are listed with the sender's own note. Cancelled milestones are compared with contract returns to show what has not come back.</li>
            <li><b>Contracts that pay without milestones.</b> Amaru and Harmonic Laboratories run their own contracts. Each payment out of them is read from the chain. Amaru labels every payment with the recipient and the invoice. Harmonic Laboratories does not label its payments.</li>
            <li><b>What the delivery reports say.</b> Each linked report file was downloaded and read. Most are Intersect's Milestone Acceptance Form, filled in by the recipient. The site shows shortened extracts of what the recipient wrote: the summary, how the criteria were met, quality and testing, and the reviewer's comments. People's names in the signature block are not kept. Ten files can be viewed by anyone but have downloads switched off by their owner. Those were read from the public on-screen view and are marked as such. One scanned report and one screenshot were read by eye and summarised. Five links point at a folder of files. For those, the file belonging to the milestone was picked by its name and is linked under the extract. Three private files could not be read.</li>
            <li><b>Milestone names.</b> Many contracts only number their milestones. Where the acceptance form gives a name, that name is added after the contract's number. Where there is no form yet, the name is taken from the first line of the contract's acceptance criteria. For two Intersect projects neither source gives a name, so 15 milestones are named by hand from the work packages and deliverables in the contract text. Forms and contracts often count from a different start, so the number on a form can differ from the one shown here.</li>
            <li><b>Votes.</b> The tally for each funding request comes from Koios: how many DReps and committee members voted each way, and the ada behind the DRep votes. Ada whose DRep did not vote counts as a no, as the chain counts it. How each individual voted is on the linked block explorer.</li>
            <li><b>The Latest list.</b> Payments, reports, votes, cancellations and returns are listed by the date in the public record. A hold, a moved due date or a changed amount has no date in the record, so each daily refresh is compared with the one before and the change is dated to the day it was first seen. This has been recorded since {fmtDate(CHANGES_SINCE)}.</li>
            <li><b>Spending caps.</b> The net change limits agreed by on-chain info actions, compared with the requests approved in each period.</li>
            <li><b>Requests without a milestone record.</b> Summarised by hand from the request text and from public reports, each with its source linked on the <a href="#money">Other money</a> page.</li>
            <li><b>Payout dates.</b> Block time of each payout transaction, from Koios.</li>
            <li><b>Ada price.</b> CoinGecko. Used for the dollar notes at the top of the overview, and to size bars that mix ada and stablecoin milestones.</li>
          </ul>
          <p className="small muted" style={{ marginTop: 12 }}>
            Snapshot taken {fmtDate(snapshot.generatedAt)} in epoch {snapshot.epoch}. A scheduled job refreshes it daily. If that stops, a notice appears at the top of every page after two days.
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
            <li><b>Report extracts are the recipient's own words.</b> They show what was claimed as delivered. Nobody here has checked those claims, and the extracts are shortened. The linked file is the full record.</li>
            <li><b>A missing report is a gap in the record, not proof that nothing was delivered.</b> A report can be accepted without ever being linked in the contract.</li>
            <li><b>Some approved money has no shared milestone record.</b> For those requests the <a href="#money">Other money</a> page says who oversees the money and links what they publish. That is a summary of their own statements, not a check of the work.</li>
            <li><b>Approved ada and milestone totals do not match one to one.</b> The <a href="#money">Other money</a> page breaks the difference down from on-chain transfers. The trail stops at the custody wallet, which is shared with other activity, so the exchange rate and the final recipient of unlabelled payments are not visible.</li>
            <li><b>Recipient names are read from contract labels.</b> Projects paid to the same address are grouped under one name. Two 2026 projects carry only a project title in the contract. Their recipients (Teragone for Mithril, Vacuumlabs for hardware wallet maintenance) are taken from the request text.</li>
            <li><b>Ada and stablecoins are never summed.</b> Pick the currency with the toggle on the overview.</li>
          </ul>
        </div>
      </section>

      {correctionsHref('Method') && (
        <section className="section">
          <h2>Found a mistake?</h2>
          <div className="card">
            <p className="prose">
              Every figure here can be checked against the public record, and some of it was matched or summarised by hand. If something is wrong
              or out of date, <a href={correctionsHref('Method')!} target="_blank" rel="noopener noreferrer">send a correction</a> and say where the right figure can be checked.
            </p>
          </div>
        </section>
      )}

      <section className="section">
        <h2>Open questions for feedback</h2>
        <div className="card">
          <ul className="plain prose">
            <li>Should delivery be rated beyond having a report on record, for example reviewed, accepted, disputed?</li>
            <li>Intersect exchanges ada for stablecoins through a custody account. Should it publish the rate and date of each exchange so the conversions can be checked?</li>
            <li>Harmonic Laboratories' contract pays out without labels. Should recipient-run contracts be asked to label payments the way Amaru does?</li>
          </ul>
        </div>
      </section>
    </div>
  )
}
