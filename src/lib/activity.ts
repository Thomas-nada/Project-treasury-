// The dated list of everything that happened, typed for the site.
// The logic lives in scripts/lib/activity.mjs so the feed file is built from the same list.

import { ACTIVITY_GROUPS, ACTIVITY_LABEL, activity as build } from '../../scripts/lib/activity.mjs'
import { changes, snapshot, type Amount, type Change, type Snapshot } from './model'

export type ActivityKind =
  | 'requested' | 'approved' | 'rejected' | 'paid' | 'reported' | 'cancelled' | 'returned'
  | 'exchanged' | 'moved' | 'paused' | 'resumed' | 'rescheduled' | 'resized' | 'project_added'

export interface Activity {
  date: number; kind: ActivityKind; title: string; subject?: string; detail?: string; amount?: Amount
  tx?: string; project?: string; milestone?: string; proposal?: string; recipient?: string
  /** True when the date is the refresh that noticed the change, not the change itself. */
  seen?: boolean
}

export const GROUPS = ACTIVITY_GROUPS as { id: string; label: string; kinds: ActivityKind[] }[]
export const KIND_LABEL = ACTIVITY_LABEL as Record<ActivityKind, string>

export const activityOf = (s: Snapshot = snapshot, log: Change[] = changes) => build(s, log) as Activity[]

let cached: Activity[] | null = null
/** The list for the current snapshot, built once. */
export const allActivity = () => (cached ??= activityOf())
