import { useMemo } from 'react'
import { ReportView, useReports } from '../components/Report'
import { FollowButton } from '../components/Follow'
import { VoteCard } from '../components/Votes'
import { followKey } from '../lib/follow'
import { Ext, Tile, statusColor } from '../components/ui'
import { fmtAda, fmtAmount, fmtDate, govActionUrl, safeUrl, txUrl } from '../lib/format'
import { projectSlug, type Amount, type Milestone } from '../lib/model'
import { entityRoute, entityTitle, lookup, promise, trailFor, type Entity, type EventKind, type Hit } from '../lib/track'

const EXAMPLES = ['Input Output', 'Catalyst', 'Amaru', 'Hydra', 'TxPipe']

const MODE_NOTE = {
  tx: 'This transaction is not in the treasury records this site holds. It may be unrelated to the treasury, or newer than the last data refresh.',
  address: 'This address is not one the treasury records name. Recipients often move money on to other wallets, which this site does not follow.',
  request: 'No funding request with that id.',
  text: 'Nothing found by that name. Try a shorter word, or a recipient, project or request title.',
  empty: '',
} as const

/** The reasons behind a milestone: what was promised, how it is judged, what was handed in. */
function Why({ m, paid }: { m: Milestone; paid: boolean }) {
  const { promised, judged } = promise(m)
  const extracts = useReports()
  const reports = m.evidence.map((e) => ({ ...e, href: safeUrl(e.url) }))
  if (!promised && !judged && !reports.length) return null
  return (
    <div className="why">
      {promised && <p><b>Promised</b>{promised}</p>}
      {judged && <p><b>Accepted when</b>{judged}</p>}
      {reports.map((e, i) => (
        <p key={i}>
          <b>{i === 0 ? 'Handed in' : ''}</b>
          <span>
            {e.href ? <Ext href={e.href}>{e.label || 'Delivery report'}</Ext> : e.label || 'Delivery report'}
            <span className="muted"> · filed {fmtDate(e.date)}{paid && m.paidAt && e.date > m.paidAt ? ', after the payment' : ''}</span>
            <ReportView report={extracts?.[e.url]} />
          </span>
        </p>
      ))}
      {paid && m.paidAt && <p><b>Dates</b>Payable from {fmtDate(m.due)}, paid {fmtDate(m.paidAt)}</p>}
    </div>
  )
}

function Summary({ text }: { text: string }) {
  if (text.length < 260) return <span className="cell-sub">{text}</span>
  return (
    <details className="clamp cell-sub">
      <summary>{text.slice(0, 240).replace(/\s\S*$/, '')}… <span className="more">Read more</span></summary>
      {text}
    </details>
  )
}

