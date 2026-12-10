import { describe, expect, it } from 'vitest'
import { bucketOf, inUnit, medianPayoutLagDays, projectSlug, projectState, reconcile, treasuryReturns, scheduleSeries, snapshot, summarize, treasuryFlow, type Milestone, type Project } from '../src/lib/model'
import { fmtAmount, safeUrl } from '../src/lib/format'
import reports from '../src/data/reports.json'
import { entityRoute, lookup, promise, resolveEntity, trailFor } from '../src/lib/track'
import { cleanTitle, matchProposals, similarity, vendorNames } from '../scripts/lib/normalize.mjs'
import { diffSnapshots, mergeChanges } from '../scripts/lib/changes.mjs'
import { atomFeed } from '../scripts/lib/activity.mjs'
import { GROUPS, activityOf } from '../src/lib/activity'
import { buildHash, parseHash } from '../src/lib/url'
import { flowGraph, outcomeAt, pieces } from '../src/lib/flow'

const m = (over: Partial<Milestone>): Milestone => ({
  id: 'MS', n: 1, title: 't', description: '', acceptance: '', requiresEvidence: true, due: 1000, status: 'scheduled',
  amount: { ADA: 100 }, paidTx: null, paidAt: null, cancelTx: null, pauseReason: null, evidence: [], ...over,
})
const ev = [{ label: 'report', url: 'https://example.org', date: 1 }]
const ada = (a: { ADA?: number }) => a.ADA ?? 0

describe('milestone buckets', () => {
  it('splits paid milestones by whether evidence is on record', () => {
    expect(bucketOf(m({ status: 'paid', evidence: ev }))).toBe('paidEvidence')
    expect(bucketOf(m({ status: 'paid' }))).toBe('paidNoEvidence')
    expect(bucketOf(m({ status: 'paused', evidence: ev }))).toBe('paused')
  })
  it('excludes cancelled value from the paid share', () => {
    const s = summarize([m({ status: 'paid' }), m({}), m({ status: 'cancelled', amount: { ADA: 800 } })], ada)
    expect(s.total).toBe(1000)
    expect(s.paid).toBe(100)
    expect(s.paidShare).toBe(0.5)
  })
  it('keeps ADA and stablecoins apart', () => {
    const amount = { ADA: 5, USDM: 2, USDCx: 3 }
    expect(inUnit(amount, 'ADA')).toBe(5)
    expect(inUnit(amount, 'USD')).toBe(5)
    expect(fmtAmount(amount)).toBe('₳5 + $5')
  })
})

describe('projects', () => {
  const p = (milestones: Milestone[]): Project => ({ id: 'EC-0013(1,2,7)-25', instance: 'i', label: 'l', vendor: 'v', description: '', isTest: false, proposals: [], milestones })
  it('derives state from milestones', () => {
    expect(projectState(p([m({ status: 'paid' }), m({ status: 'cancelled' })]))).toBe('complete')
    expect(projectState(p([m({ status: 'paid' }), m({ status: 'paused' })]))).toBe('paused')
    expect(projectState(p([m({ status: 'cancelled' })]))).toBe('cancelled')
    expect(projectState(p([m({})]))).toBe('in_progress')
  })
  it('makes URL-safe slugs', () => expect(projectSlug(p([]))).toBe('p-EC-0013-1-2-7-25'))
})

describe('schedule', () => {
  const day = 86_400_000
  it('accumulates unlocked and paid value, and stops the paid line at today', () => {
    const now = Date.UTC(2026, 2, 15)
    const series = scheduleSeries([
      m({ due: Date.UTC(2026, 0, 10), status: 'paid', paidAt: Date.UTC(2026, 1, 5) }),
      m({ due: Date.UTC(2026, 4, 10) }),
    ], ada, now)
    expect(series.at(-1)).toMatchObject({ unlocked: 200, paid: null })
    expect(series.find((p) => p.t === now)).toMatchObject({ unlocked: 100, paid: 100 })
  })
  it('computes the median payout lag in days', () => {
    expect(medianPayoutLagDays([m({ due: 0, paidAt: 10 * day }), m({ due: 0, paidAt: 30 * day }), m({})])).toBe(20)
  })
})

