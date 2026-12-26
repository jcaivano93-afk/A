WITH extracted AS (-- Read-only extraction with original record provenance.
WITH q AS (
 SELECT sha256,body::jsonb j FROM research_private.ledger
 WHERE body::jsonb->>'position'='QB' OR body::jsonb->'columns' ?| array['qb','qbAtt','qbCmp','qbYds','qbINT','passingYards','passYds','passAtt','longestPass']
), r AS (
 SELECT sha256,j,a.row,a.ordinality FROM q CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j->'rows')='array' THEN j->'rows' ELSE '[]'::jsonb END) WITH ORDINALITY a(row,ordinality)
)
SELECT sha256,ordinality,j->>'defense' defense,j->'holds' original_holds,row raw_row,
CASE WHEN jsonb_typeof(row)='object' THEN row
 WHEN jsonb_typeof(row)='array' AND jsonb_typeof(j->'columns')='array' THEN
 CASE WHEN jsonb_array_length(row)=jsonb_array_length(j->'columns') AND (SELECT count(DISTINCT v) FROM jsonb_array_elements_text(j->'columns') c(v))=jsonb_array_length(j->'columns')
 THEN (SELECT jsonb_object_agg(c.key,row->(c.i::int-1)) FROM jsonb_array_elements_text(j->'columns') WITH ORDINALITY c(key,i)) END
END normalized_row,false production_eligible FROM r), classified AS (SELECT *, CASE WHEN normalized_row IS NOT NULL THEN 'structurally_mapped' WHEN sha256='9117a83d60ec1e4465aed4f46d61fd1341c40755bc368349891978793616ebb3' THEN 'qb_schema_repair_candidate' WHEN sha256='bf3a2330582bb8022c7665f5596737496c7a918e5ddf44b6eaf0075c799597b0' THEN 'validation_evidence' ELSE 'sack_supporting_evidence' END row_category FROM extracted) SELECT *, CASE WHEN row_category='qb_schema_repair_candidate' THEN (SELECT jsonb_object_agg(k,raw_row->(i::int-1)) FROM unnest(ARRAY['opponent','qb','att','cmp','passYds','passTD','int','passLong','rushAtt','rushYds','rushLong','rushTD','sacks','sackYds']) WITH ORDINALITY a(k,i)) ELSE normalized_row END repaired_candidate FROM classified;
