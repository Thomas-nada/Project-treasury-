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
    how: 'Managed by the Amaru maintainers through their own on-chain contract, split into scopes (consensus, ledger, marketing and others). Each payment needs two scope owners to sign. Every payment is logged on chain with the recipient, the contract and the invoice it settles, and is listed below. The project also has a public page with each scope’s balance and commissioned an external audit of its 2025 finances.',
    ledger: true,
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
    how: 'Held in a treasury contract set up by Harmonic Laboratories. The request describes a kickoff milestone, four quarterly milestones and an independent financial audit. The contract pays out in instalments but does not label them, so the payments below cannot be tied to milestones.',
    ledger: true,
    links: [{ label: 'Pebble repository', url: 'https://github.com/HarmonicLabs/pebble' }],
  },
  {
    match: /^Cardano Critical Integrations Budget/,
    how: 'Administered by Intersect and steered by Input Output, the Cardano Foundation, EMURGO and the Midnight Foundation. The money pays commercial contracts (Circle USDCx, LayerZero, Pyth, Dune), so there are no public milestones. Intersect published a status report in May 2026 with spending by category: 93% commercial terms, 5% legal and administration, 2% contingency. Custody through Fireblocks was not completed. On chain, the full ₳70M left the contract for an Intersect custody wallet on 15 February 2026. Within two weeks ₳58.5M of it was passed on to the pooled custody wallet Intersect uses to exchange ada, and ₳11.5M went to three other addresses. None of those transfers is labelled.',
    links: [{ label: 'Intersect status report', url: 'https://www.intersectmbo.org/news/cardano-critical-integrations-program-status-update-report' }],
  },
  {
    match: /^Cardano Critical Integrations V2/,
    how: 'Second-year costs and maintenance for the integrations above, plus Fireblocks. Same administration by Intersect. The request promises reporting every six months. None has been found yet. On chain, a ₳23M holding matching this request left the contract for Intersect’s custody account on 9 July 2026, to be exchanged for the currencies the vendors are paid in.',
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

/**
 * Recipients that the contract record does not name. Both requests were
 * submitted by Intersect "on behalf of the vendor", so the name is taken from
 * the request text (read from the governance action metadata, Dec 2026).
 */
export const RECIPIENT_NAMES = {
  // "Teragone has not previously received direct funding from Cardano treasury" (prior funding disclosure)
  'CTW-26-0013': 'Teragone',
  // The vendor's prior funding disclosure lists the 2025 Hardware Wallets Maintenance and Ledger App Rewrite grants, both Vacuumlabs
  'CTW-26-0017': 'Vacuumlabs',
}

/** Addresses that contract records give without a name. */
export const KNOWN_ADDRESSES = {
  addr1qyfh38u252w8s54g0tjp8urhgl26f34rklwndsy3skf5gvavqjhqvzuudts2lgytfzdd4x9rtxszvclawvadmtxtuqss5rasc0: 'Intersect custody account',
}

/**
 * Returns to the treasury sent from ordinary wallets, which carry no contract
 * record. Each was traced by hand by following the ada back through earlier
 * transactions (Koios, Dec 2026). Keyed by transaction hash.
 */
export const TRACED_RETURNS = {
  '3c0dbb9c2f12783e98eb089a2501f6ee7f56530577da4cdd47facbac404098bc': {
    from: 'Catalyst FC', project: 'EMI-0001a-25',
    reason: 'Not labelled. The ada traces back to the ₳64.3M milestone payout of 25 November 2025: ₳20M of it sat in a separate wallet until this return.',
  },
  dfcf57c8c65c50bb208106db91b2db38c4a7512f9fbf100f9f5e1f6301ceb8fc: {
    from: 'Rainfire DAO', project: 'EMI-0004-25',
    reason: 'Not labelled. Sent from the wallet that receives the Cardano Builder DAO milestone payouts, six weeks after its last payout.',
  },
  // Wallet received the Eternl v2 withdrawal on 24 July 2026 (note: "Eternl treasury funds. Move to public account")
  d7b5074fe5670a701e58392b77d51569fca8d32163d211553a2bd00829344e11: {
    from: 'Tastenkunst GmbH (Eternl)',
    reason: 'Sent from the wallet that received the ₳2.35M Eternl v2 withdrawal. That wallet moved the ₳2.35M to Kraken on 2 August 2026; ₳70,346 came back from Kraken the same day and was passed on to the treasury with the note “Eternl Treasury 2026 to Cardano Treasury”.',
  },
  // Funded by stake1uy7ucfwsxtv3…, the return address of governance action 73e171a4c073… (nine requests, seven of them Input Output's)
  '639a142106dbb4fd0527b7014077d17ea5a768790c662b8a0ed67ae1391530e2': {
    from: 'Input Output',
    reason: 'Funded by the wallet that submitted Input Output’s 2026 treasury requests on chain. The note says “Return of catalyst funds from IO for Projects 1000095, 100009, 1200249 and 1200250”. Which earlier payment the ada came from cannot be told apart in that wallet.',
  },
  // Reported on 7 April 2025 by The Crypto Basic, The Coin Republic and others. The wallet delegates to his stake pool and DRep.
  a857cf39607fbf29199336410ac411a65d57443798a24465a435053d53f6b139: {
    from: 'Sebastien Guillemot and dcSpark', basis: 'reported',
    reason: 'A voluntary donation, not a refund. Announced publicly and covered by the crypto press on 7 April 2025, before any treasury withdrawal had been paid out. The sending wallet delegates to his stake pool and DRep.',
  },
  // Both went through the same pass-through address, funded by two linked personal wallets active since 2022.
  '130a710b28efbdcc773156d2bf70206bf9910236a1f51127c59db0e4fc086970': {
    from: 'A private wallet', basis: 'unknown',
    reason: 'Followed back to a personal wallet that has been active since 2022. It never received a treasury withdrawal or a milestone payout, so this looks like a gift, not a refund. No public statement found.',
  },
  bbefe6ce8e96407662727611e4d6995c65b016ec040748e44eb6feef310d0fb6: {
    from: 'A private wallet', basis: 'unknown',
    reason: 'Same sender as the ₳35K transfer of 21 May 2025: both passed through the same address. No link to a treasury withdrawal.',
  },
}

/**
 * Intersect's 2026 budget process required a non-refundable 1,000 ada
 * donation to the treasury for each proposal, as an anti-spam measure.
 * Submission window: 16 April to 8 May 2026 (Intersect budget process docs).
 */
export const BUDGET_ENTRY_FEE = { amount: 1000, from: Date.UTC(2026, 3, 16), to: Date.UTC(2026, 4, 9) }

/**
 * Delivery report files that hold no machine-readable text (a scan, a screenshot).
 * These were read by eye and written down here. `excerpt` is what the file says or shows.
 */
export const HAND_READ_REPORTS = {
  'ipfs://bafybeiffaf53cg4h3veqmhzbwktvm45mtcaj2vpds6pbp6revq2l62hdgu': {
    kind: 'pdf', pages: 117, heading: 'Independent assurance report',
    excerpt: 'Milestone Assurance Report by Dquadrant, submitted 13 October 2026. Status: accepted with observations (non-blocking). The audits were performed on the mithril repository and the build of the testing-preview aggregator. The markers on testing-preview and dev-preview were decoded, and each is signed with its network’s key and holds the values served by its aggregator. The repository’s tests passed: 3,059 on Linux and 2,063 on macOS, the 16 end-to-end modes, and the backward-compatibility test in 9 of 9 runs. Six observations were recorded, mostly gaps in the runbook and setup guide, none of them a blocker. Conclusion: “On this evidence the acceptance criterion is met with observations, and M1.1 is accepted with non blocking observations.”',
  },
  'ipfs://bafybeidmlyesiszdfnv7buzxinbjv57zcmdgzcmlol57yg2yeuqflf2yge': {
    kind: 'image', heading: 'What the image shows',
    excerpt: 'A screenshot of a block explorer page for the governance action “Withdraw 120,000,000 ada for AlphaGrowth’s Cardano PRIME”, marked as enacted. It shows approval by the constitutional committee (6 of 7 members voted yes) and by DReps (71.34% yes against a 67% threshold). It documents that the funding was approved. It is not a report on work done.',
  },
}

/**
 * Report links that point at a Google Drive folder holding several files.
 * Each folder was opened and the file belonging to the milestone picked by its name,
 * which matches the label the report was filed under. `of` is how many files the folder holds.
 */
export const FOLDER_REPORTS = {
  'https://drive.google.com/drive/folders/1Kxy4E9W_rm_xGz3WzkzYx6UxQeyg0yEl':
    { file: 'IOE_MS1.2_MAF_signed.pdf', url: 'https://drive.google.com/file/d/13eytgi3SZoBZ4qyz3XOpFGc2rCtz3ZHn/view', of: 3 },
  'https://drive.google.com/drive/folders/1sqNlButjvd7suR41odWIp6US_1gsuDr3':
    { file: 'Product_Committee_workshops_-_MAF_-_milestone_2_signed.pdf', url: 'https://drive.google.com/file/d/1QrTHG3SrKIMFlJuOl2QsGLkDaOM1Ocv5/view', of: 2 },
  'https://drive.google.com/drive/u/1/folders/13JNc0hTJAaQHQ8ql2qj20kcMi9QN1d1B':
    { file: 'anzens_-_milestone_3_acceptance_form_-_2026-01-30_Signed', url: 'https://drive.google.com/file/d/1s5fT8Q_hxneyL0eCJii6_UftstavVAg3/view', of: 20 },
  'https://drive.google.com/drive/folders/1UunPuJr2H2QgHFosXS-SgK9KvMObi3vP':
    { file: 'Grumplestiltskin - Milestone 5 - Complete MAF', url: 'https://drive.google.com/file/d/1_K_uvwXU44uE4HEFmtPTFOEftinhe_YE/view', of: 8 },
  // Maestro's contract numbers milestones from 0 and its forms from 1, so contract "Milestone 1" is form
  // "Milestone 2 - Blockchain Indexer API". The same milestone also links this file directly.
  'https://drive.google.com/drive/folders/1T8w-MGLd7koVrRx0UMifB3mLpyR8lZNZ?usp=sharing':
    { file: 'Milestone 2 Acceptance Form - DA signed off.pdf', url: 'https://drive.google.com/file/d/1vFxJ0h9rMXyTYc3UM0srqsDoHN2qGpqN/view', of: 6 },
}

/**
 * Names for milestones that neither the contract nor an acceptance form names.
 * Written by hand from the contract's own text: the work packages in the project
 * description and the deliverables in each milestone's acceptance criteria.
 * Keyed by project id, then by the contract's milestone label.
 */
export const MILESTONE_NAMES = {
  'EG-0002-25': {
    'Milestone 1': 'Committee and board elections, 2030 Cardano Vision proposal',
    'Milestone 2': 'Annual members meeting, Intersect 2025 report, 2026 roadmap proposal',
    'Milestone 3': 'Committee elections, annual budget report',
  },
  'CTW-26-0014': Object.fromEntries(
    [['M1', 'Intersect operations and ecosystem coordination'], ['M2', 'Technical stewardship, incident response and coordination'], ['M3', 'Management of critical processes']]
      .flatMap(([wp, name]) => ['Q3 2026', 'Q4 2026', 'Q1 2027', 'Q2 2027'].map((q, i) => [`${wp}.${i + 1}`, `${name}, ${q}`])),
  ),
}

