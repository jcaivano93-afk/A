# Supabase research integration — phase 1

Baseline: 927bff21a8e70bb8ba6beba04d8d7cebc6f79a93.
Live ledger inventory 2026-12-26: 444 rows, 444 distinct stored hashes, 4,661,467 declared bytes, 16 IND-CIN text matches, 14 explicit production:false text matches. These are inventory counts, not certification.

## Contract
- Private ledger stays private; no public Data API grants or credentials in Git.
- Export through an authorized server-side connection only; verify exact UTF-8 byte length and SHA-256 on restore.
- Default every record to research-only. No production eligibility from absence of a hold or a production:false marker.
- Normalize identities, game IDs, market scope, source timestamps and statistical denominators before comparing to existing JSON inputs.
- Deduplicate semantic observations, not just stored hashes. Preserve conflicts and unknowns.
- Require independently certified sources and pre-kickoff availability for any pregame experiment.
- First test IND-CIN offline, with frozen historical inputs and no post-kickoff leakage.
- Existing server.js loader and production ranking remain unchanged until controlled tests pass.

## Pending
Full repository inventory, authenticated export adapter, schema normalization, overlap audit, integration tests and controlled matchup replay.
