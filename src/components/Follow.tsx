import { toggleFollow, useFollowing } from '../lib/follow'

/** Adds a recipient, project or request to this visitor's own list. */
export function FollowButton({ id, what }: { id: string; what: string }) {
  const on = useFollowing().includes(id)
  return (
    <button type="button" className="follow" aria-pressed={on} onClick={() => toggleFollow(id)} title={on ? `Stop following this ${what}` : `See news about this ${what} under Latest, Following. Kept in this browser only.`}>
      <span aria-hidden="true">{on ? '★' : '☆'}</span> {on ? 'Following' : 'Follow'}
    </button>
  )
}
