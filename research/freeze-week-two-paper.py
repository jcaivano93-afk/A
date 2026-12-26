"""Week 2 opening-learning paper experiment. Reads Week 1 postgame inputs and Week 2 role leads only."""
import json,zipfile,hashlib,statistics,datetime,math,collections
from pathlib import Path
B=Path(__file__).resolve().parent
# Same reference lines as opening test, plus preregistered role-specific reserves/sacks.
MARKETS={'QB':{'passing_yards':225.5,'pass_attempts':31.5,'pass_completions':20.5},
'RB':{'rushing_yards':57.5,'rush_attempts':14.5,'receptions':2.5},'WR':{'receiving_yards':59.5,'receptions':4.5},
'TE':{'receptions':3.5},'K':{'field_goals_made':1.5},'DEF':{'sacks':0.5}}
RESERVES={'RB':{'rushing_yards':24.5,'rush_attempts':6.5,'receptions':1.5},'WR':{'receiving_yards':39.5,'receptions':2.5},'TE':{'receptions':1.5}}
FIELDS={'passing_yards':'passing_yards','pass_attempts':'attempts','pass_completions':'completions','rushing_yards':'rushing_yards','rush_attempts':'carries','receptions':'receptions','receiving_yards':'receiving_yards','field_goals_made':'fg_made','sacks':'def_sacks'}
def n(x):return x if isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) else None
def clamp(x,a,b):return max(a,min(b,x))
def load_inputs():
 records=json.load(open(B/'private-week-one-learning-records.json'))
 teams={}
 for r in records:
  assert hashlib.sha256(r['body'].encode()).hexdigest()==r['sha256']
  d=json.loads(r['body']);assert d['week']==1 and d['kind']=='postgame'
  for t in d['teamLearning']:teams[t['team']]={**t,'sourceHash':r['sha256']}
 with zipfile.ZipFile(B/'private-existing-replay.zip') as z:r=json.load(z.open('report.json'))
 # Only explicit Week 2 pregame-role fields, never candidate outcomes or Week 2 actuals.
 games=[{'game':g['game'],'roleLeads':[{k:p.get(k) for k in ('gsis_id','name','team','position','depth_rank','teamBelongsToMatchup','priorOffensiveSnaps','priorDefensiveSnaps','pregameAvailabilityStatus')}|{'group':group} for group in ('offensivePlayers','defensiveSnapRoleWatch','startingKickerRoleWatch') for p in g['bettingUniverseAudit'][group]]} for g in r['games'] if g['game']['week']==2]
 assert len(teams)==32 and len(games)==16
 return teams,games
def allowance(t,pos,market):
 k=FIELDS[market]
 if pos=='DEF':return n(t['offenseTeamTotals'].get('sacks_suffered'))
 if pos in ('QB','K'):return n(t['opponentOffenseTotals'].get(k))
 return n(t['opponentPositionOffense'].get(pos,{}).get(k))
def opportunity(p,old,pos,market):
 s=old['stats']; sn=old.get('snaps') or {}
 if pos=='QB':return (s.get('attempts') or 0)>=12
 if pos=='K':return (s.get('fg_att') or 0)+(s.get('pat_att') or 0)>0 or (sn.get('st_snaps') or 0)>0
 if pos=='DEF':return (p.get('priorDefensiveSnaps') or 0)>=20
 if pos=='RB' and market in ('rushing_yards','rush_attempts'):return (s.get('carries') or 0)>=3
 return (s.get('targets') or 0)>=2 and (p.get('priorOffensiveSnaps') or 0)>=10
def score_candidate(p,old,pos,market,line,team,opponent,teams):
 v=n(old['stats'].get(FIELDS[market]))
 if v is None or not opportunity(p,old,pos,market):return None
 allowed=allowance(teams[opponent],pos,market)
 peer=[a for t in teams.values() if (a:=allowance(t,pos,market)) is not None]
 med=statistics.median(peer) if peer else None
 # Single-week opponent allowance is a modest contextual factor, not a fitted weight.
 factor=clamp(allowed/med,0.75,1.25) if allowed is not None and med and med>0 else 1.0
 expectation=(line+v*factor)/2
 if expectation==line:return None
 side='over' if expectation>line else 'under'
 # Cap extreme margins to avoid prior outliers; modestly prefer high-volume evidence.
 reliability=1.0
 if pos=='DEF':reliability=.35
 elif pos=='K':reliability=.65
 elif pos=='QB':reliability=.9
 elif market=='receptions' or market=='receiving_yards':reliability=min(1, (old['stats'].get('targets') or 0)/5)
 elif pos=='RB':reliability=min(1,(old['stats'].get('carries') or 0)/10)
 score=min(abs(expectation-line)/max(1,line),.75)*reliability
 return {'player':p['name'],'archiveId':p['gsis_id'],'team':team,'opponent':opponent,'position':pos,'market':market,'threshold':line,'side':side,'score':round(score,8),'projectedReference':round(expectation,3),'priorActual':v,'priorCarries':old['stats'].get('carries'),'priorTargets':old['stats'].get('targets'),'priorAttempts':old['stats'].get('attempts'),'priorSnaps':old.get('snaps'),'opponentWeek1Allowance':allowed,'leagueMedianWeek1Allowance':med,'opponentFactor':factor,'depthRank':p['depth_rank'],'confidence':'relative_low','sourceHashes':[teams[team]['sourceHash'],teams[opponent]['sourceHash']],'availabilityVerified':False}
