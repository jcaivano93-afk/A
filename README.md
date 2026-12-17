# Gridiron Edge

> **Current verified status:** See [Project Status](docs/PROJECT_STATUS.md). A live 2026 source audit and full data fetch/build/Blob upload succeeded on main commit `b1d33780` on 2026-12-17. The latest READY Vercel production deployment found predates that commit; current-main deployment and live API behavior remain unverified.

2026 NFL player-prop research app. The selection engine currently chooses one candidate per game from the available nflverse-derived player and matchup evidence. It does **not** yet have a verified live sportsbook prop-line feed, so its candidate output must not be represented as a current priced bet.

## Research methodology

- [Holistic research and learning specification](docs/RESEARCH_SPEC.md) — game-by-game context, player/defense matchup evaluation, pregame/postgame separation and continuous learning rules.
- [Implementation audit](docs/IMPLEMENTATION_AUDIT.md) — current capabilities, correctness gaps and prioritized implementation plan.

## Data pipeline architecture

- **GitHub Actions:** one complete source refresh daily, plus incremental injury refreshes near NFL kickoff windows.
- **Free source data:** nflverse release files and ESPN's public NFL scoreboard endpoint; no paid sports-data API key.
- **Build stage:** validate source downloads, normalize them, run the existing study/pick logic, grade completed frozen picks, and produce compact JSON snapshots.
- **Vercel Blob (private store):** one compressed snapshot bundle, one compressed raw-data bundle, and durable automation/gap state. The Vercel project reads snapshots through its API function; browser clients never receive the Blob token.
- **Vercel:** hosts the app and its snapshot API. Serverless request handlers do not run background timers or load the raw season datasets.

The GitHub workflow expects a repository Actions secret named `BLOB_READ_WRITE_TOKEN`. The Vercel Blob store must be connected to the Vercel project and create the matching Vercel environment variable.

## First-time setup

1. Add the GitHub Actions secret `BLOB_READ_WRITE_TOKEN` using the read/write token for the `gridiron-edge-data` Vercel Blob store.
2. Enable GitHub Actions and run **Refresh Gridiron Edge data** manually once.
3. Deploy the app to the existing Vercel project after the private Blob environment variable is present.

No larger runners are used. Monitor GitHub Actions usage and disable schedules if the allowance approaches its limit. No paid sports-data API is required.

## Local run

    npm install
    npm run fetch
    BLOB_READ_WRITE_TOKEN=... npm run restore:state
    BLOB_READ_WRITE_TOKEN=... npm run restore:data
    npm run fetch
    npm run pack:data
    VERCEL=1 npm run build:snapshot
    BLOB_READ_WRITE_TOKEN=... npm run upload:snapshot

## Data-integrity rules

- A failed download, empty parsed dataset, malformed manifest, or unavailable ESPN scoreboard fails the build; the workflow must not publish a guessed week or empty replacement snapshot.
- The uploader runs only after the snapshot manifest exists, the raw-data bundle passes JSON/manifest validation, and the build exits successfully.
- The raw-data bundle is restored between incremental game-window jobs, so those jobs download only the updated injury dataset rather than all nine source files.
- Raw CSV/JSON datasets and generated snapshots are excluded from Git and Vercel source bundles.
- The Blob store is private. API functions read snapshots server-side using the Vercel environment token.
- The pipeline persists frozen picks and gap/automation state between runs.
- The current code does not have a verified live sportsbook player-prop market/price source, real-time odds, or a fully validated injury/news provider. Those must remain explicitly unavailable rather than fabricated.

## Current limitations / validation still required

- A full 2026 source fetch, live source audit, snapshot build and private Blob upload completed successfully on 2026-12-17; see [the verified project status ledger](docs/PROJECT_STATUS.md) for exact run IDs and coverage.
- A READY Vercel production deployment exists, but the latest deployment record found predates the current main commit. A deployment of current main and a live API response still need verification.
- The scheduled pregame-freeze path is merged, but no post-merge scheduled run has yet demonstrated a real game freeze.
- The pre-kickoff workflow re-evaluates the existing engine using the latest downloaded source data; it is not a substitute for official last-minute inactive reports or a verified prop-market feed.

## Source files

- `server.js` — local Express server and core state initialization
- `fetch-data.js` — downloads and validates nflverse CSV sources
- `normalize.js` — source normalization
- `study.js`, `picks.js`, `matchup.js` — existing research engine
- `build-snapshot.js` — produces compact API snapshots and grades completed frozen picks
- `restore-state.js`, `restore-data.js`, `pack-data.js`, `upload-snapshot.js` — durable private Blob state/source/snapshot transfer
- `api/index.js` — serverless API that reads private Blob snapshots
- `.github/workflows/refresh-data.yml` — GitHub Actions schedule
- `index.html` — app interface
