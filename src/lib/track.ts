// Tracking one thing: find it by name, address or transaction id, then lay
// out everything the records say about its money in date order.

import { fmtAda, fmtAmount, fmtDate, fmtUnit } from './format'
import {
  addAmount, inUnit, projectSlug, realProjects, snapshot,
  type Amount, type Milestone, type Project, type Proposal, type Snapshot,
} from './model'

export type Entity =
  | { kind: 'recipient'; name: string }
  | { kind: 'project'; project: Project }
  | { kind: 'request'; proposal: Proposal }

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const entityRoute = (e: Entity) =>
  e.kind === 'recipient' ? 't-r-' + slug(e.name)
  : e.kind === 'project' ? 't-' + projectSlug(e.project)
  : `t-q-${e.proposal.txHash.slice(0, 12)}-${e.proposal.index}`

export const entityTitle = (e: Entity) =>
  e.kind === 'recipient' ? e.name : e.kind === 'project' ? e.project.label : e.proposal.title.replace(/\.+$/, '')

export const recipientNames = (s: Snapshot) => [...new Set(realProjects(s).map((p) => p.vendor))].sort()

export function resolveEntity(route: string, s: Snapshot = snapshot): Entity | null {
  if (!route.startsWith('t-')) return null
  if (route.startsWith('t-r-')) {
    const name = recipientNames(s).find((n) => 't-r-' + slug(n) === route)
    return name ? { kind: 'recipient', name } : null
  }
  if (route.startsWith('t-q-')) {
    const proposal = s.proposals.find((p) => entityRoute({ kind: 'request', proposal: p }) === route)
    return proposal ? { kind: 'request', proposal } : null
  }
  const project = s.projects.find((p) => 't-' + projectSlug(p) === route)
  return project ? { kind: 'project', project } : null
}

// ---------------------------------------------------------------- the trail

export type EventKind = 'approved' | 'requested' | 'exchanged' | 'paid' | 'cancelled' | 'returned'
/** Funding requests are written in markdown. Keep the words, drop the markup. */
export const plain = (md: string) =>
  md.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim()

/** The promise behind a milestone, without repeating its title. */
export function promise(m: Milestone): { promised: string; judged: string } {
  const strip = (t: string) => {
    let out = t.trim()
    if (out.toLowerCase().startsWith(m.title.toLowerCase())) out = out.slice(m.title.length)
    return out.replace(/^[\s:.\-]+/, '').replace(/^Deliverables:\s*/i, '').trim()
  }
  const promised = strip(m.description)
  const judged = strip(m.acceptance)
  return { promised, judged: judged === promised ? '' : judged }
}

export interface TrailEvent { date: number; kind: EventKind; title: string; detail?: string; amount?: Amount; tx?: string; govAction?: string; project?: Project
  /** The milestone this payment was for: what was promised and what was handed in. */
  milestone?: Milestone
  /** What the request said the money was for. */
  summary?: string }
export interface Upcoming { date: number; state: 'claimable' | 'scheduled' | 'paused'; title: string; amount: Amount; project: Project; milestone: Milestone }
export interface Trail {
  entity: Entity
  projects: Project[]
  requests: Proposal[]
  events: TrailEvent[]
  upcoming: Upcoming[]
  approved: number
  paid: Amount
  toCome: Amount
  cancelled: number
  returned: number
  /** Ada still held in a recipient-run contract without milestones. */
  left?: Amount
  /** Plain-language notes for money that has no milestone record. */
  notes: string[]
}

const STATUS_NOTE: Record<Proposal['status'], string> = {
  enacted: 'Approved', ratified: 'Approved, waiting to take effect', voting: 'Still being voted on', not_approved: 'Not approved',
}

