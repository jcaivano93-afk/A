-- Read-only extraction with original record provenance.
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
END normalized_row,false production_eligible FROM r;
