// Everything that happened to treasury money, as one dated list.
//
// Most of it is read from dates the records already carry. The rest comes from
// the change log (changes.mjs). Used by the site's "Latest" page and by the feed
// file the pipeline writes, so both always say the same thing.

/**
 * @typedef {'requested'|'approved'|'rejected'|'paid'|'reported'|'cancelled'|'returned'|'exchanged'|'moved'|'paused'|'resumed'|'rescheduled'|'resized'|'project_added'} ActivityKind
 * @typedef {{ ADA?: number, USDM?: number, USDCx?: number }} Amt
 * @typedef {object} Activity
 * @property {number} date
 * @property {ActivityKind} kind
 * @property {string} title        What happened, without the amount.
 * @property {string} [subject]    The project or request it happened to.
 * @property {string} [detail]
 * @property {Amt} [amount]
 * @property {string} [tx]
 * @property {string} [project]    Project id.
 * @property {string} [milestone]  Milestone id within the project.
 * @property {string} [proposal]   Governance action id.
 * @property {string} [recipient]
 * @property {boolean} [seen]      True when the date is the refresh that noticed it, not the event itself.
 */

/** The groups the Latest page filters by, in display order. */
export const ACTIVITY_GROUPS = [
  { id: 'paid', label: 'Payments', kinds: ['paid'] },
  { id: 'reported', label: 'Delivery reports', kinds: ['reported'] },
  { id: 'votes', label: 'Requests and votes', kinds: ['requested', 'approved', 'rejected'] },
  { id: 'holds', label: 'Holds and schedule changes', kinds: ['paused', 'resumed', 'rescheduled', 'resized', 'project_added'] },
  { id: 'back', label: 'Cancelled and returned', kinds: ['cancelled', 'returned'] },
  { id: 'moved', label: 'Other transfers', kinds: ['exchanged', 'moved'] },
]

export const ACTIVITY_LABEL = {
  requested: 'Requested', approved: 'Approved', rejected: 'Not approved', paid: 'Paid', reported: 'Report filed',
  cancelled: 'Cancelled', returned: 'Returned', exchanged: 'Exchanged', moved: 'Moved', paused: 'Put on hold',
  resumed: 'Hold lifted', rescheduled: 'Date moved', resized: 'Amount changed', project_added: 'New project',
}

const trim = (t) => t.replace(/\.+$/, '')
const day = (t) => new Date(t).toISOString().slice(0, 10)
const dFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const usd = (a) => (a.USDM ?? 0) + (a.USDCx ?? 0)

/**
 * @param {any} s snapshot
 * @param {any[]} changes the change log
 * @returns {Activity[]} newest first
 */
