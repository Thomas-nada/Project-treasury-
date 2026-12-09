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
import { INDEPENDENT_CONTRACTS, NET_CHANGE_LIMITS, PROJECT_REPORTING, REPORTING } from './lib/sources.mjs'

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

const koiosPost = (path, body) =>
  getJson(`${KOIOS}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

/**
 * Reads a recipient-run treasury contract straight from the chain: the funding
 * transaction carries the milestone schedule, later transactions record each
 * payout, and the contract's current state says what is still locked or paused.
 */
async function readIndependentContract(cfg, now) {
  const treasuryTxs = await koiosPost('credential_txs', { _payment_credentials: [cfg.treasuryScript] })
  const meta = await koiosPost('tx_metadata', { _tx_hashes: treasuryTxs.map((t) => t.tx_hash) })
  const events = meta.map((t) => ({ tx: t.tx_hash, m: t.metadata?.['1694'] })).filter((e) => e.m)
  const fund = events.find((e) => e.m.body?.event === 'fund')
  if (!fund) return null
  const instanceId = fund.m.instance
  const [fundTx] = await koiosPost('tx_info', { _tx_hashes: [fund.tx], _inputs: false, _metadata: false, _assets: true, _scripts: false })
  const vendorCred = fundTx.outputs.find((o) => o.inline_datum && o.payment_addr.cred !== cfg.treasuryScript)?.payment_addr.cred
  const vendorTxs = await koiosPost('credential_txs', { _payment_credentials: [vendorCred] })
  const vendorMeta = await koiosPost('tx_metadata', { _tx_hashes: vendorTxs.map((t) => t.tx_hash) })
  const times = Object.fromEntries(
    (await koiosPost('tx_info?select=tx_hash,tx_timestamp', { _tx_hashes: vendorTxs.map((t) => t.tx_hash) })).map((r) => [r.tx_hash, r.tx_timestamp * 1000]),
  )
  const paid = {}
  for (const t of vendorMeta) {
    const body = t.metadata?.['1694']?.body
    if (body?.event === 'withdraw') for (const id of Object.keys(body.milestones ?? {})) paid[id] = t.tx_hash
  }
  // Remaining payouts sit in the contract datum in schedule order. Constructor 1 marks a paused payout.
  const utxos = await koiosPost('credential_utxos', { _payment_credentials: [vendorCred], _extended: true })
  const remaining = utxos.flatMap((u) => u.inline_datum?.value?.fields?.[1]?.list ?? []).map((p) => p.fields[2].constructor === 1)
  const unpaid = fund.m.body.milestones.filter((m) => !paid[m.id])
  const pausedIds = new Set(remaining.length === unpaid.length ? unpaid.filter((_, i) => remaining[i]).map((m) => m.id) : [])
  const text = (v) => (Array.isArray(v) ? v.join('') : (v ?? ''))
  const milestones = fund.m.body.milestones.map((m, i) => {
    const amount = {}
    if (m.ada_lovelace) amount.ADA = m.ada_lovelace / 1e6
    if (m.usdcx_base) amount.USDCx = m.usdcx_base / 1e6
    if (m.usdm_base) amount.USDM = m.usdm_base / 1e6
    const status = paid[m.id] ? 'paid' : pausedIds.has(m.id) ? 'paused' : m.maturation <= now ? 'claimable' : 'scheduled'
    return {
      id: m.id, n: i + 1, title: text(m.description) || m.id, description: '', acceptance: '', requiresEvidence: false,
      due: m.maturation, status, amount, paidTx: paid[m.id] ?? null, paidAt: paid[m.id] ? (times[paid[m.id]] ?? null) : null,
      cancelTx: null, pauseReason: null, evidence: [],
    }
  })
  const treasuryUtxos = await koiosPost('credential_utxos', { _payment_credentials: [cfg.treasuryScript], _extended: true })
  const unallocated = { ADA: treasuryUtxos.reduce((a, u) => a + Number(u.value) / 1e6, 0) }
  return {
    instance: { id: instanceId, label: cfg.instanceLabel, treasuryScript: cfg.treasuryScript, received: {}, unallocated, independent: true },
    project: {
      id: cfg.projectId, instance: instanceId, label: cfg.label, vendor: cfg.vendor, description: '', isTest: false, proposals: [],
      administrator: cfg.administrator, recordsEvidence: false, milestones,
    },
  }
}

/**
 * Money that left a treasury contract other than as a milestone payment:
 * transfers to a custody account, moves between contracts, and ada returned
 * to the treasury. Read from the contract's own on-chain event log.
 */
async function readMovements(instance, allScripts) {
  const txs = await koiosPost('credential_txs', { _payment_credentials: [instance.treasuryScript] })
  const hashes = txs.map((t) => t.tx_hash)
  const meta = []
  for (let i = 0; i < hashes.length; i += 40) meta.push(...(await koiosPost('tx_metadata', { _tx_hashes: hashes.slice(i, i + 40) })))
  const events = meta.filter((t) => ['disburse', 'sweep'].includes(t.metadata?.['1694']?.body?.event))
  const text = (v) => (Array.isArray(v) ? v.join('') : (v ?? '')).replace(/\s+/g, ' ').trim()
  const out = []
  for (let i = 0; i < events.length; i += 10) {
    const infos = await koiosPost('tx_info', { _tx_hashes: events.slice(i, i + 10).map((e) => e.tx_hash), _inputs: true, _metadata: false, _assets: false, _scripts: false })
    for (const t of infos) {
      const body = events.find((e) => e.tx_hash === t.tx_hash).metadata['1694'].body
      const own = (o) => o.payment_addr.cred === instance.treasuryScript
      const sum = (list) => list.reduce((a, o) => a + Number(o.value), 0) / 1e6
      const amount = sum(t.inputs.filter(own)) - sum(t.outputs.filter(own))
      if (amount < 1000) continue // test transactions and the receiving side of a transfer
      const toContract = t.outputs.find((o) => !own(o) && allScripts[o.payment_addr.cred])
      const kind = body.event === 'sweep' ? 'returned' : toContract ? 'transfer' : 'custody'
      const dest = Array.isArray(body.destination) ? body.destination[0] : body.destination
      const destLabel = text(dest?.label)
      out.push({
        instance: instance.id, kind, amount, date: t.tx_timestamp * 1000, tx: t.tx_hash,
        label: kind === 'returned' ? 'Returned to the treasury' : text(body.label) || 'Payment out of the contract',
        to: kind === 'returned' ? 'Cardano treasury' : toContract ? allScripts[toContract.payment_addr.cred] : /^addr1/.test(destLabel) ? 'Custody or recipient address' : destLabel || 'Not named',
      })
    }
  }
  return out
}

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

  // ---- recipient-run contracts, read from the chain
  for (const cfg of INDEPENDENT_CONTRACTS) {
    const found = await readIndependentContract(cfg, Date.now()).catch((err) => (console.warn(`Skipped ${cfg.projectId}: ${err.message}`), null))
    if (!found) continue
    scriptToInstance[cfg.treasuryScript] = found.instance.id
    instances.push(found.instance)
    projects.push(found.project)
  }
  for (const p of projects) {
    const extra = PROJECT_REPORTING.find((r) => r.vendor === p.vendor)
    if (extra) p.reporting = { how: extra.how, links: extra.links }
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
  for (const p of projects) for (const m of p.milestones) m.paidAt = m.paidTx ? (paidAt[m.paidTx] ?? m.paidAt ?? null) : null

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

  // ---- money that left the contracts other than as milestone payments
  const scriptLabels = Object.fromEntries(instances.map((i) => [i.treasuryScript, i.label]))
  const movements = []
  for (const inst of instances) movements.push(...(await readMovements(inst, scriptLabels).catch((err) => (console.warn(`No movements for ${inst.label}: ${err.message}`), []))))
  movements.sort((a, b) => a.date - b.date)

  // ---- what is known about approved money without a shared milestone record
  for (const p of proposals) {
    if (p.status !== 'enacted' || p.projects.length) continue
    const known = REPORTING.find((r) => r.match.test(p.title))
    if (!known) continue
    p.reporting = { how: known.how, links: known.links }
    if (known.trackBalance) {
      const dest = rawProposals.find((r) => r.proposal_id === p.id).proposal_description.contents[0][0][0].credential
      const utxos = await koiosPost('credential_utxos', { _payment_credentials: [dest.scriptHash ?? dest.keyHash] }).catch(() => null)
      if (utxos) p.reporting.remaining = utxos.reduce((a, u) => a + Number(u.value), 0) / 1e6
    }
  }

  // ---- spending against the agreed caps
  const ncl = NET_CHANGE_LIMITS.map((l) => {
    const inPeriod = proposals.filter((p) => p.status === 'enacted' && p.decidedEpoch >= l.fromEpoch && p.decidedEpoch <= l.toEpoch)
    return { ...l, from: epochStartMs(l.fromEpoch), to: epochStartMs(l.toEpoch + 1), used: inPeriod.reduce((a, p) => a + p.amount, 0), count: inPeriod.length }
  })

  const snapshot = {
    generatedAt: Date.now(),
    epoch,
    adaUsd: price?.cardano?.usd ?? null,
    treasury: {
      balance: Number(totals.at(-1).treasury) / 1e6,
      history: totals.filter((t) => t.epoch_no >= 500).map((t) => ({ epoch: t.epoch_no, t: epochStartMs(t.epoch_no), balance: Math.round(Number(t.treasury) / 1e6) })),
    },
    ncl,
    movements,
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