export function trailFor(entity: Entity, s: Snapshot = snapshot): Trail {
  const projects =
    entity.kind === 'recipient' ? realProjects(s).filter((p) => p.vendor === entity.name)
    : entity.kind === 'project' ? [entity.project]
    : s.projects.filter((p) => entity.proposal.projects.includes(p.id))
  const requestIds = new Set(entity.kind === 'request' ? [entity.proposal.id] : projects.flatMap((p) => p.proposals))
  const requests = s.proposals.filter((p) => requestIds.has(p.id))
  const many = projects.length > 1
  const events: TrailEvent[] = []
  const upcoming: Upcoming[] = []
  const notes: string[] = []
  const paid: Amount = {}
  const toCome: Amount = {}
  let left: Amount | undefined

  for (const r of requests) {
    if (r.status === 'enacted' && r.decided)
      events.push({ date: r.decided, kind: 'approved', title: `Approved by on-chain vote: ${r.title.replace(/\.+$/, '')}`, amount: { ADA: r.amount }, govAction: r.id, summary: plain(r.abstract) })
    else
      events.push({ date: r.submitted, kind: 'requested', title: `Requested: ${r.title.replace(/\.+$/, '')}`, detail: STATUS_NOTE[r.status], amount: { ADA: r.amount }, govAction: r.id, summary: plain(r.abstract) })
    if (!r.projects.length && r.status === 'enacted') {
      notes.push(r.reporting?.how ?? (r.instance ? 'Held in a milestone contract, but no milestone schedule is published.' : 'Paid straight to the recipient. No public delivery record was found.'))
      const l = r.reporting?.ledger
      if (l) {
        for (const x of l.payments) {
          events.push({ date: x.date, kind: 'paid', title: `Paid${x.to ? ' to ' + x.to : ''}`, detail: x.what, amount: x.amount, tx: x.tx })
          addAmount(paid, x.amount)
        }
        if (l.returns.length)
          events.push({ date: l.returns[0].date, kind: 'returned', title: 'Unspent ada returned to the treasury', amount: { ADA: l.returned }, tx: l.returns[0].tx })
        left = { ADA: l.left.ADA, ...(l.left.USD > 1 ? { USDM: l.left.USD } : {}) }
        if (l.boughtUsd > 0) notes.push(`${fmtAda(l.swappedAda)} of the budget was exchanged for ${fmtUnit(l.boughtUsd, 'USD')} of stablecoins, on a public exchange, by the recipient.`)
      }
    }
  }

  const seenExchange = new Set<string>()
  for (const p of projects) {
    if (p.conversion && !seenExchange.has(p.conversion.tx)) {
      seenExchange.add(p.conversion.tx)
      events.push({
        date: p.conversion.date, kind: 'exchanged', tx: p.conversion.tx, amount: { USDCx: p.conversion.usd },
        title: 'Budget exchanged for stablecoins by Intersect',
        detail: `${fmtAda(p.conversion.approvedAda)} approved became ${fmtUnit(p.conversion.usd, 'USD')}: $${(p.conversion.usd / p.conversion.approvedAda).toFixed(3)} for each ada, after Intersect's fee.`,
      })
    }
    for (const m of p.milestones) {
      if (m.status === 'paid') {
        events.push({
          date: m.paidAt ?? m.due, kind: 'paid', title: `Paid: ${m.title}`, amount: m.amount, tx: m.paidTx ?? undefined, project: many ? p : undefined, milestone: m,
          detail: m.evidence.length || p.recordsEvidence === false ? undefined : 'No delivery report on record for this payment.',
        })
        addAmount(paid, m.amount)
      } else if (m.status === 'claimable' || m.status === 'scheduled' || m.status === 'paused') {
        upcoming.push({ date: m.due, state: m.status, title: m.title, amount: m.amount, project: p, milestone: m })
        addAmount(toCome, m.amount)
      }
    }
  }

  const ids = new Set(projects.map((p) => p.id))
  let cancelled = 0
  for (const c of s.cancellations.filter((x) => ids.has(x.project))) {
    cancelled += c.amount
    events.push({
      date: c.date, kind: 'cancelled', tx: c.tx, amount: { ADA: c.amount }, project: many ? projects.find((p) => p.id === c.project) : undefined,
      title: `${c.milestones} milestone${c.milestones === 1 ? '' : 's'} cancelled`,
      detail: `${c.reason.length > 280 ? c.reason.slice(0, 277) + '…' : c.reason} ${c.state === 'returned' ? `The ada went back to the treasury on ${fmtDate(c.returnedAt ?? null)}.` : 'The ada is still in the contract and has not been returned.'}`.trim(),
    })
  }
  let returned = requests.reduce((a, r) => a + (r.reporting?.ledger?.returned ?? 0), 0)
  for (const r of s.returns.filter((x) => x.project && ids.has(x.project))) {
    returned += r.amount
    events.push({ date: r.date, kind: 'returned', title: 'Returned to the treasury', detail: r.reason, amount: { ADA: r.amount }, tx: r.tx, project: many ? projects.find((p) => p.id === r.project) : undefined })
  }

  events.sort((a, b) => b.date - a.date)
  upcoming.sort((a, b) => a.date - b.date)
  const approved = requests.filter((r) => r.status === 'enacted').reduce((a, r) => a + r.amount, 0)
  return { entity, projects, requests, events, upcoming, approved, paid, toCome, cancelled, returned, left, notes }
}

