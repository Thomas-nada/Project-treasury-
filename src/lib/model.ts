import raw from '../data/snapshot.json'
import rawChanges from '../data/changes.json'

export type Asset = 'ADA' | 'USDM' | 'USDCx'
export type Amount = Partial<Record<Asset, number>>
export type MilestoneStatus = 'paid' | 'claimable' | 'scheduled' | 'paused' | 'cancelled' | 'unknown'
/** ADA, or the two USD stablecoins counted together. Never mixed in one figure. */
export type Unit = 'ADA' | 'USD'

export interface Evidence { label: string; url: string; date: number }
export interface Milestone {
  id: string; n: number; title: string; description: string; acceptance: string
  /** The contract's own label, when the title was taken from the acceptance form instead. */
  contractTitle?: string
  requiresEvidence: boolean; due: number; status: MilestoneStatus; amount: Amount
  paidTx: string | null; paidAt: number | null; cancelTx: string | null
  pauseReason: string | null; evidence: Evidence[]
}
export interface Project {
  id: string; instance: string; label: string; vendor: string; description: string
  isTest: boolean; proposals: string[]; milestones: Milestone[]
  /** Who releases the money, when it is not Intersect. */
  administrator?: string
  /** False when the contract itself keeps no delivery reports. */
  recordsEvidence?: boolean
  reporting?: Reporting
  conversion?: Conversion
  /** Address milestone payments go to, when the contract records one. */
  payTo?: string
}
/** What is publicly known about oversight and reporting, with its sources. */
export interface Reporting { how: string; links: { label: string; url: string }[]; /** Ada still at the destination contract. */ remaining?: number; ledger?: Ledger }
/** Payment record of a contract that pays without milestones, read from the chain. */
export interface Ledger {
  returns: { date: number; tx: string; amount: number }[]
  received: number; returned: number; swappedAda: number; boughtUsd: number
  paid: { ADA: number; USD: number }; left: { ADA: number; USD: number }
  payments: { date: number; tx: string; amount: Amount; to: string; what: string }[]
}
/** Money sent back into a contract, mostly from custody after an exchange. */
export interface Arrival { instance: string; date: number; tx: string; amount: Amount; /** The budget this arrival funds, where the amounts match. */ projects?: string[]; label?: string; approvedAda?: number }
/** A budget approved in ada that Intersect exchanged for stablecoins before funding the milestones. */
export interface Conversion { approvedAda: number; usd: number; date: number; tx: string }
/** Ada that left a contract other than as a milestone payment. */
export interface Movement { instance: string; kind: 'custody' | 'transfer' | 'returned'; amount: number; date: number; tx: string; label: string; to: string; toAddress?: string; /** For returns: the project the money came from and the recorded reason. */ project?: string; reason?: string }
export interface NetChangeLimit { label: string; fromEpoch: number; toEpoch: number; from: number; to: number; limit: number; used: number; count: number; note: string; actions: string[] }
/** How a request was voted on. Stake figures are in ada. */
export interface Votes {
  drep: { yes: number; no: number; abstain: number; yesPct: number; yesAda: number; noAda: number; /** Counted as no without a vote being cast. */ silentAda: number }
  committee: { yes: number; no: number; abstain: number; yesPct: number }
}
export type ProposalStatus = 'enacted' | 'ratified' | 'voting' | 'not_approved'
export interface Proposal {
  id: string; txHash: string; index: number; title: string; abstract: string
  submitted: number; proposedEpoch: number; status: ProposalStatus
  decidedEpoch: number | null; decided: number | null; expiresEpoch: number
  amount: number; instance: string | null; projects: string[]
  /** Stake addresses the request withdraws to. */
  withdrawTo?: string[]
  reporting?: Reporting
  votes?: Votes
}
export interface Instance { id: string; label: string; treasuryScript: string; received: Amount; unallocated: Amount; independent?: boolean; address?: string }
export interface Snapshot {
  generatedAt: number; epoch: number; adaUsd: number | null
  treasury: { balance: number; history: { epoch: number; t: number; balance: number }[] }
  ncl: NetChangeLimit[]
  movements: Movement[]
  arrivals: Arrival[]
  returns: ReturnRow[]
  donations: { throughEpoch: number; list: { epoch: number; tx: string; date: number; amount: number }[] }
  cancellations: Cancellation[]
  instances: Instance[]; projects: Project[]; proposals: Proposal[]
}

