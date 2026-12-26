'use strict';
// Archive candidate linkage only; not official identity certification.
const QB_STATS={cmp:7,att:6,passYds:8,td:9,int:10,rushAtt:12,rushYds:13,longPass:11,longRush:14};
const GAME_SCOPES=new Set(['qb_game','qb_usage','qb_defense_game','qb_defense_blitz_game','rb_usage','rb_receiving_game','rb_rushing_game','te_receiving_game','te_defense_game','kicking_game','kicking_defense_game','defensive_sacks_game']);
function reconcileMatchupIdentities(observations,archive){
 const games=archive.games??[], players=archive.identities??[];
 const qb=(archive.qbRows??[]).map(l=>l.split(','));
 return observations.map(o=>{
  let gameCandidates=[];
  // Team in defense scopes is the defending team; a game match is symmetric.
  if(GAME_SCOPES.has(o.scope)&&o.team&&Number(o.season)===2026&&(o.week!=null||o.opponent)){
   gameCandidates=[...new Set(games.filter(g=>{
    if(!/^2026_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(g.game_id))return false;
    if(g.offense!==o.team&&g.defense!==o.team)return false;
    if(o.week!=null&&Number(g.week)!==Number(o.week))return false;
    if(o.opponent&& (g.offense===o.team?g.defense:g.offense)!==o.opponent)return false;
    return true;
   }).map(g=>g.game_id))];
  }
  const archivedGameId=gameCandidates.length===1?gameCandidates[0]:null;
  const identityCandidates=['qb_game','qb_usage'].includes(o.scope)?players.filter(p=>p.name===o.player&&/^00-\d{7}$/.test(p.gsis)&&p.espn&&p.dob):[];
  let candidateGsisId=null,comparison=null;
  if(archivedGameId&&identityCandidates.length===1){
   const p=identityCandidates[0];
   const matches=qb.filter(r=>r[0]===archivedGameId&&r[3]===o.team&&r[4]===p.gsis);
   if(matches.length===1){
    candidateGsisId=p.gsis;
    const idx=QB_STATS[o.metric];
    if(o.scope==='qb_game'&&idx!==undefined&&o.value!==null){
     const raw=matches[0][idx],v=typeof raw==='string'&&raw.trim()!==''?Number(raw):NaN;
     if(Number.isFinite(v))comparison={status:o.value===v?'match':'difference',archiveValue:v,recoveredValue:o.value};
    }
   }
  }
  return {...o,archivedGameId,candidateGsisId,gameCandidates,identityEvidence:candidateGsisId?archive.sourceHashes?.identity:null,gameEvidence:archivedGameId?archive.sourceHashes?.qbArchive:null,comparison,identityStatus:candidateGsisId?'archive_candidate_linked':'unverified',productionEligible:false};
 });
}
module.exports={reconcileMatchupIdentities};
