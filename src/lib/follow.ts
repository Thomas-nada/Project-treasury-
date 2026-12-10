// What this visitor follows, and what they have already seen. Kept in the browser only:
// nothing is sent anywhere, and clearing site data forgets it.

import { useSyncExternalStore } from 'react'
import { snapshot } from './model'

const KEY = 'treasury.following'
const SEEN = 'treasury.seen'
const BASE = 'treasury.base'

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn() } catch { return fallback }
}

let list: string[] = safe(() => { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : [] }, [])
const subs = new Set<() => void>()

export function toggleFollow(key: string) {
  list = list.includes(key) ? list.filter((k) => k !== key) : [...list, key]
  safe(() => localStorage.setItem(KEY, JSON.stringify(list)), undefined)
  subs.forEach((f) => f())
}

export function useFollowing(): string[] {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => list)
}

export const followKey = {
  recipient: (name: string) => 'who:' + name,
  project: (id: string) => 'p:' + id,
  request: (id: string) => 'r:' + id,
}

/** Whether something that happened belongs to anything in the list. */
export const followed = (keys: string[], e: { recipient?: string; project?: string; proposal?: string }) =>
  (!!e.recipient && keys.includes(followKey.recipient(e.recipient))) || (!!e.project && keys.includes(followKey.project(e.project))) || (!!e.proposal && keys.includes(followKey.request(e.proposal)))

/**
 * The date of the records this browser saw on its previous visit, or null on a first visit.
 * Anything dated after it is new to this visitor. It holds still for the whole visit, so the
 * "new" marks do not vanish on a reload.
 */
export const lastSeen: number | null = safe(() => {
  const held = sessionStorage.getItem(BASE)
  if (held !== null) return Number(held) || null
  const prev = localStorage.getItem(SEEN)
  sessionStorage.setItem(BASE, prev ?? '')
  localStorage.setItem(SEEN, String(snapshot.generatedAt))
  return Number(prev) || null
}, null)
