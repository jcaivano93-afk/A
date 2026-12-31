# Gridiron Edge — structured database field inventory

2026-12-31. Read-only information_schema inventory. Types are database types, not semantic units. JSON payloads require nested inspection. No predictive eligibility implied. Experiments paused.

## gridiron_research_private.source_files

| Field | SQL type |
|---|---|
| sha256 | text |
| filename | text |
| source_bytes | bytea |
| data_rows | integer |
| column_count | integer |
| archived_at | timestamp with time zone |

## public.historical_prop_source_archive

| Field | SQL type |
|---|---|
| game_id | text |
| retrieved_at | timestamp with time zone |
| payload | jsonb |
| boxscore | jsonb |

## research.oddspapi_history

| Field | SQL type |
|---|---|
| fixture_id | text |
| bookmaker | text |
| retrieved_at | timestamp with time zone |
| payload | text |

## research.oddspapi_market_dictionary

| Field | SQL type |
|---|---|
| dictionary_name | text |
| retrieved_at | timestamp with time zone |
| payload | text |

## research_private.canonical_coverage_matrix

| Field | SQL type |
|---|---|
| dataset_key | text |
| preferred_pattern | text |
| file_count | bigint |
| stored_rows | bigint |
| source_files | ARRAY |
| evidence | jsonb |

## research_private.canonical_dataset_registry

| Field | SQL type |
|---|---|
| dataset_key | text |
| preferred_pattern | text |
| alternate_pattern | text |
| evidence | jsonb |
| recorded_at | timestamp with time zone |

## research_private.dataset_family_index

| Field | SQL type |
|---|---|
| family | text |
| file_count | bigint |
| stored_rows | bigint |
| filenames | ARRAY |
| first_week | integer |
| last_week | integer |
| explicit_caution | boolean |

## research_private.dk_all_pregame_pairs_2026

| Field | SQL type |
|---|---|
| fixture | text |
| wk | integer |
| away | text |
| home | text |
| kickoff | timestamp with time zone |
| mins | integer |
| pid | text |
| mid | text |
| stat | text |
| threshold | text |
| over_price | numeric |
| under_price | numeric |
| over_at | timestamp with time zone |
| under_at | timestamp with time zone |
| src | text |

## research_private.dk_collect_2026

| Field | SQL type |
|---|---|
| fixture | text |
| wk | integer |
| kickoff | timestamp with time zone |
| home | text |
| away | text |
| state | text |
| request_id | bigint |
| attempts | integer |
| sent | timestamp with time zone |
| saved | timestamp with time zone |
| http | integer |
| sha | text |
| data | text |
| players | integer |
| observations | integer |
| source_ref | text |

## research_private.dk_extra_quotes_2026

| Field | SQL type |
|---|---|
| fixture | text |
| wk | integer |
| kickoff | timestamp with time zone |
| pid | text |
| mid | text |
| stat | text |
| threshold | numeric |
| side | text |
| mins | integer |
| ts | timestamp with time zone |
| price | numeric |
| source | text |

## research_private.dk_historical_pairs_2026

| Field | SQL type |
|---|---|
| fixture | text |
| wk | integer |
| away | text |
| home | text |
| kickoff | timestamp with time zone |
| mins | integer |
| pid | text |
| mid | text |
| stat | text |
| threshold | text |
| over_price | numeric |
| under_price | numeric |
| over_at | timestamp with time zone |
| under_at | timestamp with time zone |

## research_private.dk_library_pairs_2026

| Field | SQL type |
|---|---|
| fixture | text |
| pairs | jsonb |
| source_gzip_sha256 | text |

## research_private.dk_td_quotes_2026_v1

| Field | SQL type |
|---|---|
| fixture | text |
| wk | integer |
| away | text |
| home | text |
| kickoff | timestamp with time zone |
| pid | text |
| mid | text |
| oid | text |
| market | text |
| mins | integer |
| ts | timestamp with time zone |
| price | numeric |
| source_sha | text |

## research_private.dk_week17_pairs_2026

