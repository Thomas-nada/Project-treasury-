import { Fragment, useMemo } from 'react'
import { COLOR } from '../components/MoneyMap'
import { Ext, useTip } from '../components/ui'
import { OUTCOMES, OUTCOME_LABEL, type Outcome } from '../lib/flow'
import { fmtAda, pct } from '../lib/format'
import type { Patch } from '../lib/url'
import { byPillar, VISION } from '../lib/vision'

type By = Partial<Record<Outcome, number>>
const paidOf = (by: By) => (by.paidEvidence ?? 0) + (by.paidNoEvidence ?? 0)
/** Money this site can follow stage by stage: everything that has milestones. */
const followable = (ada: number, by: By) => ada - (by.none ?? 0) - (by.other ?? 0)
const paidShare = (ada: number, by: By) => (followable(ada, by) > 0 ? pct(paidOf(by) / followable(ada, by)) : null)
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** Where one amount stands, as a bar in the money map's colours. */
function StandBar({ by, total, scale = 1 }: { by: By; total: number; scale?: number }) {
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

export function Vision({ params, setParams }: { params: Record<string, string>; setParams: (p: Patch) => void }) {
  const sinceOnly = params.since === '1'
  const { pillars, total, untagged, before, everything } = useMemo(() => byPillar(sinceOnly), [sinceOnly])
  const most = Math.max(...pillars.map((p) => p.ada), 1)
  const loose = pillars.reduce((a, p) => a + p.loose, 0)
  const count = pillars.reduce((a, p) => a + p.items.length, 0)
  const approved = new Date(VISION.approved).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const used = OUTCOMES.filter((o) => pillars.some((p) => p.by[o]))
  const name = (id: string) => VISION.pillars.find((p) => p.id === id)?.name ?? ''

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
          and {loose} of the {count} shown are marked as loose fits.
        </p>
      </header>

      <section className="section" aria-label="Approved ada by pillar">
        <div className="chips" role="group" aria-label="Which money to show">
          <button type="button" aria-pressed={!sinceOnly} onClick={() => setParams({ since: undefined })}>All approved money <span className="muted">{fmtAda(everything)}</span></button>
          <button type="button" aria-pressed={sinceOnly} onClick={() => setParams({ since: '1' })}>Approved since the strategy <span className="muted">{fmtAda(everything - before)}</span></button>
        </div>
        <p className="small muted">
          {sinceOnly
            ? `Only money approved after ${approved}, when voters could weigh a request against the strategy.`
            : `${fmtAda(before)} of this was approved before the strategy existed, so for that part this is a look back.`}
        </p>
        <div className="keys">
          {used.map((o) => <span key={o}><i className="map-key" style={{ background: COLOR[o] }} />{OUTCOME_LABEL[o]}</span>)}
        </div>
        <div className="card pillars">
          {pillars.map((p) => {
            const share = paidShare(p.ada, p.by)
            return (
              <details key={p.id} className="pillar">
                <summary>
                  <span className="pillar-name"><b>{p.name}</b><span className="cell-sub">{p.aim}</span></span>
                  <span className="pillar-num">
                    <b>{fmtAda(p.ada)}</b>
                    <span className="cell-sub">{pct(p.ada / (total || 1))} of the total · {plural(p.items.length, 'project')}{p.loose > 0 && ` · ${plural(p.loose, 'loose fit')}`}</span>
                  </span>
                  <span className="pillar-bar"><StandBar by={p.by} total={p.ada} scale={p.ada / most} /></span>
                  <span className="pillar-num">
                    <b>{!p.ada ? '–' : share ?? 'Not followed'}</b>
                    <span className="cell-sub">{!p.ada ? 'nothing approved' : share ? 'of milestone money paid out' : 'approved without milestones'}</span>
                  </span>
                  <span className="pillar-num">
                    <b>{p.planned ? `${p.paid} of ${p.planned}` : '–'}</b>
                    <span className="cell-sub">{p.planned ? `milestones paid, ${p.reported} with a report` : 'no milestones to follow'}</span>
                  </span>
                </summary>
                {p.items.length > 0 && (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Project or request</th><th className="r">Approved</th><th>Where it stands</th><th className="r">Milestones paid</th></tr></thead>
                      <tbody>
                        {p.areas.map((a) => (
                          <Fragment key={a.focus}>
                            <tr className="area-row">
                              <th scope="rowgroup">{a.focus}<span className="cell-sub">{plural(a.items.length, 'project')} · {pct(a.ada / p.ada)} of this pillar</span></th>
                              <th className="r num">{fmtAda(a.ada)}</th>
                              <th><StandBar by={a.by} total={a.ada} /></th>
                              <th className="r num">{a.planned ? `${a.paid} of ${a.planned}` : '–'}</th>
                            </tr>
                            {a.items.map((i) => (
                              <tr key={i.key}>
                                <td><a href={i.href}>{i.label}</a><span className="cell-sub">{[i.who, i.loose && 'loose fit'].filter(Boolean).join(' · ')}</span></td>
                                <td className="r num">{fmtAda(i.ada)}</td>
                                <td style={{ minWidth: 110 }}><StandBar by={i.by} total={i.ada} /></td>
                                <td className="r num">{i.planned ? `${i.paid} of ${i.planned}` : '–'}</td>
                              </tr>
                            ))}
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </details>
            )
          })}
        </div>
        <p className="small muted">
          Select a pillar to see its projects, grouped by the part of the strategy they serve. "Paid out" counts only money that has milestones.
          {untagged > 0 && ` ${fmtAda(untagged)} is not sorted yet.`}
        </p>
      </section>

      <section className="section" aria-label="The strategy's targets">
        <h2>What the strategy wants to move by 2030</h2>
        <p className="muted">The strategy's own measures. "At approval" is the figure it gave in January 2026. This site does not track them live yet. The pillar beside each is the closest one, by this site's reading.</p>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Measure</th><th>Closest pillar</th><th>At approval</th><th>2030 target</th></tr></thead>
            <tbody>
              {VISION.kpis.map((k) => (
                <tr key={k.metric}>
                  <td>{k.core ? <b>{k.metric}</b> : k.metric}<span className="cell-sub">{k.core ? 'one of three headline measures' : k.area}</span></td>
                  <td>{name(k.pillar)}</td><td>{k.baseline}</td><td>{k.target}</td>
                </tr>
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
