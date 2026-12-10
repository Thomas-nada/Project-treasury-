// Settings for the site itself, in one place.

/**
 * Where readers send corrections: a mailto: address or the address of a form.
 * While this is empty the site shows no "report an error" links.
 */
export const CORRECTIONS_URL: string = ''

/** A link for reporting an error, naming the page it was sent from. Null when no address is set. */
export function correctionsHref(about: string): string | null {
  if (!CORRECTIONS_URL) return null
  if (!CORRECTIONS_URL.startsWith('mailto:')) return CORRECTIONS_URL
  const page = typeof location === 'undefined' ? '' : location.href
  return `${CORRECTIONS_URL}?subject=${encodeURIComponent('Treasury Tracker correction: ' + about)}&body=${encodeURIComponent(`Page: ${page}\n\nWhat is wrong, and where can the right figure be checked?\n`)}`
}

/** The data is refreshed daily. Older than this and the site says so. */
export const STALE_AFTER_MS = 48 * 3_600_000

/** The first refresh that was compared with the one before it. Holds and schedule changes are known from here on. */
export const CHANGES_SINCE = Date.UTC(2026, 11, 10)

/**
 * Share of the vote a treasury withdrawal needs to pass, from the protocol
 * parameters and the committee's own threshold (read from Koios, Dec 2026).
 */
export const VOTE_THRESHOLD = { drep: 67, committee: 67 }