export const snapshot = raw as unknown as Snapshot

/** A change noticed between two refreshes, for things the records carry no date for. */
export interface Change {
  date: number; kind: 'paused' | 'resumed' | 'rescheduled' | 'resized' | 'project_added'
  project: string; milestone?: string; title: string; amount?: Amount
  reason?: string; from?: number; to?: number; was?: Amount; milestones?: number
}
export const changes = rawChanges as unknown as Change[]

// ---------------------------------------------------------------- amounts

export const inUnit = (a: Amount, unit: Unit) => (unit === 'ADA' ? (a.ADA ?? 0) : (a.USDM ?? 0) + (a.USDCx ?? 0))

/** One comparable size for sorting and bar proportions only. Never shown as a figure. */
export const adaEquivalent = (a: Amount, adaUsd: number | null) =>
  (a.ADA ?? 0) + (adaUsd ? ((a.USDM ?? 0) + (a.USDCx ?? 0)) / adaUsd : 0)

export function addAmount(into: Amount, a: Amount): Amount {
  for (const k of Object.keys(a) as Asset[]) into[k] = (into[k] ?? 0) + (a[k] ?? 0)
  return into
}

// ---------------------------------------------------------------- milestone buckets

/** Where a milestone's money is right now. Paid is split by whether evidence is on record. */
export type Bucket = 'paidEvidence' | 'paidNoEvidence' | 'claimable' | 'scheduled' | 'paused' | 'cancelled'
export const BUCKETS: Bucket[] = ['paidEvidence', 'paidNoEvidence', 'claimable', 'scheduled', 'paused', 'cancelled']

export const BUCKET_LABEL: Record<Bucket, string> = {
  paidEvidence: 'Paid, delivery report linked',
  paidNoEvidence: 'Paid, no report linked',
  claimable: 'Ready to collect',
  scheduled: 'Not due yet',
  paused: 'On hold',
  cancelled: 'Cancelled',
}
export const BUCKET_HELP: Record<Bucket, string> = {
  paidEvidence: 'The money was paid to the recipient, and a document describing what was delivered is linked in the public record.',
  paidNoEvidence: 'The money was paid to the recipient. No delivery document is linked in the public record.',
  claimable: 'The payment date has passed and nothing blocks it. The recipient has not collected the money yet.',
  scheduled: 'The payment date is still in the future.',
  paused: 'The reviewers are holding the payment back, usually because a delivery form is missing.',
  cancelled: 'Taken off the schedule. This money does not go to the recipient.',
}

export function bucketOf(m: Milestone): Bucket {
  switch (m.status) {
    case 'paid': return m.evidence.length ? 'paidEvidence' : 'paidNoEvidence'
    case 'claimable': return 'claimable'
    case 'paused': return 'paused'
    case 'cancelled': return 'cancelled'
    default: return 'scheduled'
  }
}

export interface Summary {
  count: number
  total: number
  buckets: Record<Bucket, { count: number; value: number }>
  paid: number
  /** Paid as a share of everything still due to be paid (cancelled excluded). */
  paidShare: number
}

export function summarize(milestones: Milestone[], value: (a: Amount) => number): Summary {
  const buckets = Object.fromEntries(BUCKETS.map((b) => [b, { count: 0, value: 0 }])) as Summary['buckets']
  let total = 0
  for (const m of milestones) {
    const v = value(m.amount)
    const b = buckets[bucketOf(m)]
    b.count++
    b.value += v
    total += v
  }
  const paid = buckets.paidEvidence.value + buckets.paidNoEvidence.value
  const live = total - buckets.cancelled.value
  return { count: milestones.length, total, buckets, paid, paidShare: live > 0 ? paid / live : 0 }
}

// ---------------------------------------------------------------- projects

export type ProjectState = 'complete' | 'paused' | 'in_progress' | 'cancelled'
export const PROJECT_STATE_LABEL: Record<ProjectState, string> = {
  complete: 'Fully paid', paused: 'Has payments on hold', in_progress: 'In progress', cancelled: 'Cancelled',
}

