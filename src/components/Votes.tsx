import { fmtAda, govActionUrl } from '../lib/format'
import type { Proposal, Votes } from '../lib/model'
import { VOTE_THRESHOLD } from '../lib/site'
import { Ext } from './ui'

const pct1 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1)) + '%'
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** One line for a table cell: "DReps 75% yes · committee 7 to 0". */
export function VoteLine({ votes }: { votes?: Votes }) {
  if (!votes) return null
  const voted = votes.drep.yes + votes.drep.no + votes.drep.abstain + votes.committee.yes + votes.committee.no
  if (!voted) return <div className="cell-sub">No votes cast</div>
  return <div className="cell-sub">DReps {pct1(votes.drep.yesPct)} yes · committee {votes.committee.yes} to {votes.committee.no}</div>
}

function Bar({ value, need, label }: { value: number; need: number; label: string }) {
  return (
    <div className="vote-bar" role="img" aria-label={label}>
      <span className={value >= need ? 'pass' : ''} style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }} />
      <i style={{ left: `${need}%` }} />
    </div>
  )
}

/** The vote on one funding request, with who took part and what was needed to pass. */
export function VoteCard({ proposal: p }: { proposal: Proposal }) {
  const v = p.votes
  if (!v) return null
  const open = p.status === 'voting'
  const d = v.drep
  const c = v.committee
  return (
    <div className="card votes">
      <div className="vote-block">
        <div className="vote-head">
          <h3>DReps</h3>
          <span className="num">{pct1(d.yesPct)} yes{open ? ' so far' : ''} · {VOTE_THRESHOLD.drep}% needed</span>
        </div>
        <Bar value={d.yesPct} need={VOTE_THRESHOLD.drep} label={`${pct1(d.yesPct)} of DRep voting stake voted yes, ${VOTE_THRESHOLD.drep}% needed`} />
        <p className="small muted">
          DReps are representatives that ada holders hand their vote to. Their votes are weighted by the ada behind them.{' '}
          {plural(d.yes, 'DRep')} with {fmtAda(d.yesAda)} voted yes, {d.no} with {fmtAda(d.noAda)} voted no, {d.abstain} abstained.
          {d.silentAda > 0 && <> A further {fmtAda(d.silentAda)} counted as no without a vote: DReps who did not vote, and ada set to always vote no confidence.</>}
        </p>
      </div>
      <div className="vote-block">
        <div className="vote-head">
          <h3>Constitutional committee</h3>
          <span className="num">{c.yes} yes, {c.no} no{c.abstain ? `, ${c.abstain} abstained` : ''} · two thirds needed</span>
        </div>
        <Bar value={c.yesPct} need={VOTE_THRESHOLD.committee} label={`${pct1(c.yesPct)} of committee members voted yes, two thirds needed`} />
        <p className="small muted">
          The committee checks each request against Cardano's constitution. It does not judge whether the spending is a good idea.
        </p>
      </div>
      <p className="small">
        <Ext href={govActionUrl(p.id)}>See how each DRep and committee member voted</Ext>
        {open && <span className="muted"> · Voting is open until epoch {p.expiresEpoch}.</span>}
      </p>
    </div>
  )
}