| Field | SQL type |
|---|---|
| fixture | text |
| away | text |
| home | text |
| kickoff | timestamp with time zone |
| saved | timestamp with time zone |
| player_id | text |
| player | text |
| mid | text |
| stat | text |
| threshold | text |
| over_price | text |
| under_price | text |
| over_at | text |
| under_at | text |
| over_main | text |
| under_main | text |

## research_private.exact_duplicate_audit

| Field | SQL type |
|---|---|
| collection | text |
| content_hash | text |
| copies | bigint |
| locations | ARRAY |

## research_private.experiment_disposition

| Field | SQL type |
|---|---|
| experiment_key | text |
| status | text |
| reason | text |
| recorded_at | timestamp with time zone |

## research_private.experiment_hypothesis_queue

| Field | SQL type |
|---|---|
| hypothesis_key | text |
| description | text |
| status | text |
| recorded_at | timestamp with time zone |

## research_private.ftn_qb_coverage_pressure_index

| Field | SQL type |
|---|---|
| scope | text |
| player | text |
| position | text |
| team | text |
| games | text |
| man_rate | text |
| man_epa_dropback | text |
| zone_rate | text |
| zone_epa_dropback | text |
| single_high_rate | text |
| single_high_epa_dropback | text |
| two_high_rate | text |
| two_high_epa_dropback | text |
| sacks | text |
| sack_pct | text |
| time_to_pressure | text |
| time_to_throw | text |
| pressure_rate | text |
| pressure_epa_dropback | text |
| nonpressure_rate | text |
| nonpressure_epa_dropback | text |
| coverage_url | text |
| pressure_url | text |
| coverage_retrieved | text |
| pressure_retrieved | text |

## research_private.github_archive_crosswalk

| Field | SQL type |
|---|---|
| commit_tree_sha | text |
| path | text |
| git_sha | text |
| bytes | bigint |
| archive_sha256 | text |
| status | text |

## research_private.github_inventory

| Field | SQL type |
|---|---|
| commit_tree_sha | text |
| repository | text |
| files | jsonb |
| recorded_at | timestamp with time zone |

## research_private.github_unmatched_research_index

| Field | SQL type |
|---|---|
| commit_tree_sha | text |
| path | text |
| git_sha | text |
| bytes | bigint |
| category | text |
| verification | text |

## research_private.ledger

| Field | SQL type |
|---|---|
| sha256 | text |
| body | text |
| bytes | integer |
| stored_at | timestamp with time zone |

## research_private.master_storage_catalog

| Field | SQL type |
|---|---|
| collection | text |
| record_key | text |
| label | text |
| stored_at | timestamp with time zone |
| logical_bytes | bigint |

## research_private.odds_exact_payload_aliases

| Field | SQL type |
|---|---|
| alias_name | text |
| preferred_name | text |
| alias_timestamp | timestamp with time zone |
| preferred_timestamp | timestamp with time zone |
| payload_sha256 | text |
| payload_bytes | integer |

## research_private.odds_stage_index

| Field | SQL type |
|---|---|
| dictionary_name | text |
| retrieved_at | timestamp with time zone |
| bytes | integer |
| stage | text |
| fixture_id | text |

## research_private.qb_historical_market_gaps_2026

| Field | SQL type |
|---|---|
| wk | integer |
| fixture | text |
| away | text |
| home | text |
| state | text |
| stat | text |

## research_private.raw_odds_content_inventory

| Field | SQL type |
|---|---|
| fixture_id | text |
| bookmaker | text |
| payload_sha256 | text |
| payload_bytes | bigint |
| retrieved_at | timestamp with time zone |

## research_private.research_file_index

| Field | SQL type |
|---|---|
| sha256 | text |
| filename | text |
| archived_at | timestamp with time zone |
| data_rows | integer |
| column_count | integer |
| source_category | text |
| season_hint | text |
| week_hint | text |
| position_hint | text |
| subject_hint | text |
| verification_status | text |

## research_private.research_ledger_index

| Field | SQL type |
|---|---|
| sha256 | text |
| stored_at | timestamp with time zone |
| bytes | integer |
| kind | text |
| label | text |
| declared_status | text |

## research_private.supplemental_coverage_matrix

| Field | SQL type |
|---|---|
| category | text |
| pattern | text |
| files | bigint |
| stored_rows | bigint |
| filenames | ARRAY |
| verification | text |