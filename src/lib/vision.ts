import data from '../data/vision.json'
import { OUTCOMES, pieces, type Outcome, type Piece } from './flow'
import { projectSlug } from './model'
import { entityRoute } from './track'

/**
 * Cardano's 2030 strategic framework, and this site's own reading of which of its five pillars each
 * funded project serves. The framework is Intersect's; the tagging in vision.json is ours and is a judgement.
 */
export interface Pillar { id: string; name: string; aim: string }
export interface Kpi { core?: boolean; area: string; metric: string; baseline: string; target: string; /** The pillar it sits closest to: our reading. */ pillar: string }
export const VISION = { source: data.source, approved: data.approved, pillars: data.pillars as Pillar[], kpis: data.kpis as Kpi[] }

const TAGS = data.tags as unknown as Record<string, [string, string, number?]>

type By = Partial<Record<Outcome, number>>
interface Tally {
  ada: number; by: By
  /** Milestones still in the plan, how many of them have been paid, and how many of those link a report. */
  planned: number; paid: number; reported: number
}
export interface VisionItem extends Tally { key: string; label: string; who: string; href: string; focus: string; loose: boolean }
export interface Area extends Tally { focus: string; items: VisionItem[] }
export interface PillarSum extends Pillar, Tally { items: VisionItem[]; areas: Area[]; loose: number }

const tally = (items: Tally[]): Tally => {
  const by: By = {}
  for (const i of items) for (const o of OUTCOMES) if (i.by[o]) by[o] = (by[o] ?? 0) + i.by[o]!
  const sum = (f: (i: Tally) => number) => items.reduce((a, i) => a + f(i), 0)
  return { by, ada: sum((i) => i.ada), planned: sum((i) => i.planned), paid: sum((i) => i.paid), reported: sum((i) => i.reported) }
}

/**
 * Every approved ada, grouped by the pillar its project is tagged with. Counted the way the money map counts.
 * With sinceOnly, only money approved after the strategy itself was.
 */
export function byPillar(sinceOnly = false, all: Piece[] = pieces()): { pillars: PillarSum[]; total: number; untagged: number; /** Approved before the strategy was. */ before: number; everything: number } {
  const items = new Map<string, VisionItem & { pillar: string }>()
  const since = Date.parse(VISION.approved)
  let untagged = 0, before = 0, everything = 0
  for (const p of all) {
    const id = p.project ? p.project.id : p.request!.id
    const tag = TAGS[id]
    everything += p.ada
    if (p.approvedAt < since) { before += p.ada; if (sinceOnly) continue }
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
    it.by[p.final] = (it.by[p.final] ?? 0) + p.ada
    if (p.milestone && p.final !== 'cancelled' && p.final !== 'returned') {
      it.planned++
      if (p.final === 'paidEvidence' || p.final === 'paidNoEvidence') it.paid++
      if (p.final === 'paidEvidence') it.reported++
    }
  }
  const pillars = VISION.pillars.map((pl) => {
    const mine = [...items.values()].filter((i) => i.pillar === pl.id).sort((a, b) => b.ada - a.ada)
    const focuses = [...new Set(mine.map((i) => i.focus))]
    const areas = focuses.map((focus) => { const its = mine.filter((i) => i.focus === focus); return { focus, items: its, ...tally(its) } }).sort((a, b) => b.ada - a.ada)
    return { ...pl, items: mine, areas, ...tally(mine), loose: mine.filter((i) => i.loose).length }
  })
  return { pillars, total: pillars.reduce((a, p) => a + p.ada, 0), untagged, before, everything }
}