// ---------------------------------------------------------------- finding things

export interface Hit {
  /** What this is, in one line. */
  title: string
  sub?: string
  /** Trail to open. */
  entity?: Entity
  tx?: string
}
export interface LookupResult { mode: 'empty' | 'tx' | 'address' | 'request' | 'text'; hits: Hit[] }

const isTx = (q: string) => /^[0-9a-f]{64}$/i.test(q)
const isAddress = (q: string) => /^(addr1|stake1)[0-9a-z]{20,}$/i.test(q)
const isScriptHash = (q: string) => /^[0-9a-f]{56}$/i.test(q)

function txHits(tx: string, s: Snapshot): Hit[] {
  const hits: Hit[] = []
  for (const p of s.projects) {
    const paidHere = p.milestones.filter((m) => m.paidTx === tx)
    if (paidHere.length)
      hits.push({
        title: `Milestone payout to ${p.vendor}`, entity: { kind: 'project', project: p }, tx,
        sub: `${fmtAmount(paidHere.reduce((a, m) => addAmount(a, m.amount), {} as Amount))} for ${paidHere.length} milestone${paidHere.length === 1 ? '' : 's'} of “${p.label}”, paid ${fmtDate(paidHere[0].paidAt)}`,
      })
    if (p.conversion?.tx === tx)
      hits.push({ title: 'Stablecoins arriving from Intersect’s custody account', sub: `${fmtUnit(p.conversion.usd, 'USD')} for “${p.label}”, exchanged from ${fmtAda(p.conversion.approvedAda)} approved`, entity: { kind: 'project', project: p }, tx })
  }
  for (const c of s.cancellations) {
    const project = s.projects.find((p) => p.id === c.project)
    if (!project) continue
    if (c.tx === tx) hits.push({ title: `Cancellation of ${c.milestones} milestone${c.milestones === 1 ? '' : 's'}`, sub: `${fmtAda(c.amount)} freed from “${project.label}” on ${fmtDate(c.date)}`, entity: { kind: 'project', project }, tx })
  }
  for (const r of s.proposals) {
    if (r.txHash === tx) hits.push({ title: 'Submission of a funding request', sub: `${r.title} · ${fmtAda(r.amount)}`, entity: { kind: 'request', proposal: r }, tx })
    const l = r.reporting?.ledger
    const pay = l?.payments.find((x) => x.tx === tx)
    if (pay) hits.push({ title: `Payment out of a recipient-run contract${pay.to ? ' to ' + pay.to : ''}`, sub: `${fmtAmount(pay.amount)} · ${pay.what} · ${r.title}`, entity: { kind: 'request', proposal: r }, tx })
    if (l?.returns.some((x) => x.tx === tx)) hits.push({ title: 'Unspent ada returned to the treasury', sub: r.title, entity: { kind: 'request', proposal: r }, tx })
  }
  for (const m of s.movements) {
    if (m.tx !== tx) continue
    const project = s.projects.find((p) => p.id === m.project)
    hits.push({
      title: m.kind === 'returned' ? 'Return of ada to the treasury' : m.kind === 'transfer' ? 'Transfer between two treasury contracts' : 'Transfer out of a treasury contract',
      sub: `${fmtAda(m.amount)} on ${fmtDate(m.date)} · ${m.kind === 'returned' ? (project ? 'from ' + project.label : m.reason ?? '') : `${m.label} · sent to ${m.to}`}`,
      entity: project ? { kind: 'project', project } : undefined, tx,
    })
  }
  for (const a of s.arrivals) {
    if (a.tx !== tx || hits.some((h) => h.tx === tx)) continue
    const project = s.projects.find((p) => a.projects?.includes(p.id))
    hits.push({ title: 'Money coming back into a treasury contract from custody', sub: `${fmtAmount(a.amount)} on ${fmtDate(a.date)}${a.label ? ' · funds ' + a.label : ''}`, entity: project ? { kind: 'project', project } : undefined, tx })
  }
  if (!hits.length) {
    const r = s.returns.find((x) => x.tx === tx)
    const d = s.donations.list.find((x) => x.tx === tx)
    if (r) hits.push({ title: 'Transfer of ada into the treasury', sub: `${fmtAda(r.amount)} on ${fmtDate(r.date)} · ${r.from ?? ''} · ${r.reason}`, tx })
    else if (d) hits.push({ title: 'Transfer of ada into the treasury', sub: `${fmtAda(d.amount)} on ${fmtDate(d.date)}`, tx })
  }
  return hits
}

