// The money map: every approved ada, assigned to who it was approved for and
// where it stands, at any date since the first approval.
//
// Everything is counted in approved ada, so the map always adds up to what the
// votes approved. A milestone paid in dollars is counted as the approved ada that
// was exchanged to pay for it: the request's ada, less its ada milestones, shared
// out over its dollar milestones. That is the rate the exchange actually gave,
// fees included. It is never today's price.

import { projectSlug, realProjects, snapshot, type Milestone, type Project, type Proposal, type Snapshot } from './model'
import { entityRoute } from './track'

// In the order they are drawn, top to bottom.
export const OUTCOMES = ['paidEvidence', 'paidNoEvidence', 'claimable', 'paused', 'scheduled', 'cancelled', 'returned', 'other', 'none'] as const
export type Outcome = (typeof OUTCOMES)[number]

export const OUTCOME_LABEL: Record<Outcome, string> = {
  paidEvidence: 'Paid, delivery report linked',
  paidNoEvidence: 'Paid, no report linked',
  claimable: 'Due, not collected yet',
  paused: 'On hold',
  scheduled: 'Not due yet',
  cancelled: 'Cancelled, still in the contract',
  returned: 'Cancelled and back in the treasury',
  none: 'Approved without milestones',
  other: 'Not assigned to a milestone',
}
export const OUTCOME_HELP: Record<Outcome, string> = {
  paidEvidence: 'Paid to the recipient, with a document describing the delivery linked in the public record.',
  paidNoEvidence: 'Paid to the recipient. No delivery document is linked in the public record.',
  claimable: 'The payment date has passed and the money has not left the contract.',
  paused: 'Reviewers are holding the payment back. Holds are only known for today, not for earlier dates.',
  scheduled: 'The payment date is still ahead.',
  cancelled: 'The milestone was cancelled. Its ada sits in the contract and has not gone back to the treasury.',
  returned: 'The milestone was cancelled and its ada was sent back to the treasury.',
  none: 'Approved with no public milestone schedule. What is known about it is on the Other money page.',
  other: 'The part of an approved request that no milestone accounts for, such as administration fees.',
}

/** One slice of approved ada: a milestone, or the part of a request that has none. */
export interface Piece {
  ada: number
  /** The recipient, or the request's title when the money has no milestone record. */
  who: string
  approvedAt: number
  final: Outcome
  project?: Project
  milestone?: Milestone
  /** Set when the money has no milestone record. */
  request?: Proposal
  reportAt?: number
  cancelledAt?: number
  returnedAt?: number
}

const usd = (m: Milestone) => (m.amount.USDM ?? 0) + (m.amount.USDCx ?? 0)