def pick_team(pool):
 chosen=[];counts=collections.Counter()
 for p in sorted(pool,key=lambda x:(-x['score'],x['player'],x['market'])):
  if counts[p['archiveId']]>=2:continue
  chosen.append(p);counts[p['archiveId']]+=1
  if len(chosen)==10:break
 return chosen
def main():
 teams,games=load_inputs();records=[];issues=[]
 for g in games:
  game=g['game'];away,home=game['matchup'].split(' @ ');pools={away:[],home:[]}
  for p in g['roleLeads']:
   team=p['team'];pos='DEF' if p['group']=='defensiveSnapRoleWatch' else p['position']
   if team not in pools or not p['teamBelongsToMatchup'] or not p['gsis_id'] or pos not in MARKETS:continue
   rank=p['depth_rank']
   if (pos in ('QB','K') and rank!=1) or (pos in ('RB','WR','TE') and (not rank or rank>2)):continue
   old=[x for x in teams[team]['players'] if x['id']==p['gsis_id'] and x['name']==p['name']]
   if len(old)!=1:continue
   opponent=home if team==away else away
   for m,line in (RESERVES[pos] if pos in RESERVES and rank==2 else MARKETS[pos]).items():
    c=score_candidate(p,old[0],pos,m,line,team,opponent,teams)
    if c: pools[team].append(c)
  chosen=pick_team(pools[away])+pick_team(pools[home])
  # When one team's evidence is sparse, fill with remaining eligible opponents,
  # never duplicate a player-market or exceed the same two-market cap.
  already={(p['archiveId'],p['market']) for p in chosen};counts=collections.Counter(p['archiveId'] for p in chosen)
  for c in sorted(pools[away]+pools[home],key=lambda x:(-x['score'],x['player'],x['market'])):
   if len(chosen)>=20:break
   k=(c['archiveId'],c['market'])
   if k in already or counts[c['archiveId']]>=2:continue
   chosen.append(c);already.add(k);counts[c['archiveId']]+=1
  chosen.sort(key=lambda x:(-x['score'],x['player'],x['market']))
  for i,p in enumerate(chosen,1):p['rank']=i
  if len(chosen)<20:issues.append((game['matchup'],len(chosen)))
  d={'schemaVersion':1,'kind':'checkpoint','id':game['gameId']+'-week2-paper-freeze-v1','status':'paper_prediction_frozen_before_grade','week':2,'gameId':game['gameId'],'matchup':game['matchup'],'kickoff':game['kickoff'],'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'policy':'Week 1 observed workload + clipped single-week opponent positional allowance ratio, shrink toward paper threshold, opportunity gate; fixed reserve reference lines and sack 0.5; max two props/player; selection score is not probability','sourceScope':'Week 1 postgame learning only and retrospective Week 2 pregame-role leads; no Week 2 outcomes used','holds':['Illustrative reference lines, no sportsbook lines or authenticated pregame availability','One-week sample, speculative weights, no production adoption'],'poolSizes':{k:len(v) for k,v in pools.items()},'picks':chosen,'topFourRanks':list(range(1,min(4,len(chosen))+1)),'productionEligible':False}
  body=json.dumps(d,separators=(',',':'),ensure_ascii=False)
  records.append({'sha256':hashlib.sha256(body.encode()).hexdigest(),'bytes':len(body.encode()),'body':body})
 (B/'private-week-two-frozen.json').write_text(json.dumps(records,ensure_ascii=False))
 print('games',len(records),'picks',sum(len(json.loads(r['body'])['picks']) for r in records),'top',sum(len(json.loads(r['body'])['topFourRanks']) for r in records),'short',issues)
 print('sides',collections.Counter(p['side'] for r in records for p in json.loads(r['body'])['picks']))
 print('top sides',collections.Counter(p['side'] for r in records for p in json.loads(r['body'])['picks'][:4]))
 for r in records:
  d=json.loads(r['body']);print(d['matchup'],len(d['picks']), ' | '.join(f"{p['player']} {p['side']} {p['threshold']} {p['market']}" for p in d['picks'][:4]))
if __name__=='__main__':main()
