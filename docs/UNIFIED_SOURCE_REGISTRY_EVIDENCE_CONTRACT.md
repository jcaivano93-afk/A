# Unified source-registry evidence contract

This document defines the test-first contract for a category-aware evidence registry. It does not authorize production changes or alter prediction behavior.

## 1. Source policy is category-specific

The registry must not treat one provider as authoritative for every fact.

| Evidence category | Primary evidence roles | Independent cross-check / fallback |
|---|---|---|
| Player identity and profile | ESPN athlete/player records; NFL and official team roster/transaction records | Independent identity checks and roster/depth-chart reconciliation |
| Injury and game availability | NFL.com and official team reports | ESPN injury feed and other verified official evidence |
| Schedule and game identity | NFL official schedule | ESPN schedule as a cross-check |
| Player statistics and play-by-play | ESPN and official NFL records, evaluated by data field | Independently evaluated statistical sources |
| Defensive allowance and matchup aggregates | Validated official/statistical datasets | Independent statistical provider; compare definitions and coverage |
| Weather and field conditions | NOAA/National Weather Service | Official venue information and separately verified weather source |
| Sportsbook market | Direct operator/market page | A second direct operator only when the same market and timestamp are verified |

The registry must record the role of a source for each category. A source trusted for one category is not automatically trusted for another. The normalized manifest and evidence records carry explicit registry and policy versions; trust-policy changes require a version increment. The current policy version is **2**. The policy objects are immutable at runtime. Official team sources must match the target team's verified domain and team code.

The nflverse provider is excluded from trusted evidence. It may not be promoted to a trusted source through a search result, a cached file, a pre-kickoff fetch timestamp, or a matching value. Provider identity must be derived and checked against the actual source URL when older manifests contain only a URL and retrieval time. In particular, the existing `fetch-data.js` feeds for player statistics, play-by-play, snap counts, schedules, weekly rosters, depth charts, injuries, FTN charting, and player identity are nflverse-hosted and must remain explicitly excluded until independently approved replacement sources are ingested and verified. Their retrieval timestamps must not be relabeled as source publication timestamps. The candidate-generation cutoff and injury-refresh validation must enforce this exclusion; a pre-kickoff fetch timestamp is not sufficient to use those feeds. FTN charting is optional context and is omitted from matchup analysis and evidence archives whenever its source is not independently verified.

## 2. Google is a discovery route, not the evidence source

Targeted Google searches may discover or cross-check sources in any evidence category. The registry must preserve:

- discovery provider and query;
- discovery timestamp;
- result title/snippet and result URL;
- actual publisher/source URL and domain;
- whether the original publisher page was fetched and validated.

A Google search result, snippet, Google News RSS item, or Google-hosted result URL alone is not factual evidence. The actual publisher page or direct provider record must be fetched and validated before it can support a fact.

## 3. Every fact carries provenance and timing

Evidence records must preserve, without conflation:

- evidence category and fact/player/team/game identity;
- source ID/provider and source role for that category;
- actual source URL and verified domain;
- raw reported value and normalized value;
- source publication/feed timestamp;
- retrieval/fetch timestamp;
- discovery route, query, and discovery timestamp when applicable;
- verification status, content hash or retained source artifact, and schema/version;
- corroborating sources, conflicts, and review requirement.

A source timestamp and retrieval timestamp are different facts. Neither may silently substitute for the other. The source publication/feed timestamp must not be later than the retrieval timestamp; impossible ordering fails closed. Provider-specific source fields (for example, ESPN's feed timestamp) may be mapped into the canonical source timestamp by an explicit provider adapter, while the original field remains preserved. Raw source values must remain available for audit.

## 4. Pregame timing fails closed

For a target kickoff:

- A valid source timestamp strictly before kickoff is necessary for pregame evidence, subject to source trust and content verification.
- For blind prospective replay, the source must also have been retrieved by kickoff. A page first discovered or fetched after kickoff may be retained as historical context, but it was not available to the model at the cutoff and cannot support that pregame decision.
- A timestamp exactly at kickoff or after kickoff is retrospective only.
- A missing, malformed, or unparseable source timestamp is unverified and cannot support a pregame decision.
- A missing or malformed retrieval timestamp also fails closed for prospective availability.
- The source timestamp must be no later than retrieval, and retrieval must be strictly before kickoff for prospective eligibility.
- Retrieval time must be recorded separately; the system must not fabricate a source timestamp from retrieval time.
- Required feeds must also satisfy their source-specific freshness window at the target kickoff. A pre-kickoff retrieval that is too old is stale and cannot satisfy the model cutoff; the stale feed names must remain visible in the cutoff audit.
- Google News RSS or search-result publication time is discovery metadata. It must not be substituted for the timestamp verified on the original publisher page.

## 5. Verification, conflicts, and fallback

- Search discovery is not verification.
- The original publisher content must actually be fetched; hash the exact response bytes and record the digest and verification state. A digest is an integrity aid, not independent proof of publisher authenticity.
- A source label or domain alone is not proof that the page supports the claimed fact.
- Conflicting trusted sources must be retained together and marked for review; the system must not silently choose one.
- Corroboration must be genuinely independent. Multiple pages from the same publisher/source family do not count as independent confirmation.
- A fallback must be explicitly allowed for that category and recorded with its reason, role, and unavailable primary-source identity.
- A fallback cannot be used while any applicable primary source remains unverified or has not been recorded unavailable.
- A corroborating-only record cannot satisfy a required primary model feed; required feeds must be primary or an explicitly approved fallback.
- If no reliable source is available, or coverage is incomplete, the result is insufficient evidence / unverified. No value may be guessed or silently filled.

## 6. Market evidence is direct

A sportsbook price or line requires a direct operator source identifying the operator, market, line, price, and observation timestamp. A Google snippet or third-party summary alone cannot support a sportsbook-specific price or a value claim.

## 7. Integrity is not authenticity

A SHA-256 digest can detect changes to retained content or normalized manifests. A digest of normalized metadata alone does not independently prove that the source originated from the claimed publisher. Where source authenticity matters, retain the fetched source artifact or another independently verifiable record.

## 8. Scope and safety

This is a test-first contract. It does not change prediction weights, prop eligibility, rankings, recommendations, historical grades, or production behavior. Contract tests must run in the full correctness suite and must not be weakened to obtain a passing check.
