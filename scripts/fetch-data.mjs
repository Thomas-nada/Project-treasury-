#!/usr/bin/env node
// Builds src/data/snapshot.json from public sources. No API keys needed.
//   Koios            on-chain governance actions and treasury balance
//   Treasury contracts API (Sundae Labs) milestone schedules, payouts, evidence
//   IPFS gateway     proposal metadata Koios has not resolved
//   CoinGecko        indicative ADA/USD price (optional)
import { writeFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { activity, atomFeed } from './lib/activity.mjs'
import { diffSnapshots, mergeChanges } from './lib/changes.mjs'
import { matchProposals, vendorNames, milestoneTitle, cleanTitle, formTitle } from './lib/normalize.mjs'
import { MILESTONE_NAMES, BUDGET_ENTRY_FEE, INDEPENDENT_CONTRACTS, KNOWN_ADDRESSES, NET_CHANGE_LIMITS, PROJECT_REPORTING, RECIPIENT_NAMES, REPORTING, TRACED_RETURNS } from './lib/sources.mjs'

const KOIOS = 'https://api.koios.rest/api/v1'
const CONTRACTS = 'https://api.treasury.sundae.fi/graphql'
const IPFS_GATEWAY = 'https://ipfs.blockfrost.dev/ipfs/'
const CSV_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../public/data')
const CHANGES = resolve(dirname(fileURLToPath(import.meta.url)), '../src/data/changes.json')
const FEED = resolve(dirname(fileURLToPath(import.meta.url)), '../public/feed.xml')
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

const text = (v) => (Array.isArray(v) ? v.join('') : (v ?? '')).replace(/\s+/g, ' ').trim()

/** Every transaction touching the given script credentials, with what it added or removed there. */
async function scriptTxs(scripts) {
  const own = (o) => scripts.includes(o.payment_addr.cred)
  const txs = await koiosPost('credential_txs', { _payment_credentials: scripts })
  const hashes = [...new Set(txs.map((t) => t.tx_hash))]
  const out = []
  for (let i = 0; i < hashes.length; i += 20) {
    const infos = await koiosPost('tx_info', { _tx_hashes: hashes.slice(i, i + 20), _inputs: true, _metadata: true, _assets: true, _withdrawals: true, _scripts: false })
    for (const t of infos) {
      const total = (list) => {
        const m = { ADA: 0 }
        for (const o of list) {
          m.ADA += Number(o.value) / 1e6
          for (const a of o.asset_list ?? []) {
            const sym = ASSETS[`${a.policy_id}.${a.asset_name}`]
            if (sym) m[sym] = (m[sym] ?? 0) + Number(a.quantity) / 1e6
          }
        }
        return m
      }
      const before = total(t.inputs.filter(own))
      const after = total(t.outputs.filter(own))
      const delta = {}
      for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) delta[k] = (after[k] ?? 0) - (before[k] ?? 0)
      const fromTreasury = (t.withdrawals ?? []).some((w) => Number(w.amount) > 0)
      out.push({ t, own, delta, fromTreasury, body: t.metadata?.['1694']?.body ?? null })
    }
  }
  return out.sort((a, b) => a.t.tx_timestamp - b.t.tx_timestamp)
}

/**
 * Money that moved in or out of a treasury contract other than as a milestone
 * payment: transfers to a custody account, moves between contracts, ada
 * returned to the treasury, and money that came back from custody.
 */
