import { useEffect, useMemo, useState } from 'react'
import { ActivityList } from '../components/ActivityList'
import { GROUPS, allActivity } from '../lib/activity'
import { followed, lastSeen, useFollowing } from '../lib/follow'
import { fmtDate } from '../lib/format'
import { snapshot } from '../lib/model'
import { CHANGES_SINCE } from '../lib/site'
import type { Patch } from '../lib/url'

const PAGE = 60

export function Latest({ params, setParams }: { params: Record<string, string>; setParams: (p: Patch) => void }) {
  const following = useFollowing()
  const mine = params.show === 'following'
  const show = GROUPS.some((g) => g.id === params.show) ? params.show : 'all'
  const q = params.q ?? ''
  const [limit, setLimit] = useState(PAGE)
  // The feed file ships with the hosted site. Embedded previews may not include it.
  const [hasFeed, setHasFeed] = useState(false)
  useEffect(() => {
    fetch('feed.xml', { method: 'HEAD' }).then((r) => setHasFeed(r.ok)).catch(() => setHasFeed(false))
  }, [])
  useEffect(() => setLimit(PAGE), [show, q])

  const all = useMemo(() => allActivity().filter((e) => e.date <= snapshot.generatedAt), [])
  const shown = useMemo(() => {
    const kinds = show === 'all' ? null : new Set(GROUPS.find((g) => g.id === show)!.kinds)
    const needle = q.trim().toLowerCase()
    return all.filter((e) => (!mine || followed(following, e)) && (!kinds || kinds.has(e.kind)) && (!needle || `${e.title} ${e.subject ?? ''} ${e.recipient ?? ''}`.toLowerCase().includes(needle)))
  }, [all, show, q, mine, following])
  const fresh = lastSeen ? shown.filter((e) => e.date > lastSeen!).length : 0
  const count = (id: string) => { const kinds = new Set(GROUPS.find((g) => g.id === id)!.kinds); return all.filter((e) => kinds.has(e.kind)).length }

  return (
    <div className="page">
      <header className="lede">
        <h1>Latest</h1>
        <p>
          Everything on record that has happened to treasury money, newest first: payments, delivery reports, votes, holds,
          cancellations and returns. Each row links to the project or request it belongs to.
        </p>
      </header>
      <section className="section">
        <div className="filters">
          <input type="search" placeholder="Filter by project, recipient or request" aria-label="Filter the list" value={q} onChange={(e) => setParams({ q: e.target.value })} />
          <span className="count">{shown.length} of {all.length} entries</span>
        </div>
        <div className="chips" role="group" aria-label="Kind of entry">
          <button type="button" aria-pressed={show === 'all' && !mine} onClick={() => setParams({ show: undefined })}>Everything</button>
          <button type="button" aria-pressed={mine} onClick={() => setParams({ show: 'following' })}>★ Following <span className="muted">{following.length}</span></button>
          {GROUPS.map((g) => (
            <button type="button" key={g.id} aria-pressed={show === g.id} onClick={() => setParams({ show: g.id })}>{g.label} <span className="muted">{count(g.id)}</span></button>
          ))}
        </div>
        {lastSeen !== null && <p className="small muted">{fresh ? `${fresh} entr${fresh === 1 ? 'y is' : 'ies are'} new since your last visit, marked below.` : 'Nothing new since your last visit.'}</p>}
        {mine && !following.length ? (
          <div className="card"><p className="muted">You are not following anything yet. Open a recipient, project or funding request and select Follow. Its payments, reports and holds will then be listed here. The list is kept in this browser only.</p></div>
        ) : (
          <div className="card trail">
            <ActivityList items={shown.slice(0, limit)} newSince={lastSeen} says />
          </div>
        )}
        {shown.length > limit && (
          <button type="button" className="more-btn" onClick={() => setLimit(limit + 120)}>Show older entries ({shown.length - limit} more)</button>
        )}
        <p className="small muted prose">
          Payments, reports, votes, cancellations and returns carry their own date in the public record. A hold, a moved due date or a changed
          amount does not, so this site notes the day it first saw the change. That has been recorded since {fmtDate(CHANGES_SINCE)}. Earlier holds
          are on each project's page, without a date.
          {hasFeed && <> Follow this list in a feed reader: <a href="feed.xml">feed.xml</a>.</>}
        </p>
      </section>
    </div>
  )
}
