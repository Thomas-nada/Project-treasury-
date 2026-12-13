import { useEffect, useMemo } from 'react'
import { EXPLORE, ExploreTabs } from './components/ExploreTabs'
import { TipProvider } from './components/ui'
import { allActivity } from './lib/activity'
import { lastSeen } from './lib/follow'
import { fmtDate } from './lib/format'
import { projectSlug, snapshot, type Unit } from './lib/model'
import { STALE_AFTER_MS, correctionsHref } from './lib/site'
import { entityRoute, entityTitle, resolveEntity } from './lib/track'
import { go, useLoc } from './lib/url'
import { Actions } from './pages/Actions'
import { Latest } from './pages/Latest'
import { Method } from './pages/Method'
import { Money } from './pages/Money'
import { Overview } from './pages/Overview'
import { Recipients } from './pages/Recipients'
import { Vision } from './pages/Vision'
import { ProjectDetail } from './pages/ProjectDetail'
import { Projects, defaultFilters, type ProjectFilters } from './pages/Projects'
import { Track, TrailPage } from './pages/Track'

// Four places. Everything you can look up (recipients, projects, requests, other money, search) is under Explore.
const NAV = [
  ['overview', 'Overview', 'overview'],
  ['latest', 'Latest', 'latest'],
  ['explore', 'Explore', 'recipients'],
  ['method', 'How this works', 'method'],
] as const
const PAGE_TITLE: Record<string, string> = { latest: 'Latest', method: 'How this works', recipients: 'Recipients', vision: 'Vision 2030', projects: 'Projects', requests: 'Funding requests', money: 'Other money', track: 'Search' }

const SITE = 'Cardano Treasury Tracker'

export function App() {
  const [{ route, params }, setParams] = useLoc()
  const bySlug = useMemo(() => new Map(snapshot.projects.map((p) => [projectSlug(p), p])), [])

  const project = bySlug.get(route)
  const tracked = useMemo(() => resolveEntity(route), [route])
  const page = tracked ? 'track' : project ? 'projects' : route === 'explore' ? 'recipients' : route in PAGE_TITLE ? route : 'overview'
  const exploring = EXPLORE.some(([id]) => id === page)
  const section = exploring ? 'explore' : page
  // How many entries are newer than the records this browser saw last time.
  const fresh = useMemo(() => (lastSeen ? allActivity().filter((e) => e.date > lastSeen! && e.date <= snapshot.generatedAt).length : 0), [])

  const heading = tracked ? entityTitle(tracked) : project ? project.label : page === 'overview' ? '' : PAGE_TITLE[page]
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
            {NAV.map(([id, label, to]) => (
              <a key={id} href={'#' + to} aria-current={section === id ? 'page' : undefined}>
                {label}{id === 'latest' && fresh > 0 && <span className="nav-new" title={`${fresh} new since your last visit`}>{fresh > 99 ? '99+' : fresh}</span>}
              </a>
            ))}
          </nav>
          <div className="stamp">Public records as of {fmtDate(snapshot.generatedAt)}.</div>
        </header>
        {age > STALE_AFTER_MS && (
          <div className="stale" role="status">
            <b>These figures are {Math.floor(age / 86_400_000)} days old.</b> The daily refresh has not run since {fmtDate(snapshot.generatedAt)}, so
            newer payments, votes and reports are missing. Check a block explorer for anything recent.
          </div>
        )}
        <main>
          {exploring && !tracked && !project && <ExploreTabs current={page} />}
          {tracked ? <TrailPage entity={tracked} />
            : project ? <ProjectDetail project={project} />
            : page === 'latest' ? <Latest params={params} setParams={setParams} />
            : page === 'recipients' ? <Recipients params={params} setParams={setParams} />
            : page === 'vision' ? <Vision params={params} setParams={setParams} />
            : page === 'track' ? <Track query={params.q ?? ''} setQuery={(q) => setParams({ q })} />
            : page === 'projects' ? <Projects filters={filters} setFilters={setFilters} />
            : page === 'requests' ? <Actions params={params} setParams={setParams} />
            : page === 'money' ? <Money />
            : page === 'method' ? <Method />
            : <Overview unit={unit} setUnit={(u) => setParams({ unit: u === 'USD' ? 'usd' : undefined })} onTrack={(q) => go('track', { q })} onRecipient={(name) => go(entityRoute({ kind: 'recipient', name }))} params={params} setParams={setParams} />}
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
