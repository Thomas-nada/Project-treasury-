# Cardano Treasury Tracker

Follows Cardano treasury money from the governance vote to the milestone payout:
what was approved, what sits in milestone contracts, what has been paid, and what
has public evidence of delivery.

## What it shows

- **Overview**: approved withdrawals against the treasury balance, milestone money by
  state, schedule against actual payouts, milestones that need a closer look, and the
  largest recipients.
- **Track**: type a recipient, project or funding request to see its whole money trail
  (approved, exchanged, paid, cancelled, returned), or paste an address or transaction id
  to find out what it is in treasury terms.
- **Projects**: every project under a milestone contract, with search and filters. Each
  project page lists its milestones, payout transactions, pause reasons and evidence links.
- **Withdrawal requests**: every on-chain treasury withdrawal action, its outcome, where
  the money went, and delivery so far for the projects it funded.
- **Method**: sources, definitions and known limits.

## Data

All data is public and needs no API key. `npm run data` rebuilds `src/data/snapshot.json` from:

| Source | Used for |
| --- | --- |
| [Koios](https://koios.rest) | Treasury withdrawal actions, treasury balance, payout dates |
| Treasury milestone contracts API (`api.treasury.sundae.fi`) | Projects, milestones, payouts, pauses, evidence |
| IPFS gateway | Proposal metadata Koios has not resolved |
| CoinGecko | Ada price, only to size bars that mix ada and stablecoin milestones |

Governance actions are linked to contract projects by title similarity within a budget
cycle, plus a short hand-checked list in `scripts/lib/normalize.mjs` (`MANUAL_LINKS`).
Run `npm run data -- --debug-links` to print every link for review.

Ada and USD stablecoin amounts are never added together in a figure.

### Delivery report extracts

`npm run reports` downloads the report files that milestones link to (Google Drive and
IPFS), reads their text and saves shortened extracts to `src/data/reports.json`. It needs
`pdftotext` (poppler-utils). Files that can be viewed but not downloaded are read from
Google Drive's public viewer when Playwright is installed, and skipped otherwise. Links already read are skipped, so it is cheap to rerun after
`npm run data`. It is not part of the deploy workflow: commit the refreshed file.

## Develop

```sh
npm install
npm run dev      # local site
npm run data     # refresh the snapshot
npm test         # unit tests for the model and pipeline helpers
npm run build    # type-check and build to dist/
```

## Deploy

`.github/workflows/refresh-and-deploy.yml` refreshes the data daily, runs the tests and
publishes to GitHub Pages. To turn it on, set Pages to "GitHub Actions" in the repository
settings and merge to `main`.

## Limits

Paid means the money left the contract after sign-off. It is not a quality rating.
Withdrawals paid straight to a recipient have no public milestone record, so they show
as approved and stop there. See the Method page for the full list.
