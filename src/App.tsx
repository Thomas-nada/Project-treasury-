import { useEffect, useMemo, useState } from 'react'
import { TipProvider } from './components/ui'
import { fmtDate } from './lib/format'
import { projectSlug, snapshot, type Unit } from './lib/model'
import { Actions } from './pages/Actions'
import { Method } from './pages/Method'
import { Overview } from './pages/Overview'
import { ProjectDetail } from './pages/ProjectDetail'
import { Projects, defaultFilters, type ProjectFilters } from './pages/Projects'
import { Track, TrailPage } from './pages/Track'
import { resolveEntity } from './lib/track'

const NAV = [
  ['overview', 'Overview'],
  ['track', 'Track'],
  ['projects', 'Projects'],
  ['requests', 'Funding requests'],
  ['method', 'Method'],
] as const

const readHash = () => location.hash.replace(/^#/, '') || 'overview'

export function App() {
  const [route, setRoute] = useState(readHash)
  const [unit, setUnit] = useState<Unit>('ADA')
  const [filters, setFilters] = useState<ProjectFilters>(defaultFilters)
  const [query, setQuery] = useState('')
  const bySlug = useMemo(() => new Map(snapshot.projects.map((p) => [projectSlug(p), p])), [])

  useEffect(() => {
    const onHash = () => { setRoute(readHash()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const project = bySlug.get(route)
  const tracked = useMemo(() => resolveEntity(route), [route])
  const section = tracked ? 'track' : project ? 'projects' : NAV.some(([id]) => id === route) ? route : 'overview'

  return (
    <TipProvider>
      <div className="shell">
        <header className="topbar">
          <a className="brand" href="#overview"><b>₳</b> Cardano Treasury Tracker</a>
          <nav className="nav" aria-label="Sections">
            {NAV.map(([id, label]) => (
              <a key={id} href={'#' + id} aria-current={section === id ? 'page' : undefined}>{label}</a>
            ))}
          </nav>
          <div className="stamp">Public records as of {fmtDate(snapshot.generatedAt)}. An independent view, not an official Intersect or Cardano Foundation product.</div>
        </header>
        <main>
          {tracked ? <TrailPage entity={tracked} />
            : project ? <ProjectDetail project={project} />
            : section === 'track' ? <Track query={query} setQuery={setQuery} />
            : section === 'projects' ? <Projects filters={filters} setFilters={setFilters} />
            : section === 'requests' ? <Actions />
            : section === 'method' ? <Method />
            : <Overview unit={unit} setUnit={setUnit} onTrack={(q) => { setQuery(q); location.hash = 'track' }} onRecipient={(vendor) => { setFilters({ ...defaultFilters, vendor }); location.hash = 'projects' }} />}
        </main>
        <footer className="foot">
          <span>Sources: Koios, treasury milestone contracts API. <a href="#method">How to read this, and its limits</a></span>
          <span>Figures are read from public records and may lag the chain.</span>
        </footer>
      </div>
    </TipProvider>
  )
}