async function readMovements(instance, allScripts) {
  const out = []
  const arrivals = []
  for (const { t, own, delta, body, fromTreasury } of await scriptTxs([instance.treasuryScript])) {
    const date = t.tx_timestamp * 1000
    const fromContract = t.inputs.some((o) => !own(o) && allScripts[o.payment_addr.cred])
    if (!body && !fromTreasury && !fromContract) {
      // Not governance money and not a contract event: money sent back to the contract.
      const amount = {}
      if (delta.ADA > 1000) amount.ADA = delta.ADA
      for (const k of ['USDM', 'USDCx']) if (delta[k] > 100) amount[k] = delta[k]
      if (Object.keys(amount).length) arrivals.push({ instance: instance.id, date, tx: t.tx_hash, amount })
      continue
    }
    if (!['disburse', 'sweep'].includes(body?.event)) continue
    const amount = -delta.ADA
    if (amount < 1000) continue // test transactions and the receiving side of a transfer
    const toContract = t.outputs.find((o) => !own(o) && allScripts[o.payment_addr.cred])
    const kind = body.event === 'sweep' ? 'returned' : toContract ? 'transfer' : 'custody'
    const dest = Array.isArray(body.destination) ? body.destination[0] : body.destination
    const destLabel = text(dest?.label)
    const biggest = t.outputs.filter((o) => !own(o)).sort((a, b) => Number(b.value) - Number(a.value))[0]
    out.push({
      ...(kind !== 'returned' && biggest ? { toAddress: biggest.payment_addr.bech32 } : {}),
      instance: instance.id, kind, amount, date, tx: t.tx_hash,
      label: kind === 'returned' ? 'Returned to the treasury' : text(body.label) || 'Payment out of the contract',
      ...(kind === 'returned' ? { reason: text(body.comment), projectId: text(body.projectIdentifier), sources: [...new Set(t.inputs.filter(own).map((o) => o.tx_hash))] } : {}),
      to: kind === 'returned' ? 'Cardano treasury' : toContract ? allScripts[toContract.payment_addr.cred] : /^addr1/.test(destLabel) ? (KNOWN_ADDRESSES[destLabel] ?? 'Recipient address') : destLabel || 'Not named',
    })
  }
  return { movements: out, arrivals }
}

/**
 * Payment record of a recipient-run contract that has no milestones. The
 * contracts log each payment as an event with the recipient and the invoice.
 * Several scripts (budget "scopes") are read as one pot.
 */
async function readLedger(scripts) {
  const l = { returns: [], received: 0, returned: 0, swappedAda: 0, boughtUsd: 0, paid: { ADA: 0, USD: 0 }, left: { ADA: 0, USD: 0 }, payments: [] }
  for (const { t, delta, body, fromTreasury } of await scriptTxs(scripts)) {
    const ada = delta.ADA ?? 0
    const usd = (delta.USDM ?? 0) + (delta.USDCx ?? 0)
    l.left.ADA += ada
    l.left.USD += usd
    const donated = Number(t.treasury_donation ?? 0) / 1e6
    const isSwap = body?.event === 'disburse' && /swap/i.test(text(body.label) + text(body.description))
    if (donated > 0 && ada < 0) {
      l.returned += donated
      l.returns.push({ date: t.tx_timestamp * 1000, tx: t.tx_hash, amount: donated })
    }
    else if (isSwap || (!body && usd > 0)) {
      if (ada < 0) l.swappedAda -= ada
      if (usd > 0) l.boughtUsd += usd
    } else if (ada > 1000 && fromTreasury) l.received += ada
    else if (ada > 1000) l.swappedAda -= ada // a cancelled exchange order handing the ada back
    else if (ada < -5 || usd < -1) {
      const amount = {}
      if (ada < -5) amount.ADA = -ada
      if (usd < -1) amount.USDM = -usd
      l.paid.ADA += amount.ADA ?? 0
      l.paid.USD += amount.USDM ?? 0
      const dest = Array.isArray(body?.destination) ? body.destination[0] : body?.destination
      const to = text(dest?.label)
      const refs = (body?.references ?? []).map((r) => text(r.label).replace(/\s*\(redacted\)/i, '')).filter((r) => r && !/address-of-record/i.test(r))
      const what = (refs.length ? refs.slice(0, 3).join('; ') : text(body?.label)) || 'Not labelled'
      l.payments.push({
        date: t.tx_timestamp * 1000, tx: t.tx_hash, amount,
        to: !to || /_|treasury|scope|^addr1/i.test(to) ? '' : to,
        what: what.length > 150 ? what.slice(0, 147) + '…' : what,
      })
    }
  }
  return l
}

/**
 * Every transfer of ada back into the treasury ("treasury donation") since
 * on-chain governance began. Koios lists them one epoch at a time, so epochs
 * already scanned are kept from the previous snapshot.
 */