describe('pipeline helpers', () => {
  it('cleans governance action titles', () => {
    expect(cleanTitle('Withdraw ₳424,800 for Hardware Wallets Maintenance administered by Intersect')).toBe('Hardware Wallets Maintenance')
  })
  it('scores related titles above unrelated ones', () => {
    expect(similarity('IO: Hydra', 'IO: Hydra')).toBe(1)
    expect(similarity('Mithril Protocol', 'Eternl Maintenance')).toBe(0)
  })
  it('shares a recipient name between projects paid to the same address', () => {
    const a = { label: 'Cardano Foundation - Summit', vendor: { label: 'addr1xyz' } }
    const b = { label: 'Cardano at TOKEN2049', vendor: { label: 'addr1xyz' } }
    const names = vendorNames([a, b])
    expect(names.get(b)).toBe('Cardano Foundation')
  })
  it('links only enacted actions', () => {
    const projects = [{ id: 'CTW-26-0023', label: 'IO: Hydra' }]
    const proposals = [
      { id: 'a', title: 'IO: Hydra', status: 'not_approved', proposedEpoch: 630 },
      { id: 'b', title: 'IO: Hydra', status: 'enacted', proposedEpoch: 635 },
    ]
    expect(matchProposals(proposals, projects).get('CTW-26-0023')).toEqual(['b'])
  })
  it('refuses unsafe evidence links', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('ipfs://abc')).toBe('https://ipfs.io/ipfs/abc')
  })
})

describe('snapshot integrity', () => {
  it('has consistent links between actions and projects', () => {
    const ids = new Set(snapshot.proposals.map((p) => p.id))
    for (const p of snapshot.projects) for (const id of p.proposals) expect(ids.has(id)).toBe(true)
  })
  it('has unique project slugs', () => {
    const slugs = snapshot.projects.map(projectSlug)
    expect(new Set(slugs).size).toBe(slugs.length)
  })
  it('splits enacted withdrawals into contract and direct without loss', () => {
    const f = treasuryFlow(snapshot.proposals)
    expect(f.toContracts.amount + f.direct.amount).toBeCloseTo(f.enacted.amount, 3)
  })
})

describe('added sources', () => {
  it('reads the recipient-run Dingo contract with a consistent schedule', () => {
    const dingo = snapshot.projects.find((p) => p.id === 'DINGO-26')!
    expect(dingo.milestones.length).toBeGreaterThan(0)
    for (const m of dingo.milestones) expect(m.status === 'paid').toBe(m.paidTx !== null)
  })
  it('explains every approved request that has no milestone record', () => {
    for (const p of snapshot.proposals) if (p.status === 'enacted' && !p.projects.length) expect(p.reporting, p.title).toBeTruthy()
  })
  it('keeps approved spending within each net change limit', () => {
    for (const n of snapshot.ncl) expect(n.used).toBeLessThanOrEqual(n.limit)
  })
})

describe('traced money outside milestones', () => {
  it('explains the approved ada to within 2%', () => {
    const r = reconcile(snapshot)
    expect(Math.abs(r.difference) / r.approved).toBeLessThan(0.005)
    expect(r.custody).toBeCloseTo(r.custodyOut - r.backAda, 3)
  })
  it('keeps each payment ledger in balance', () => {
    const ledgers = snapshot.proposals.flatMap((p) => (p.reporting?.ledger ? [p.reporting.ledger] : []))
    expect(ledgers.length).toBeGreaterThan(0)
    for (const l of ledgers) {
      expect(l.received - l.returned - l.swappedAda - l.paid.ADA - l.left.ADA).toBeLessThan(1000)
      expect(Math.abs(l.boughtUsd - l.paid.USD - l.left.USD)).toBeLessThan(1)
      expect(l.payments.every((x) => /^[0-9a-f]{64}$/.test(x.tx))).toBe(true)
    }
  })
  it('names the project behind every return from the milestone contracts', () => {
    const r = treasuryReturns(snapshot)
    expect(r.rows.length).toBeGreaterThan(0)
    expect(r.rows.filter((x) => x.basis === 'record').every((x) => x.from !== 'Sender not identified' && x.amount > 0)).toBe(true)
    expect(r.identified).toBeLessThanOrEqual(r.total)
    expect(r.pending.every((c) => c.projectRef && c.amount > 0)).toBe(true)
    expect(r.total).toBeCloseTo(r.rows.reduce((a, x) => a + x.amount, 0), 3)
  })
})

