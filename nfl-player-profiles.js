'use strict';
const Adjudication=require('./player-adjudication');
const Identity=require('./independent-player-identity');
const NFL_ORIGIN='https://www.nfl.com';
function teamCodeForName(v){const n=Identity.normalizeName(v);for(const [code,names] of Object.entries(Adjudication.TEAM_NAMES||{}))if((names||[]).some(x=>Identity.normalizeName(x)===n))return code;return null;}
function decodeHtml(v){return String(v||'').replace(/&amp;/gi,'&').replace(/&#39;|&apos;/gi,"'").replace(/&quot;/gi,'"').replace(/&nbsp;/gi,' ').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)));}
function stripTags(v){return decodeHtml(String(v||'').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();}
function parseRosterProfileLink({html,team,teamName,playerName}={}) {
 const source=String(html||''),expectedTeam=String(team||'').toUpperCase(),expectedName=Identity.normalizeName(playerName);
 const title=stripTags(source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'');
 if(!expectedTeam||!expectedName||!title.toLowerCase().includes('roster')||!Identity.normalizeName(title).includes(Identity.normalizeName(teamName)))throw new Error('NFL.com team roster page does not verify the requested team and roster context.');
 const matches=[];
 for(const m of source.matchAll(/<a\b([^>]*href\s*=\s*(["'])(.*?)\2[^>]*)>([\s\S]*?)<\/a>/gi)){
  if(Identity.normalizeName(stripTags(m[4]))!==expectedName)continue;
  let u;try{u=new URL(decodeHtml(m[3]),NFL_ORIGIN);}catch{continue;}
  if(u.protocol==='https:'&&['nfl.com','www.nfl.com'].includes(u.hostname.toLowerCase())&&/^\/players\/[^/]+\/?$/i.test(u.pathname))matches.push({name:stripTags(m[4]),url:u.toString()});
 }
 if(matches.length!==1)throw new Error(matches.length?'NFL.com roster has an ambiguous player-profile link.':'NFL.com roster has no exact player-profile link.');
 return{...matches[0],team:expectedTeam,rosterUrl:NFL_ORIGIN+'/teams/'+String(teamName).toLowerCase().replace(/[^a-z0-9]+/g,'-')+'/roster'};
}
function collectJsonLd(v,out=[]){if(!v||typeof v!=='object')return out;if(Array.isArray(v)){for(const x of v)collectJsonLd(x,out);return out;}out.push(v);for(const x of Object.values(v))if(x&&typeof x==='object')collectJsonLd(x,out);return out;}
function parseNflPlayerProfile({html,sourceUrl,expectedTeam,fetchedAt}={}) {
 const scripts=[];for(const m of String(html||'').matchAll(/<script\b[^>]*type\s*=\s*(["'])application\/ld\+json\1[^>]*>([\s\S]*?)<\/script>/gi)){try{scripts.push(JSON.parse(m[2]));}catch{}}
 const people=[];for(const o of scripts.flatMap(v=>collectJsonLd(v))){const types=Array.isArray(o['@type'])?o['@type']:[o['@type']];if(!types.includes('SportsTeam'))continue;for(const role of(Array.isArray(o.member)?o.member:[o.member])){const p=role?.member||role,pt=Array.isArray(p?.['@type'])?p['@type']:[p?.['@type']];if(pt.includes('Person'))people.push({person:p,teamName:o.name});}}
 if(people.length!==1)throw new Error(people.length?'NFL.com player profile contains ambiguous structured player identities.':'NFL.com player profile lacks structured player identity.');
 const {person,teamName}=people[0],name=String(person.name||'').trim(),birthDate=Identity.normalizeDob(person.birthDate),team=teamCodeForName(teamName);let u;try{u=new URL(sourceUrl||'');}catch{}
 if(!name||!birthDate||!team||team!==String(expectedTeam||'').toUpperCase()||u?.protocol!=='https:'||!['nfl.com','www.nfl.com'].includes(u.hostname.toLowerCase())||!/^\/players\/[^/]+\/?$/i.test(u.pathname)||!Number.isFinite(Date.parse(fetchedAt||'')))throw new Error('NFL.com profile identity is missing DOB, has a team conflict, or has invalid provenance.');
 return{name,birthDate,team,source:'NFL.com player profile',sourceUrl:u.toString(),fetchedAt};
}
async function fetchNflPlayerProfile({team,teamName,playerName,fetchImpl=fetch,now=()=>new Date()}={}) {
 const slug=String(teamName||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');if(!slug||!team||!playerName)throw new Error('NFL.com profile lookup requires team, team name and player name.');
 const rosterUrl=NFL_ORIGIN+'/teams/'+slug+'/roster',rr=await fetchImpl(rosterUrl,{signal:AbortSignal.timeout(15000)});if(!rr.ok)throw new Error('NFL.com '+team+' roster HTTP '+rr.status+'.');
 const rb=Buffer.from(await rr.arrayBuffer()),rosterFetchedAt=now().toISOString(),link=parseRosterProfileLink({html:rb.toString('utf8'),team,teamName,playerName});
 const pr=await fetchImpl(link.url,{signal:AbortSignal.timeout(15000)});if(!pr.ok)throw new Error('NFL.com player profile HTTP '+pr.status+'.');
 const pb=Buffer.from(await pr.arrayBuffer()),fetchedAt=now().toISOString(),identity=parseNflPlayerProfile({html:pb.toString('utf8'),sourceUrl:pr.url||link.url,expectedTeam:team,fetchedAt});
 if(Identity.normalizeName(identity.name)!==Identity.normalizeName(playerName))throw new Error('NFL.com profile name conflicts with the requested GSIS player identity.');
 const crypto=require('crypto');return{...identity,rosterUrl,rosterFetchedAt,rosterSha256:crypto.createHash('sha256').update(rb).digest('hex'),rosterBytes:rb.length,profileSha256:crypto.createHash('sha256').update(pb).digest('hex'),profileBytes:pb.length};
}
module.exports={NFL_ORIGIN,teamCodeForName,parseRosterProfileLink,parseNflPlayerProfile,fetchNflPlayerProfile};
