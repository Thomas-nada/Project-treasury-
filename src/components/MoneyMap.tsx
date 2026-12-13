import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtAda, fmtDate, pct } from '../lib/format'
import { OUTCOMES, OUTCOME_GROUPS, OUTCOME_HELP, OUTCOME_LABEL, OUTCOME_SHORT, outcomeAt, pieces, treasuryAt, type Outcome, type Piece } from '../lib/flow'
import { projectSlug, snapshot } from '../lib/model'
import { entityRoute } from '../lib/track'
import type { Patch } from '../lib/url'
import { useTip, useWidth } from './ui'

const DAY = 86_400_000
const PLAY_MS = 16_000 // length of a full replay
const GROUP_GAP = 0.7  // empty slots between two recipients' branches
const NONE = 'No milestones to follow'

export const COLOR: Record<Outcome, string> = {
  paidEvidence: 'var(--c-paid)', paidNoEvidence: 'var(--c-paid-soft)', claimable: 'var(--c-claim)', paused: 'var(--c-paused)',
  scheduled: 'var(--c-wait)', cancelled: 'var(--c-cancel)', returned: 'var(--c-returned)', none: 'var(--c-none)', other: 'var(--c-other)',
}

/** Shortens from the middle, so names that start alike can still be told apart by how they end. */
const clipMid = (s: string, n: number) => {
  if (s.length <= n) return s
  const tail = Math.floor((n - 1) * 0.4)
  return s.slice(0, n - 1 - tail).trimEnd() + '…' + s.slice(s.length - tail).trimStart()
}

const clipEnd = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…')

/** One project, or one request that has no milestones: the outermost thing on the map. */
interface Leaf { /** Set when it is its recipient's only project: the bar is then named for the recipient. */ solo?: string; key: string; label: string; group: string; href: string; final: number; parts: Piece[]; angle: number }
interface Branch { name: string; href: string; final: number; leaves: Leaf[]; angle: number }

/** Recipients as branches, their projects as leaves, laid out around a circle. Sizes are today's, so nothing moves as the date does. */
function tree(all: Piece[]): { branches: Branch[]; leaves: Leaf[] } {
  const leaves = new Map<string, Leaf>()
  for (const p of all) {
    const key = p.project ? 'p' + p.project.id : 'r' + p.request!.id
    let leaf = leaves.get(key)
    if (!leaf) {
      leaf = {
        key, parts: [], final: 0, angle: 0,
        label: p.project ? p.project.label : p.who,
        group: p.project ? p.who : NONE,
        href: '#' + (p.project ? projectSlug(p.project) : entityRoute({ kind: 'request', proposal: p.request! })),
      }
      leaves.set(key, leaf)
    }
    leaf.parts.push(p)
    leaf.final += p.ada
  }
  const groups = new Map<string, Branch>()
  for (const leaf of leaves.values()) {
    let b = groups.get(leaf.group)
    if (!b) {
      b = { name: leaf.group, final: 0, leaves: [], angle: 0, href: leaf.group === NONE ? '#money' : '#' + entityRoute({ kind: 'recipient', name: leaf.group }) }
      groups.set(leaf.group, b)
    }
    b.leaves.push(leaf)
    b.final += leaf.final
  }
  // Largest recipient first, clockwise from the top. Money without milestones closes the circle.
  const branches = [...groups.values()].sort((a, b) => Number(a.name === NONE) - Number(b.name === NONE) || b.final - a.final)
  const step = (2 * Math.PI) / (leaves.size + branches.length * GROUP_GAP)
  let a = -Math.PI / 2 + (step * GROUP_GAP) / 2
  for (const b of branches) {
    b.leaves.sort((x, y) => y.final - x.final)
    for (const leaf of b.leaves) { leaf.angle = a; a += step }
    b.angle = (b.leaves[0].angle + b.leaves[b.leaves.length - 1].angle) / 2
    if (b.leaves.length === 1 && b.name !== NONE) {
      // A recipient with one project needs one name, not two. Lead with the recipient unless the project's name already does.
      const leaf = b.leaves[0]
      const first = b.name.toLowerCase().split(/[^a-z0-9]+/).find((w) => w.length > 3)
      leaf.solo = first && leaf.label.toLowerCase().includes(first) ? leaf.label : `${b.name}: ${leaf.label}`
    }
    a += step * GROUP_GAP
  }
  return { branches, leaves: branches.flatMap((b) => b.leaves) }
}