describe('tracking one thing', () => {
  const project = snapshot.projects.find((p) => !p.isTest && p.milestones.some((m) => m.paidTx))!
  it('finds a recipient, project and request by name', () => {
    const hits = lookup(project.vendor).hits
    expect(hits[0].entity?.kind).toBe('recipient')
    expect(lookup('zzz no such thing').hits).toHaveLength(0)
  })
  it('explains a pasted payout transaction and payout address', () => {
    const tx = project.milestones.find((m) => m.paidTx)!.paidTx!
    const r = lookup(`  ${tx}  `)
    expect(r.mode).toBe('tx')
    expect(r.hits[0].title).toContain('Milestone payout')
    const withAddress = snapshot.projects.find((p) => p.payTo && !p.isTest)!
    expect(lookup(withAddress.payTo!).hits.some((h) => h.entity?.kind === 'project')).toBe(true)
    expect(lookup('a'.repeat(64)).hits).toHaveLength(0)
  })
  it('gives every trail a working link and totals that add up', () => {
    for (const p of snapshot.projects.filter((x) => !x.isTest)) {
      const e = { kind: 'project' as const, project: p }
      expect(resolveEntity(entityRoute(e))).toEqual(e)
      const t = trailFor(e)
      const paid = p.milestones.filter((m) => m.status === 'paid').reduce((a, m) => a + (m.amount.ADA ?? 0), 0)
      expect(t.paid.ADA ?? 0).toBeCloseTo(paid, 3)
    }
    for (const r of snapshot.proposals) expect(resolveEntity(entityRoute({ kind: 'request', proposal: r }))).toEqual({ kind: 'request', proposal: r })
  })
  it('carries the delivery details behind every milestone payment', () => {
    for (const p of snapshot.projects.filter((x) => !x.isTest)) {
      const paid = trailFor({ kind: 'project', project: p }).events.filter((e) => e.kind === 'paid')
      expect(paid.every((e) => e.milestone)).toBe(true)
      for (const e of paid) expect(promise(e.milestone!).promised.startsWith(e.milestone!.title)).toBe(false)
    }
  })
})

describe('delivery report extracts', () => {
  const all = reports as Record<string, { status: string; excerpt?: string; form?: Record<string, unknown> }>
  it('covers the reports that milestones link to', () => {
    const links = new Set(snapshot.projects.flatMap((p) => p.milestones.flatMap((m) => m.evidence.map((e) => e.url))))
    const read = [...links].filter((u) => all[u]?.status === 'ok')
    expect(read.length / links.size).toBeGreaterThan(0.8)
    for (const u of read) expect(all[u].excerpt || all[u].form).toBeTruthy()
  })
  it('keeps no signature blocks', () => {
    expect(JSON.stringify(reports)).not.toMatch(/Assurer Signature|Docusign Envelope/)
  })
})

describe('votes', () => {
  it('has a tally for every request, in line with its outcome', () => {
    for (const r of snapshot.proposals) expect(r.votes, r.title).toBeTruthy()
    // An approved request reached the DRep threshold. Koios rounds to two decimals.
    for (const r of snapshot.proposals.filter((x) => x.status === 'enacted')) expect(r.votes!.drep.yesPct, r.title).toBeGreaterThanOrEqual(66.9)
  })
})

