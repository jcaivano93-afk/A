# The Odds Gap free NFL player-prop sample

This importer is intentionally limited to the no-key free sample week: **October 19–25, 2026**.

## Import

```sh
npm run import:oddsgap-sample
```

The command downloads `https://theoddsgap.com/api/prop-summary.json?league=nfl`, requires the response header `X-Data-Sample: 1`, and independently verifies the payload's `meta.window` says `tier: free` and exactly the documented date range. It writes `data/odds-gap-sample.json`; the `data/` directory is git-ignored and the sample is not uploaded to Vercel Blob.

No API key, paid endpoint, credit balance, or account is used. The sample is a static week and does not update into a season history.

## Normalization and safeguards

- The source's stable `player_id` is namespaced to The Odds Gap feed (for example, `nfl:amon-ra-st-brown`), not a GSIS ID. The importer preserves it as `sourcePlayerId`, sets `gsisId: null`, and does not join by name.
- `game_id` and all source game/player/team/opponent labels are preserved as external source identifiers.
- Supported source markets map to existing internal prop names. Unmapped markets are retained but explicitly marked unsupported; position eligibility remains unverified because this export has no position field.
- First-seen and closing lines are stored separately. Source results are checked against `actual` and `close_line`; mismatches fail the import. Pushes and voids are preserved. Missing values remain null.
- American prices and best-book labels are retained as provided. The importer never assumes a sportsbook from a price, and does not treat a consensus or best-price field as a DraftKings quote unless the source explicitly names DraftKings.
- The importer writes an audit dataset only. It does not feed candidate generation or ranking. The dataset is a one-week sample only and is not sufficient to validate a season-wide ranking system, infer current odds, calculate ROI, or calibrate forward probabilities.

## Current sample audit

Verified from the free JSON endpoint:
- 1,289 total rows across 14 games and 408 source player IDs.
- 1,259 graded outcomes: 582 over, 672 under, 5 pushes; 30 voids.
- All 1,259 graded outcomes had a closing line and actual stat; independently recomputed closing-line results matched the source labels (zero mismatches).
- 265 rows had no closing price; this does not invalidate the line/result but means price-based evaluation coverage is incomplete.
- The sample contains 20 external market keys. Fifteen keys map to internal stat/market names (970 rows); five keys remain unmapped (319 rows). Mapping is audit-only and does not make a row eligible for candidate generation.

Attribution: The Odds Gap. Sample dataset license: CC BY-NC 4.0. Source documentation: https://theoddsgap.com/api-docs and https://theoddsgap.com/data.

## Provider usage restrictions

The provider's API documentation permits free personal and AI-assistant use with attribution to theoddsgap.com. It explicitly prohibits commercial use, redistribution/resale, repackaging the feed as another product or API, and sustained high-frequency polling or bulk scraping. This importer is therefore for a one-time, local, non-commercial research audit only. Do not upload the source rows to Vercel Blob, expose them through the Gridiron Edge app/API, redistribute them, or use them in a commercial offering. If the project use changes, stop using this sample unless the provider grants a suitable license.

Source terms: https://theoddsgap.com/api-docs (Usage policy; checked December 17, 2026).
