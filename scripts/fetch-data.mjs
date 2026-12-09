#!/usr/bin/env node
// Builds src/data/snapshot.json from public sources. No API keys needed.
//   Koios            on-chain governance actions and treasury balance
//   Treasury contracts API (Sundae Labs) milestone schedules, payouts, evidence
//   IPFS gateway     proposal metadata Koios has not resolved
//   CoinGecko        indicative ADA/USD price (optional)
import { writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { matchProposals, vendorNames, milestoneTitle, cleanTitle } from './lib/normalize.mjs'

const KOIOS = 'https://api.koios.rest/api/v1'
const CONTRACTS = 'https://api.treasury.sundae.fi/graphql'
const IPFS_GATEWAY = 'https://ipfs.blockfrost.dev/ipfs/'
const CSV_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../public/data')
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/snapshot.json')

const SHELLEY_EPOCH = 208
const SHELLEY_START = 1596059091
const EPOCH_SECONDS = 432000
const epochStartMs = (e) => (SHELLEY_START + (e - SHELLEY_EPOCH) * EPOCH_SECONDS) * 1000

const ASSETS = {
  'ada.lovelace': 'ADA',
  'c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad.0014df105553444d': 'USDM',
  '1f3aec8bfe7ea4fe14c5f121e2a92e301afe414147860d557cac7e34.5553444378': 'USDCx',
}

async function getJson(url, init, tries = 4) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) })
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
      return await res.json()
    } catch (err) {
      lastErr = err
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i))
    }
  }
  throw lastErr
}

const amounts = (values) => {
  const out = {}
  for (const v of values) {
    const sym = ASSETS[v.assetId]
    if (!sym) continue // unknown tokens are ignored rather than guessed at
    out[sym] = (out[sym] ?? 0) + Number(v.quantity) / 1e6
  }
  // A token output must carry a little ada to exist on chain. That is not part of the payment.
  if ((out.USDM || out.USDCx) && (out.ADA ?? 0) <= 5) delete out.ADA
  return out
}

const CONTRACTS_QUERY = `{
  instances {
    identifier label
    totalReceived { assetId quantity }
    unspentOutputs { value { assetId quantity } }
    registry { treasuryScript { scriptHash } }
    projects {
      identifier label description
      vendor { label }
      milestones {
        identifier label description acceptanceCriteria requiresEvidence
        maturation { unixMilli }
        value { assetId quantity }
        status withdrawnTransaction cancelledTransaction pauseReason
        completions { date { unixMilli } evidence { label anchorUrl } }
      }
    }
  }
}`

const STATUS = { Withdrawn: 'paid', Active: 'scheduled', Matured: 'claimable', Paused: 'paused', Cancelled: 'cancelled' }

