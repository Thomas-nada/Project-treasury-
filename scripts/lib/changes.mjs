// What changed between two snapshots, for the things the records carry no date for.
//
// Payouts, reports, votes, cancellations and returns are dated on chain, so the
// site reads those straight from the snapshot (see activity.mjs). A hold, a moved
// due date or a changed amount has no date of its own: the only way to know when
// it happened is to notice it between one refresh and the next. Those are logged
// here, dated with the refresh that first saw them.

const DAY = 86_400_000
const usd = (a) => (a.USDM ?? 0) + (a.USDCx ?? 0)
const sameAmount = (a, b) => Math.abs((a.ADA ?? 0) - (b.ADA ?? 0)) < 1 && Math.abs(usd(a) - usd(b)) < 1

/** Milestones of a project by id, leaving out ids the contract uses twice. */
function byId(project) {
  const seen = new Map()
  for (const m of project.milestones) seen.set(m.id, seen.has(m.id) ? null : m)
  return seen
}

/**
 * @param {any} prev the snapshot before the refresh
 * @param {any} next the snapshot after it
 * @returns {any[]} one entry per change, dated with the refresh that saw it
 */
export function diffSnapshots(prev, next) {
  if (!prev?.projects?.length) return []
  const date = next.generatedAt
  const out = []
  const before = new Map(prev.projects.map((p) => [p.id, p]))
  for (const p of next.projects) {
    if (p.isTest) continue
    const old = before.get(p.id)
    if (!old) {
      out.push({ date, kind: 'project_added', project: p.id, title: p.label, milestones: p.milestones.length })
      continue
    }
    const was = byId(old)
    for (const [id, m] of byId(p)) {
      const o = was.get(id)
      if (!m || !o) continue
      const base = { date, project: p.id, milestone: id, title: m.title, amount: m.amount }
      if (m.status === 'paused' && o.status !== 'paused') out.push({ ...base, kind: 'paused', reason: m.pauseReason ?? '' })
      if (o.status === 'paused' && (m.status === 'scheduled' || m.status === 'claimable')) out.push({ ...base, kind: 'resumed' })
      const open = (x) => x.status !== 'paid' && x.status !== 'cancelled'
      if (open(m) && open(o) && Math.abs(m.due - o.due) >= DAY) out.push({ ...base, kind: 'rescheduled', from: o.due, to: m.due })
      if (open(m) && open(o) && !sameAmount(m.amount, o.amount)) out.push({ ...base, kind: 'resized', was: o.amount })
    }
  }
  return out
}

/** Adds new entries to the log, newest first, without repeating one already there. */
export function mergeChanges(log, fresh) {
  const key = (c) => [c.kind, c.project, c.milestone ?? '', c.from ?? '', c.to ?? '', JSON.stringify(c.was ?? '')].join('|')
  // A hold that was lifted and put back is a new event, so only the same refresh is deduplicated.
  const seen = new Set(log.map((c) => key(c) + '|' + c.date))
  const added = fresh.filter((c) => !seen.has(key(c) + '|' + c.date))
  return [...added, ...log].sort((a, b) => b.date - a.date)
}