export function pieces(s: Snapshot = snapshot): Piece[] {
  const enacted = s.proposals.filter((p) => p.status === 'enacted')
  const byId = new Map(enacted.map((r) => [r.id, r]))
  const projects = realProjects(s)
  const cancelOf = new Map(s.cancellations.map((c) => [c.tx, c]))
  const out: Piece[] = []

  // Requests and the projects they fund form groups: one request can fund several
  // projects, and a project can draw on several requests.
  const parent = new Map<string, string>()
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r }
  for (const r of enacted) parent.set('r' + r.id, 'r' + r.id)
  for (const p of projects) parent.set('p' + p.id, 'p' + p.id)
  for (const p of projects) for (const id of p.proposals) if (byId.has(id)) parent.set(find('p' + p.id), find('r' + id))
  const groups = new Map<string, { requests: Proposal[]; projects: Project[] }>()
  const group = (k: string) => groups.get(k) ?? groups.set(k, { requests: [], projects: [] }).get(k)!
  for (const r of enacted) group(find('r' + r.id)).requests.push(r)
  for (const p of projects) group(find('p' + p.id)).projects.push(p)

  for (const g of groups.values()) {
    const approved = g.requests.reduce((a, r) => a + r.amount, 0)
    if (!approved) continue
    const firstVote = Math.min(...g.requests.map((r) => r.decided ?? r.submitted))
    if (!g.projects.length) {
      for (const r of g.requests) out.push({ ada: r.amount, who: r.title.replace(/\.+$/, ''), approvedAt: r.decided ?? r.submitted, final: 'none', request: r })
      continue
    }
    const all = g.projects.flatMap((p) => p.milestones)
    const adaTotal = all.reduce((a, m) => a + (m.amount.ADA ?? 0), 0)
    const usdTotal = all.reduce((a, m) => a + usd(m), 0)
    // Ada per dollar that this group's exchange gave. Falls back to today's price only if the records do not add up.
    const perUsd = usdTotal > 0 ? (approved - adaTotal > 0 ? (approved - adaTotal) / usdTotal : s.adaUsd ? 1 / s.adaUsd : 0) : 0
    const raw = (m: Milestone) => (m.amount.ADA ?? 0) + usd(m) * perUsd
    const rawTotal = all.reduce((a, m) => a + raw(m), 0)
    // Milestones can add up to slightly more than was approved. Then they share what was approved.
    const fit = rawTotal > approved ? approved / rawTotal : 1
    const left = approved - rawTotal * fit
    for (const p of g.projects) {
      const votes = p.proposals.map((id) => byId.get(id)?.decided).filter((d): d is number => !!d)
      const approvedAt = votes.length ? Math.min(...votes) : firstVote
      let share = 0
      for (const m of p.milestones) {
        const ada = raw(m) * fit
        if (ada <= 0) continue
        share += ada
        const cancel = m.cancelTx ? cancelOf.get(m.cancelTx) : undefined
        const final: Outcome =
          m.status === 'paid' ? (m.evidence.length ? 'paidEvidence' : 'paidNoEvidence')
          : m.status === 'cancelled' ? (cancel?.state === 'returned' ? 'returned' : 'cancelled')
          : m.status === 'paused' ? 'paused' : m.status === 'claimable' ? 'claimable' : 'scheduled'
        out.push({
          ada, who: p.vendor, approvedAt, final, project: p, milestone: m,
          reportAt: m.evidence.length ? Math.min(...m.evidence.map((e) => e.date)) : undefined,
          cancelledAt: cancel?.date, returnedAt: cancel?.returnedAt,
        })
      }
      if (left > 1 && rawTotal > 0 && share > 0) out.push({ ada: left * (share / (rawTotal * fit)), who: p.vendor, approvedAt, final: 'other', project: p })
    }
  }
  return out
}

/** Where a piece stood on a given date. Null before its request was approved. */
export function outcomeAt(p: Piece, t: number, now: number): Outcome | null {
  if (t >= now) return p.final
  if (p.approvedAt > t) return null
  const m = p.milestone
  if (!m) return p.final
  if (m.paidAt && m.paidAt <= t) return p.reportAt && p.reportAt <= t ? 'paidEvidence' : 'paidNoEvidence'
  if (p.cancelledAt && p.cancelledAt <= t) return p.returnedAt && p.returnedAt <= t ? 'returned' : 'cancelled'
  return m.due <= t ? 'claimable' : 'scheduled'
}

// ---------------------------------------------------------------- one view of the map

export interface View { who?: string; project?: string; only?: Outcome }
export interface MidNode {
  key: string; label: string; value: number; finalValue: number
  byOutcome: Partial<Record<Outcome, number>>
  /** The same split as it stands today, whatever date is shown. */
  byFinal: Partial<Record<Outcome, number>>
  /** What selecting it does: narrow the map, or leave for a page. */
  drill?: View; href?: string
  /** For a folded node: how many things it stands for. */
  folded?: number
}
export interface FlowGraph {
  level: 'all' | 'who' | 'project'
  /** What the middle column lists. */
  noun: string
  rootLabel: string
  total: number
  finalTotal: number
  mids: MidNode[]
  outs: { id: Outcome; value: number }[]
  project?: Project
}

const CAP = { all: 13, who: 14, project: 18 }