describe('what changed between two refreshes', () => {
  const project = (ms: Milestone[]): Project => ({ id: 'P-1', instance: 'i', label: 'Project', vendor: 'V', description: '', isTest: false, proposals: [], milestones: ms })
  const snap = (ms: Milestone[], t = 5000) => ({ generatedAt: t, projects: [project(ms)] })
  const kinds = (a: Milestone[], b: Milestone[]) => diffSnapshots(snap(a), snap(b)).map((c: { kind: string }) => c.kind)
  it('notices a hold, with its reason, and its lifting', () => {
    const held = diffSnapshots(snap([m({})]), snap([m({ status: 'paused', pauseReason: 'Form missing' })]))
    expect(held).toMatchObject([{ kind: 'paused', project: 'P-1', milestone: 'MS', reason: 'Form missing', date: 5000 }])
    expect(kinds([m({ status: 'paused' })], [m({ status: 'claimable' })])).toEqual(['resumed'])
    // A payment or cancellation has its own dated record, so it is not logged twice.
    expect(kinds([m({ status: 'paused' })], [m({ status: 'paid' })])).toEqual([])
  })
  it('notices a moved date, a changed amount and a new project', () => {
    expect(kinds([m({ due: 0 })], [m({ due: 10 * 86_400_000 })])).toEqual(['rescheduled'])
    expect(kinds([m({ due: 0 })], [m({ due: 3_600_000 })])).toEqual([])
    expect(kinds([m({})], [m({ amount: { ADA: 250 } })])).toEqual(['resized'])
    expect(kinds([m({})], [m({})])).toEqual([])
    const added = diffSnapshots({ generatedAt: 1, projects: [project([])] }, { generatedAt: 2, projects: [project([]), { ...project([m({})]), id: 'P-2' }] })
    expect(added).toMatchObject([{ kind: 'project_added', project: 'P-2', milestones: 1 }])
    // Without an earlier snapshot there is nothing to compare, so nothing is claimed.
    expect(diffSnapshots(null, snap([m({})]))).toEqual([])
  })
  it('keeps the log newest first without repeats', () => {
    const one = diffSnapshots(snap([m({})]), snap([m({ status: 'paused' })], 100))
    const again = mergeChanges(mergeChanges([], one), one)
    expect(again).toHaveLength(1)
    const later = diffSnapshots(snap([m({})]), snap([m({ status: 'paused' })], 200))
    expect(mergeChanges(again, later).map((c: { date: number }) => c.date)).toEqual([200, 100])
  })
})

describe('the latest list', () => {
  const list = activityOf()
  it('lists every milestone payment and every approval, newest first', () => {
    const paid = snapshot.projects.filter((p) => !p.isTest).flatMap((p) => p.milestones).filter((x) => x.status === 'paid' && x.paidAt).length
    expect(list.filter((e) => e.kind === 'paid' && e.project).length).toBe(paid)
    expect(list.filter((e) => e.kind === 'approved').length).toBe(snapshot.proposals.filter((p) => p.status === 'enacted').length)
    for (let i = 1; i < list.length; i++) expect(list[i - 1].date).toBeGreaterThanOrEqual(list[i].date)
  })
  it('puts every entry in exactly one filter group', () => {
    for (const e of list) expect(GROUPS.filter((g) => g.kinds.includes(e.kind)), e.kind).toHaveLength(1)
  })
  it('shows a logged hold with its reason', () => {
    const p = snapshot.projects.find((x) => !x.isTest && x.milestones.length)!
    const withHold = activityOf(snapshot, [{ date: snapshot.generatedAt, kind: 'paused', project: p.id, milestone: p.milestones[0].id, title: 'M1', reason: 'Form missing' }])
    expect(withHold[0]).toMatchObject({ kind: 'paused', seen: true, detail: 'Reason given by reviewers: Form missing' })
  })
  it('writes a well-formed feed with unique entry ids', () => {
    const xml = atomFeed(list, { site: 'https://example.org/t/' })
    const ids = [...xml.matchAll(/<entry>\s*<id>([^<]+)<\/id>/g)].map((x) => x[1])
    expect(ids).toHaveLength(100)
    expect(new Set(ids).size).toBe(100)
    expect(xml).toContain('<link href="https://example.org/t/#latest"/>')
    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/)
  })
})

