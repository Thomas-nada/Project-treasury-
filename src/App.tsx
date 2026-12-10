import { useEffect, useMemo } from 'react'
import { TipProvider } from './components/ui'
import { fmtDate } from './lib/format'
import { projectSlug, snapshot, type Unit } from './lib/model'
import { STALE_AFTER_MS, correctionsHref } from './lib/site'
import { entityTitle, resolveEntity } from './lib/track'
import { go, useLoc } from './lib/url'
import { Actions } from './pages/Actions'
import { Latest } from './pages/Latest'
import { Method } from './pages/Method'
import { Money } from './pages/Money'
import { Overview } from './pages/Overview'
import { ProjectDetail } from './pages/ProjectDetail'
import { Projects, defaultFilters, type ProjectFilters } from './pages/Projects'
import { Track, TrailPage } from './pages/Track'

const NAV = [
  ['overview', 'Overview'],
  ['latest', 'Latest'],
  ['track', 'Track'],
  ['projects', 'Projects'],
  ['requests', 'Funding requests'],
  ['money', 'Other money'],
  ['method', 'Method'],
] as const

const SITE = 'Cardano Treasury Tracker'

export function App() {
  const [{ route, params }, setParams] = useLoc()
  const bySlug = useMemo(() => new Map(snapshot.projects.map((p) => [projectSlug(p), p])), [])

  const project = bySlug.get(route)
  const tracked = useMemo(() => resolveEntity(route), [route])
  const section = tracked ? 'track' : project ? 'projects' : NAV.some(([id]) => id === route) ? route : 'overview'

  const heading = tracked ? entityTitle(tracked) : project ? project.label : section === 'overview' ? '' : NAV.find(([id]) => id === section)![1]
  useEffect(() => { document.title = heading ? `${heading} · ${SITE}` : SITE }, [heading])

  // Filters are read from the address, so a filtered view can be shared as a link.
  const filters: ProjectFilters = {
    q: params.q ?? '', cycle: params.cycle ?? 'all', state: params.state ?? 'all', vendor: params.vendor ?? 'all',
    sort: (['size', 'paid', 'next', 'name'] as const).find((s) => s === params.sort) ?? 'size',
  }
  const setFilters = (f: ProjectFilters) =>
    setParams(Object.fromEntries((Object.keys(defaultFilters) as (keyof ProjectFilters)[]).map((k) => [k, f[k] === defaultFilters[k] ? undefined : f[k]])))
  const unit: Unit = params.unit === 'usd' ? 'USD' : 'ADA'

  const age = Date.now() - snapshot.generatedAt
  const fix = correctionsHref(heading || 'Overview')

  return (
    <TipProvider>
      <div className="shell">
        <header className="topbar">
          <a className="brand" href="#overview"><b>₳</b> {SITE}</a>
          <nav className="nav" aria-label="Sections">
            {NAV.map(([id, label]) => (
              <a key={id} href={'#' + id} aria-current={section === id ? 'page' : undefined}>{label}</a>
            ))}
          </nav>
          <div className="stamp">Public records as of {fmtDate(snapshot.generatedAt)}. An independent view, not an official Intersect or Cardano Foundation product.</div>
        </header>
        {age > STALE_AFTER_MS && (
          <div className="stale" role="status">
            <b>These figures are {Math.floor(age / 86_400_000)} days old.</b> The daily refresh has not run since {fmtDate(snapshot.generatedAt)}, so
            newer payments, votes and reports are missing. Check a block explorer for anything recent.
          </div>
        )}
        <main>
          {tracked ? <TrailPage entity={tracked} />
            : project ? <ProjectDetail project={project} />
            : section === 'latest' ? <Latest params={params} setParams={setParams} />
            : section === 'track' ? <Track query={params.q ?? ''} setQuery={(q) => setParams({ q })} />
            : section === 'projects' ? <Projects filters={filters} setFilters={setFilters} />
            : section === 'requests' ? <Actions params={params} setParams={setParams} />
            : section === 'money' ? <Money />
            : section === 'method' ? <Method />
            : <Overview unit={unit} setUnit={(u) => setParams({ unit: u === 'USD' ? 'usd' : undefined })} onTrack={(q) => go('track', { q })} onRecipient={(vendor) => go('projects', { vendor })} params={params} setParams={setParams} />}
        </main>
        <footer className="foot">
          <span>Sources: Koios, treasury milestone contracts API. <a href="#method">How to read this, and its limits</a></span>
          <span>
            Figures are read from public records and may lag the chain.
            {fix && <> <a href={fix} target="_blank" rel="noopener noreferrer">See something wrong? Report it</a></>}
          </span>
        </footer>
      </div>
    </TipProvider>
  )
}
