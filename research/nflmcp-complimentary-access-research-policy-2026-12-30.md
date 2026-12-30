# Gridiron Edge — complimentary NFLMCP Pro research policy and checkpoint
2026-12-30

## Source priority
NFLMCP Pro is primary during user-reported complimentary access through February 2027. No payments, paid upgrades, billing details, payment methods or extra charges authorized. Check exact renewal/expiry terms before February; read-only reminder scheduled January 15 2027. Never assume nonrenewal.
Targeted fallbacks: FTN Stats iQ game-level pressure/man-zone and shell efficiencies; StatRankings exact coverage outcome metrics (historical week filters locked behind Plus); FantasyPros advanced pressure-exposure metrics. Use free accessible data only.

## Ordered priorities
1. 2026 QB pressure/coverage audits, retaining Week 1–4-only cutoff for current Allen/Stafford replay.
2. Individual defensive allowances.
3. RB then WR then TE research, one group at a time; no skipping unfinished audits.
4. Walk-forward historical methodology, frozen evaluations, no future statistics in feature windows.
5. Preserve recovered datasets in Supabase and GitHub; verify restoration and distinguish reconstructed from authenticated pregame evidence.

## New archive: 2026 REG Weeks 1–4 individual QB defensive allowances
- Source: NFLMCP player_stats + plays. 146 unique QB/game rows; 51 player IDs, 128 defense/game pairs, all 32 defenses. Rows by week: 37,39,36,34. No truncation.
- 146/146 passing attempt plus sacks, completion and rushing count match across tables (absent PBP row coalesced to zero only for reconciliation against known player_stats counts).
- Longest completion 139/139 records with completions; longest rush 132/132 records with carries. Others null rather than zero. Three game rows have missing passing EPA/CPOE; preserve null.
- PBP attempts include sacks; canonical attempts from player_stats. All counts are scope-reconciled internally, not independent official gamebook/identity certified. Include QB kneels in canonical rushing counts; not designed-rush-only. No week 5+ performance used.
- Archive: research/derived-nflmcp-2026-week1-4-qb-defensive-allowance-audit.csv (146 rows,28 columns); Supabase source_files SHA256 3e78f455fc881f4fa60291b184bf4a35eabdcb327794d384ae708beec6b5c776; exact restoration verified.
- NFLMCP catalog reports 48 tables, participation through 2025, 2026 FTN charting has blitz/rushers and other attributes but no man/zone or pressure label. Prior null-label audit unchanged. Use FTN Stats iQ when exact relevant coverage/pressure fields unavailable.
- Original Allen and Stafford evaluations untouched; no target-game outcome graded or production rule changed. Dataset is a companion archive, not a replacement of existing audits.
