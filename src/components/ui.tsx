import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { BUCKETS, BUCKET_LABEL, type Bucket, type Summary, type Unit } from '../lib/model'
import { pct } from '../lib/format'

// ---------------------------------------------------------------- tooltip

interface TipState { x: number; y: number; content: ReactNode }
const TipCtx = createContext<(s: TipState | null) => void>(() => {})

export function TipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  useEffect(() => {
    if (!tip || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    let left = tip.x + 14
    let top = tip.y + 14
    if (left + r.width > window.innerWidth - 8) left = tip.x - r.width - 14
    if (top + r.height > window.innerHeight - 8) top = tip.y - r.height - 14
    setPos({ left: Math.max(8, left), top: Math.max(8, top) })
  }, [tip])
  return (
    <TipCtx.Provider value={setTip}>
      {children}
      {tip && <div ref={ref} className="tip" role="tooltip" style={pos}>{tip.content}</div>}
    </TipCtx.Provider>
  )
}

/** Hover and keyboard-focus handlers that show the same tooltip. */
export function useTip() {
  const set = useContext(TipCtx)
  const hide = useCallback(() => set(null), [set])
  const bind = useCallback(
    (content: ReactNode) => ({
      onMouseMove: (e: React.MouseEvent) => set({ x: e.clientX, y: e.clientY, content }),
      onMouseLeave: hide,
      onFocus: (e: React.FocusEvent) => {
        const r = (e.currentTarget as Element).getBoundingClientRect()
        set({ x: r.left + r.width / 2, y: r.bottom, content })
      },
      onBlur: hide,
    }),
    [set, hide],
  )
  return { bind, show: set, hide }
}

// ---------------------------------------------------------------- small pieces

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

export function UnitToggle({ unit, onChange }: { unit: Unit; onChange: (u: Unit) => void }) {
  return (
    <div className="toggle" role="group" aria-label="Currency of the milestones shown">
      <button type="button" aria-pressed={unit === 'ADA'} onClick={() => onChange('ADA')}>Paid in ada</button>
      <button type="button" aria-pressed={unit === 'USD'} onClick={() => onChange('USD')}>Paid in USD stablecoins</button>
    </div>
  )
}

export function Legend({ buckets = BUCKETS }: { buckets?: Bucket[] }) {
  return (
    <div className="legend">
      {buckets.map((b) => (
        <span key={b}><i className={`swatch b-${b}`} />{BUCKET_LABEL[b]}</span>
      ))}
    </div>
  )
}

/** One stacked bar of milestone value by state. `scale` shrinks it against a shared maximum. */
export function SegBar({ summary, fmt, height = 10, scale = 1, label }: { summary: Summary; fmt: (n: number) => string; height?: number; scale?: number; label?: string }) {
  const { bind } = useTip()
  const parts = BUCKETS.filter((b) => summary.buckets[b].value > 0)
  if (!summary.total) return <div className="seg" style={{ height }} />
  return (
    <div className="seg" style={{ height, width: `${Math.max(scale * 100, 1)}%` }} role="img" aria-label={label ?? parts.map((b) => `${BUCKET_LABEL[b]} ${pct(summary.buckets[b].value / summary.total)}`).join(', ')}>
      {parts.map((b) => {
        const s = summary.buckets[b]
        return (
          <span
            key={b}
            className={`b-${b}`}
            style={{ flex: `${s.value} 0 0` }}
            tabIndex={0}
            {...bind(
              <>
                <b>{BUCKET_LABEL[b]}</b>
                <div className="row"><span>{s.count} milestone{s.count === 1 ? '' : 's'}</span><span>{fmt(s.value)}</span></div>
                <div>{pct(s.value / summary.total)} of scheduled value</div>
              </>,
            )}
          />
        )
      })}
    </div>
  )
}

const DOT: Record<string, string> = {
  paid: 'var(--c-paid)', claimable: 'var(--c-claim)', scheduled: 'var(--c-sched)', paused: 'var(--c-paused)', cancelled: 'var(--c-cancel)', unknown: 'var(--c-sched)',
}
export const statusColor = (s: string) => DOT[s] ?? DOT.unknown

export function Pill({ tone, color, children }: { tone?: 'warn' | 'quiet'; color?: string; children: ReactNode }) {
  return (
    <span className={`pill ${tone ?? ''}`}>
      {tone === 'warn' ? <span aria-hidden="true">⏸</span> : color ? <i style={{ background: color }} /> : null}
      {children}
    </span>
  )
}

export function Tile({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="card tile">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {note && <span className="note">{note}</span>}
    </div>
  )
}

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<span aria-hidden="true"> ↗</span></a>
}
