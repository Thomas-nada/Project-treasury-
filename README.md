# Cardano Treasury Tracker

Follows Cardano treasury money from the governance vote to the milestone payout:
what was approved, what sits in milestone contracts, what has been paid, and what
has public evidence of delivery.

## What it shows

- **Overview**: approved withdrawals against the treasury balance, milestone money by
  state, schedule against actual payouts, milestones that need a closer look, and the
  largest recipients.
The site has four sections: Overview, Latest, Explore and How this works. Explore holds
Recipients, Projects, Funding requests, Other money and Search (the old Track page).

- **Vision 2030**: approved ada sorted by the five pillars of Cardano's 2030 strategy, with what
  has been paid and reported per pillar. The sorting lives in `src/data/vision.json` and is this
  site's own judgement; edit that file to move a project.
- **Following**: a Follow button on every recipient, project and request. What you follow is
  listed under Latest, with entries that are new since your last visit marked. It is kept in
  the browser only.
- **Latest**: every payment, delivery report, vote, hold, cancellation and return in date
  order, with filters. Also written to `feed.xml` for feed readers.
- **Track**: type a recipient, project or funding request to see its whole money trail
  (approved, exchanged, paid, cancelled, returned), or paste an address or transaction id
  to find out what it is in treasury terms.
- **Projects**: every project under a milestone contract, with search and filters. Each
  project page lists its milestones, payout transactions, pause reasons and evidence links.
- **Funding requests**: every on-chain treasury withdrawal action, its outcome, how DReps
  and the constitutional committee voted, where the money went, and delivery so far for
  the projects it funded.
- **Other money**: approved ada that is not a milestone payment: exchanges and custody
  transfers, returns to the treasury, and requests approved without milestones.
- **Method**: sources, definitions and known limits.

## Data

All data is public and needs no API key. `npm run data` rebuilds `src/data/snapshot.json` from:

| Source | Used for |
| --- | --- |
| [Koios](https://koios.rest) | Treasury withdrawal actions, vote tallies, treasury balance, payout dates |
| Treasury milestone contracts API (`api.treasury.sundae.fi`) | Projects, milestones, payouts, pauses, evidence |
| IPFS gateway | Proposal metadata Koios has not resolved |
| CoinGecko | Ada price, only to size bars that mix ada and stablecoin milestones |

Governance actions are linked to contract projects by title similarity within a budget
cycle, plus a short hand-checked list in `scripts/lib/normalize.mjs` (`MANUAL_LINKS`).
Run `npm run data -- --debug-links` to print every link for review.

Ada and USD stablecoin amounts are never added together in a figure.

### What changed

Payments, reports, votes, cancellations and returns are dated in the public record. A hold,
a moved due date or a changed amount is not, so `npm run data` compares the new snapshot
with the one it replaces and appends what it finds to `src/data/changes.json`, dated with
that refresh. The log only grows if each refresh starts from the previous snapshot, which
is why the daily workflow commits the refreshed data back to `main`. Pull before you push.

Page and filters are kept in the address after the `#`, for example
`#projects?vendor=Input+Output&state=paused`, so any view can be shared as a link.

### Settings

`src/lib/site.ts` holds the address readers send corrections to (`CORRECTIONS_URL`, empty
until you set one, which hides the links), how old the data may get before the site shows
a notice, and the vote thresholds.

### Delivery report extracts

`npm run reports` downloads the report files that milestones link to (Google Drive and
IPFS), reads their text and saves shortened extracts to `src/data/reports.json`. It needs
`pdftotext` (poppler-utils). Files that can be viewed but not downloaded are read from
Google Drive's public viewer when Playwright is installed, and skipped otherwise. Links already read are skipped, so it is cheap to rerun after
`npm run data`. The daily workflow runs it without Playwright, so a new view-only file stays
unread until you run it locally. Milestone names taken from a new report appear at the next refresh.

## Develop

```sh
npm install
npm run dev      # local site
npm run data     # refresh the snapshot
npm test         # unit tests for the model and pipeline helpers
npm run build    # type-check and build to dist/
```

## Deploy

`.github/workflows/refresh-and-deploy.yml` refreshes the data and the report extracts daily,
runs the tests, commits the refreshed data to `main` and publishes to GitHub Pages. To turn
it on, set Pages to "GitHub Actions" in the repository settings and merge to `main`. If a
source is down it publishes the last committed data, and the site shows a notice once that
is more than two days old.

## Limits

Paid means the money left the contract after sign-off. It is not a quality rating.
Withdrawals paid straight to a recipient have no public milestone record, so they show
as approved and stop there. See the Method page for the full list.