function addressHits(q: string, s: Snapshot): Hit[] {
  const hits: Hit[] = []
  for (const i of s.instances)
    if (i.address === q || i.treasuryScript === q)
      hits.push({ title: `Treasury contract: ${i.label}`, sub: `Holds approved money until milestones are funded. ${fmtAda(i.unallocated.ADA ?? 0)} is in it now, not assigned to a milestone.` })
  for (const p of realProjects(s))
    if (p.payTo === q) hits.push({ title: `Payout address of ${p.vendor}`, sub: `Milestone payments for “${p.label}” go here`, entity: { kind: 'project', project: p } })
  const requests = s.proposals.filter((r) => r.withdrawTo?.includes(q))
  for (const r of requests.slice(0, 12))
    hits.push({ title: 'Withdrawal address named in a funding request', sub: `${r.title} · ${fmtAda(r.amount)}`, entity: { kind: 'request', proposal: r } })
  if (requests.length > 12) hits.push({ title: `…and ${requests.length - 12} more funding requests use this address` })
  const sent = s.movements.filter((m) => m.toAddress === q)
  if (sent.length)
    hits.push({ title: `Receives transfers out of the treasury contracts: ${sent[0].to}`, sub: `${sent.length} transfer${sent.length === 1 ? '' : 's'}, ${fmtAda(sent.reduce((a, m) => a + m.amount, 0))} in total. Listed on the overview under “Where the money in milestone contracts is now”.` })
  return hits
}

const words = (q: string) => q.toLowerCase().split(/[^a-z0-9₳$]+/).filter((w) => w.length > 1)

export function lookup(query: string, s: Snapshot = snapshot): LookupResult {
  const q = query.trim()
  if (!q) return { mode: 'empty', hits: [] }
  if (isTx(q)) return { mode: 'tx', hits: txHits(q.toLowerCase(), s) }
  if (/^gov_action1/.test(q)) {
    const r = s.proposals.find((p) => p.id === q)
    return { mode: 'request', hits: r ? [{ title: 'Funding request', sub: `${r.title} · ${fmtAda(r.amount)}`, entity: { kind: 'request', proposal: r } }] : [] }
  }
  if (isAddress(q) || isScriptHash(q)) return { mode: 'address', hits: addressHits(q, s) }

  const ws = words(q)
  const score = (text: string) => {
    const t = text.toLowerCase()
    return ws.every((w) => t.includes(w)) ? 2 + (t.startsWith(ws[0]) ? 1 : 0) : 0
  }
  const out: { hit: Hit; score: number; size: number }[] = []
  for (const name of recipientNames(s)) {
    const sc = score(name)
    const list = realProjects(s).filter((p) => p.vendor === name)
    if (sc) out.push({ score: sc + 2, size: list.length, hit: { title: name, sub: `Recipient · ${list.length} project${list.length === 1 ? '' : 's'}`, entity: { kind: 'recipient', name } } })
  }
  for (const p of realProjects(s)) {
    const sc = score(`${p.label} ${p.id} ${p.vendor}`)
    if (sc) out.push({ score: sc + 1, size: inUnit(p.milestones.reduce((a, m) => addAmount(a, m.amount), {} as Amount), 'ADA'), hit: { title: p.label, sub: `Project · ${p.vendor} · ${p.id}`, entity: { kind: 'project', project: p } } })
  }
  for (const r of s.proposals) {
    const sc = score(r.title)
    if (sc) out.push({ score: sc, size: r.amount, hit: { title: r.title.replace(/\.+$/, ''), sub: `Funding request · ${fmtAda(r.amount)} · ${STATUS_NOTE[r.status].toLowerCase()}`, entity: { kind: 'request', proposal: r } } })
  }
  out.sort((a, b) => b.score - a.score || b.size - a.size)
  return { mode: 'text', hits: out.slice(0, 20).map((x) => x.hit) }
}