export function activity(s, changes = []) {
  /** @type {Activity[]} */
  const out = []
  const projects = s.projects.filter((p) => !p.isTest)
  const byId = new Map(projects.map((p) => [p.id, p]))

  for (const r of s.proposals) {
    const base = { subject: trim(r.title), amount: { ADA: r.amount }, proposal: r.id }
    out.push({ ...base, date: r.submitted, kind: 'requested', title: 'Funding request submitted for a vote', tx: r.txHash })
    if (r.status === 'enacted' && r.decided) out.push({ ...base, date: r.decided, kind: 'approved', title: 'Funding request approved by on-chain vote' })
    if (r.status === 'not_approved' && r.decided) out.push({ ...base, date: r.decided, kind: 'rejected', title: 'Funding request did not pass the vote' })
    for (const x of r.reporting?.ledger?.payments ?? [])
      out.push({ date: x.date, kind: 'paid', title: `Paid${x.to ? ' to ' + x.to : ''}${x.what ? ': ' + x.what : ''}`, subject: trim(r.title), amount: x.amount, tx: x.tx, proposal: r.id })
  }

  for (const p of projects) {
    for (const m of p.milestones) {
      const base = { subject: p.label, project: p.id, recipient: p.vendor, milestone: m.id }
      if (m.status === 'paid' && m.paidAt)
        out.push({
          ...base, date: m.paidAt, kind: 'paid', title: `Paid: ${m.title}`, amount: m.amount, tx: m.paidTx ?? undefined,
          detail: m.evidence.length || p.recordsEvidence === false ? undefined : 'No delivery report is linked for this payment.',
        })
      // Several files filed on the same day for one milestone are one hand-in.
      const days = new Map()
      for (const e of m.evidence) days.set(day(e.date), [...(days.get(day(e.date)) ?? []), e])
      for (const files of days.values())
        out.push({
          ...base, date: files[0].date, kind: 'reported', title: `Delivery report filed: ${m.title}`,
          detail: files.length > 1 ? `${files.length} files` : files[0].label || undefined,
        })
    }
  }

  for (const c of s.cancellations) {
    const p = byId.get(c.project)
    if (!p) continue
    out.push({
      date: c.date, kind: 'cancelled', title: `${c.milestones} milestone${c.milestones === 1 ? '' : 's'} cancelled`, subject: p.label, project: p.id, recipient: p.vendor,
      amount: { ADA: c.amount }, tx: c.tx, detail: c.reason ? (c.reason.length > 240 ? c.reason.slice(0, 237) + '…' : c.reason) : undefined,
    })
  }
  for (const r of s.returns) {
    const p = r.project ? byId.get(r.project) : null
    out.push({
      date: r.date, kind: 'returned', title: 'Ada sent back to the treasury', subject: p ? p.label : (r.from ?? 'Sender not identified'),
      project: p?.id, recipient: p?.vendor, amount: { ADA: r.amount }, tx: r.tx, detail: r.reason || undefined,
    })
  }
  for (const a of s.arrivals) {
    if (!usd(a.amount)) continue
    const p = a.projects?.length ? byId.get(a.projects[0]) : null
    out.push({
      date: a.date, kind: 'exchanged', title: 'Stablecoins arrived in the contract after an exchange', subject: a.label ?? 'Not matched to a budget',
      project: p?.id, amount: a.amount, tx: a.tx, detail: a.approvedAda ? `Bought with ₳${Math.round(a.approvedAda).toLocaleString('en-US')} of approved ada.` : undefined,
    })
  }
  for (const m of s.movements) {
    if (m.kind === 'returned') continue
    out.push({ date: m.date, kind: 'moved', title: m.kind === 'transfer' ? 'Ada moved between two treasury contracts' : 'Ada moved out of a contract to a custody account', subject: m.label, amount: { ADA: m.amount }, tx: m.tx, detail: `Sent to ${m.to}.` })
  }

  for (const c of changes) {
    const p = byId.get(c.project)
    if (!p) continue
    const base = { date: c.date, kind: c.kind, subject: p.label, project: p.id, recipient: p.vendor, milestone: c.milestone, amount: c.amount, seen: true }
    if (c.kind === 'paused') out.push({ ...base, title: `Payment put on hold: ${c.title}`, detail: c.reason ? `Reason given by reviewers: ${c.reason}` : 'No reason is recorded.' })
    else if (c.kind === 'resumed') out.push({ ...base, title: `Hold lifted: ${c.title}` })
    else if (c.kind === 'rescheduled') out.push({ ...base, title: `Due date moved: ${c.title}`, detail: `From ${dFmt.format(c.from)} to ${dFmt.format(c.to)}.` })
    else if (c.kind === 'resized') out.push({ ...base, title: `Milestone amount changed: ${c.title}`, detail: 'The contract now shows a different amount for this milestone.' })
    else if (c.kind === 'project_added') out.push({ ...base, title: 'New project added to the milestone contracts', detail: `${c.milestones} milestone${c.milestones === 1 ? '' : 's'}.` })
  }

  return out.sort((a, b) => b.date - a.date)
}

// ---------------------------------------------------------------- feed file

const compact = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : Math.round(n).toLocaleString('en-US'))
export const amountText = (a) => [a?.ADA ? '₳' + compact(a.ADA) : '', a && usd(a) ? '$' + compact(usd(a)) : ''].filter(Boolean).join(' + ')
const esc = (t) => String(t).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c])

/**
 * An Atom feed of the newest entries. `site` is the public address of the site, when known;
 * without it entries link to the transaction on a block explorer.
 */
export function atomFeed(list, { site = '', updated = Date.now(), limit = 100 } = {}) {
  const base = site.replace(/\/+$/, '')
  const entries = list.slice(0, limit).map((e, i) => {
    const amount = amountText(e.amount)
    const link = base ? `${base}/#latest` : e.tx ? `https://cexplorer.io/tx/${e.tx}` : ''
    const id = `urn:treasury-tracker:${e.kind}:${[e.tx ?? e.proposal ?? e.project ?? i, e.milestone].filter(Boolean).join(':')}:${e.date}`
    return [
      '  <entry>',
      `    <id>${esc(id)}</id>`,
      `    <title>${esc(`${ACTIVITY_LABEL[e.kind]}${amount ? ' ' + amount : ''}: ${e.subject ?? e.title}`)}</title>`,
      `    <updated>${new Date(e.date).toISOString()}</updated>`,
      link ? `    <link href="${esc(link)}"/>` : '',
      `    <summary>${esc([e.title, e.detail].filter(Boolean).join(' · '))}</summary>`,
      '  </entry>',
    ].filter(Boolean).join('\n')
  })
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <title>Cardano Treasury Tracker: latest</title>',
    '  <subtitle>Payments, delivery reports, votes, holds and returns of Cardano treasury money.</subtitle>',
    `  <id>urn:treasury-tracker:feed</id>`,
    `  <updated>${new Date(updated).toISOString()}</updated>`,
    base ? `  <link href="${esc(base)}/"/>` : '',
    ...entries,
    '</feed>',
    '',
  ].filter((l) => l !== '').join('\n') + '\n'
}
