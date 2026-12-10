// Pure helpers that turn raw source records into what the app shows.
// Kept free of I/O so they can be unit tested.

const STOP = new Set(
  'a an and the of for to by in on at with from its is as or administered intersect withdraw ada cardano proposal budget treasury withdrawal program project projects 2025 2026 2027 2028 year community io iog ior ioe'.split(' '),
)

export function cleanTitle(title) {
  return (title ?? '')
    .replace(/^Withdraw\s+[₳]?[\d,.]+\s*(ada)?\s+for\s+(an?\s+|the\s+)?/i, '')
    .replace(/\s+administered by Intersect\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase())
}

export function milestoneTitle(m) {
  if (m.label?.trim()) return m.label.trim()
  const first = (m.description ?? '').split(/\r|\n|Deliverables?:/)[0].trim()
  return first.length > 140 ? first.slice(0, 137) + '…' : first || `Milestone ${m.identifier.replace(/^m-/i, '')}`
}

// Vendor labels in the contract are sometimes a name, sometimes a payout
// address, sometimes the project title. Known recipients are matched first;
// otherwise the name is read from the "Vendor - Project" label convention.
const VENDORS = [
  [/\b(IOR|Input Output Research)\b/, 'Input Output Research'],
  [/Blockfrost/i, 'Blockfrost'],
  [/\b(IOG|IOE)\b|Input Output|^IO(:| &)/, 'Input Output'],
  [/TxPipe/i, 'TxPipe'],
  [/\bMLabs\b/i, 'MLabs'],
  [/\bTweag\b/i, 'Tweag'],
  [/Cardano Foundation/i, 'Cardano Foundation'],
  [/\b(OSC|Open Source Committee)\b/, 'Intersect Open Source Committee'],
  [/Product Committee|Product Research/i, 'Intersect Product Committee'],
  [/Intersect/i, 'Intersect'],
  [/AdaStat/i, 'AdaStat'],
  [/Midgard/i, 'Midgard Labs'],
  [/zkFold/i, 'zkFold'],
  [/BloxBean/i, 'BloxBean'],
  [/OpShin/i, 'OpShin'],
  [/PyCardano/i, 'FAIR IO (PyCardano)'],
]

const isAddress = (s) => /^addr1/.test(s ?? '')

/** Name read from the project's own labels, or null if they do not carry one. */
function namedVendor(project) {
  const label = project.label.trim()
  const raw = project.vendor?.label ?? ''
  for (const [re, name] of VENDORS) if (re.test(label) || re.test(raw)) return name
  const m = label.match(/^(.{2,40}?)(?:\s+-\s+|:\s+)/)
  if (m) return m[1].trim()
  return null
}

/**
 * Recipient name for every project. Projects paid to the same address belong
 * to the same recipient, so a name found on one is reused for the others.
 * Returns Map<project, name>.
 */
export function vendorNames(projects) {
  const byAddress = new Map()
  const named = projects.map((p) => {
    const name = namedVendor(p)
    const addr = p.vendor?.label
    if (name && isAddress(addr) && !byAddress.has(addr)) byAddress.set(addr, name)
    return name
  })
  return new Map(
    projects.map((p, i) => {
      const raw = p.vendor?.label ?? ''
      const shared = isAddress(raw) ? byAddress.get(raw) : null
      // A known recipient rule beats a name borrowed from a sibling project.
      const ruled = VENDORS.some(([re]) => re.test(p.label) || re.test(raw))
      return [p, (ruled ? named[i] : (shared ?? named[i])) ?? (raw && !isAddress(raw) ? raw : p.label.trim())]
    }),
  )
}

const tokens = (s) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1 && !STOP.has(t)),
  )

export function similarity(a, b) {
  const ta = tokens(a)
  const tb = tokens(b)
  if (!ta.size || !tb.size) return 0
  let hit = 0
  for (const t of ta) if (tb.has(t)) hit++
  return hit / Math.min(ta.size, tb.size)
}