describe('shareable addresses', () => {
  it('round-trips a page and its filters', () => {
    const hash = buildHash('projects', { vendor: 'Input Output', state: 'paused', q: '' })
    expect(hash).toBe('#projects?vendor=Input+Output&state=paused')
    expect(parseHash(hash)).toEqual({ route: 'projects', params: { vendor: 'Input Output', state: 'paused' } })
    expect(parseHash('')).toEqual({ route: 'overview', params: {} })
    expect(parseHash('#p-EC-0013-25')).toEqual({ route: 'p-EC-0013-25', params: {} })
  })
})

describe('the money map', () => {
  const all = pieces()
  const now = snapshot.generatedAt
  const approved = snapshot.proposals.filter((p) => p.status === 'enacted').reduce((a, p) => a + p.amount, 0)
  it('accounts for every approved ada, no more and no less', () => {
    expect(all.reduce((a, p) => a + p.ada, 0)).toBeCloseTo(approved, 0)
    expect(all.every((p) => p.ada > 0)).toBe(true)
    const g = flowGraph(all, {}, now, now)
    expect(g.total).toBeCloseTo(approved, 0)
    expect(g.outs.reduce((a, o) => a + o.value, 0)).toBeCloseTo(approved, 0)
  })
  it('counts ada milestones at face value and dollar milestones at the rate the exchange gave', () => {
    const adaOnly = all.filter((p) => p.milestone && !p.milestone.amount.USDM && !p.milestone.amount.USDCx)
    const ratio = (p: (typeof all)[number]) => p.ada / (p.milestone!.amount.ADA ?? 0)
    // Never more than face value. Less only where a request's milestones add up to more than was approved.
    for (const p of adaOnly) expect(ratio(p)).toBeLessThanOrEqual(1.000001)
    expect(adaOnly.filter((p) => ratio(p) > 0.999).length / adaOnly.length).toBeGreaterThan(0.9)
    // Ada per dollar implied by each exchange stays in a believable range.
    for (const p of all.filter((x) => x.milestone?.amount.USDCx || x.milestone?.amount.USDM)) {
      const dollars = (p.milestone!.amount.USDM ?? 0) + (p.milestone!.amount.USDCx ?? 0)
      const rate = dollars / (p.ada - (p.milestone!.amount.ADA ?? 0))
      expect(rate, p.project!.label).toBeGreaterThan(0.05)
      expect(rate, p.project!.label).toBeLessThan(2)
    }
  })
  it('replays history: nothing before the first vote, and approvals only ever grow', () => {
    const first = Math.min(...all.map((p) => p.approvedAt))
    expect(flowGraph(all, {}, first - 86_400_000, now).total).toBe(0)
    let last = 0
    for (let t = first; t <= now; t += 30 * 86_400_000) {
      const g = flowGraph(all, {}, t, now)
      expect(g.total).toBeGreaterThanOrEqual(last)
      last = g.total
    }
    // A payment only counts once its date has passed.
    const paid = all.find((p) => p.milestone?.paidAt)!
    expect(outcomeAt(paid, paid.milestone!.paidAt! - 1, now)).not.toMatch(/^paid/)
    expect(outcomeAt(paid, paid.milestone!.paidAt!, now)).toMatch(/^paid/)
  })
  it('narrows to a recipient, then a project, and keeps the totals consistent', () => {
    const top = flowGraph(all, {}, now, now)
    const node = top.mids.find((m) => m.drill?.who && all.some((p) => p.who === m.drill!.who && p.project))!
    const who = flowGraph(all, node.drill!, now, now)
    expect(who.level).toBe('who')
    expect(who.total).toBeCloseTo(node.value, 0)
    const proj = who.mids.find((m) => m.drill?.project)!
    const one = flowGraph(all, proj.drill!, now, now)
    expect(one.level).toBe('project')
    expect(one.total).toBeCloseTo(proj.value, 0)
    expect(one.mids.every((m) => m.href)).toBe(true)
    const held = flowGraph(all, { only: 'paused' }, now, now)
    expect(held.outs.map((o) => o.id)).toEqual(['paused'])
  })
})
