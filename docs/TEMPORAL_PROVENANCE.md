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
- **GitHub raw branch files:** currently unverified. A branch URL is mutable, and a commit author/committer timestamp is not proof of when that commit became available on the branch. The current schedule source (`nfldata/master/data/games.csv`) therefore remains fail-closed until an immutable commit/ref with independently defensible availability evidence is captured.
- **Other providers:** unverified until a provider-specific version/publication adapter exists.
- **2026 participation/routes:** postseason-only release; excluded from all 2026 pregame features. It may be used for clearly labeled postgame diagnosis only.

GitHub's release API exposes release publication timestamps and asset metadata including asset ID, digest, created_at, and updated_at. See:
- https://docs.github.com/en/rest/releases/releases
- https://docs.github.com/en/rest/releases/assets

## Historical data and corrections

A current download cannot retroactively prove which version was available at a past kickoff. Historical replay using today's source bundle remains retrospective unless an archived pre-kickoff manifest and exact source bytes/version can be verified. Later stat corrections may be used for postgame grading/diagnosis, but must not replace the source version attached to an earlier frozen prediction.

## Operational consequence

With the currently configured raw-branch schedule source, strict pregame source status is expected to remain unverified until that source is pinned and its historical availability is evidenced. This is intentional: do not weaken the cutoff merely to make the app produce picks. Replace the source or add a verified provider adapter before treating those predictions as temporally validated.
