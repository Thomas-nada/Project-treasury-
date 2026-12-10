import { useMemo } from 'react'
import { fmtAmount, fmtDate, txUrl } from '../lib/format'
import { KIND_LABEL, type Activity, type ActivityKind } from '../lib/activity'
import { projectSlug, snapshot } from '../lib/model'
import { entityRoute } from '../lib/track'
import { useReports } from './Report'
import { Ext, statusColor } from './ui'

const COLOR: Record<ActivityKind, string> = {
  requested: statusColor('scheduled'), approved: 'var(--accent)', rejected: statusColor('cancelled'),
  paid: statusColor('paid'), reported: statusColor('claimable'), cancelled: statusColor('cancelled'), returned: statusColor('paused'),
  exchanged: statusColor('claimable'), moved: statusColor('scheduled'), paused: statusColor('paused'), resumed: statusColor('paid'),
  rescheduled: statusColor('paused'), resized: statusColor('paused'), project_added: 'var(--accent)',
}

/** Dated rows, newest first, each linked to its project or request and its transaction. */
const short = (s: string, n = 240) => (s.length > n ? s.slice(0, s.lastIndexOf(' ', n)).replace(/[,;:]$/, '') + '…' : s)

export function ActivityList({ items, newSince, says }: { items: Activity[]; /** Mark entries dated after this. */ newSince?: number | null; /** Quote what a filed delivery report says. */ says?: boolean }) {
  const reports = useReports()
  const filed = useMemo(() => {
    const m = new Map<string, string>()
    if (says) for (const p of snapshot.projects) for (const x of p.milestones) if (x.evidence[0]) m.set(p.id + '|' + x.id, x.evidence[0].url)
    return m
  }, [says])
  const links = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of snapshot.projects) m.set('p:' + p.id, '#' + projectSlug(p))
    for (const r of snapshot.proposals) m.set('r:' + r.id, '#' + entityRoute({ kind: 'request', proposal: r }))
    return m
  }, [])
  if (!items.length) return <p className="muted">Nothing to show.</p>
  return (
    <>
      {items.map((e, i) => {
        const report = says && e.kind === 'reported' && e.project && e.milestone ? reports?.[filed.get(e.project + '|' + e.milestone) ?? ''] : undefined
        const said = report?.status === 'ok' ? report.form?.summary ?? report.form?.criteriaMet ?? report.excerpt : undefined
        const href = e.project ? links.get('p:' + e.project) : e.proposal ? links.get('r:' + e.proposal) : undefined
        return (
          <div className="trail-row" key={i}>
            <span className="trail-date">{fmtDate(e.date)}{e.seen && <span className="cell-sub">first seen</span>}{newSince && e.date > newSince ? <span className="new-tag">New</span> : null}</span>
            <span className="trail-kind"><i style={{ background: COLOR[e.kind] }} />{KIND_LABEL[e.kind]}</span>
            <span className="trail-what">
              {e.title}
              {e.subject && <span className="cell-sub">{href ? <a href={href}>{e.subject}</a> : e.subject}{e.recipient && e.recipient !== e.subject ? ` · ${e.recipient}` : ''}</span>}
              {e.detail && <span className="cell-sub">{e.detail}</span>}
              {said && <span className="cell-sub said">The recipient reported: {short(said)}</span>}
              {e.tx && <span className="cell-sub"><Ext href={txUrl(e.tx)}>Transaction</Ext></span>}
            </span>
            <span className="trail-amt">{e.amount ? fmtAmount(e.amount) : ''}</span>
          </div>
        )
      })}
    </>
  )
}