export function projectState(p: Project): ProjectState {
  const live = p.milestones.filter((m) => m.status !== 'cancelled')
  if (!live.length) return 'cancelled'
  if (live.every((m) => m.status === 'paid')) return 'complete'
  if (live.some((m) => m.status === 'paused')) return 'paused'
  return 'in_progress'
}

export const projectTotal = (p: Project): Amount => p.milestones.reduce((a, m) => addAmount(a, m.amount), {} as Amount)
export const projectCycle = (p: Project) => (/-25/.test(p.id) ? 2025 : 2026)
export const nextUnlock = (p: Project) =>
  p.milestones.filter((m) => m.status === 'scheduled').reduce<number | null>((min, m) => (min === null || m.due < min ? m.due : min), null)

/** Stable, URL-safe handle for a project (letters, digits and hyphens only). */
export const projectSlug = (p: Project) => 'p-' + p.id.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const realProjects = (s: Snapshot) => s.projects.filter((p) => !p.isTest)

// ---------------------------------------------------------------- treasury flow

export interface Flow {
  enacted: { count: number; amount: number }
  toContracts: { count: number; amount: number }
  direct: { count: number; amount: number }
  notApproved: { count: number; amount: number }
  voting: { count: number; amount: number }
}

export function treasuryFlow(proposals: Proposal[]): Flow {
  const sum = (list: Proposal[]) => ({ count: list.length, amount: list.reduce((a, p) => a + p.amount, 0) })
  const enacted = proposals.filter((p) => p.status === 'enacted')
  return {
    enacted: sum(enacted),
    toContracts: sum(enacted.filter((p) => p.instance)),
    direct: sum(enacted.filter((p) => !p.instance)),
    notApproved: sum(proposals.filter((p) => p.status === 'not_approved')),
    voting: sum(proposals.filter((p) => p.status === 'voting' || p.status === 'ratified')),
  }
}

// ---------------------------------------------------------------- schedule vs paid over time

export interface SchedulePoint { t: number; unlocked: number; paid: number | null }

/** Month-end cumulative totals: value whose unlock date has passed, and value actually paid. */
export function scheduleSeries(milestones: Milestone[], value: (a: Amount) => number, now: number): SchedulePoint[] {
  const live = milestones.filter((m) => m.status !== 'cancelled' && value(m.amount) > 0)
  if (!live.length) return []
  const first = Math.min(...live.map((m) => m.due))
  const last = Math.max(...live.map((m) => m.due), now)
  const points: SchedulePoint[] = []
  const d = new Date(first)
  let cursor = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
  const push = (t: number) =>
    points.push({
      t,
      unlocked: live.reduce((a, m) => a + (m.due <= t ? value(m.amount) : 0), 0),
      paid: t <= now ? live.reduce((a, m) => a + (m.paidAt !== null && m.paidAt <= t ? value(m.amount) : 0), 0) : null,
    })
  push(cursor)
  while (cursor < last) {
    const c = new Date(cursor)
    const next = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1)
    if (cursor < now && now < next) push(now)
    cursor = next
    push(cursor)
  }
  return points
}

export function medianPayoutLagDays(milestones: Milestone[]): number | null {
  const lags = milestones.filter((m) => m.paidAt !== null).map((m) => (m.paidAt! - m.due) / 86_400_000).sort((a, b) => a - b)
  if (!lags.length) return null
  const mid = lags.length >> 1
  return lags.length % 2 ? lags[mid] : (lags[mid - 1] + lags[mid]) / 2
}

// ---------------------------------------------------------------- recipients

export interface Recipient { name: string; projects: Project[]; summary: Summary }

export function recipients(projects: Project[], value: (a: Amount) => number): Recipient[] {
  const groups = new Map<string, Project[]>()
  for (const p of projects) groups.set(p.vendor, [...(groups.get(p.vendor) ?? []), p])
  return [...groups]
    .map(([name, list]) => ({ name, projects: list, summary: summarize(list.flatMap((p) => p.milestones), value) }))
    .filter((r) => r.summary.total > 0)
    .sort((a, b) => b.summary.total - a.summary.total)
}

// ---------------------------------------------------------------- where the approved ada sits

