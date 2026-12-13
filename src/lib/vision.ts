import data from '../data/vision.json'
import { OUTCOMES, pieces, type Outcome, type Piece } from './flow'
import { projectSlug } from './model'
import { entityRoute } from './track'

/**
 * Cardano's 2030 strategic framework, and this site's own reading of which of its five pillars each
 * funded project serves. The framework is Intersect's; the tagging in vision.json is ours and is a judgement.
 */
export interface Pillar { id: string; name: string; aim: string }
export interface Kpi { core?: boolean; area: string; metric: string; baseline: string; target: string }
export const VISION = { source: data.source, approved: data.approved, pillars: data.pillars as Pillar[], kpis: data.kpis as Kpi[] }

const TAGS = data.tags as unknown as Record<string, [string, string, number?]>

export interface VisionItem {
  key: string; label: string; who: string; href: string; focus: string; loose: boolean
  ada: number; by: Partial<Record<Outcome, number>>
  /** Milestones still in the plan, and how many of them have been paid. */
  planned: number; paid: number; reported: number
}
export interface PillarSum extends Pillar {
  ada: number; by: Partial<Record<Outcome, number>>; items: VisionItem[]
  planned: number; paid: number; reported: number; loose: number
}

/** Every approved ada, grouped by the pillar its project is tagged with. Counted the way the money map counts. */
export function byPillar(all: Piece[] = pieces()): { pillars: PillarSum[]; total: number; untagged: number; /** Approved before the strategy was. */ before: number } {
  const items = new Map<string, VisionItem & { pillar: string }>()
  let untagged = 0
  let before = 0
  const since = Date.parse(VISION.approved)
  for (const p of all) {
    const id = p.project ? p.project.id : p.request!.id
    const tag = TAGS[id]
    if (!tag) { untagged += p.ada; continue }
    let it = items.get(id)
    if (!it) {
      it = {
        key: id, pillar: tag[0], focus: tag[1], loose: !!tag[2], ada: 0, by: {}, planned: 0, paid: 0, reported: 0,
        label: p.project ? p.project.label : p.who, who: p.project ? p.who : '',
        href: '#' + (p.project ? projectSlug(p.project) : entityRoute({ kind: 'request', proposal: p.request! })),
      }
      items.set(id, it)
    }
    it.ada += p.ada
    if (p.approvedAt < since) before += p.ada
    it.by[p.final] = (it.by[p.final] ?? 0) + p.ada
    if (p.milestone && p.final !== 'cancelled' && p.final !== 'returned') {
      it.planned++
      if (p.final === 'paidEvidence' || p.final === 'paidNoEvidence') it.paid++
      if (p.final === 'paidEvidence') it.reported++
    }
  }
  const pillars = VISION.pillars.map((pl) => {
    const mine = [...items.values()].filter((i) => i.pillar === pl.id).sort((a, b) => b.ada - a.ada)
    const by: Partial<Record<Outcome, number>> = {}
    for (const i of mine) for (const o of OUTCOMES) if (i.by[o]) by[o] = (by[o] ?? 0) + i.by[o]!
    const sum = (f: (i: VisionItem) => number) => mine.reduce((a, i) => a + f(i), 0)
    return { ...pl, items: mine, by, ada: sum((i) => i.ada), planned: sum((i) => i.planned), paid: sum((i) => i.paid), reported: sum((i) => i.reported), loose: mine.filter((i) => i.loose).length }
  })
  return { pillars, total: pillars.reduce((a, p) => a + p.ada, 0), untagged, before }
}
