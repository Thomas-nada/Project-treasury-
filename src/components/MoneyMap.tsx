import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtAda, fmtDate, pct } from '../lib/format'
import { OUTCOMES, OUTCOME_GROUPS, OUTCOME_HELP, OUTCOME_LABEL, OUTCOME_SHORT, flowGraph, pieces, treasuryAt, type MidNode, type Outcome, type View } from '../lib/flow'
import { snapshot } from '../lib/model'
import type { Patch } from '../lib/url'
import { useTip, useWidth } from './ui'

const DAY = 86_400_000
const NODE = 8         // width of a node bar
const GAP = 14         // space between nodes in the middle column
const PART_GAP = 3     // space between the parts of one outcome group
const GROUP_GAP = 38   // space between outcome groups, which holds the group's name
const LABEL = 19       // least height a one-line label needs
const LABEL2 = 36      // and a two-line one
const TOP = 50         // room above the plot for the column captions
const PLAY_MS = 16_000 // length of a full replay

const COLOR: Record<Outcome, string> = {
  paidEvidence: 'var(--c-paid)', paidNoEvidence: 'var(--c-paid-soft)', claimable: 'var(--c-claim)', paused: 'var(--c-paused)',
  scheduled: 'var(--c-wait)', cancelled: 'var(--c-cancel)', returned: 'var(--c-returned)', none: 'var(--c-none)', other: 'var(--c-other)',
}
const groupOf = (o: Outcome) => OUTCOME_GROUPS.findIndex((g) => g.parts.includes(o))
/** Space above each outcome in the right-hand column: wide where a new group starts. */
const outGap = (ids: Outcome[]) => (i: number) => (groupOf(ids[i]) !== groupOf(ids[i - 1]) ? GROUP_GAP : PART_GAP)

interface Slot { y: number; h: number; mid: number }

/** Stacks nodes top to bottom. Each gets at least a label's height, with its bar centred in it. */
function stack(values: number[], scale: number, min: number, gap: (i: number) => number = () => GAP): { slots: Slot[]; height: number } {
  let y = 0
  const slots = values.map((v, i) => {
    if (i) y += gap(i)
    const h = Math.max(v * scale, 1.5)
    const room = Math.max(h, min)
    const slot = { y: y + (room - h) / 2, h, mid: y + room / 2 }
    y += room
    return slot
  })
  return { slots, height: y }
}

/** The largest scale at which a column of these values still fits the height. */
function fit(values: number[], height: number, min: number, gap?: (i: number) => number): number {
  const total = values.reduce((a, v) => a + v, 0)
  if (!total) return 0
  let lo = 0
  let hi = height / total
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2
    if (stack(values, mid, min, gap).height <= height) lo = mid
    else hi = mid
  }
  return lo
}

const ribbon = (x0: number, a0: number, b0: number, x1: number, a1: number, b1: number) => {
  const m = (x0 + x1) / 2
  return `M${x0},${a0}C${m},${a0} ${m},${a1} ${x1},${a1}L${x1},${b1}C${m},${b1} ${m},${b0} ${x0},${b0}Z`
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, Math.max(n - 1, 1)).trimEnd() + '…' : s)
/** Shortens from the middle, so names that start alike can still be told apart by how they end. */
const clipMid = (s: string, n: number) => {
  if (s.length <= n) return s
  const tail = Math.floor((n - 1) * 0.45)
  return s.slice(0, n - 1 - tail).trimEnd() + '…' + s.slice(s.length - tail).trimStart()
}

