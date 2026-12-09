import type { Amount, Unit } from './model'

const compact = (n: number, digits = 1) => {
  const abs = Math.abs(n)
  if (abs >= 1e9) return (n / 1e9).toFixed(2) + 'B'
  if (abs >= 1e6) return (n / 1e6).toFixed(abs >= 1e8 ? 0 : digits) + 'M'
  if (abs >= 1e4) return Math.round(n / 1e3) + 'K'
  if (abs >= 1e3) return (n / 1e3).toFixed(1) + 'K'
  return Math.round(n).toString()
}

export const SYMBOL: Record<Unit, string> = { ADA: '₳', USD: '$' }
export const fmtUnit = (n: number, unit: Unit) => SYMBOL[unit] + compact(n)
export const fmtAda = (n: number) => '₳' + compact(n)
export const fmtFull = (n: number, unit: Unit) => SYMBOL[unit] + Math.round(n).toLocaleString('en-US')

/** Native figures side by side, e.g. "₳2.1M + $5.3M". Units are never added together. */
export function fmtAmount(a: Amount, full = false): string {
  const usd = (a.USDM ?? 0) + (a.USDCx ?? 0)
  const parts: string[] = []
  if (a.ADA) parts.push(full ? fmtFull(a.ADA, 'ADA') : fmtUnit(a.ADA, 'ADA'))
  if (usd) parts.push(full ? fmtFull(usd, 'USD') : fmtUnit(usd, 'USD'))
  return parts.length ? parts.join(' + ') : '₳0'
}

export const pct = (x: number) => (x > 0 && x < 0.01 ? '<1%' : Math.round(x * 100) + '%')

const dFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const mFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
export const fmtDate = (t: number | null) => (t ? dFmt.format(t) : 'n/a')
export const fmtMonth = (t: number) => mFmt.format(t)

/** Only http(s) links are followed; ipfs:// goes through a public gateway. Anything else is dropped. */
export function safeUrl(url: string): string | null {
  const u = url.trim()
  if (/^https?:\/\//i.test(u)) return u
  if (/^ipfs:\/\//i.test(u)) return 'https://ipfs.io/ipfs/' + u.slice(7)
  return null
}

export const txUrl = (hash: string) => `https://cardanoscan.io/transaction/${hash}`
export const govActionUrl = (txHash: string, index: number) => `https://gov.tools/governance_actions/${txHash}#${index}`
