import { useMemo, useState } from 'react'
import { fmtDate, fmtMonth } from '../lib/format'
import { useTip, useWidth } from './ui'

export interface Series { name: string; color: string; points: { t: number; v: number | null }[]; fill?: boolean }

function niceTicks(min: number, max: number, count = 4) {
  const span = max - min || 1
  const step0 = span / count
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) ?? mag * 10
  const lo = Math.floor(min / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= max + step * 0.001; v += step) ticks.push(v)
  if (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step)
  return ticks
}

/** Time series on one y-axis, with a crosshair tooltip and labels at the line ends. */
export function LineChart({ series, fmt, height = 260, today, zeroBased = true, exactDates = false }: { series: Series[]; fmt: (n: number) => string; height?: number; today?: number; zeroBased?: boolean; exactDates?: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const { show, hide } = useTip()
  const [hover, setHover] = useState<number | null>(null)
  const m = { top: 14, right: 16, bottom: 28, left: 52 }
  const geo = useMemo(() => {
    const all = series.flatMap((s) => s.points)
    const ts = all.map((p) => p.t)
    const vs = all.filter((p) => p.v !== null).map((p) => p.v as number)
    if (!all.length || !vs.length) return null
    const t0 = Math.min(...ts)
    const t1 = Math.max(...ts)
    const ticks = niceTicks(zeroBased ? 0 : Math.min(...vs), Math.max(...vs))
    const y0 = ticks[0]
    const y1 = ticks.at(-1)!
    const w = Math.max(width - m.left - m.right, 10)
    const h = height - m.top - m.bottom
    const x = (t: number) => m.left + ((t - t0) / (t1 - t0 || 1)) * w
    const y = (v: number) => m.top + h - ((v - y0) / (y1 - y0 || 1)) * h
    return { t0, t1, ticks, x, y, w, h }
  }, [series, width, height, zeroBased])

  if (!geo) return <div ref={ref} className="chart muted small" style={{ padding: '24px 0' }}>No milestones in this currency.</div>
  const { x, y, ticks, t0, t1, h } = geo
  const times = series[0].points.map((p) => p.t)
  const xTicks: number[] = []
  const every = Math.max(1, Math.ceil(times.length / Math.max(2, Math.floor(geo.w / 90))))
  for (let i = 0; i < times.length; i += every) xTicks.push(times[i])
  const path = (s: Series) => s.points.filter((p) => p.v !== null).map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v as number).toFixed(1)}`).join('')

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const t = t0 + ((e.clientX - r.left) / r.width) * (t1 - t0)
    let best = 0
    times.forEach((tt, i) => { if (Math.abs(tt - t) < Math.abs(times[best] - t)) best = i })
    setHover(best)
    show({
      x: e.clientX, y: e.clientY,
      content: (
        <>
          <b>{exactDates || times[best] === today ? fmtDate(times[best]) : fmtMonth(times[best])}</b>
          {series.map((s) => {
            const v = s.points[best]?.v
            return v === null || v === undefined ? null : (
              <div className="row" key={s.name}><span><i className="swatch" style={{ background: s.color }} />{s.name}</span><span>{fmt(v)}</span></div>
            )
          })}
        </>
      ),
    })
  }

  return (
    <div ref={ref} className="chart">
      {width > 0 && (
        <svg height={height} role="img" aria-label={series.map((s) => s.name).join(' and ') + ' over time'}>
          {ticks.map((v) => (
            <g key={v}>
              <line className={v === ticks[0] ? 'axis-line' : 'grid-line'} x1={m.left} x2={width - m.right} y1={y(v)} y2={y(v)} />
              <text x={m.left - 8} y={y(v) + 4} textAnchor="end">{fmt(v)}</text>
            </g>
          ))}
          {xTicks.map((t) => (
            <text key={t} x={x(t)} y={height - 8} textAnchor="middle">{fmtMonth(t)}</text>
          ))}
          {today !== undefined && today >= t0 && today <= t1 && (
            <g>
              <line x1={x(today)} x2={x(today)} y1={m.top - 4} y2={m.top + h} stroke="var(--ink-2)" strokeWidth={1} />
              <text x={x(today) + 6} y={m.top + 6}>Today</text>
            </g>
          )}
          {series.map((s) => {
            const pts = s.points.filter((p) => p.v !== null)
            const last = pts.at(-1)
            return (
              <g key={s.name}>
                {s.fill && last && <path d={`${path(s)}L${x(last.t)},${y(ticks[0])}L${x(pts[0].t)},${y(ticks[0])}Z`} fill={s.color} opacity={0.1} />}
                <path d={path(s)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {last && <circle cx={x(last.t)} cy={y(last.v as number)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />}
              </g>
            )
          })}
          {hover !== null && (
            <g>
              <line x1={x(times[hover])} x2={x(times[hover])} y1={m.top} y2={m.top + h} stroke="var(--line-strong)" />
              {series.map((s) => {
                const v = s.points[hover]?.v
                return v === null || v === undefined ? null : <circle key={s.name} cx={x(times[hover])} cy={y(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
              })}
            </g>
          )}
          <rect x={m.left} y={m.top} width={geo.w} height={h} fill="transparent" onMouseMove={onMove} onMouseLeave={() => { setHover(null); hide() }} />
        </svg>
      )}
    </div>
  )
}