export interface Reconciliation {
  approved: number
  /** Ada milestones that are not cancelled. */
  adaMilestones: number
  /** Everything sent to custody accounts and other addresses outside the milestone schedule. */
  custodyOut: number
  /** Ada and stablecoins that came back into the contracts. */
  backAda: number
  backUsd: number
  /** Ada approved for the budgets that came back as stablecoins, and how many budgets. */
  exchangedAda: number
  exchangedCount: number
  /** Dollars received per ada approved, lowest and highest budget. */
  rate: [number, number]
  /** Approved requests in the contracts that never had milestones. */
  noMilestones: number
  /** custodyOut minus backAda. */
  custody: number
  returned: number
  idle: number
  /** What the lines above do not explain. */
  difference: number
  stablecoinMilestones: number
}

export function reconcile(s: Snapshot): Reconciliation {
  const enacted = s.proposals.filter((p) => p.status === 'enacted' && p.instance)
  const approved = enacted.reduce((a, p) => a + p.amount, 0)
  const ms = realProjects(s).flatMap((p) => p.milestones)
  const adaMilestones = ms.filter((m) => m.status !== 'cancelled').reduce((a, m) => a + inUnit(m.amount, 'ADA'), 0)
  const stablecoinMilestones = ms.reduce((a, m) => a + inUnit(m.amount, 'USD'), 0)
  const of = (kind: Movement['kind']) => s.movements.filter((m) => m.kind === kind).reduce((a, m) => a + m.amount, 0)
  const custodyOut = of('custody')
  const backAda = s.arrivals.reduce((a, x) => a + inUnit(x.amount, 'ADA'), 0)
  const backUsd = s.arrivals.reduce((a, x) => a + inUnit(x.amount, 'USD'), 0)
  const custody = custodyOut - backAda
  const exchanged = s.arrivals.filter((x) => x.approvedAda && inUnit(x.amount, 'USD') > 0)
  const independent = new Set(s.instances.filter((i) => i.independent).map((i) => i.id))
  const rates = exchanged.filter((x) => !independent.has(x.instance)).map((x) => inUnit(x.amount, 'USD') / x.approvedAda!)
  const exchangedAda = exchanged.reduce((a, x) => a + (independent.has(x.instance) ? 0 : x.approvedAda!), 0) + s.movements.filter((m) => m.kind === 'custody' && independent.has(m.instance)).reduce((a, m) => a + m.amount, 0)
  const noMilestones = enacted.filter((p) => !p.projects.length).reduce((a, p) => a + p.amount, 0)
  const returned = of('returned')
  const idle = s.instances.reduce((a, i) => a + (i.unallocated.ADA ?? 0), 0)
  return { approved, adaMilestones, custodyOut, backAda, backUsd, exchangedAda, exchangedCount: exchanged.length, rate: [Math.min(...rates), Math.max(...rates)], noMilestones, custody, returned, idle, stablecoinMilestones, difference: approved - adaMilestones - custody - returned - idle }
}

// ---------------------------------------------------------------- money returned to the treasury

/** A cancellation of milestones, the reason recorded for it, and where the freed ada is now. */
export interface Cancellation { project: string; date: number; tx: string; amount: number; milestones: number; reason: string; state: 'returned' | 'idle' | 'moved'; returnedTx?: string; returnedAt?: number }

/** One return of ada to the treasury. basis says how the sender is known. */
export interface ReturnRow { date: number; tx: string; amount: number; count: number; basis: 'record' | 'traced' | 'reported' | 'label' | 'unknown'; from?: string; project?: string; reason: string }
export interface TreasuryReturn extends ReturnRow { from: string; projectRef?: Project }

export function treasuryReturns(s: Snapshot) {
  const rows: TreasuryReturn[] = s.returns.map((r) => {
    const projectRef = s.projects.find((p) => p.id === r.project)
    return { ...r, projectRef, from: projectRef ? `${projectRef.vendor}: ${projectRef.label}` : (r.from ?? 'Sender not identified') }
  })
  const total = rows.reduce((a, r) => a + r.amount, 0)
  const identified = rows.filter((r) => r.basis !== 'unknown').reduce((a, r) => a + r.amount, 0)
  const pending = s.cancellations.filter((c) => c.state !== 'returned').map((c) => ({ ...c, projectRef: s.projects.find((p) => p.id === c.project)! }))
  return { rows, total, identified, pending, pendingTotal: pending.reduce((a, c) => a + c.amount, 0) }
}
