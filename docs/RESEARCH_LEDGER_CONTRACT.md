# Research ledger contract (proposed, 2026-12-22)

Extends RESEARCH_SPEC.md; does not change production eligibility or weights.

## Record classes
- Recovered research: original source locator, original timestamp if known, recovery timestamp, exact quotation or clearly labeled summary, verification status. Never promote to authenticated pregame evidence merely because it describes a pregame claim.
- Live pregame: exact game/player identity, market, threshold, side, price/source if known, cutoff, capture time, model version, supporting and opposing evidence, source digests, sample counts. Capture and durable storage must precede kickoff.
- Halftime: separate phase, observed game state, market timestamp, original pregame reference; never overwrite pregame.
- Postgame: append actual, participation, settlement rule, grade, source, and diagnostic hypotheses; link to original record.
- Corrections: append superseding record; preserve original bytes.

Use private content-addressed storage for raw chats/screenshots and evidence; no private chat content in this public repository. Missing evidence remains unknown. Verify byte counts and SHA-256 on independent readback. A digest alone does not authenticate original timing.

## Expanded research scope
QB passing yards, TDs, completions, attempts, interceptions, longest completion, rushing yards, attempts, longest rush; RB rushing/receiving yards, attempts, receptions, longest rush/reception, combined yards; WR/TE receiving yards, receptions, longest reception; offensive TD markets; K field goals made; defensive sacks only. No return markets. Audit RB1/RB2 separately. Existing active catalog remains unchanged until market-specific correctness tests pass.

## Experiment gates
Weeks 1–10 development, 11–14 existing retrospective holdout (not a fresh unseen holdout); Week 15 diagnostic only; future games prospective. Compare identical eligible records, exact thresholds and cutoffs; report missingness, pushes, directional counts, matched hit rates and uncertainty. Reference thresholds are not sportsbook lines. No tuning on evaluation outcomes.
RB01: incremental prior carry share and RB1/RB2 workload evidence for rush attempts.
RB02: incremental opponent-adjusted rushing allowance for rushing yards.
RB03: incremental targets and receiving workload for RB receiving markets.
QB01: pressure and coverage; WR01: target opportunity and coverage; TE01: personnel and opportunity; DEF01: sacks versus protection; BIAS01: directional bias.
Predefine features, thresholds and evaluation before execution; preserve baseline. No promotion without reproducible improvement and prospective validation.

## Acceptance gates
Reject missing or post-cutoff evidence for live freeze; prevent overwrite; separate phase and provenance classes; verify independent storage readback; preserve unresolved identities and markets; ensure no retrospective record can enter authenticated prediction counts. Verify exact input file hashes before replay. Implementation and experiment execution remain pending.
