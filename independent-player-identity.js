'use strict';
const TEAM_ALIASES={LA:'LAR',STL:'LAR',WSH:'WAS',JAC:'JAX',OAK:'LV',SD:'LAC',ARZ:'ARI'};
const TEAM_NAMES=require('./player-adjudication').TEAM_NAMES;
function canonicalTeam(v){const t=String(v||'').trim().toUpperCase();if(TEAM_ALIASES[t])return TEAM_ALIASES[t];if(TEAM_NAMES[t])return t;const n=normalizeName(v);for(const [code,names] of Object.entries(TEAM_NAMES))if((names||[]).some(name=>normalizeName(name)===n))return code;return t;}
function normalizeName(v){return String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[\u200B-\u200D\uFEFF]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\b(jr|sr|ii|iii|iv)\b/g,' ').replace(/\s+/g,' ').trim();}
function normalizeDob(v){const m=String(v||'').trim().match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);if(!m)return null;const d=new Date(m[1]+'T00:00:00.000Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===m[1]?m[1]:null;}
function identityTuple(r){return{name:normalizeName(r?.name||r?.full_name||r?.display_name||r?.fullName),dob:normalizeDob(r?.dateOfBirth||r?.birthDate||r?.birth_date||r?.dob),team:canonicalTeam(r?.team||r?.teamAbbreviation||r?.team_abbreviation||r?.latest_team||r?.club),gsisId:String(r?.gsis_id||r?.gsisId||'').trim()};}
function tupleKey(t){return t.name&&t.dob&&t.team?t.name+'|'+t.dob+'|'+t.team:null;}
function resolveIndependentPlayerIdentity({gsisId,nflProfiles=[],espnRosterRows=[],gsisRecords=[]}={}) {
 const id=String(gsisId||'').trim(), unresolved=(reason,detail={})=>({status:'unresolved',eligible:false,reason,gsisId:id||null,...detail});
 if(!id)return unresolved('missing_gsis_id');
 if(!Array.isArray(nflProfiles)||!Array.isArray(espnRosterRows)||!Array.isArray(gsisRecords))return unresolved('identity_sources_malformed');
 const gsisMatches=gsisRecords.filter(r=>String(r?.gsis_id||r?.gsisId||'').trim()===id);
 if(gsisMatches.length!==1)return unresolved(gsisMatches.length?'ambiguous_gsis_record':'missing_gsis_record');
 const gsis=identityTuple(gsisMatches[0]),key=tupleKey(gsis);
 if(!key)return unresolved('gsis_record_missing_name_dob_or_team');
 const nflMatches=nflProfiles.filter(r=>tupleKey(identityTuple(r))===key);
 if(nflMatches.length!==1)return unresolved(nflMatches.length?'ambiguous_nfl_profile_identity':'nfl_profile_identity_mismatch_or_missing',{candidateCount:nflMatches.length});
 const espnMatches=espnRosterRows.filter(r=>tupleKey(identityTuple(r))===key);
 if(espnMatches.length!==1)return unresolved(espnMatches.length?'ambiguous_espn_roster_identity':'espn_roster_identity_mismatch_or_missing',{candidateCount:espnMatches.length});
 const espnId=String(espnMatches[0]?.espn_id||espnMatches[0]?.espnId||espnMatches[0]?.id||'').trim();
 const nflUrl=String(nflMatches[0]?.sourceUrl||nflMatches[0]?.url||'').trim(),espnUrl=String(espnMatches[0]?.sourceUrl||espnMatches[0]?.source_url||'').trim();
 const gsisProvenance=gsisMatches[0]?.source||gsisMatches[0]?.source_provenance||null;
 let gsisUrl=null;try{gsisUrl=new URL(gsisProvenance?.url||'');}catch{}
 if(!espnId)return unresolved('missing_espn_athlete_id');
 if(!/^https:\/\/(?:www\.)?nfl\.com\/players\//i.test(nflUrl)||!/^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/football\/nfl\/teams\/\d+\/roster\?limit=500$/i.test(espnUrl)||
    gsisUrl?.protocol!=='https:'||!Number.isFinite(Date.parse(gsisProvenance?.fetchedAt||'')))return unresolved('identity_source_provenance_missing_or_invalid');
 return{status:'verified',eligible:true,reason:'unique_name_dob_team_match_across_nfl_espn_and_gsis',gsisId:id,espnId,name:gsis.name,dateOfBirth:gsis.dob,team:gsis.team,matchedBy:'exact_normalized_name_date_of_birth_and_team',sources:{
  nfl:{source:'NFL.com player profile',url:nflUrl,fetchedAt:nflMatches[0]?.fetchedAt||null,sha256:nflMatches[0]?.profileSha256||null,bytes:nflMatches[0]?.profileBytes||null,rosterUrl:nflMatches[0]?.rosterUrl||null,rosterFetchedAt:nflMatches[0]?.rosterFetchedAt||null,rosterSha256:nflMatches[0]?.rosterSha256||null,rosterBytes:nflMatches[0]?.rosterBytes||null},
  espn:{source:'ESPN NFL team roster API',url:espnUrl,fetchedAt:espnMatches[0]?.fetchedAt||null,sourceTimestamp:espnMatches[0]?.sourceTimestamp||null,espnId},
  gsis:{source:'existing GSIS player registry',provenance:gsisMatches[0]?.source||gsisMatches[0]?.source_provenance||null,name:gsisMatches[0]?.name||gsisMatches[0]?.full_name||gsisMatches[0]?.display_name||null,dateOfBirth:gsisMatches[0]?.birth_date||gsisMatches[0]?.birthDate||gsisMatches[0]?.dateOfBirth||null,team:gsisMatches[0]?.latest_team||gsisMatches[0]?.team||gsisMatches[0]?.club||null}}};
}
module.exports={canonicalTeam,normalizeName,normalizeDob,identityTuple,resolveIndependentPlayerIdentity};