const FIRST_DONATION_EPOCH = 507
async function readDonations(currentEpoch) {
  const prev = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => null)
  const kept = prev?.donations ?? { throughEpoch: FIRST_DONATION_EPOCH - 1, list: [] }
  const list = [...kept.list]
  // The last two scanned epochs are read again: the current one was incomplete.
  const from = Math.max(FIRST_DONATION_EPOCH, kept.throughEpoch - 1)
  const fresh = []
  for (let e = from; e <= currentEpoch; e++) {
    const rows = await getJson(`${KOIOS}/tx_treasury_donations_epoch?_epoch_no=${e}`)
    for (const r of rows) fresh.push({ epoch: e, tx: r.tx_hash, date: r.block_time * 1000, amount: Number(r.treasury_donation) / 1e6 })
  }
  const merged = [...list.filter((d) => d.epoch < from), ...fresh].sort((a, b) => a.date - b.date)
  return { throughEpoch: currentEpoch, list: merged }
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
        vendor: RECIPIENT_NAMES[p.identifier] ?? names.get(p),
        payTo: /^addr1/.test(text(p.vendor?.label)) ? text(p.vendor.label) : undefined,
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
      withdrawTo: [...new Set((p.withdrawal ?? []).map((w) => w.stake_address))],
    })
  }

  // ---- how each request was voted on
  const ada = (v) => Math.round(Number(v ?? 0) / 1e6)
  let voteCursor = 0
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (voteCursor < proposals.length) {
      const p = proposals[voteCursor++]
      const rows = await getJson(`${KOIOS}/proposal_voting_summary?_proposal_id=${p.id}`, undefined, 3).catch(() => null)
      const v = rows?.[0]
      if (!v) continue
      p.votes = {
        drep: {
          yes: v.drep_yes_votes_cast, no: v.drep_no_votes_cast, abstain: v.drep_abstain_votes_cast,
          yesPct: Number(v.drep_yes_pct), yesAda: ada(v.drep_active_yes_vote_power), noAda: ada(v.drep_active_no_vote_power),
          // Stake counted as "no" without a vote: DReps who did not vote, and stake set to always vote no confidence.
          silentAda: Math.max(ada(v.drep_no_vote_power) - ada(v.drep_active_no_vote_power), 0),
        },
        committee: { yes: v.committee_yes_votes_cast, no: v.committee_no_votes_cast, abstain: v.committee_abstain_votes_cast, yesPct: Number(v.committee_yes_pct) },
      }
    }
  }))
  console.log(`vote tallies for ${proposals.filter((p) => p.votes).length}/${proposals.length} requests`)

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
  const arrivals = []
  for (const inst of instances) {
    const found = await readMovements(inst, scriptLabels).catch((err) => (console.warn(`No movements for ${inst.label}: ${err.message}`), null))
    if (!found) continue
    movements.push(...found.movements)
    arrivals.push(...found.arrivals)
  }
  movements.sort((a, b) => a.date - b.date)
  arrivals.sort((a, b) => a.date - b.date)

  // ---- what actually sits in each contract (the contracts API can lag behind the chain)
  const idleUtxos = {}
  for (const inst of instances) {
    const utxos = await koiosPost('credential_utxos', { _payment_credentials: [inst.treasuryScript] }).catch(() => null)
    if (!utxos) continue
    idleUtxos[inst.id] = new Set(utxos.map((u) => `${u.tx_hash}#${u.tx_index}`))
    if (utxos[0]?.address) inst.address = utxos[0].address
    inst.unallocated.ADA = utxos.reduce((a, u) => a + Number(u.value), 0) / 1e6
  }

  // ---- cancelled milestones: why, and where the freed ada is now
  const cancellations = []
  const cancelTxs = [...new Set(projects.flatMap((pr) => pr.milestones.map((m) => m.cancelTx).filter(Boolean)))]
  for (let i = 0; i < cancelTxs.length; i += 20) {
    for (const t of await koiosPost('tx_info', { _tx_hashes: cancelTxs.slice(i, i + 20), _inputs: false, _metadata: true, _assets: false, _scripts: false })) {
      const pr = projects.find((x) => x.milestones.some((m) => m.cancelTx === t.tx_hash))
      const script = instances.find((x) => x.id === pr.instance).treasuryScript
      const freed = t.outputs.map((o) => ({ o, index: o.tx_index })).filter(({ o }) => o.payment_addr.cred === script && Number(o.value) > 1e9)
      const amount = freed.reduce((a, { o }) => a + Number(o.value), 0) / 1e6
      if (!amount) continue
      const sweep = movements.find((m) => m.kind === 'returned' && m.sources.includes(t.tx_hash))
      const unspent = idleUtxos[pr.instance] && freed.every(({ index }) => idleUtxos[pr.instance].has(`${t.tx_hash}#${index}`))
      cancellations.push({
        project: pr.id, date: t.tx_timestamp * 1000, tx: t.tx_hash, amount,
        milestones: pr.milestones.filter((m) => m.cancelTx === t.tx_hash).length,
        reason: text(t.metadata?.['1694']?.body?.reason),
        state: sweep ? 'returned' : unspent ? 'idle' : 'moved',
        ...(sweep ? { returnedTx: sweep.tx, returnedAt: sweep.date } : {}),
      })
    }
  }
  cancellations.sort((a, b) => b.date - a.date)

  // Which project each return to the treasury came from: the cancellation that
  // freed the money, or failing that the project named in the return record.
  for (const m of movements) {
    if (m.kind !== 'returned') continue
    const from = projects.find((pr) => pr.milestones.some((x) => x.cancelTx && m.sources.includes(x.cancelTx))) ?? projects.find((pr) => pr.id === m.projectId)
    if (from) m.project = from.id
    delete m.sources
    delete m.projectId
  }

  // Each arrival is one budget coming back from custody. Tie it to the project
  // (or projects sharing a request) whose milestones add up to the same amount.
  const groups = new Map()
  for (const pr of projects) {
    if (!pr.proposals.length || pr.isTest) continue
    const key = pr.instance + '|' + [...pr.proposals].sort().join(',')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(pr)
  }
  const usdOf = (a) => (a.USDM ?? 0) + (a.USDCx ?? 0)
  for (const a of arrivals) {
    const usd = usdOf(a.amount)
    const want = usd || a.amount.ADA
    for (const group of groups.values()) {
      if (group[0].instance !== a.instance) continue
      const total = group.flatMap((g) => g.milestones).reduce((x, m) => x + (usd ? usdOf(m.amount) : (m.amount.ADA ?? 0)), 0)
      if (!total || Math.abs(total - want) / want > 0.005) continue
      const asked = proposals.filter((q) => group[0].proposals.includes(q.id))
      a.projects = group.map((g) => g.id)
      a.label = group.length > 1 ? asked[0].title : group[0].label
      a.approvedAda = asked.reduce((x, q) => x + q.amount, 0)
      // Only where the whole approved budget went through the exchange.
      if (usd && !instances.find((i) => i.id === a.instance).independent)
        for (const g of group) g.conversion = { approvedAda: a.approvedAda, usd, date: a.date, tx: a.tx }
      break
    }
  }

  // ---- what is known about approved money without a shared milestone record
  for (const p of proposals) {
    if (p.status !== 'enacted' || p.projects.length) continue
    const known = REPORTING.find((r) => r.match.test(p.title))
    if (!known) continue
    p.reporting = { how: known.how, links: known.links }
    if (known.ledger) {
      const creds = rawProposals.find((r) => r.proposal_id === p.id).proposal_description.contents[0].map((d) => d[0].credential.scriptHash).filter(Boolean)
      const ledger = await readLedger(creds).catch((err) => (console.warn(`No ledger for ${p.title}: ${err.message}`), null))
      if (ledger) p.reporting.ledger = ledger
    }
    if (known.trackBalance) {
      const dest = rawProposals.find((r) => r.proposal_id === p.id).proposal_description.contents[0][0][0].credential
      const utxos = await koiosPost('credential_utxos', { _payment_credentials: [dest.scriptHash ?? dest.keyHash] }).catch(() => null)
      if (utxos) p.reporting.remaining = utxos.reduce((a, u) => a + Number(u.value), 0) / 1e6
    }
  }

  // ---- everything returned to the treasury, with who sent it where that is known
  const donations = await readDonations(tip[0].epoch_no).catch((err) => (console.warn(`No treasury returns: ${err.message}`), { throughEpoch: 0, list: [] }))
  const large = donations.list.filter((d) => d.amount >= 5000)
  const notes = {}
  for (let i = 0; i < large.length; i += 40)
    for (const t of await koiosPost('tx_metadata', { _tx_hashes: large.slice(i, i + 40).map((d) => d.tx) })) notes[t.tx_hash] = [].concat(t.metadata?.['674']?.msg ?? []).join(' ').replace(/\s+/g, ' ').trim()
  const returns = []
  const ledgerOf = {}
  for (const p of proposals) for (const r of p.reporting?.ledger?.returns ?? []) ledgerOf[r.tx] = p
  for (const d of large) {
    const sweep = movements.find((m) => m.kind === 'returned' && m.tx === d.tx)
    const traced = TRACED_RETURNS[d.tx]
    const owner = ledgerOf[d.tx]
    const row = { date: d.date, tx: d.tx, amount: d.amount, count: 1 }
    if (sweep) Object.assign(row, { basis: 'record', project: sweep.project, reason: sweep.reason })
    else if (owner) {
      // A recipient-run contract hands unspent ada back in several transfers; show them as one.
      const same = returns.find((r) => r.from === owner.title)
      if (same) { same.amount += d.amount; same.count++; continue }
      Object.assign(row, { basis: 'record', from: owner.title, reason: 'Unspent ada sent back from the contract. No reason is recorded on chain.' })
    } else if (traced) Object.assign(row, { basis: 'traced', ...traced })
    // (an entry in TRACED_RETURNS may set its own basis)
    else if (notes[d.tx]) Object.assign(row, { basis: 'label', from: 'Named in the note only', reason: `Note on the transaction: “${notes[d.tx]}”` })
    else Object.assign(row, { basis: 'unknown', from: 'Sender not identified', reason: 'No label and no link to a treasury withdrawal found.' })
    returns.push(row)
  }
  const isFee = (d) => Math.abs(d.amount - BUDGET_ENTRY_FEE.amount) <= 10 && d.date >= BUDGET_ENTRY_FEE.from && d.date < BUDGET_ENTRY_FEE.to
  const group = (list, extra) => list.length && returns.push({ date: list.at(-1).date, tx: list.at(-1).tx, amount: list.reduce((a, d) => a + d.amount, 0), count: list.length, ...extra })
  const small = donations.list.filter((d) => d.amount < 5000)
  const fees = small.filter(isFee)
  group(fees, {
    basis: 'reported', from: `${fees.length} budget proposal entry fees`,
    reason: 'Entry fees for Intersect’s 2026 budget process. Each proposal had to give a non-refundable ₳1,000 to the treasury to keep out spam. All were paid inside the submission window, 16 April to 8 May 2026.',
  })
  const rest = small.filter((d) => !isFee(d))
  group(rest, { basis: 'unknown', from: `${rest.length} very small transfers`, reason: 'Tests and small gifts, almost all under ₳100. Not traced.' })
  returns.sort((a, b) => b.date - a.date)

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
    arrivals,
    donations,
    returns,
    cancellations,
    instances,
    projects,
    proposals,
  }
  await mkdir(dirname(OUT), { recursive: true })
  // Where the contract only numbers a milestone, use the name from its acceptance form
  // (read by `npm run reports`) and keep the contract's own label beside it.
  const reports = await readFile(resolve(dirname(OUT), 'reports.json'), 'utf8').then(JSON.parse).catch(() => ({}))
  let renamed = 0
  for (const p of snapshot.projects) for (const m of p.milestones) {
    const byHand = MILESTONE_NAMES[p.id]?.[m.title.trim()]
    const name = formTitle(m, reports) ?? (byHand ? `${m.title.trim()}: ${byHand}` : null)
    if (name) { m.contractTitle = m.title; m.title = name; renamed++ }
  }
  console.log(`named ${renamed} milestones the contract only numbers`)
  // What changed since the last refresh, for the things the records carry no date for.
  const previous = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => null)
  const log = await readFile(CHANGES, 'utf8').then(JSON.parse).catch(() => [])
  const fresh = diffSnapshots(previous, snapshot)
  const changes = mergeChanges(log, fresh)
  console.log(`${fresh.length} changes since the last refresh, ${changes.length} in the log`)
  await writeFile(CHANGES, JSON.stringify(changes, null, 1) + '\n')
  await writeFile(OUT, JSON.stringify(snapshot))
  await mkdir(dirname(FEED), { recursive: true })
  await writeFile(FEED, atomFeed(activity(snapshot, changes), { site: process.env.SITE_URL ?? '', updated: snapshot.generatedAt }))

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