export function flowGraph(all: Piece[], view: View, t: number, now: number): FlowGraph {
  const project = view.project ? all.find((p) => p.project?.id === view.project)?.project : undefined
  const who = project ? project.vendor : view.who && all.some((p) => p.who === view.who) ? view.who : undefined
  const level = project ? 'project' : who ? 'who' : 'all'
  const scoped = all.filter((p) => (project ? p.project === project : who ? p.who === who : true) && (!view.only || p.final === view.only || outcomeAt(p, t, now) === view.only))

  const keyOf = (p: Piece) =>
    level === 'all' ? p.who
    : level === 'who' ? (p.project ? 'p' + p.project.id : 'r' + p.request!.id)
    : p.milestone ? 'm' + project!.milestones.indexOf(p.milestone) : 'other'
  const describe = (p: Piece): Pick<MidNode, 'label' | 'drill' | 'href'> =>
    level === 'all' ? { label: p.who, drill: { who: p.who } }
    : level === 'who' ? (p.project ? { label: p.project.label, drill: { project: p.project.id } } : { label: p.who, href: '#' + entityRoute({ kind: 'request', proposal: p.request! }) })
    : { label: p.milestone ? p.milestone.title : OUTCOME_LABEL.other, href: '#' + projectSlug(project!) }

  const nodes = new Map<string, MidNode & { order: number }>()
  for (const p of scoped) {
    const key = keyOf(p)
    const n = nodes.get(key) ?? nodes.set(key, { key, ...describe(p), value: 0, finalValue: 0, byOutcome: {}, byFinal: {}, order: p.milestone ? p.milestone.due : Infinity }).get(key)!
    if (!view.only || p.final === view.only) {
      n.finalValue += p.ada
      n.byFinal[p.final] = (n.byFinal[p.final] ?? 0) + p.ada
    }
    const o = outcomeAt(p, t, now)
    if (o && (!view.only || o === view.only)) {
      n.value += p.ada
      n.byOutcome[o] = (n.byOutcome[o] ?? 0) + p.ada
    }
  }
  // Order and folding follow today's sizes, so nodes keep their place as the date moves.
  let list = [...nodes.values()].sort((a, b) => b.finalValue - a.finalValue || b.value - a.value)
  const cap = CAP[level]
  if (list.length > cap) {
    const rest = list.slice(cap - 1)
    const fold: MidNode & { order: number } = { key: '__rest', label: '', value: 0, finalValue: 0, byOutcome: {}, byFinal: {}, order: Infinity, folded: rest.length }
    for (const n of rest) {
      fold.value += n.value
      fold.finalValue += n.finalValue
      for (const o of OUTCOMES) if (n.byOutcome[o]) fold.byOutcome[o] = (fold.byOutcome[o] ?? 0) + n.byOutcome[o]!
    }
    list = [...list.slice(0, cap - 1), fold]
  }
  if (level === 'project') list.sort((a, b) => a.order - b.order)
  else {
    // Money without milestones goes to the bottom, next to its own outcome, so its ribbons run
    // straight across and do not cut through everyone else's. The folded node sits just above it.
    const rank = (n: MidNode) => (n.finalValue > 0 && (n.byFinal.none ?? 0) >= n.finalValue * 0.999 ? 2 : n.folded ? 1 : 0)
    list.sort((a, b) => rank(a) - rank(b))
  }
  const noun = level === 'all' ? 'recipient' : level === 'who' ? 'project' : 'milestone'
  for (const n of list) if (n.folded) n.label = `${n.folded} smaller ${noun}s`

  const mids = list.filter((n) => n.value > 0)
  const outs = OUTCOMES.map((id) => ({ id, value: mids.reduce((a, n) => a + (n.byOutcome[id] ?? 0), 0) })).filter((o) => o.value > 0)
  return {
    level, noun, project,
    rootLabel: project ? project.label : who ?? 'All approved requests',
    total: mids.reduce((a, n) => a + n.value, 0),
    finalTotal: list.reduce((a, n) => a + n.finalValue, 0),
    mids, outs,
  }
}

/** Treasury balance on a date, from the per-epoch history. */
export function treasuryAt(t: number, s: Snapshot = snapshot): number {
  let balance = s.treasury.history[0]?.balance ?? s.treasury.balance
  for (const h of s.treasury.history) {
    if (h.t > t) break
    balance = h.balance
  }
  return t >= s.generatedAt ? s.treasury.balance : balance
}
