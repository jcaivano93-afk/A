# Temporal source provenance and pregame eligibility

## Purpose

A source file's NFL season label and our local download timestamp do not establish when the exact downloaded version became publicly available. A pregame model may use only a source version with verifiable upstream publication evidence strictly before the target kickoff.

## Three separate times

Every fetched source records:

1. `fetchedAt`: when Gridiron Edge retrieved the bytes.
2. `upstreamAvailableAt`: the latest verified upstream publication/update timestamp for the exact version.
3. `dataPeriod`: the games or season described by the rows. This is not a publication timestamp.

The downloaded bytes are identified by `contentSha256`. For GitHub release assets, the fetcher also records the release URL/tag/publication time, asset ID, asset creation/update times, GitHub's SHA-256 digest, and whether that digest matches the downloaded bytes.

## Eligibility rule

A required source is eligible for a target game only when all of the following hold:

- the target kickoff is valid;
- `fetchedAt` is valid and strictly before kickoff;
- `upstreamAvailableAt` is valid and strictly before kickoff;
- upstream version evidence is marked `verified`;
- the upstream SHA-256 digest matches the exact downloaded bytes.

Missing or incomplete metadata is **unverified**, never treated as zero or silently accepted. The model cutoff returns per-source reasons and fails closed if any required source is post-kickoff or unverified.

## Provider coverage and limitations

- **GitHub release assets:** the fetcher queries the release-by-tag API, matches the exact asset name, records release and asset timestamps, and verifies GitHub's asset digest against the downloaded bytes. A later release/asset timestamp makes the version ineligible for an earlier kickoff.
- **GitHub raw branch files:** unverified. A branch URL is mutable, and a commit author/committer timestamp is not proof of when that commit became available on the branch.
- **NFL schedule source:** uses the `nflverse/nflverse-data` `schedules` release asset `games.csv.gz`, not the mutable `nfldata/master` URL. The release tag itself is mutable (`immutable: false`), so eligibility relies on the exact asset ID, GitHub asset `created_at`/`updated_at`, and matching SHA-256 digest. The latest asset update time is used as the availability bound. If a later asset version replaces it, the later timestamp makes that version ineligible for an earlier kickoff.
- **Other providers:** unverified until a provider-specific version/publication adapter exists.
- **2026 participation/routes:** postseason-only release; excluded from all 2026 pregame features. It may be used for clearly labeled postgame diagnosis only.

GitHub's release API exposes release publication timestamps and asset metadata including asset ID, digest, created_at, and updated_at. See:
- https://docs.github.com/en/rest/releases/releases
- https://docs.github.com/en/rest/releases/assets


### Audit of all required production sources (December 18, 2026)

All nine entries in `fetch-data.js` were checked against the GitHub release-by-tag API. They all use the same `nflverse/nflverse-data` release-asset adapter; no separate provider adapter is needed for the current required-source set. For each asset, the API returned an exact filename, asset ID, `created_at`, `updated_at`, and SHA-256 digest.

| Required source | Release tag | Asset | Asset updated (UTC) |
|---|---|---|---|
| stats_player | stats_player | stats_player_week_2026.csv.gz | 2026-12-18 10:02:40 |
| pbp | pbp | play_by_play_2026.csv.gz | 2026-12-18 10:01:43 |
| snap_counts | snap_counts | snap_counts_2026.csv.gz | 2026-12-18 12:01:04 |
| schedules | schedules | games.csv.gz | 2026-12-18 16:16:58 |
| weekly_rosters | weekly_rosters | roster_weekly_2026.csv.gz | 2026-12-18 07:04:24 |
| depth_charts | depth_charts | depth_charts_2026.csv.gz | 2026-12-18 07:01:40 |
| injuries | injuries | injuries_2026.csv.gz | 2026-12-18 07:01:26 |
| ftn_charting | ftn_charting | ftn_charting_2026.csv | 2026-12-17 14:49:41 |
| players | players | players.csv.gz | 2026-12-18 08:05:32 |

These are current API observations, not proof of what versions existed before earlier kickoffs. The runtime adapter still verifies the downloaded bytes against the matching asset digest on every fetch and applies the asset's latest update timestamp to the target kickoff. If any future required source moves to a non-GitHub-release provider, it must remain fail-closed until a dedicated provider adapter establishes equivalent identity, digest, and publication evidence.

The release tags are not immutable. A matching asset digest identifies the exact bytes returned by the API at fetch time, and the asset update timestamp is the conservative availability bound. The separate Gridiron Edge source archive preserves those exact fetched bytes for future freezes.

## Historical data and corrections

A current download cannot retroactively prove which version was available at a past kickoff. Historical replay using today's source bundle remains retrospective unless an archived pre-kickoff manifest and exact source bytes/version can be verified. Gridiron Edge's freeze pipeline packs the exact source JSON files into a deterministic, content-addressed tarball and uploads it to private Blob storage; each frozen game's evidence points to that archive hash. This preserves future game-time versions even after upstream releases are overwritten. It cannot recreate snapshots for games frozen before this archive mechanism was active. Later stat corrections may be used for postgame grading/diagnosis, but must not replace the source version attached to an earlier frozen prediction.

## Operational consequence

The schedule source now has a verifiable release-asset identity and publication/update bound. This resolves the specific raw-branch schedule blocker for newly fetched manifests when the digest matches and the asset update is pre-kickoff. It does not establish historical availability for old snapshots, nor does it solve unsupported provenance for other providers. Do not weaken the cutoff to increase candidate volume.