export function Track({ query, setQuery }: { query: string; setQuery: (q: string) => void }) {
  const result = useMemo(() => lookup(query), [query])
  return (
    <div className="page">
      <section className="lede">
        <h1>Track one thing</h1>
        <p className="prose muted">
          Type a recipient, project or funding request to see its whole money trail. Or paste a Cardano address or transaction id to find out what it is in treasury terms.
        </p>
        <input
          className="track-input" type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="A name, an address (addr1… or stake1…) or a transaction id" aria-label="What to track"
        />
        {!query.trim() && (
          <p className="small muted">
            Try:{' '}
            {EXAMPLES.map((x, i) => <span key={x}>{i > 0 && ' · '}<button className="linkish" onClick={() => setQuery(x)}>{x}</button></span>)}
          </p>
        )}
      </section>

      {query.trim() && (
        <section className="section">
          {result.hits.length === 0 ? (
            <div className="card">
              <p>{MODE_NOTE[result.mode]}</p>
              {(result.mode === 'tx' || result.mode === 'address') && (
                <p className="small" style={{ marginTop: 8 }}>
                  <Ext href={result.mode === 'tx' ? txUrl(query.trim()) : `https://cexplorer.io/${query.trim().startsWith('stake1') ? 'stake' : 'address'}/${query.trim()}`}>Look it up on a block explorer</Ext>
                </p>
              )}
            </div>
          ) : (
            <div className="card hits">
              {result.mode !== 'text' && <p className="small muted">{result.mode === 'tx' ? 'This transaction is:' : result.mode === 'address' ? 'This address is:' : 'Found:'}</p>}
              {result.hits.map((h, i) => <HitRow key={i} hit={h} />)}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function HitRow({ hit }: { hit: Hit }) {
  const body = (
    <>
      <span className="hit-title">{hit.title}</span>
      {hit.sub && <span className="hit-sub">{hit.sub}</span>}
    </>
  )
  return (
    <div className="hit">
      {hit.entity ? <a className="hit-main" href={'#' + entityRoute(hit.entity)}>{body}<span className="hit-go">See the money trail →</span></a> : <div className="hit-main">{body}</div>}
      {hit.tx && <span className="small"><Ext href={txUrl(hit.tx)}>Transaction</Ext></span>}
    </div>
  )
}

const KIND: Record<EventKind, { label: string; color: string }> = {
  approved: { label: 'Approved', color: 'var(--accent)' },
  requested: { label: 'Requested', color: statusColor('scheduled') },
  exchanged: { label: 'Exchanged', color: statusColor('claimable') },
  paid: { label: 'Paid', color: statusColor('paid') },
  cancelled: { label: 'Cancelled', color: statusColor('cancelled') },
  returned: { label: 'Returned', color: statusColor('paused') },
}
const UPCOMING = { claimable: 'Ready to collect', scheduled: 'Not due yet', paused: 'On hold' } as const
const has = (a: Amount) => Object.values(a).some((v) => (v ?? 0) > 0)

export function TrailPage({ entity }: { entity: Entity }) {
  const t = useMemo(() => trailFor(entity), [entity])
  const payments = t.events.filter((e) => e.kind === 'paid')
  const reported = payments.filter((e) => e.milestone?.evidence.length).length
  const paidNote = `${payments.length} payment${payments.length === 1 ? '' : 's'}${payments.some((e) => e.milestone) ? `, ${reported} with a delivery report` : ''}`
  const kindLabel = entity.kind === 'recipient' ? 'Recipient' : entity.kind === 'project' ? 'Project' : 'Funding request'
  return (
    <div className="page">
      <div className="detail-head">
        <div className="crumbs"><a href={entity.kind === 'recipient' ? '#recipients' : entity.kind === 'project' ? '#projects' : '#requests'}>← {entity.kind === 'recipient' ? 'All recipients' : entity.kind === 'project' ? 'All projects' : 'All funding requests'}</a></div>
        <h1>{entityTitle(entity)}</h1>
        <p className="muted">
          <FollowButton what={kindLabel.toLowerCase()} id={entity.kind === 'recipient' ? followKey.recipient(entity.name) : entity.kind === 'project' ? followKey.project(entity.project.id) : followKey.request(entity.proposal.id)} />{' '}
          {kindLabel}
          {entity.kind === 'project' && <> · {entity.project.vendor} · <a href={'#' + projectSlug(entity.project)}>Milestone details</a></>}
          {entity.kind === 'recipient' && <> · {t.projects.length} project{t.projects.length === 1 ? '' : 's'}</>}
          {entity.kind === 'request' && <> · <Ext href={govActionUrl(entity.proposal.id)}>On-chain record</Ext></>}
        </p>
      </div>

      <div className="grid g-4">
        <Tile label="Approved" value={fmtAda(t.approved)} note={`${t.requests.length} funding request${t.requests.length === 1 ? '' : 's'}`} />
        <Tile label="Paid out so far" value={has(t.paid) ? fmtAmount(t.paid) : '₳0'} note={paidNote}  />
        <Tile
          label={t.left ? 'Still in the contract' : 'Still to come'}
          value={t.left ? fmtAmount(t.left) : has(t.toCome) ? fmtAmount(t.toCome) : '₳0'}
          note={t.left ? 'no milestone schedule' : `${t.upcoming.length} milestone${t.upcoming.length === 1 ? '' : 's'}`}
        />
        <Tile label="Cancelled / returned" value={`${fmtAda(t.cancelled)} / ${fmtAda(t.returned)}`} note="returned means back in the treasury" />
      </div>

      {t.notes.length > 0 && (
        <div className="card note-box">
          {t.notes.map((n, i) => <p key={i} className="small" style={{ marginTop: i ? 8 : 0 }}>{n}</p>)}
        </div>
      )}

      {entity.kind === 'request' && entity.proposal.votes && (
        <section className="section">
          <h2>How the vote went</h2>
          <VoteCard proposal={entity.proposal} />
        </section>
      )}

      {entity.kind !== 'project' && t.projects.length > 0 && (
        <section className="section">
          <h2>Projects</h2>
          <div className="card hits">
            {t.projects.map((p) => (
              <div className="hit" key={p.id}>
                <a className="hit-main" href={'#' + entityRoute({ kind: 'project', project: p })}>
                  <span className="hit-title">{p.label}</span>
                  <span className="hit-sub">{p.vendor} · {p.milestones.filter((m) => m.status === 'paid').length} of {p.milestones.length} milestones paid</span>
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      {t.upcoming.length > 0 && (
        <section className="section">
          <h2>Still to come</h2>
          <div className="card trail">
            {t.upcoming.map((u, i) => (
              <div className="trail-row" key={i}>
                <span className="trail-date">{fmtDate(u.date)}</span>
                <span className="trail-kind"><i style={{ background: statusColor(u.state) }} />{UPCOMING[u.state]}</span>
                <span className="trail-what">{u.title}{t.projects.length > 1 && <span className="cell-sub">{u.project.label}</span>}<Why m={u.milestone} paid={false} /></span>
                <span className="trail-amt">{fmtAmount(u.amount)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <h2>What has happened, newest first</h2>
        <div className="card trail">
          {t.events.length === 0 && <p className="muted">Nothing on record yet.</p>}
          {t.events.map((e, i) => (
            <div className="trail-row" key={i}>
              <span className="trail-date">{fmtDate(e.date)}</span>
              <span className="trail-kind"><i style={{ background: KIND[e.kind].color }} />{KIND[e.kind].label}</span>
              <span className="trail-what">
                {e.title}
                {e.project && <span className="cell-sub">{e.project.label}</span>}
                {e.detail && <span className="cell-sub">{e.detail}</span>}
                {e.summary && <Summary text={e.summary} />}
                {e.milestone && <Why m={e.milestone} paid />}
                {(e.tx || e.govAction) && <span className="cell-sub">{e.tx ? <Ext href={txUrl(e.tx)}>Transaction</Ext> : <Ext href={govActionUrl(e.govAction!)}>Vote record</Ext>}</span>}
              </span>
              <span className="trail-amt">{e.amount ? fmtAmount(e.amount) : ''}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
