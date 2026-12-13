import { useMemo } from 'react'
import { COLOR } from '../components/MoneyMap'
import { Ext, useTip } from '../components/ui'
import { OUTCOMES, OUTCOME_LABEL, type Outcome } from '../lib/flow'
import { fmtAda, pct } from '../lib/format'
import { byPillar, VISION } from '../lib/vision'

const paidOf = (by: Partial<Record<Outcome, number>>) => (by.paidEvidence ?? 0) + (by.paidNoEvidence ?? 0)

/** Where one amount stands, as a bar in the money map's colours. */
function StandBar({ by, total, scale = 1 }: { by: Partial<Record<Outcome, number>>; total: number; scale?: number }) {
  const { bind } = useTip()
  if (!total) return <div className="stand" />
  return (
    <div className="stand" style={{ width: `${Math.max(scale * 100, 1.5)}%` }}>
      {OUTCOMES.filter((o) => by[o]).map((o) => (
        <i key={o} style={{ flexGrow: by[o]!, background: COLOR[o] }} {...bind(<><b>{OUTCOME_LABEL[o]}</b><div className="row"><span>{pct(by[o]! / total)}</span><span>{fmtAda(by[o]!)}</span></div></>)} />
      ))}
    </div>
  )
}

export function Vision() {
  const { pillars, total, untagged, before } = useMemo(() => byPillar(), [])
  const most = Math.max(...pillars.map((p) => p.ada), 1)
  const loose = pillars.reduce((a, p) => a + p.loose, 0)
  const count = pillars.reduce((a, p) => a + p.items.length, 0)
  const approved = new Date(VISION.approved).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div className="stack">
      <header className="lede">
        <h1>Is the money going where Cardano said it wants to go?</h1>
        <p>
          Cardano's 2030 strategy sets five goals, called pillars. Voters approved it on {approved}. This page sorts every ada approved from the treasury
          by the pillar its project serves, and shows how much of that work has been paid for and reported as delivered.
        </p>
        <p className="small muted">
          The strategy is <Ext href={VISION.source}>Intersect's</Ext>. The sorting is this site's own reading of each project's description, not an official label,
          and {loose} of the {count} are marked as loose fits. {fmtAda(before)} of the {fmtAda(total)} was approved before the strategy existed.
        </p>
      </header>

      <section className="section" aria-label="Approved ada by pillar">
        <div className="card pillars">
          {pillars.map((p) => (
            <details key={p.id} className="pillar">
              <summary>
                <span className="pillar-name"><b>{p.name}</b><span className="cell-sub">{p.aim}</span></span>
                <span className="pillar-num"><b>{fmtAda(p.ada)}</b><span className="cell-sub">{pct(p.ada / (total || 1))} of approved · {p.items.length} project{p.items.length === 1 ? '' : 's'}</span></span>
                <span className="pillar-bar"><StandBar by={p.by} total={p.ada} scale={p.ada / most} /></span>
                <span className="pillar-num"><b>{p.ada ? pct(paidOf(p.by) / p.ada) : '–'}</b><span className="cell-sub">paid out</span></span>
                <span className="pillar-num"><b>{p.planned ? `${p.paid} of ${p.planned}` : '–'}</b><span className="cell-sub">{p.planned ? `milestones paid, ${p.reported} with a report` : 'no milestones to follow'}</span></span>
              </summary>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Project or request</th><th>Serves</th><th className="r">Approved</th><th>Where it stands</th><th className="r">Milestones paid</th></tr></thead>
                  <tbody>
                    {p.items.map((i) => (
                      <tr key={i.key}>
                        <td><a href={i.href}>{i.label}</a>{i.who && <span className="cell-sub">{i.who}</span>}</td>
                        <td>{i.focus}{i.loose && <span className="cell-sub">loose fit</span>}</td>
                        <td className="r num">{fmtAda(i.ada)}</td>
                        <td style={{ minWidth: 120 }}><StandBar by={i.by} total={i.ada} /></td>
                        <td className="r num">{i.planned ? `${i.paid} of ${i.planned}` : '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </div>
        <p className="small muted">
          Select a pillar to see its projects. Bars use the money map's colours: blue is paid, amber is on hold, grey is not due yet, pink has no milestones to follow.
          {untagged > 0 && ` ${fmtAda(untagged)} is not sorted yet.`}
        </p>
      </section>

      <section className="section" aria-label="The strategy's targets">
        <h2>What the strategy wants to move by 2030</h2>
        <p className="muted">The strategy's own measures. "At approval" is the figure it gave in January 2026. This site does not track them live yet.</p>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Measure</th><th>Area</th><th>At approval</th><th>2030 target</th></tr></thead>
            <tbody>
              {VISION.kpis.map((k) => (
                <tr key={k.metric}><td>{k.core ? <b>{k.metric}</b> : k.metric}{k.core && <span className="cell-sub">one of three headline measures</span>}</td><td>{k.area}</td><td>{k.baseline}</td><td>{k.target}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-label="Limits">
        <h2>What this page cannot tell you</h2>
        <div className="card prose">
          <p><b>It shows spending and delivery, not return.</b> Public records show what was approved, what was paid and what recipients reported as delivered. They do not show whether a project caused a measure to move, so no return on investment is given here.</p>
          <p><b>A milestone paid is not an outcome reached.</b> It means reviewers accepted that stage of the work. Whether the work changed how Cardano is used is a separate question.</p>
          <p><b>The sorting is a judgement.</b> A project can serve more than one pillar; each is placed in the one its description fits best. If you think one is misplaced, the correction is welcome.</p>
        </div>
      </section>
    </div>
  )
}
