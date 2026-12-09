import { describe, expect, it } from 'vitest'
import { bucketOf, inUnit, medianPayoutLagDays, projectSlug, projectState, reconcile, treasuryReturns, scheduleSeries, snapshot, summarize, treasuryFlow, type Milestone, type Project } from '../src/lib/model'
import { fmtAmount, safeUrl } from '../src/lib/format'
import reports from '../src/data/reports.json'
import { entityRoute, lookup, promise, resolveEntity, trailFor } from '../src/lib/track'
import { cleanTitle, matchProposals, similarity, vendorNames } from '../scripts/lib/normalize.mjs'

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
