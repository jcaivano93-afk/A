# Gridiron Edge — master research index
Updated 2026-12-31. **Preparation only. Do not execute experiments until user authorization.**
Start with [Research specification, section 13](RESEARCH_SPEC.md), approved protocol commit e5f03343a28b112f48defd280b22126d7d3982b3. Original V1–V3 are retired as validation evidence; retain hypotheses. No production changes.

## Storage map
GitHub jcaivano93-afk/A: instructions, source code, research files and history. Supabase project gridiron-edge-research (wiyuvevuwjhwsuxxasox): private research schemas and archived data. Vercel Blob: application snapshots/raw bundles, not independently verified as experimental sources. ChatGPT Library and past chats: supplementary evidence, not yet fully crosswalked. Never assume an archive manifest equals actual data.

## Start here in Supabase
All names below are in research_private unless qualified.
- master_storage_catalog: collection, record_key, label, stored_at, logical_bytes.
- canonical_dataset_registry: dataset_key, preferred_pattern, alternate_pattern, evidence. Read evidence before using a preferred source.
- canonical_coverage_matrix and supplemental_coverage_matrix: coverage and caveats.
- dataset_family_index: family, filenames, week ranges, explicit_caution.
- research_file_index: filename, sha256, category, season/week/position/subject hints, verification_status. Join sha256 to gridiron_research_private.source_files for actual archived source bytes.
- research_ledger_index: label, kind, declared_status; join sha256 to ledger for body.
- github_inventory, github_archive_crosswalk, github_unmatched_research_index: repository reconciliation.
- exact_duplicate_audit, odds_exact_payload_aliases, raw_odds_content_inventory: duplicate/alias diagnostics; do not delete raw sources.
- experiment_disposition and experiment_hypothesis_queue: retired experiments and future hypotheses.

## Historical lines
Preferred combined view: dk_all_pregame_pairs_2026 (fixture, wk, kickoff, pid, mid, stat, threshold, prices, over_at, under_at, src). Alternatives dk_historical_pairs_2026 and dk_library_pairs_2026; do not concatenate blindly. Raw research.oddspapi_history and research.oddspapi_market_dictionary. Supplemental dk_extra_quotes_2026, dk_td_quotes_2026_v1. Week 17 dk_week17_pairs_2026 separate. Collection state dk_collect_2026; QB gaps qb_historical_market_gaps_2026. public.historical_prop_source_archive is another source archive. Authenticate actionable quote timing and identity before use; no closing lines as prediction features.

## Research lookup
Use canonical registry keys and preferred patterns, then file index and archived bytes:
- QB production: 2026_qb_production; coverage/pressure: 2026_ftn_qb_coverage_pressure and ftn_qb_coverage_pressure_index; blitz and defensive dropbacks: 2026_ftn_passer_game_blitz, 2026_ftn_defense_charted_dropbacks.
- RB: 2026_rb_production, 2026_rb_fb_snap_counts, 2026_rb_individual_allowance, 2026_rb_team_allowance, 2026_rb_rush_direction_gap.
- WR: 2026_wr_individual_allowance, 2026_wr_team_allowance, 2026_ftn_wr_charted_targets.
- TE: 2026_te_production, 2026_te_individual_allowance, 2026_te_team_allowance, 2026_ftn_te_charted_targets.
- Coverage: 2026_ftn_receiving_coverage_early/late; 2026_ftn_weekly_play_context; 2026_ftn_unmatched_play_exceptions.
- Personnel: 2026_def_ol_broad_depth, 2026_qb_ol_def_pregame_depth, 2026_skill_personnel_coverage. Latest depth charts are not historical pregame evidence.
- Kicking/sacks: 2026_team_fg_allowance, 2026_team_sacks.
- Weather/venue, team offense/defense and other metrics: search family/file indexes and ledger; canonical completeness not certified.

## Verified inventory checkpoint (read-only SQL, 2026-12-31)
Master catalog 2,616 records; 188 families; 27 canonical registry entries; 267 indexed files; 1,830 indexed ledger entries; combined pregame pairs view 36,394 rows across 240 fixtures; exact_duplicate_audit returned zero rows (not proof of no semantic duplicates); eight unmatched GitHub research entries. Earlier broader odds counts may include other markets or views; reconcile rather than assume equality.

## Readiness gates
1. Reconcile unmatched GitHub files and library/Blob holdings; preserve provenance.
2. Build complete metric dictionary from actual archived headers and structured schemas, with definitions, units, relevance by prop, source, temporal eligibility and gaps. Do not mistake table columns for full metric inventory.
3. Resolve player identity and historical team membership; authenticate line timing and sportsbook grading; audit forecast/roof and other pregame evidence.
4. Classify each dataset as pregame eligible, retrospective only, mixed requiring filtering, or unknown. Full-season aggregates must never be exposed in earlier-week replay.
5. Freeze candidate universe, prompt/model/data/ranking versions and controls per section 13. No experiment execution without explicit authorization.