const deg = (a: number) => (a * 180) / Math.PI
/** A slice of a ring between two radii and two angles. */
const slice = (ra: number, rb: number, a0: number, a1: number) => {
  const big = a1 - a0 > Math.PI ? 1 : 0
  return `M${at(rb, a0)}A${rb},${rb} 0 ${big} 1 ${at(rb, a1)}L${at(ra, a1)}A${ra},${ra} 0 ${big} 0 ${at(ra, a0)}Z`
}
const at = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(1)},${(r * Math.sin(a)).toFixed(1)}`

export function MoneyMap({ params, setParams }: { params: Record<string, string>; setParams: (p: Patch) => void }) {
  const now = snapshot.generatedAt
  const all = useMemo(() => pieces(), [])
  const { branches, leaves } = useMemo(() => tree(all), [all])
  const start = useMemo(() => Math.min(...all.map((p) => p.approvedAt)) - 3 * DAY, [all])
  const [t, setT] = useState(now)
  const [playing, setPlaying] = useState(false)
  const [hotOutcome, setHotOutcome] = useState<Outcome | null>(null)
  const [hot, setHot] = useState<string | null>(null) // a branch name or a leaf key
  const [wrap, width] = useWidth<HTMLDivElement>()
  const { bind, hide } = useTip()

  const only = (OUTCOMES as readonly string[]).includes(params.only) ? (params.only as Outcome) : null
  const focus = hotOutcome ?? only
  const toggleOnly = (o: Outcome) => setParams({ only: only === o ? undefined : o })

  // Replay: run the date from the first vote to today.
  const frame = useRef(0)
  useEffect(() => {
    if (!playing) return
    const from = t >= now ? start : t
    const began = performance.now()
    const span = ((now - from) / (now - start)) * PLAY_MS
    const tick = (clock: number) => {
      const k = Math.min((clock - began) / span, 1)
      setT(k >= 1 ? now : from + (now - from) * k)
      if (k >= 1) setPlaying(false)
      else frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  // Where each leaf's money stands on the date shown.
  const state = useMemo(() => {
    const by = new Map<string, Partial<Record<Outcome, number>>>()
    const value = new Map<string, number>()
    const totals: Partial<Record<Outcome, number>> = {}
    for (const leaf of leaves) {
      const mine: Partial<Record<Outcome, number>> = {}
      let v = 0
      for (const p of leaf.parts) {
        const o = outcomeAt(p, t, now)
        if (!o) continue
        mine[o] = (mine[o] ?? 0) + p.ada
        totals[o] = (totals[o] ?? 0) + p.ada
        v += p.ada
      }
      by.set(leaf.key, mine)
      value.set(leaf.key, v)
      value.set('b:' + leaf.group, (value.get('b:' + leaf.group) ?? 0) + v)
    }
    const total = OUTCOMES.reduce((a, o) => a + (totals[o] ?? 0), 0)
    return { by, value, totals, total, paid: (totals.paidEvidence ?? 0) + (totals.paidNoEvidence ?? 0) }
  }, [leaves, t, now])

  // ---- geometry
  const S = Math.min(Math.max(width, 300), 1040)
  const narrow = S < 700
  const R0 = narrow ? 30 : 56
  const R1 = S * (narrow ? 0.25 : 0.2)
  const R2 = S * (narrow ? 0.34 : 0.268)
  const BAR = S * (narrow ? 0.13 : 0.075)
  const labelAt = R2 + BAR + 7
  const chars = Math.max(Math.floor((S / 2 - labelAt - 2) / 5.8), 6)
  const maxLeaf = Math.max(...leaves.map((l) => l.final), 1)
  const maxBranch = Math.max(...branches.map((b) => b.final), 1)
  const slot = ((2 * Math.PI) / (leaves.length + branches.length * GROUP_GAP)) * R2
  const thick = Math.min(Math.max(slot * 0.62, 3), 13)
  // Lengths grow with the square root of the amount, so a small project still shows.
  const len = (v: number) => (v > 0 ? Math.max(Math.sqrt(v / maxLeaf) * BAR, 2.5) : 0)
  const mid = (R1 + R2) / 2
  const RING = narrow ? 5 : 11 // the ring round the centre that splits the total by where it stands
  const hub = R0 + 4 + RING
  const lit = (b: Branch, leaf?: Leaf) => !!hot && (hot === b.name || hot === leaf?.key)
  const today = t >= now
  const share = (v: number) => (state.total ? pct(v / state.total) : '')

  const leafTip = (leaf: Leaf) => {
    const by = state.by.get(leaf.key)!
    const v = state.value.get(leaf.key)!
    return (
      <>
        <b>{leaf.label}</b>
        <div>{leaf.group}</div>
        {v > 0 ? <div className="row"><span>Approved</span><span>{fmtAda(v)}</span></div> : <div>Not approved yet on this date. {fmtAda(leaf.final)} follows.</div>}
        {OUTCOMES.filter((o) => by[o]).map((o) => (
          <div className="row" key={o}><span><i className="map-key" style={{ background: COLOR[o] }} />{OUTCOME_LABEL[o]}</span><span>{fmtAda(by[o]!)}</span></div>
        ))}
        <div>Select to open {leaf.group === NONE ? 'the request' : 'the project'}</div>
      </>
    )
  }
  const branchTip = (b: Branch) => (
    <>
      <b>{b.name}</b>
      <div className="row"><span>Approved</span><span>{fmtAda(state.value.get('b:' + b.name) ?? 0)}</span></div>
      <div>{b.leaves.length} {b.name === NONE ? 'request' : 'project'}{b.leaves.length === 1 ? '' : 's'}</div>
      {b.name === NONE && <div style={{ maxWidth: 260 }}>{OUTCOME_HELP.none}</div>}
      <div>Select to see {b.name === NONE ? 'this money' : 'everything about this recipient'}</div>
    </>
  )
  const outTip = (o: Outcome) => (
    <>
      <b>{OUTCOME_LABEL[o]}</b>
      <div className="row"><span>{share(state.totals[o] ?? 0)} of what is approved</span><span>{fmtAda(state.totals[o] ?? 0)}</span></div>
      <div style={{ maxWidth: 260 }}>{OUTCOME_HELP[o]}</div>
      <div>{only === o ? 'Select to show everything again' : 'Select to keep only this lit'}</div>
    </>
  )
  const dim = (b: Branch) => !!hot && hot !== b.name && !b.leaves.some((l) => l.key === hot)

  return (
    <div className="card map">
      <div className="map-top">
        <p className="map-headline">
          {today ? 'Today' : `On ${fmtDate(t)}`}: <b>{fmtAda(state.total)}</b> approved, <b>{fmtAda(state.paid)}</b> of it paid out. The treasury {today ? 'holds' : 'held'} <b>{fmtAda(treasuryAt(t))}</b>.
        </p>
      </div>

      <div className="map-time">
        <button type="button" className="map-play" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause the replay' : 'Replay from the first approval to today'}>
          <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span> {playing ? 'Pause' : today ? 'Replay from the start' : 'Play'}
        </button>
        <input
          type="range" min={start} max={now} step={DAY} value={Math.min(t, now)} aria-label="Date shown" aria-valuetext={fmtDate(t)}
          onChange={(e) => { setPlaying(false); const v = Number(e.target.value); setT(v >= now - DAY ? now : v) }}
        />
        <span className="map-date num">{fmtDate(t)}</span>
      </div>

      <div className="map-keys">
        {OUTCOME_GROUPS.map((grp) => {
          const parts = grp.parts.filter((o) => state.totals[o])
          if (!parts.length) return null
          const sum = parts.reduce((a, o) => a + state.totals[o]!, 0)
          return (
            <div key={grp.id} className="map-keygroup">
              <div className="map-keyhead"><b>{grp.label}</b><span className="num">{fmtAda(sum)}</span><span className="muted num">{share(sum)}</span></div>
              {parts.map((o) => (
                <button
                  type="button" key={o} aria-pressed={only === o} onClick={() => toggleOnly(o)}
                  onMouseEnter={() => setHotOutcome(o)} {...bind(outTip(o))} onMouseLeave={() => { setHotOutcome(null); hide() }}
                >
                  <i className="map-key" style={{ background: COLOR[o] }} /><span>{OUTCOME_SHORT[o]}</span><span className="num">{fmtAda(state.totals[o]!)}</span>
                </button>
              ))}
            </div>
          )
        })}
      </div>

      <div ref={wrap} className="rad">
        {width > 0 && (
          <svg width={S} height={S} viewBox={`${-S / 2} ${-S / 2} ${S} ${S}`} role="group" aria-label={`${fmtAda(state.total)} of approved ada, branching to ${branches.length} recipients and ${leaves.length} projects and requests`}>
            <defs>
              <radialGradient id="rad-fade" gradientUnits="userSpaceOnUse" cx={0} cy={0} r={R2}>
                <stop offset={hub / R2} className="rad-fade-a" />
                <stop offset={1} className="rad-fade-b" />
              </radialGradient>
              <radialGradient id="rad-glow" gradientUnits="userSpaceOnUse" cx={0} cy={0} r={R2 + BAR}>
                <stop offset={0} className="rad-glow-a" />
                <stop offset={1} className="rad-glow-b" />
              </radialGradient>
            </defs>
            <circle r={R2 + BAR} fill="url(#rad-glow)" />
            <circle className="rad-rim" r={R2 - 4} />
            <g className="rad-links">
              {branches.map((b) => {
                const v = state.value.get('b:' + b.name) ?? 0
                const w = Math.max(Math.sqrt(b.final / maxBranch) * (narrow ? 6 : 10), 1)
                return (
                  <g key={b.name} opacity={dim(b) ? 0.2 : 1}>
                    <path className={(v > 0 ? '' : 'ghost') + (lit(b) || b.leaves.some((l) => l.key === hot) ? ' hot' : '')} d={`M${at(hub + 3, b.angle)}L${at(R1, b.angle)}`} strokeWidth={w} />
                    {b.leaves.map((leaf) => (
                      <path
                        key={leaf.key} className={((state.value.get(leaf.key) ?? 0) > 0 ? '' : 'ghost') + (lit(b, leaf) ? ' hot' : '')}
                        d={`M${at(R1, b.angle)}C${at(mid, b.angle)} ${at(mid, leaf.angle)} ${at(R2 - 4, leaf.angle)}`}
                        strokeWidth={Math.max(Math.sqrt(leaf.final / maxLeaf) * (narrow ? 3 : 5), 0.75)}
                        opacity={hot && hot !== b.name && hot !== leaf.key ? 0.25 : 1}
                      />
                    ))}
                  </g>
                )
              })}
            </g>

            <g className="rad-centre">
              <circle className="rad-core" r={R0} />
              {(() => {
                // The whole, split by where it stands: the same colours as the bars.
                const shown = OUTCOMES.filter((o) => state.totals[o])
                const pad = shown.length > 1 ? 0.035 : 0
                let a = -Math.PI / 2
                return shown.map((o) => {
                  const sweep = (state.totals[o]! / state.total) * 2 * Math.PI
                  const from = a
                  a += sweep
                  if (sweep >= 2 * Math.PI - 0.001) return <circle key={o} r={R0 + 4 + RING / 2} fill="none" strokeWidth={RING} style={{ stroke: COLOR[o] }} />
                  return (
                    <path
                      key={o} className="rad-share" d={slice(R0 + 4, hub, from + Math.min(pad, sweep / 3) / 2, a - Math.min(pad, sweep / 3) / 2)}
                      style={{ fill: COLOR[o], opacity: focus && focus !== o ? 0.18 : 1 }} onClick={() => toggleOnly(o)}
                      onMouseEnter={() => setHotOutcome(o)} {...bind(outTip(o))} onMouseLeave={() => { setHotOutcome(null); hide() }}
                    />
                  )
                })
              })()}
              <text className="rad-centre-name" y={narrow ? -4 : -7} textAnchor="middle">Approved</text>
              <text className="rad-centre-num" y={narrow ? 11 : 14} textAnchor="middle">{fmtAda(state.total)}</text>
            </g>

            {branches.map((b) => {
              const flip = Math.cos(b.angle) < 0
              const named = !narrow && !b.leaves[0].solo
              const x = R1 - 9
              return (
                <a key={b.name} href={b.href} className="rad-branch" style={{ opacity: dim(b) ? 0.3 : 1 }} aria-label={`${b.name}: ${fmtAda(state.value.get('b:' + b.name) ?? 0)}`}
                  onMouseEnter={() => setHot(b.name)} {...bind(branchTip(b))} onMouseLeave={() => { setHot(null); hide() }}
                >
                  <g transform={`rotate(${deg(b.angle).toFixed(2)})`}>
                  <rect x={hub + 4} y={-9} width={R1 - hub} height={18} fill="transparent" />
                  {!b.leaves[0].solo && <circle cx={R1} r={narrow ? 1.8 : 3.5} />}
                  {named && (
                    <text x={x} dominantBaseline="middle" textAnchor={flip ? 'start' : 'end'} transform={flip ? `rotate(180 ${x} 0)` : undefined}>
                      {clipMid(b.name, Math.max(Math.floor((R1 - hub - 16) / 6.3), 6))}
                    </text>
                  )}
                  </g>
                </a>
              )
            })}

            {leaves.map((leaf) => {
              const by = state.by.get(leaf.key)!
              const v = state.value.get(leaf.key)!
              const flip = Math.cos(leaf.angle) < 0
              const full = len(leaf.final)
              let x = R2
              return (
                <a key={leaf.key} href={leaf.href} className="rad-leaf" style={{ opacity: hot && hot !== leaf.group && hot !== leaf.key ? 0.25 : 1 }} aria-label={`${leaf.label}, ${leaf.group}: ${fmtAda(v)}`}
                  onMouseEnter={() => setHot(leaf.key)} {...bind(leafTip(leaf))} onMouseLeave={() => { setHot(null); hide() }}
                >
                  <g transform={`rotate(${deg(leaf.angle).toFixed(2)})`}>
                  <rect x={R2 - 6} y={-slot / 2} width={S / 2 - R2 + 6} height={slot} fill="transparent" />
                  <clipPath id={'rc-' + leaf.key}><rect x={R2 - thick} y={-thick / 2} width={full + thick} height={thick} rx={Math.min(thick / 2, 4)} /></clipPath>
                  <g clipPath={`url(#rc-${leaf.key})`}>
                  <rect className="rad-track" x={R2} y={-thick / 2} width={full} height={thick} />
                  {v > 0 && OUTCOMES.filter((o) => by[o]).map((o) => {
                    const w = (by[o]! / leaf.final) * full
                    const from = x
                    x += w
                    return <rect key={o} x={from} y={-thick / 2} width={x >= R2 + full - 0.01 ? w : Math.max(w - 1, 0.4)} height={thick} style={{ fill: COLOR[o], opacity: focus && focus !== o ? 0.14 : 1 }} />
                  })}
                  </g>
                  {!narrow && (
                    <text x={labelAt} dominantBaseline="middle" textAnchor={flip ? 'end' : 'start'} transform={flip ? `rotate(180 ${labelAt} 0)` : undefined} className={v > 0 ? (leaf.final / maxLeaf > 0.06 ? 'big' : '') : 'ghost'}>
                      {leaf.solo ? clipEnd(leaf.solo, chars - 2) : clipMid(leaf.label, chars)}
                    </text>
                  )}
                  </g>
                </a>
              )
            })}
          </svg>
        )}
      </div>

      <p className="small muted">
        Each branch is a recipient and each bar at its end is one of its projects. A recipient with a single project is named at its bar. A longer bar means more ada, and its colours show where that money stands.
        Lengths are stretched for small projects so they stay visible, so read exact amounts from the table. Everything is counted in approved ada;
        milestones paid in dollars are shown as the approved ada that was exchanged to pay for them. Select a name to open it.
        {!today && ' Holds are only known for today, so earlier dates show held payments as due.'}
      </p>
      <details className="moves">
        <summary>Show these figures as a table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Project or request</th><th>Recipient</th><th className="r">Approved</th><th className="r">Paid out</th><th className="r">On hold</th><th className="r">Not due yet</th></tr></thead>
            <tbody>
              {leaves.filter((l) => state.value.get(l.key)).map((l) => {
                const by = state.by.get(l.key)!
                const paid = (by.paidEvidence ?? 0) + (by.paidNoEvidence ?? 0)
                return (
                  <tr key={l.key}>
                    <td><a href={l.href}>{l.label}</a></td><td>{l.group}</td><td className="r">{fmtAda(state.value.get(l.key)!)}</td>
                    <td className="r">{paid ? fmtAda(paid) : ''}</td><td className="r">{by.paused ? fmtAda(by.paused) : ''}</td><td className="r">{by.scheduled ? fmtAda(by.scheduled) : ''}</td>
                  </tr>
                )
              })}
              <tr><td><b>Total</b></td><td /><td className="r"><b>{fmtAda(state.total)}</b></td><td className="r"><b>{fmtAda(state.paid)}</b></td><td className="r"><b>{fmtAda(state.totals.paused ?? 0)}</b></td><td className="r"><b>{fmtAda(state.totals.scheduled ?? 0)}</b></td></tr>
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