async function main() {
  console.log('Fetching…')
  const [tip, rawProposals, totals, contracts, price] = await Promise.all([
    getJson(`${KOIOS}/tip`),
    getJson(`${KOIOS}/proposal_list?proposal_type=eq.TreasuryWithdrawals&order=block_time.asc`),
    getJson(`${KOIOS}/totals?select=epoch_no,treasury&order=epoch_no.asc`),
    getJson(CONTRACTS, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: CONTRACTS_QUERY }),
    }),
    getJson('https://api.coingecko.com/api/v3/simple/price?ids=cardano&vs_currencies=usd', undefined, 2).catch(() => null),
  ])
  if (contracts.errors) throw new Error(JSON.stringify(contracts.errors))
  const epoch = tip[0].epoch_no

  // ---- contract instances, projects, milestones
  const instances = []
  const projects = []
  const scriptToInstance = {}
  // Names are resolved across all contracts so a recipient keeps one name between budget cycles.
  const names = vendorNames(contracts.data.instances.flatMap((i) => i.projects))
  for (const inst of contracts.data.instances) {
    const script = inst.registry.treasuryScript.scriptHash
    scriptToInstance[script] = inst.identifier
    instances.push({
      id: inst.identifier,
      label: inst.label,
      treasuryScript: script,
      received: amounts(inst.totalReceived),
      unallocated: amounts(inst.unspentOutputs.flatMap((o) => o.value)),
    })
    for (const p of inst.projects) {
      const isTest = /\btest\b/i.test(p.label)
      const milestones = p.milestones.map((m, i) => ({
        id: m.identifier,
        n: i + 1,
        title: milestoneTitle(m),
        description: m.description.replace(/\r/g, '\n').trim(),
        acceptance: m.acceptanceCriteria.trim(),
        requiresEvidence: m.requiresEvidence,
        due: Number(m.maturation.unixMilli),
        status: STATUS[m.status] ?? 'unknown',
        amount: amounts(m.value),
        paidTx: m.withdrawnTransaction || null,
        cancelTx: m.cancelledTransaction || null,
        pauseReason: m.pauseReason || null,
        evidence: m.completions.flatMap((c) =>
          c.evidence.map((e) => ({ label: e.label, url: e.anchorUrl, date: Number(c.date.unixMilli) })),
        ),
      }))
      projects.push({
        id: p.identifier,
        instance: inst.identifier,
        label: p.label.trim(),
        vendor: names.get(p),
        description: p.description.trim(),
        isTest,
        proposals: [],
        milestones,
      })
    }
  }

  // ---- when each payout happened (block time of the payout transaction)
  const hashes = [...new Set(projects.flatMap((p) => p.milestones.map((m) => m.paidTx).filter(Boolean)))]
  const paidAt = {}
  for (let i = 0; i < hashes.length; i += 50) {
    const rows = await getJson(`${KOIOS}/tx_info?select=tx_hash,tx_timestamp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ _tx_hashes: hashes.slice(i, i + 50) }),
    })
    for (const r of rows) paidAt[r.tx_hash] = r.tx_timestamp * 1000
  }
  for (const p of projects) for (const m of p.milestones) m.paidAt = m.paidTx ? (paidAt[m.paidTx] ?? null) : null

  // ---- governance actions
  const proposals = []
  for (const p of rawProposals) {
    let meta = p.meta_json
    if (!meta && p.meta_url) {
      const url = p.meta_url.startsWith('ipfs://') ? IPFS_GATEWAY + p.meta_url.slice(7) : p.meta_url
      meta = await getJson(url, undefined, 2).catch(() => null)
    }
    const body = meta?.body ?? {}
    const text = (v) => (typeof v === 'string' ? v : (v?.['@value'] ?? ''))
    const dests = p.proposal_description.contents[0].map(([addr, amt]) => {
      const hash = addr.credential.scriptHash ?? addr.credential.keyHash
      return { hash, isScript: !!addr.credential.scriptHash, amount: Number(amt) / 1e6, instance: scriptToInstance[hash] ?? null }
    })
    const status = p.enacted_epoch ? 'enacted' : p.ratified_epoch ? 'ratified' : p.dropped_epoch || p.expired_epoch ? 'not_approved' : 'voting'
    proposals.push({
      id: p.proposal_id,
      txHash: p.proposal_tx_hash,
      index: p.proposal_index,
      title: cleanTitle(text(body.title)) || 'Untitled treasury withdrawal',
      abstract: text(body.abstract).trim().slice(0, 1200),
      submitted: p.block_time * 1000,
      proposedEpoch: p.proposed_epoch,
      status,
      decidedEpoch: p.enacted_epoch ?? p.dropped_epoch ?? p.expired_epoch ?? null,
      decided: (p.enacted_epoch ?? p.dropped_epoch ?? p.expired_epoch) ? epochStartMs(p.enacted_epoch ?? p.dropped_epoch ?? p.expired_epoch) : null,
      expiresEpoch: p.expiration,
      amount: dests.reduce((a, d) => a + d.amount, 0),
      instance: dests.find((d) => d.instance)?.instance ?? null,
      projects: [],
    })
  }

  // ---- link governance actions to the contract projects they funded
  const links = matchProposals(proposals, projects.filter((p) => !p.isTest))
  for (const [projectId, proposalIds] of links) {
    const project = projects.find((p) => p.id === projectId)
    project.proposals = proposalIds
    for (const id of proposalIds) proposals.find((p) => p.id === id).projects.push(projectId)
  }

  const snapshot = {
    generatedAt: Date.now(),
    epoch,
    adaUsd: price?.cardano?.usd ?? null,
    treasury: {
      balance: Number(totals.at(-1).treasury) / 1e6,
      history: totals.filter((t) => t.epoch_no >= 500).map((t) => ({ epoch: t.epoch_no, t: epochStartMs(t.epoch_no), balance: Math.round(Number(t.treasury) / 1e6) })),
    },
    instances,
    projects,
    proposals,
  }
  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(OUT, JSON.stringify(snapshot))

  // ---- plain CSV copies for anyone who wants the numbers in a spreadsheet
  const csv = (rows) => rows.map((r) => r.map((c) => (/[",\n]/.test(String(c ?? '')) ? `"${String(c).replace(/"/g, '""')}"` : (c ?? ''))).join(',')).join('\n') + '\n'
  const iso = (t) => (t ? new Date(t).toISOString().slice(0, 10) : '')
  await mkdir(CSV_DIR, { recursive: true })
  await writeFile(resolve(CSV_DIR, 'milestones.csv'), csv([
    ['project_id', 'project', 'recipient', 'milestone', 'title', 'status', 'unlock_date', 'paid_date', 'ada', 'usdm', 'usdcx', 'delivery_reports', 'payout_tx', 'pause_reason'],
    ...projects.filter((p) => !p.isTest).flatMap((p) => p.milestones.map((m) => [p.id, p.label, p.vendor, m.id, m.title, m.status, iso(m.due), iso(m.paidAt), m.amount.ADA ?? 0, m.amount.USDM ?? 0, m.amount.USDCx ?? 0, m.evidence.length, m.paidTx, m.pauseReason])),
  ]))
  await writeFile(resolve(CSV_DIR, 'funding-requests.csv'), csv([
    ['governance_action_id', 'title', 'submitted', 'outcome', 'decided', 'ada', 'destination', 'linked_projects'],
    ...proposals.map((a) => [a.id, a.title, iso(a.submitted), a.status, iso(a.decided), a.amount, a.instance ? 'milestone contract' : 'direct', a.projects.join(' | ')]),
  ]))
  const ms = projects.flatMap((p) => p.milestones)
  console.log(`epoch ${epoch}: ${proposals.length} withdrawal actions, ${projects.length} projects, ${ms.length} milestones`)
  console.log(`linked ${projects.filter((p) => p.proposals.length).length}/${projects.filter((p) => !p.isTest).length} projects to a governance action`)
  if (process.argv.includes('--debug-links')) {
    for (const p of projects) console.log(p.id.padEnd(34), '|', p.vendor.padEnd(26), '|', p.label.slice(0, 44).padEnd(44), '<=', p.proposals.map((id) => proposals.find((x) => x.id === id).title.slice(0, 50)).join(' ; ') || '—')
    console.log('\nEnacted, unlinked:')
    for (const p of proposals) if (p.status === 'enacted' && !p.projects.length) console.log(' ', p.proposedEpoch, Math.round(p.amount), p.instance ? 'contract' : 'direct', p.title.slice(0, 80))
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