export function MoneyMap({ params, setParams }: { params: Record<string, string>; setParams: (p: Patch) => void }) {
  const now = snapshot.generatedAt
  const all = useMemo(() => pieces(), [])
  const start = useMemo(() => Math.min(...all.map((p) => p.approvedAt)) - 3 * DAY, [all])
  const [t, setT] = useState(now)
  const [playing, setPlaying] = useState(false)
  const [hot, setHot] = useState<string | null>(null)
  const [wrap, width] = useWidth<HTMLDivElement>()
  const { bind, hide } = useTip()

  const view: View = { who: params.who, project: params.proj, only: (OUTCOMES as readonly string[]).includes(params.only) ? (params.only as Outcome) : undefined, skip: Number(params.skip) || undefined }
  const g = useMemo(() => flowGraph(all, view, t, now), [all, view.who, view.project, view.only, view.skip, t, now])
  const end = useMemo(() => flowGraph(all, view, now, now), [all, view.who, view.project, view.only, view.skip, now])
  const open = (v: View) => { hide(); setHot(null); setParams({ who: v.who, proj: v.project, only: v.only, skip: v.skip ? String(v.skip) : undefined }) }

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

  // ---- layout
  const narrow = width > 0 && width < 620
  const H = narrow ? 620 : 720
  const padR = narrow ? 0 : 214
  // Two lines per name (name, then amount) while there is room for them.
  const dense = narrow || end.mids.length > 12
  const midMin = dense ? LABEL : LABEL2
  const W = Math.max(width, 280)
  const x0 = 0
  const x2 = W - padR - NODE
  // On a phone there is no room for three columns of labels: the total moves to the headline and the outcomes to a key below.
  // Names sit to the left of the middle column, clear of the coloured ribbons.
  const x1 = narrow ? 122 : Math.round(Math.min(Math.max(x2 * 0.36, 250), 380))
  // One scale for the whole replay, set by today's sizes, so the picture grows as the date moves.
  const scale = useMemo(() => {
    const ids = OUTCOMES.filter((o) => end.mids.some((m) => m.byFinal[o]))
    const outs = ids.map((o) => end.mids.reduce((a, m) => a + (m.byFinal[o] ?? 0), 0))
    // The right column changes its mix over time: leave some room for an outcome that only shows on earlier dates.
    const spare = Math.min(OUTCOMES.length - ids.length, 2) * (LABEL + PART_GAP)
    return Math.min(fit(end.mids.map((m) => m.finalValue), H, midMin), fit(outs, H - spare, LABEL, outGap(ids)), H / (end.finalTotal || 1))
  }, [end, H, midMin])

  const mid = stack(g.mids.map((m) => m.value), scale, midMin)
  const outIds = g.outs.map((o) => o.id)
  const out = stack(g.outs.map((o) => o.value), scale, LABEL, outGap(outIds))
  const rootH = g.total * scale

  // Ribbons. Left to middle follows the middle order; middle to right is ordered by outcome, then by middle node.
  let fromRoot = 0
  const inbound = g.mids.map((m, i) => {
    const a = fromRoot
    fromRoot += m.value * scale
    return { m, d: ribbon(x0 + NODE + 2, a, fromRoot, x1 - 2, mid.slots[i].y, mid.slots[i].y + mid.slots[i].h) }
  })
  const used = g.outs.map(() => 0)
  const outbound = g.mids.flatMap((m, i) => {
    let from = mid.slots[i].y
    const squeeze = m.value * scale > 0 ? mid.slots[i].h / (m.value * scale) : 1
    return g.outs.flatMap((o, j) => {
      const v = m.byOutcome[o.id] ?? 0
      if (!v) return []
      const h = v * scale
      // A strand thinner than a pixel is only noise among the others. It appears when its recipient or outcome is pointed at.
      const faint = h < 2.5 && hot !== 'm:' + m.key && hot !== 'o:' + o.id
      const squeezeOut = out.slots[j].h / (o.value * scale)
      const a0 = from
      from += h * squeeze
      const a1 = out.slots[j].y + used[j]
      used[j] += h * squeezeOut
      return faint ? [] : [{ m, o: o.id, v, d: ribbon(x1 + NODE + 2, a0, from, x2 - 2, a1, out.slots[j].y + used[j]) }]
    })
  })

  const midChars = narrow ? 16 : Math.max(Math.floor((x1 - NODE - (dense ? 90 : 30)) / 7), 10)
  // Solid colours, not see-through ones: where ribbons cross, one passes cleanly over the other
  // and the colours never mix into mud. Thin ribbons are drawn last so they stay on top.
  const tone = (o: Outcome | null, strength: number) => `color-mix(in srgb, ${o === null ? 'var(--c-wait)' : COLOR[o]} ${strength}%, var(--surface))`
  const drawn = [...outbound].sort((a, b) => b.v - a.v)
  const lit = (midKey: string | null, outcome: Outcome | null) => !hot || hot === 'm:' + midKey || hot === 'o:' + outcome
  const share = (v: number) => (g.total ? pct(v / g.total) : '')

  const midTip = (m: MidNode) => (
    <>
      <b>{m.label}</b>
      <div className="row"><span>Approved</span><span>{fmtAda(m.value)}</span></div>
      {OUTCOMES.filter((o) => m.byOutcome[o]).map((o) => (
        <div className="row" key={o}><span><i className="map-key" style={{ background: COLOR[o] }} />{OUTCOME_LABEL[o]}</span><span>{fmtAda(m.byOutcome[o]!)}</span></div>
      ))}
      {m.names && <div style={{ maxWidth: 260 }}>Largest: {m.names.map((n) => clip(n, 34)).join(', ')}{m.folded! > m.names.length ? ` and ${m.folded! - m.names.length} more` : ''}.</div>}
      {!m.folded && (m.byOutcome.none ?? 0) >= m.value * 0.999 && <div style={{ maxWidth: 260 }}>{OUTCOME_HELP.none}</div>}
      <div>{m.folded ? 'Select to see each of them' : m.drill ? `Select to see its ${g.level === 'all' ? 'projects' : 'milestones'}` : m.href ? 'Select to open its page' : `${share(m.value)} of the total`}</div>
    </>
  )
  const outTip = (o: { id: Outcome; value: number }) => {
    const top = [...g.mids].filter((m) => m.byOutcome[o.id]).sort((a, b) => b.byOutcome[o.id]! - a.byOutcome[o.id]!).slice(0, 4)
    return (
      <>
        <b>{OUTCOME_LABEL[o.id]}</b>
        <div className="row"><span>{share(o.value)} of what is shown</span><span>{fmtAda(o.value)}</span></div>
        <div style={{ maxWidth: 260 }}>{OUTCOME_HELP[o.id]}</div>
        {top.map((m) => <div className="row" key={m.key}><span>{clip(m.label, 30)}</span><span>{fmtAda(m.byOutcome[o.id]!)}</span></div>)}
        <div>{view.only === o.id ? 'Select to show every outcome again' : 'Select to show only this'}</div>
      </>
    )
  }
  const act = (fn: () => void) => ({ onClick: fn, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } } })
  const goMid = (m: MidNode) => { if (m.drill) open({ ...m.drill, only: view.only }); else if (m.href) location.hash = m.href }
  const toggleOnly = (o: Outcome) => open({ who: view.who, project: view.project, skip: view.skip, only: view.only === o ? undefined : o })

  const paid = (g.outs.find((o) => o.id === 'paidEvidence')?.value ?? 0) + (g.outs.find((o) => o.id === 'paidNoEvidence')?.value ?? 0)
  const today = t >= now
  const crumbs: { label: string; view: View }[] = [{ label: 'All approved money', view: {} }]
  if (g.level !== 'all') crumbs.push({ label: g.project ? g.project.vendor : g.rootLabel, view: { who: g.project ? g.project.vendor : view.who } })
  if (g.project) crumbs.push({ label: g.project.label, view: { project: g.project.id } })
  if (view.skip) crumbs.push({ label: `Smaller ${g.noun}s`, view: { who: view.who, project: view.project, skip: view.skip } })

  return (
    <div className="card map">
      <div className="map-top">
        <nav className="map-crumbs" aria-label="What the map shows">
          {crumbs.map((c, i) => (
            <span key={i}>
              {i > 0 && <span className="muted"> › </span>}
              {i < crumbs.length - 1 || view.only ? <button type="button" className="linkish accent" onClick={() => open(c.view)}>{c.label}</button> : <b>{c.label}</b>}
            </span>
          ))}
          {view.only && <span><span className="muted"> › </span><b>only “{OUTCOME_LABEL[view.only]}”</b> <button type="button" className="linkish accent" onClick={() => toggleOnly(view.only!)}>show all</button></span>}
        </nav>
        <p className="map-headline">
          {today ? 'Today' : `On ${fmtDate(t)}`}: <b>{fmtAda(g.total)}</b> approved{g.level === 'all' && !view.only ? <>, <b>{fmtAda(paid)}</b> of it paid out. The treasury {today ? 'holds' : 'held'} <b>{fmtAda(treasuryAt(t))}</b>.</> : paid > 0 ? <>, <b>{fmtAda(paid)}</b> of it paid out.</> : '.'}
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

      <div ref={wrap} className="map-plot">
        {width > 0 && g.total > 0 && (
          <svg width={W} height={H + TOP} viewBox={`0 ${-TOP} ${W} ${H + TOP}`} role="group" aria-label={`Flow of ${fmtAda(g.total)} of approved ada from ${g.rootLabel} to ${g.mids.length} ${g.noun}s and where it stands`}>
            <defs>
              {/* Each ribbon starts pale at its recipient and deepens into the colour of where the money stands. */}
              {OUTCOMES.flatMap((o) => [['g', 30, 82], ['h', 62, 100]].map(([k, a, b]) => (
                <linearGradient key={k + o} id={`map-${k}-${o}`} gradientUnits="userSpaceOnUse" x1={x1 + NODE} x2={x2} y1={0} y2={0}>
                  <stop offset="0" style={{ stopColor: tone(o, a as number) }} /><stop offset="1" style={{ stopColor: tone(o, b as number) }} />
                </linearGradient>
              )))}
            </defs>

            <g className="map-links">
              {!narrow && inbound.map(({ m, d }) => <path key={m.key} className="map-in" d={d} style={{ fill: tone(null, hot === 'm:' + m.key ? 38 : hot ? 7 : 12) }} />)}
              {drawn.map(({ m, o, v, d }) => (
                <path
                  key={m.key + o} d={d} style={{ fill: lit(m.key, o) ? `url(#map-${hot ? 'h' : 'g'}-${o})` : tone(o, 9) }}
                  onMouseEnter={() => setHot('m:' + m.key)} onMouseLeave={() => { setHot(null); hide() }}
                  onMouseMove={bind(<><b>{m.label}</b><div className="row"><span>{OUTCOME_LABEL[o]}</span><span>{fmtAda(v)}</span></div></>).onMouseMove}
                />
              ))}
            </g>

            {!narrow && <rect x={x0} y={0} width={NODE} height={Math.max(rootH, 1.5)} rx={3} fill="var(--ink-2)" />}
            {!narrow && (
              <g className="map-caption">
                <text x={x0} y={-32}>Approved</text>
                <text x={x1 + NODE} y={-32} textAnchor="end">{g.noun[0].toUpperCase() + g.noun.slice(1)}</text>
                <text x={x2} y={-32}>Where it stands</text>
              </g>
            )}

            {g.mids.map((m, i) => {
              const s = mid.slots[i]
              const can = !!(m.drill || m.href)
              return (
                <g
                  key={m.key} className={`map-node ${can ? 'can' : ''}`} opacity={lit(m.key, null) || hot?.startsWith('o:') ? 1 : 0.35}
                  {...(can ? { tabIndex: 0, role: 'button', ...act(() => goMid(m)) } : {})}
                  aria-label={`${m.label}: ${fmtAda(m.value)}`}
                  onMouseEnter={() => setHot('m:' + m.key)} onMouseLeave={() => { setHot(null); hide() }}
                  onMouseMove={bind(midTip(m)).onMouseMove} onFocus={(e) => { setHot('m:' + m.key); bind(midTip(m)).onFocus(e) }} onBlur={() => { setHot(null); hide() }}
                >
                  <rect x={narrow ? 0 : NODE + 6} y={Math.min(s.y, s.mid - midMin / 2)} width={narrow ? x2 - 20 : x1 - 6} height={Math.max(s.h, midMin)} fill="transparent" />
                  <rect x={x1} y={s.y} width={NODE} height={s.h} rx={3} fill="var(--ink)" />
                  {dense ? (
                    <text className="map-label" x={x1 - 10} y={s.mid} dominantBaseline="middle" textAnchor="end">
                      {clipMid(m.label, midChars)}{!narrow && <tspan className="map-num"> {fmtAda(m.value)}</tspan>}
                    </text>
                  ) : (
                    <text className="map-label" x={x1 - 10} y={s.mid - 8} dominantBaseline="middle" textAnchor="end">
                      <tspan className="map-name">{clipMid(m.label, midChars)}</tspan>
                      <tspan className="map-num" x={x1 - 10} dy="16">{fmtAda(m.value)} · {share(m.value)}</tspan>
                    </text>
                  )}
                </g>
              )
            })}

            {!narrow && g.outs.map((o, j) => {
              if (j && groupOf(o.id) === groupOf(g.outs[j - 1].id)) return null
              const group = OUTCOME_GROUPS[groupOf(o.id)]
              const s = out.slots[j]
              return (
                <text key={group.id} className="map-label map-group" x={x2} y={s.mid - Math.max(s.h, LABEL) / 2 - 11}>
                  {group.label} <tspan className="map-num">{fmtAda(g.outs.filter((x) => group.parts.includes(x.id)).reduce((a, x) => a + x.value, 0))}</tspan>
                </text>
              )
            })}

            {g.outs.map((o, j) => {
              const s = out.slots[j]
              return (
                <g
                  key={o.id} className="map-node can" tabIndex={0} role="button" aria-pressed={view.only === o.id} aria-label={`${OUTCOME_LABEL[o.id]}: ${fmtAda(o.value)}`}
                  opacity={lit(null, o.id) || hot?.startsWith('m:') ? 1 : 0.35} {...act(() => toggleOnly(o.id))}
                  onMouseEnter={() => setHot('o:' + o.id)} onMouseLeave={() => { setHot(null); hide() }}
                  onMouseMove={bind(outTip(o)).onMouseMove} onFocus={(e) => { setHot('o:' + o.id); bind(outTip(o)).onFocus(e) }} onBlur={() => { setHot(null); hide() }}
                >
                  <rect x={narrow ? x2 - 8 : x2} y={s.mid - LABEL / 2} width={narrow ? NODE + 8 : NODE + padR} height={LABEL} fill="transparent" />
                  <rect x={x2} y={s.y} width={NODE} height={s.h} rx={3} fill={COLOR[o.id]} />
                  {!narrow && (
                    <text className="map-label map-part" x={x2 + NODE + 10} y={s.mid} dominantBaseline="middle">
                      {OUTCOME_SHORT[o.id]} <tspan className="map-num">{fmtAda(o.value)}</tspan>
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        )}
        {g.total === 0 && <p className="muted map-empty">Nothing had been approved yet on this date.</p>}
      </div>
      {narrow && g.total > 0 && (
        <div className="map-legend">
          {g.outs.map((o) => (
            <button type="button" key={o.id} aria-pressed={view.only === o.id} onClick={() => toggleOnly(o.id)}>
              <i className="map-key" style={{ background: COLOR[o.id] }} />{OUTCOME_LABEL[o.id]} <span className="num">{fmtAda(o.value)}</span>
            </button>
          ))}
        </div>
      )}

      <p className="small muted">
        Every bar is approved ada, so the picture adds up to what the votes approved. Milestones paid in dollars are shown as the approved ada that was
        exchanged to pay for them. Select a {g.noun} to {g.level === 'project' ? 'open the project page' : 'look inside it'}, or an outcome on the right to show only that money.
        {!today && ' Holds are only known for today, so earlier dates show held payments as due.'}
      </p>
      <details className="moves">
        <summary>Show these figures as a table</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>{g.noun[0].toUpperCase() + g.noun.slice(1)}</th><th className="r">Approved</th>{g.outs.map((o) => <th className="r" key={o.id}>{OUTCOME_LABEL[o.id]}</th>)}</tr></thead>
            <tbody>
              {g.mids.map((m) => (
                <tr key={m.key}><td>{m.label}</td><td className="r">{fmtAda(m.value)}</td>{g.outs.map((o) => <td className="r" key={o.id}>{m.byOutcome[o.id] ? fmtAda(m.byOutcome[o.id]!) : ''}</td>)}</tr>
              ))}
              <tr><td><b>Total</b></td><td className="r"><b>{fmtAda(g.total)}</b></td>{g.outs.map((o) => <td className="r" key={o.id}><b>{fmtAda(o.value)}</b></td>)}</tr>
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
