export const EXPLORE = [
  ['recipients', 'Recipients'],
  ['vision', 'Vision 2030'],
  ['projects', 'Projects'],
  ['requests', 'Funding requests'],
  ['money', 'Other money'],
  ['track', 'Search'],
] as const

/** The ways into the records, side by side. */
export function ExploreTabs({ current }: { current: string }) {
  return (
    <nav className="tabs" aria-label="Explore by">
      {EXPLORE.map(([id, label]) => <a key={id} href={'#' + id} aria-current={current === id ? 'page' : undefined}>{label}</a>)}
    </nav>
  )
}
