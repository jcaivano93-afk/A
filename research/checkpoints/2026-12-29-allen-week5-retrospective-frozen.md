# Week 5 BUF–LAR: Josh Allen retrospective research freeze

Recorded 2026-12-29. Twelve archived market rows; capture 2026-10-12 23:40:37 UTC, scheduled start 2026-10-13 00:15:00 UTC. Actual first play not independently confirmed. Raw market prices and thresholds remain private.

## Inputs and rule
Five prior player appearances (including the previous postseason), four current-season appearances, four opponent QB game totals. Use game totals rather than treating individual relief quarterbacks as full games. Exploratory signal only if the same side meets 3/5, 3/4 and 3/4 respectively. Otherwise hold. TD markets require settlement-compatible scoring type/order evidence. No validated probability or production logic change.

## Results
Nine numerical markets evaluated; two under signals (completions and rushing yards), seven held. Three touchdown markets held. Total 12/12 reviewed, 2 signals, 10 holds.
Prior outcome exposure is documented in commit 5f9ba3d93ce43e856be8599593c9329a8efb0101; this is NOT a blind replay or original pregame prediction. Target outcome was not an input to the recorded rule. No grading performed here.

## Preservation
Private Supabase source_files archive: derived-allen-week5-retrospective-frozen-2026-12-29.csv
SHA-256: b5b05ac53eeae60db599030cad978ce156cf69abfe563d9aad8cebc5dff28451
12 data rows, 19 columns, 18,215 bytes. Independent SQL readback matched original CSV byte-for-byte and recomputed SHA-256 matched.
Sources: Allen 8276f63fc0e0afbedf790b2d688e9e9e4830f98b and 479a01941fb10ed797a0972cba10062e4598cae6; Rams 1955f1c97660dbc3b394ea71f9c2e82d7bf0d5ea; inactives cf764b9bc1f8244c2722f611478aa33334cbd2e4; prior NGS checkpoint 83bb7b8a314b0bf758c7e0530ed2f88337e4076c (not reverified here).

Next: same research procedure for Matthew Stafford before grading either QB. Preserve as retrospective/nonblind.
