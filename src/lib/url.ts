// The page and its filters live in the address, after the #, so any view can be
// bookmarked or sent to someone: #projects?vendor=Input+Output&state=paused

import { useCallback, useEffect, useState } from 'react'

export interface Loc { route: string; params: Record<string, string> }
export type Patch = Record<string, string | undefined>

export function parseHash(hash: string): Loc {
  const raw = hash.replace(/^#/, '')
  const cut = raw.indexOf('?')
  const route = (cut < 0 ? raw : raw.slice(0, cut)) || 'overview'
  const params: Record<string, string> = {}
  if (cut >= 0) for (const [k, v] of new URLSearchParams(raw.slice(cut + 1))) params[k] = v
  return { route, params }
}

/** Empty values are left out, so a default view has a clean address. */
export function buildHash(route: string, params: Patch = {}): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  const s = q.toString()
  return '#' + route + (s ? '?' + s : '')
}

export const go = (route: string, params: Patch = {}) => { location.hash = buildHash(route, params) }

/** The current page and its filters, and a way to change filters without adding a history entry. */
export function useLoc(): [Loc, (patch: Patch) => void] {
  const [loc, setLoc] = useState(() => parseHash(location.hash))
  useEffect(() => {
    const onHash = () => {
      const next = parseHash(location.hash)
      setLoc((prev) => {
        if (prev.route !== next.route) window.scrollTo(0, 0)
        return next
      })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const setParams = useCallback((patch: Patch) => {
    setLoc((prev) => {
      const params = { ...prev.params }
      for (const [k, v] of Object.entries(patch)) {
        if (v) params[k] = v
        else delete params[k]
      }
      history.replaceState(null, '', buildHash(prev.route, params))
      return { route: prev.route, params }
    })
  }, [])
  return [loc, setParams]
}