// 2025 budget actions were proposed around epoch 570; the 2026 cycle started
// after epoch 610. Projects carry the cycle in their identifier.
const cycleOfProject = (p) => (/-25\b|-25\(|25$/.test(p.id) || /-25/.test(p.id) ? 2025 : 2026)
const cycleOfProposal = (p) => (p.proposedEpoch < 610 ? 2025 : 2026)

// Hand-checked links for cases where titles differ too much to match.
// [project id prefix, distinctive text in each governance action title]
export const MANUAL_LINKS = [
  ['UTXO-ER-0001-25', ['Input Output Research (IOR): Cardano Vision']],
  ['UTXO-EMI-0001-25', ['Catalyst 2025 Proposal by Input Output']],
  ['EMI-0001a-25', ['Catalyst 2025 Proposal by Input Output']],
  ['ER-0004', ['Cardano Product Committee']],
  ['EMI-0010-25', ['Loan ₳5,000,000']],
  ['EC-0013', ['OSC Budget Proposal']],
  ['EC-0006-25', ['Dolos: Sustaining', 'UTxO RPC: Sustaining', 'Pallas: Sustaining']],
  ['EC-0022-25', ['Cardano.nix', 'Enhancement: Plutarch', 'MLabs Research towards Tooling']],
  ['CTW-26-0025', ['AlphaGrowth']],
  ['CTW-26-0020', ['5am.earth']],
  ['CTW-26-0018', ['Technical Steering Committee Support']],
  ['CTW-26-0004', ['Cardano Maintenance Initiative']],
  ['CTW-26-0003', ['IO: Consensus Initiative']],
  ['CTW-26-0002', ['IO: Cardano Upgrades']],
]

/** Returns Map<projectId, proposalId[]> using title similarity within a budget cycle. */
export function matchProposals(proposals, projects, threshold = 0.6) {
  const enacted = proposals.filter((p) => p.status === 'enacted')
  const out = new Map()
  for (const project of projects) {
    const manual = MANUAL_LINKS.filter(([prefix]) => project.id.startsWith(prefix))
    if (manual.length) {
      const ids = enacted.filter((p) => manual.some(([, texts]) => texts.some((t) => p.title.includes(t)))).map((p) => p.id)
      if (ids.length) out.set(project.id, ids)
      continue
    }
    const cycle = cycleOfProject(project)
    const scored = enacted
      .filter((p) => cycleOfProposal(p) === cycle)
      .map((p) => ({ id: p.id, score: similarity(p.title, project.label) }))
      .filter((s) => s.score >= threshold)
      .sort((a, b) => b.score - a.score)
    if (!scored.length) continue
    // A project can bundle several actions (e.g. three tools from one vendor):
    // keep every action that matches as well as the best one, cap at four.
    const best = scored[0].score
    out.set(project.id, scored.filter((s) => s.score >= best - 0.15).slice(0, 4).map((s) => s.id))
  }
  return out
}

/** A contract title that is only a number, such as "Milestone 3", "MS-19" or "M3.1". */
export const isBareTitle = (t) => /^(milestone|ms|m)[\s-]*\d+(\.\d+)?$/i.test(t.trim())

/**
 * A name for a milestone the contract only numbers: from its acceptance form, or failing
 * that from the first line of the contract's acceptance text. Returns null when the forms give no usable name.
 */
export function formTitle(milestone, reports) {
  if (!isBareTitle(milestone.title)) return null
  const names = [...new Set(milestone.evidence.map((e) => reports[e.url]?.form?.name).filter((n) => n && !isBareTitle(n)))]
  // No form, or no name on it: the contract's acceptance text usually opens with the name.
  if (!names.length) {
    const first = (milestone.acceptance ?? '').split(/\r|\n|Deliverables?:/)[0].replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim()
    if (first.length > 3 && first.length <= 120 && !isBareTitle(first)) names.push(first)
  }
  if (!names.length || names.length > 2) return null
  // Keep the contract's number in front, so a project's milestones still count in order,
  // and drop the form's own whole number, which often counts from a different start.
  const rest = names
    .map((n) => n.replace(/^milestone\s*#?\d+(?![.\d])\s*[-–:./]?\s*/i, '').replace(/^milestone\s+(?=\d)/i, '').trim())
    .filter(Boolean)
  return rest.length ? `${milestone.title.trim()}: ${rest.join(' / ')}` : null
}

