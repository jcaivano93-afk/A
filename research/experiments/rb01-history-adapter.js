'use strict';
// Research-only adapter. Verification flags must originate in a separate source audit.
const held = reason => ({status:'held',reason,rows:[]});
const id = v => typeof v === 'string' && v.trim().length > 0 && v.trim() === v;
const ts = v => typeof v === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(v) ? Date.parse(v) : NaN;
const count = v => Number.isSafeInteger(v) && v >= 0;
function adaptTeamGame(input) {
  const {target,game,team,evidence,independentTotal:ind,participants,stats} = input || {};
  if (!target || !game || !id(target.gameId) || !id(game.gameId) || !id(team) || !Number.isInteger(target.season) || game.season !== target.season || game.type !== 'REG' || !Number.isInteger(game.week) || game.week < 1 || game.week > 18 || game.gameId === target.gameId || !Array.isArray(game.teams) || game.teams.length !== 2 || new Set(game.teams).size !== 2 || !game.teams.every(id) || !game.teams.includes(team)) return held('invalid_game_identity');
  const cutoff=ts(target.kickoff), kickoff=ts(game.kickoff), final=ts(game.finalAt);
  if (![cutoff,kickoff,final].every(Number.isFinite) || !(kickoff < final && final < cutoff)) return held('invalid_game_timing');
  if (!evidence || !['complete','identityVerified','classificationVerified','participationVerified'].every(k=>evidence[k]===true) || !ind || ind.verified !== true || !id(evidence.sourceId) || !id(ind.sourceId) || evidence.sourceId===ind.sourceId) return held('unverified_sources');
  const a=ts(evidence.observedAt), b=ts(ind.observedAt);
  if (![a,b].every(t=>Number.isFinite(t) && t>=final && t<cutoff)) return held('invalid_source_timing');
  if (!count(ind.teamCarries) || !count(ind.halfbackCarries) || ind.halfbackCarries>ind.teamCarries) return held('invalid_independent_totals');
  if (!Array.isArray(participants) || !participants.length || !Array.isArray(stats)) return held('missing_records');
  const people=new Map(), attempts=new Map();
  for (const p of participants) {
    if (!p || !id(p.playerId) || p.team!==team || !['HB','FB','QB','OTHER'].includes(p.role) || typeof p.played!=='boolean' || people.has(p.playerId)) return held('invalid_participant');
    people.set(p.playerId,p);
  }
  for (const s of stats) {
    if (!s || s.game_id!==game.gameId || s.team!==team || !people.has(s.gsis_id) || attempts.has(s.gsis_id) || !people.get(s.gsis_id).played || !count(s.stats?.rush_attempts)) return held('invalid_stat');
    attempts.set(s.gsis_id,s.stats.rush_attempts);
  }
  let total=0, half=0;
  for (const p of people.values()) {
    if (!p.played) continue;
    if (!attempts.has(p.playerId)) return held('missing_active_stat');
    const n=attempts.get(p.playerId); total+=n; if(p.role==='HB') half+=n;
  }
  if (!count(total) || !count(half) || total!==ind.teamCarries || half!==ind.halfbackCarries) return held('carry_total_mismatch');
  const observedAt=new Date(Math.max(a,b)).toISOString();
  const rows=participants.filter(p=>p.role==='HB').map(p=>({gameId:game.gameId,team,playerId:p.playerId,kickoff:new Date(kickoff).toISOString(),observedAt,played:p.played,playerCarries:p.played?attempts.get(p.playerId):null,teamHalfbackCarries:half,verified:true,sourceIds:[evidence.sourceId,ind.sourceId]}));
  return {status:'ok',teamCarries:total,teamHalfbackCarries:half,rows};
}
module.exports={adaptTeamGame};
