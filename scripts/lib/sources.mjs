// Hand-curated facts that are not in the shared milestone contracts.
// Every entry names where it was read, so it can be re-checked.

/**
 * Net change limits: the cap on ada that may leave the treasury in a period.
 * Agreed by DReps through on-chain info actions (read from Koios, Dec 2026).
 */
export const NET_CHANGE_LIMITS = [
  {
    label: '2025 budget period',
    fromEpoch: 532,
    toEpoch: 612,
    limit: 350_000_000,
    note: 'Set at 350M ada for epochs 532 to 604, then extended by eight epochs.',
    actions: [
      'gov_action1nd3t833j7v5sz65k3tp9yyvztw60sjcjgcgjr37682s3m7frwrusqmd2k80',
      'gov_action169kllwhfmp488je5x5rwvufd08p8sztdcf0ghf5sp6ey2gnjdwaqql47xry',
    ],
  },
  {
    label: 'Current period, Feb 2026 to Jul 2027',
    fromEpoch: 613,
    toEpoch: 713,
    limit: 500_000_000,
    note: 'First agreed at 350M ada, then raised to 500M by a later info action.',
    actions: [
      'gov_action1m3xx08yv788vfxqh6nfvrjtvmqpwezsy0ggaczctkyjmttc2wmxsq4jsr7q',
      'gov_action15atytcy8ru7mkcs8m7r8mx7k5x36t0h6grtgmak6v5wmf4nq07lsqhakceq',
    ],
  },
]

/**
 * Treasury contracts run by the recipient instead of Intersect. They use the
 * same open-source contract framework and write their schedule and payouts
 * to transaction metadata (label 1694), so they can be read from the chain.
 */
export const INDEPENDENT_CONTRACTS = [
  {
    treasuryScript: '5f8a75f7881d630399bd9a8f5758c77b1bb522407d8b1b4e13421f7c',
    projectId: 'DINGO-26',
    label: 'Dingo: a Production-Grade Block Producer in Go',
    vendor: 'Blink Labs',
    instanceLabel: 'Blink Labs Dingo treasury contract',
    administrator: 'Blink Labs, with an independent oversight board that co-signs payments',
  },
]

/**
 * What is publicly known about approved money that has no shared milestone
 * record. `how` is a plain summary of the request's own text or of a public
 * report. Matched against the governance action title.
 */
export const REPORTING = [
  {
    match: /^Amaru Treasury Withdrawal/,
    how: 'Managed by the Amaru maintainers through their own on-chain contract, split into scopes (consensus, ledger, marketing and others). Each payment needs two scope owners to sign. The project lists every scope’s balance and payments on a public page and has commissioned an external audit of its 2025 finances.',
    links: [
      { label: 'Amaru treasury page', url: 'https://amaru.global/treasury' },
      { label: 'Contract source', url: 'https://github.com/pragma-org/amaru-treasury' },
    ],
  },
  {
    match: /Orion Fund/,
    how: 'A venture fund investment, not project work. The Cardano Foundation acts as administrator and shows a single ₳50M payment made on 12 April 2026, with no milestones. Returns from the fund are meant to be paid back to the treasury over six to eight years.',
    links: [
      { label: 'Cardano Foundation record', url: 'https://treasurywithdrawals.cardanofoundation.org/' },
      { label: 'Fund website', url: 'https://orion.draperdragon.com/' },
    ],
  },
  {
    match: /^Eternl: Path to Sustainability - v2/,
    how: 'Administered by Tastenkunst GmbH, the company behind Eternl. The request commits to independent audits of how the money is used in February and August 2027, and to publishing balances, conversion rates and transaction hashes. No report has been found yet.',
    links: [],
  },
  {
    match: /^Pebble & Ecosystem maintenance/,
    how: 'Held in a treasury contract set up by Harmonic Laboratories. The request describes a kickoff milestone, four quarterly milestones and an independent financial audit. The contract pays out in instalments but does not label them as milestones.',
    trackBalance: true,
    links: [{ label: 'Pebble repository', url: 'https://github.com/HarmonicLabs/pebble' }],
  },
  {
    match: /^Cardano Critical Integrations Budget/,
    how: 'Administered by Intersect and steered by Input Output, the Cardano Foundation, EMURGO and the Midnight Foundation. The money pays commercial contracts (Circle USDCx, LayerZero, Pyth, Dune), so there are no public milestones. Intersect published a status report in May 2026 with spending by category: 93% commercial terms, 5% legal and administration, 2% contingency. Custody through Fireblocks was not completed. On chain, the full ₳70M left the contract for Intersect’s custody account on 15 February 2026.',
    links: [{ label: 'Intersect status report', url: 'https://www.intersectmbo.org/news/cardano-critical-integrations-program-status-update-report' }],
  },
  {
    match: /^Cardano Critical Integrations V2/,
    how: 'Second-year costs and maintenance for the integrations above, plus Fireblocks. Same administration by Intersect. The request promises reporting every six months. None has been found yet.',
    links: [{ label: 'Status report on the first round', url: 'https://www.intersectmbo.org/news/cardano-critical-integrations-program-status-update-report' }],
  },
  {
    match: /^TWEAG's Proposals/,
    how: 'Approved as part of the 2025 budget administered by Intersect. It never became a milestone project. On chain, ₳10.5M was moved out and swapped for stablecoins (USDA and USDM) in October 2025, and the remaining ₳570K went to Intersect’s custody account in April 2026. Payments to Tweag after that are not visible on chain.',
    links: [],
  },
  {
    match: /Defi Liquidity Budget/i,
    how: 'Setup money for a liquidity programme: a legal entity and a contract audit. Held in its own treasury contract with a nine-member committee. The request promises monthly transparency reports. There are no milestones, but each payment out of the contract is labelled on chain (legal fees, the contract audit, contract management).',
    trackBalance: true,
    links: [{ label: 'Programme repository', url: 'https://github.com/theeldermillenial/2025-liquidity-budget' }],
  },
]

/** Extra public reporting for projects that are in the milestone contracts. */
export const PROJECT_REPORTING = [
  {
    vendor: 'Cardano Foundation',
    how: 'The Cardano Foundation publishes its own record of these withdrawals, including final reports submitted after the last payout.',
    links: [{ label: 'Cardano Foundation record', url: 'https://treasurywithdrawals.cardanofoundation.org/' }],
  },
]
