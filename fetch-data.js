'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { parse } = require('csv-parse/sync');
const SEASON = Number(process.env.NFL_SEASON || 2026);
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const URLS = {
  stats_player: `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${SEASON}.csv.gz`,
  pbp: `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_${SEASON}.csv.gz`,
  snap_counts: `https://github.com/nflverse/nflverse-data/releases/download/snap_counts/snap_counts_${SEASON}.csv.gz`,
  schedules: 'https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv.gz',
  weekly_rosters: `https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_${SEASON}.csv.gz`,
  depth_charts: `https://github.com/nflverse/nflverse-data/releases/download/depth_charts/depth_charts_${SEASON}.csv.gz`,
  injuries: `https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_${SEASON}.csv.gz`,
  ftn_charting: `https://github.com/nflverse/nflverse-data/releases/download/ftn_charting/ftn_charting_${SEASON}.csv`,
  players: 'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv.gz',
};
const PBP_FIELDS = ['game_id','season','season_type','week','play_id','posteam','defteam','play_type','touchdown','rush_touchdown','pass_touchdown','runner_player_id','rusher_player_id','receiver_player_id','passer_player_id','pass_attempt','rush_attempt','qb_kneel','no_play','two_point_attempt','complete_pass','yards_gained','receiving_yards','lateral_reception','lateral_receiver_player_id','lateral_receiving_yards','yardline_100'];
const FTN_FIELDS = ['game_id','season','week','play_id','coverage_scheme','defender_id'];
const PLAYER_FIELDS = ['gsis_id','espn_id','pfr_id','display_name','short_name','position','latest_team'];
// 2026 nflverse depth charts are timestamped snapshots (dt), not week-keyed rows.
const DEPTH_FIELDS = ['dt','team','player_name','espn_id','gsis_id','pos_grp_id','pos_grp','pos_id','pos_name','pos_abb','pos_slot','pos_rank'];
function selectFields(row, fields) { const out = {}; for (const k of fields) if (row[k] !== undefined) out[k] = row[k]; return out; }
function seasonRows(rows) { return rows.filter(r => r.season == null || Number(r.season) === SEASON); }
const REQUIRED_FIELDS = {
  "stats_player": [
    "player_id",
    "game_id",
    "season",
    "week",
    "season_type",
    "team",
    "position",
    "completions",
    "attempts",
    "passing_yards",
    "passing_tds",
    "passing_interceptions",
    "sacks_suffered",
    "carries",
    "rushing_yards",
    "receptions",
    "targets",
    "receiving_yards",
    "def_sacks",
    "fg_made",
    "fg_att"
  ],
  "pbp": [
    "game_id",
    "season_type",
    "week",
    "play_id",
    "posteam",
    "defteam",
    "play_type",
    "rusher_player_id",
    "passer_player_id",
    "rush_attempt",
    "qb_kneel",
    "two_point_attempt",
    "receiver_player_id",
    "complete_pass",
    "yards_gained",
    "receiving_yards"
  ],
  "schedules": [
    "game_id",
    "season",
    "game_type",
    "week",
    "gameday",
    "home_team",
    "away_team"
  ],
  "players": ["gsis_id", "pfr_id"],
  "weekly_rosters": ["season", "week", "team", "gsis_id", "status"],
  "injuries": ["season", "week", "team", "gsis_id", "report_status", "practice_status"],
  "snap_counts": [
    "game_id", "week", "pfr_player_id", "position", "team",
    "offense_snaps", "offense_pct", "defense_snaps", "defense_pct", "st_snaps", "st_pct"
  ]
};
function validateSchema(name, rows) {
  const required = REQUIRED_FIELDS[name];
  if (!rows.length) return;
  const columns = new Set(Object.keys(rows[0]));
  const missing = (required || []).filter(field => !columns.has(field));
  if (missing.length) throw new Error(`${name} source schema is missing required columns: ${missing.join(', ')}`);
  if (name === 'depth_charts') {
    const hasAny = fields => fields.some(field => columns.has(field));
    const missingGroups = [];
    if (!columns.has('dt')) missingGroups.push('dt');
    if (!hasAny(['gsis_id','player_gsis_id'])) missingGroups.push('gsis_id or player_gsis_id');
    if (!hasAny(['pos_abb','position'])) missingGroups.push('pos_abb or position');
    if (!hasAny(['pos_rank','depth_team','depth_rank','rank'])) missingGroups.push('pos_rank/depth_team/depth_rank/rank');
    if (!columns.has('team')) missingGroups.push('team');
    const invalidTimestamp = rows.find(row => !row.dt || !Number.isFinite(Date.parse(row.dt)));
    if (invalidTimestamp) missingGroups.push('valid ISO8601 dt values');
    if (missingGroups.length) throw new Error(`depth_charts source schema is missing required fields: ${missingGroups.join(', ')}`);
  }
}
function compact(name, rows) {
  let out = seasonRows(rows);
  if (name === 'pbp') out = out.filter(r => r.season_type === 'REG').map(r => selectFields(r, PBP_FIELDS));
  if (name === 'ftn_charting') out = out.filter(r => r.season_type == null || r.season_type === 'REG').map(r => selectFields(r, FTN_FIELDS));
  if (name === 'schedules') out = out.filter(r => Number(r.season) === SEASON && ['REG','POST'].includes(r.game_type)).map(r => ({ ...r, season_type: r.game_type, week: Number(r.week) }));
  if (name === 'players') out = out.map(r => selectFields(r, PLAYER_FIELDS));
  if (name === 'depth_charts') out = out.map(r => selectFields(r, DEPTH_FIELDS));
  return out;
}
async function resolveUpstreamProvenance(url, assetName, contentSha256) {
  const releaseMatch = url.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/(.+)$/);
  if (releaseMatch) {
    const [, owner, repository, rawTag, rawName] = releaseMatch;
    const tag = decodeURIComponent(rawTag), filename = decodeURIComponent(rawName);
    try {
      const apiUrl = `https://api.github.com/repos/${owner}/${repository}/releases/tags/${encodeURIComponent(tag)}`;
      const response = await fetch(apiUrl, {
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Gridiron-Edge-temporal-provenance' },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`release metadata HTTP ${response.status}`);
      const release = await response.json();
      const asset = (release.assets || []).find(item => item.name === filename);
      if (!asset) throw new Error(`release asset ${filename} not found`);
      const digest = String(asset.digest || '').replace(/^sha256:/i, '').toLowerCase();
      const digestMatches = Boolean(digest) && digest === contentSha256;
      const timestamps = [release.published_at, asset.created_at, asset.updated_at].map(value => value ? Date.parse(value) : NaN);
      const timestampsValid = timestamps.every(Number.isFinite);
      const upstreamAvailableAt = timestampsValid ? new Date(Math.max(...timestamps)).toISOString() : null;
      return {
        provider: 'github_release_asset', status: timestampsValid && digestMatches ? 'verified' : 'unverified',
        releaseUrl: release.html_url || null, releaseTag: release.tag_name || tag,
        releasePublishedAt: release.published_at || null, releaseImmutable: release.immutable === true,
        assetId: asset.id || null, assetName: asset.name, assetCreatedAt: asset.created_at || null,
        assetUpdatedAt: asset.updated_at || null, assetDigest: asset.digest || null,
        digestMatches, upstreamAvailableAt,
        reason: !timestampsValid ? 'release or asset publication timestamps are incomplete'
          : !digestMatches ? 'GitHub asset SHA-256 digest is missing or does not match downloaded bytes' : null,
      };
    } catch (error) {
      return { provider: 'github_release_asset', status: 'unverified', digestMatches: false,
        upstreamAvailableAt: null, reason: String(error.message || error) };
    }
  }
  if (/^https:\/\/raw\.githubusercontent\.com\//.test(url)) {
    return { provider: 'github_raw_file', status: 'unverified', digestMatches: false,
      upstreamAvailableAt: null, reason: 'raw branch URL has no immutable historical publication timestamp; commit date alone is not proof of branch availability' };
  }
  return { provider: 'unknown', status: 'unverified', digestMatches: false,
    upstreamAvailableAt: null, reason: 'provider-specific upstream version and publication evidence is not implemented' };
}
async function fetchOne(name, url) {
  console.log(`Fetching ${name} from ${url}`);
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const retrievedAt = new Date().toISOString();
      const downloaded = Buffer.from(await resp.arrayBuffer());
      const contentSha256 = crypto.createHash('sha256').update(downloaded).digest('hex');
      const upstreamEvidence = await resolveUpstreamProvenance(url, path.basename(url), contentSha256);
      let buf = downloaded;
      if (url.endsWith('.gz')) buf = zlib.gunzipSync(buf);
      const rows = parse(buf.toString('utf8'), { columns: true, skip_empty_lines: true, relax_quoted_strings: true, bom: true, relax_column_count: true });
      validateSchema(name, rows);
      const kept = compact(name, rows);
      if (!kept.length) throw new Error('download parsed but produced zero usable rows');
      const file = path.join(DATA_DIR, name + '.json');
      fs.writeFileSync(file, JSON.stringify(kept));
      const stat = fs.statSync(file);
      console.log(`  OK ${kept.length} rows, ${(stat.size / 1024 / 1024).toFixed(2)} MB; upstream provenance ${upstreamEvidence.status}`);
      return {
        rows: kept.length, bytes: stat.size, url, fetchedAt: retrievedAt,
        dataPeriod: { season: SEASON, weeks: Array.from(new Set(kept.map(row => Number(row.week)).filter(Number.isFinite))).sort((a, b) => a - b) },
        contentSha256, upstreamAvailableAt: upstreamEvidence.upstreamAvailableAt,
        upstreamEvidence, resolvedUrl: resp.url || url,
      };
    } catch (e) {
      lastError = e; console.error(`  attempt ${attempt}/3 failed: ${e.message}`);
      if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 1500));
    }
  }
  throw new Error(`${name} failed after 3 attempts: ${lastError?.message || 'unknown error'}`);
}
async function main() {
  const requested = process.argv.slice(2), names = requested.length ? requested : Object.keys(URLS);
  let previous = { sources: {} };
  try { previous = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'manifest.json'), 'utf8')); } catch (_) {}
  const manifest = { season: SEASON, startedAt: new Date().toISOString(), sources: { ...(previous.sources || {}) } }, failures = [];
  for (const name of names) {
    if (!URLS[name]) { failures.push(`${name}: unknown dataset`); continue; }
    try { manifest.sources[name] = await fetchOne(name, URLS[name]); } catch (e) { failures.push(e.message); }
  }
  manifest.finishedAt = new Date().toISOString(); manifest.ok = failures.length === 0; manifest.failures = failures;
  fs.writeFileSync(path.join(DATA_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  if (failures.length) { console.error('\nDATA FETCH FAILED:\n' + failures.join('\n')); process.exitCode = 1; }
  else console.log(`\nAll ${names.length} datasets fetched and validated for ${SEASON}.`);
}

if (require.main === module) {
  main().catch(error => { console.error('Data fetch failed:', error); process.exitCode = 1; });
}

module.exports = { validateSchema, REQUIRED_FIELDS, compact, PBP_FIELDS, URLS, resolveUpstreamProvenance };
