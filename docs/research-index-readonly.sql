-- Read-only derived research index. Run with authorized database access.
-- Original records remain immutable; no production eligibility inferred.
SELECT sha256, stored_at, bytes,
 body::jsonb->>'kind' AS kind,
 body::jsonb->'season' AS season,
 body::jsonb->'week' AS week,
 body::jsonb->'defense' AS defense,
 body::jsonb->'position' AS position,
 body::jsonb->'player' AS player,
 body::jsonb->>'status' AS original_status,
 body::jsonb->'holds' AS original_holds,
 CASE WHEN body::jsonb->>'status' IS NULL THEN 'unknown'
 WHEN body::jsonb->>'status' ~* 'held|hold|provisional|partial|pending|failed' THEN 'restricted'
 ELSE 'review_required' END AS classification,
 false AS production_eligible
FROM research_private.ledger
ORDER BY sha256;
