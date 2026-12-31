# Recursive ledger depth audit

2026-12-31. Array indices normalized; dynamic object keys not normalized. Depth counts are structural, not unique metrics. No data values exported. Mixed archive, no direct prediction access.

| Depth | Occurrences | Distinct paths | Containers |
|---:|---:|---:|---:|
| 0 | 1840 | 1 | 1840 |
| 1 | 21475 | 833 | 5433 |
| 2 | 79491 | 1834 | 66453 |
| 3 | 779388 | 4912 | 51024 |
| 4 | 323217 | 5398 | 31384 |
| 5 | 160051 | 2267 | 41255 |
| 6 | 336771 | 3025 | 2942 |
| 7 | 17504 | 1604 | 3461 |
| 8 | 25083 | 1362 | 828 |
| 9 | 4072 | 305 | 726 |
| 10 | 4896 | 305 | 416 |
| 11 | 2027 | 90 | 190 |
| 12 | 826 | 51 | 120 |
| 13 | 808 | 7 | 12 |
| 14 | 26 | 1 | 0 |

Reproduce with read-only SQL:
```sql
with recursive w as (select ''::text path,body::jsonb j,0 d from research_private.ledger union all select w.path||case when jsonb_typeof(w.j)='array' then '[]' else '.'||e.k end,e.v,w.d+1 from w cross join lateral (select key k,value v from jsonb_each(case when jsonb_typeof(w.j)='object' then w.j else '{}'::jsonb end) union all select '',value from jsonb_array_elements(case when jsonb_typeof(w.j)='array' then w.j else '[]'::jsonb end)) e where w.d<32) select d,count(*) occurrences,count(distinct path) paths,count(*) filter(where jsonb_typeof(j) in ('object','array')) containers from w group by d order by d
```
For detailed path inventory replace final SELECT with `select d,path,jsonb_typeof(j) type,count(*) n from w group by 1,2,3 order by 1,2,3`; paginate by depth and path. No experiment execution authorized.