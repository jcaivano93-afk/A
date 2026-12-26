"""Retrospective research-only experiment: rebuild candidates; freeze each week before reading its outcomes.
Fixed v2 rules derived from the completed v1 diagnostic; not an independent holdout.
"""
import json, zipfile, hashlib, statistics as st, collections as C, math, csv, io
from pathlib import Path
B=Path(__file__).resolve().parent
OUT=B/'private-confidence-replay-v2'; OUT.mkdir(exist_ok=True)
MARKETS={'QB':{'passing_yards':225.5,'pass_attempts':31.5,'pass_completions':20.5},
'RB':{'rushing_yards':57.5,'rush_attempts':14.5,'receptions':2.5,'receiving_yards':19.5},
'WR':{'receiving_yards':59.5,'receptions':4.5},'TE':{'receptions':3.5,'receiving_yards':32.5},
'K':{'field_goals_made':1.5},'DEF':{'sacks':.5}}
RESERVES={'RB':{'rushing_yards':24.5,'rush_attempts':6.5,'receptions':1.5,'receiving_yards':12.5},
'WR':{'receiving_yards':39.5,'receptions':2.5},'TE':{'receptions':1.5,'receiving_yards':19.5}}
FIELDS={'passing_yards':'passing_yards','pass_attempts':'attempts','pass_completions':'completions','rushing_yards':'rushing_yards','rush_attempts':'carries','receptions':'receptions','receiving_yards':'receiving_yards','field_goals_made':'fg_made','sacks':'def_sacks'}
VOLUME={'passing_yards':'attempts','pass_completions':'attempts','pass_attempts':'attempts','rushing_yards':'carries','rush_attempts':'carries','receptions':'targets','receiving_yards':'targets','field_goals_made':'fg_att','sacks':None}
ROLE_FIELDS=('gsis_id','name','team','position','depth_rank','teamBelongsToMatchup','pregameAvailabilityStatus')
POLICY={'weights':{'historical_support':.30,'stressed_support':.35,'prior_market_side':.20,'opponent_context':.10,'volume_stability':.05},'stress':'20% adverse workload vs median, also evaluate observed lower/upper quartile; scale historical efficiency with each adverse workload; yard props also require 5-yard line clearance; count props 1-unit clearance','sacks_top_four':False,'max_player_props':2,'max_top_market':2,'week1':'role-only opening hypotheses, no historical data, all low evidence','reference_lines':'fixed, not sportsbook; RB/TE receiving yards added, no longest stats in archive','availability':'exclude reported out/doubtful; questionable marked down; all availability unverified','no_fit':'fixed weights, no tuning to v2 outcomes'}
def h(x):return hashlib.sha256(x).hexdigest()
def dump(p,obj):
 b=json.dumps(obj,separators=(',',':'),ensure_ascii=False).encode();p.write_bytes(b);return h(b)
def mean(x):return st.mean(x) if x else None
def isnum(x):return isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x)
def clamp(x,a,b):return max(a,min(b,x))
def qual(p,pos):
 return p['teamBelongsToMatchup'] and p['gsis_id'] and pos in MARKETS and str(p['pregameAvailabilityStatus']).lower() not in ('out','doubtful') and (pos=='DEF' or p['depth_rank']==1 or (pos in RESERVES and p['depth_rank']==2))
def part(p,pos):
 s=p['stats'];sn=p.get('snaps') or {}; scope={'DEF':'defense_snaps','K':'st_snaps'}.get(pos,'offense_snaps')
 keys=('def_sacks',) if pos=='DEF' else ('attempts','carries','targets','receptions','fg_att','pat_att')
 return (sn.get(scope) or 0)>0 or any((s.get(k) or 0)>0 for k in keys)
def allowance(t,pos,m):
 k=FIELDS[m]
 if pos=='DEF':return t['offenseTeamTotals'].get('sacks_suffered')
 if pos in ('QB','K'):return t['opponentOffenseTotals'].get(k)
 return t['opponentPositionOffense'].get(pos,{}).get(k)
def series(hist,t,pos,m):return [v for a in hist[t][-5:] if isnum(v:=allowance(a,pos,m))]
def candidate(p,pos,m,line,opp,hist,prior,w):
 team=p['team'];id=p['gsis_id'];vkey=VOLUME[m];field=FIELDS[m];role=p['depth_rank']
 lives=[]
 for t in hist[team]:
  q=[x for x in t['players'] if x['id']==id and x['name']==p['name'] and part(x,pos)]
  if len(q)==1 and isnum(q[0]['stats'].get(field)):
   lives.append((t['week'],q[0]['stats'][field],q[0]['stats'].get(vkey) if vkey else None,t['sourceHash']))
 recent=lives[-5:]
 if w>1 and (not recent or recent[-1][0]!=hist[team][-1]['week']):return None
 logs=[x[1] for x in recent];vol=[x[2] for x in recent if isnum(x[2])];allow=series(hist,opp,pos,m)
 peers=[st.mean(v) for t in hist if (v:=series(hist,t,pos,m))]
 factor=clamp(mean(allow)/st.median(peers),.8,1.2) if allow and peers and st.median(peers)>0 else 1
 if w>1 and vkey and (not vol or max(vol)==0):return None
 # Permit both sides; choose the stronger evidence rather than a side inherited from v1.
 options=[]
 for side in ('over','under'):
  c=prior[pos,m,side];prior_rate=(c['hit']+4)/(c['hit']+c['miss']+8)
  sign=1 if side=='over' else -1
  if not logs:
   # Opening week is a role hypothesis only. Prefer volume markets for primary scorers.
   if side!=('under' if role==2 else 'over'):continue
   score= .50 + (.05 if m in ('receptions','rush_attempts','pass_completions') else 0) - (.10 if pos in ('DEF','K') else 0) - (.05 if role==2 else 0)
   support=stress=None;stab=None;scenarios=[]
  else:
   support=(sum(sign*(v-line)>0 for v in logs)+1)/(len(logs)+2)
   stress_margin=5 if 'yards' in m else 1
   scenarios=[]
   if vol and vkey:
    med=st.median(vol); sv=sorted(vol);qlo=sv[int((len(sv)-1)*.25)];qhi=sv[math.ceil((len(sv)-1)*.75)]
    adverse=min(med*.8,qlo) if side=='over' else max(med*1.2,qhi)
    for _,value,volume,_ in recent:
     if isnum(volume) and volume>0:scenarios.append(value/volume*adverse)
     elif isnum(volume) and volume==0 and side=='over':scenarios.append(0)
    stab=1-min(1,st.pstdev(vol)/max(1,mean(vol)))
   else:
    scenarios=logs;stab=.5
   stress=(sum(sign*(v-line)>=stress_margin for v in scenarios)+1)/(len(scenarios)+2)
   context=.5+sign*(factor-1) # team-position context only, deliberately modest
   score=.30*support+.35*stress+.20*prior_rate+.10*context+.05*stab
   score-=.03*(5-len(logs))/4
  if p['pregameAvailabilityStatus']=='questionable':score-=.08
  options.append(dict(player=p['name'],archiveId=id,team=team,opponent=opp,position=pos,market=m,threshold=line,side=side,score=round(score,8),lastAppearances=logs,seasonAppearances=len(lives),seasonSupport=(sum(sign*(x[1]-line)>0 for x in lives)/len(lives) if lives else None),appearanceWeeks=[x[0] for x in recent],workload=vol,stressScenarios=[round(x,3) for x in scenarios],historicalSupport=support,stressedSupport=stress,workloadStability=stab,priorMarketSideRate=prior_rate,opponentAllowances=allow,opponentFactor=factor,depthRank=role,availabilityLead=p['pregameAvailabilityStatus'],availabilityVerified=False,sourceHashes=list(dict.fromkeys([x[3] for x in recent]+[a['sourceHash'] for a in hist[opp][-5:]])),evidence='role-only' if not logs else 'prior archived stats',contradictions=['availability not authenticated','reference line not sportsbook','individual coverage and personnel changes unverified']+(['fewer than five appearances'] if len(logs)<5 else [])+(['weak adverse-workload support'] if stress is not None and stress<.5 else [])))
 return max(options,key=lambda x:(x['score'],x['side'])) if options else None
def sortkey(p):return (-p['score'],p['player'],p['market'],p['side'])
def pick(pool,n,chosen=None):
 chosen=list(chosen or []);ids=C.Counter(p['archiveId'] for p in chosen);markets=C.Counter(p['market'] for p in chosen);used={(p['archiveId'],p['market']) for p in chosen}
 for p in sorted(pool,key=sortkey):
  if len(chosen)>=n:break
  if (p['archiveId'],p['market']) in used or ids[p['archiveId']]>=2 or (p['market']=='sacks' and markets['sacks']>=2):continue
  chosen.append(p);ids[p['archiveId']]+=1;markets[p['market']]+=1;used.add((p['archiveId'],p['market']))
 return chosen
def load_week(w):
 f=B/('private-week-one-learning-records.json' if w==1 else f'private-week-{w}-learning-records.json')
 out=[]
 for e in json.loads(f.read_text()):
  assert h(e['body'].encode())==e['sha256'];d=json.loads(e['body']);assert d['week']==w
  out.append((e['sha256'],d))
 return out
def summary(rows):
 c=C.Counter(p['grade'] for p in rows);n=c['hit']+c['miss']
 return {'selections':len(rows),'hits':c['hit'],'misses':c['miss'],'held':c['held'],'pushes':c['push'],'rate':c['hit']/n if n else None}
def grade(p,team):
 found=[x for x in team['players'] if x['id']==p['archiveId'] and x['name']==p['player']]
 v=found[0]['stats'].get(FIELDS[p['market']]) if len(found)==1 and part(found[0],p['position']) else None
 return {**p,'actual':v,'grade':'held' if not isnum(v) else 'push' if v==p['threshold'] else 'hit' if (v>p['threshold'])==(p['side']=='over') else 'miss'}
def main():
 with zipfile.ZipFile(B/'private-existing-replay.zip') as z:report=json.load(z.open('report.json'))
 gameweeks=C.defaultdict(list); latest={}
 for g in report['games']:
  gm=g['game'];w=gm['week'];roles=[]
  for group in ('offensivePlayers','defensiveSnapRoleWatch','startingKickerRoleWatch'):
   for p in g['bettingUniverseAudit'][group]:
    r={k:p.get(k) for k in ROLE_FIELDS};r['group']=group;roles.append(r)
  gameweeks[w].append((gm,roles))
  if w<15:
   for t in gm['matchup'].split(' @ '):
    if t not in latest or latest[t][0]<w:latest[t]=(w,[{**r,'pregameAvailabilityStatus':'unknown'} for r in roles if r['team']==t])
 # Only schedule identity fields for Week 15.
 with zipfile.ZipFile(B/'private-raw-stats.zip') as z:
  for r in csv.DictReader(io.TextIOWrapper(z.open('schedules.csv'))):
   if r['season']=='2026' and r['week']=='15' and r['game_type']=='REG':
    a,b=r['away_team'],r['home_team'];gameweeks[15].append(({'gameId':r['game_id'],'matchup':a+' @ '+b,'week':15},latest[a][1]+latest[b][1]))
 hist=C.defaultdict(list);prior=C.defaultdict(C.Counter);weekly=[];allrows=[];perfect=0;policy_hash=dump(OUT/'policy.json',POLICY)
 for w in range(1,16):
  frozen=[]
  for gm,roles in gameweeks[w]:
   a,b=gm['matchup'].split(' @ ');pools={a:[],b:[]}
   for p in roles:
    pos='DEF' if p['group']=='defensiveSnapRoleWatch' else p['position'];team=p['team']
    if team not in pools or not qual(p,pos):continue
    for m,line in (RESERVES[pos] if pos in RESERVES and p['depth_rank']==2 else MARKETS[pos]).items():
     q=candidate(p,pos,m,line,b if team==a else a,hist,prior,w)
     if q:pools[team].append(q)
   x=pick(pools[a],10);y=pick(pools[b],10)
   if len(x)<10:y=pick(pools[b],20-len(x),y)
   if len(y)<10:x=pick(pools[a],20-len(y),x)
   board=sorted(x+y,key=sortkey);top=[];mc=C.Counter()
   for p in board:
    if p['market']=='sacks' or mc[p['market']]>=2:continue
    top.append(p);mc[p['market']]+=1
    if len(top)==4:break
   board=top+[p for p in board if p not in top]
   for i,p in enumerate(board,1):p['rank']=i
   assert all(p['market']!='sacks' for p in top)
   frozen.append({'gameId':gm['gameId'],'matchup':gm['matchup'],'week':w,'poolSize':len(pools[a])+len(pools[b]),'topFourCount':len(top),'picks':board,'productionEligible':False,'policyHash':policy_hash})
  freeze_hash=dump(OUT/f'week-{w:02d}-frozen.json',frozen)
  # Outcome file opened only AFTER writing every matchup freeze for the week.
  results=load_week(w);bygame={d['gameId']:d for _,d in results};rows=[];cards=[]
  for f in frozen:
   d=bygame[f['gameId']];teams={t['team']:t for t in d['teamLearning']}
   gr=[{**grade(p,teams[p['team']]),'week':w,'gameId':f['gameId']} for p in f['picks']]
   rows+=gr;cards.append({'gameId':f['gameId'],'all':summary(gr),'topFour':summary([p for p in gr if p['rank']<=4])})
  # Learn exclusively after the entire week is graded.
  for r in rows:
   if r['grade'] in ('hit','miss'):prior[r['position'],r['market'],r['side']][r['grade']]+=1
  for sha,d in results:
   for t in d['teamLearning']:hist[t['team']].append({**t,'week':w,'sourceHash':sha})
  old=json.loads((B/('private-week-one-graded.json' if w==1 else f'private-week-{w}-graded.json')).read_text())
  oldsets=C.defaultdict(set)
  for p in old['grades']:oldsets[p['gameId']].add((p['team'],p['player'],p['market'],p['threshold'],p['side']))
  new_count=sum((p['team'],p['player'],p['market'],p['threshold'],p['side']) not in oldsets[p['gameId']] for p in rows)
  top=[p for p in rows if p['rank']<=4];pc=sum(c['topFour']['hits']==4 for c in cards);perfect+=pc;allrows+=rows
  grade_hash=dump(OUT/f'week-{w:02d}-graded.json',{'parentFreezeSha256':freeze_hash,'grades':rows,'cards':cards})
  entry={'week':w,'matchups':len(cards),'all':summary(rows),'topFour':summary(top),'perfectCards':pc,'threeHitCards':sum(c['topFour']['hits']==3 and c['topFour']['misses']==1 for c in cards),'newSelections':new_count,'shortBoards':sum(len(f['picks'])<20 for f in frozen),'shortTopFour':sum(f['topFourCount']<4 for f in frozen),'baselineAll':old['all'],'baselineTopFour':old['topFour'],'baselinePerfectCards':old['perfectCards'],'freezeSha256':freeze_hash,'gradeSha256':grade_hash}
  weekly.append(entry);print(w,len(cards),len(rows),new_count,summary(top),pc,flush=True)
 report={'policy':POLICY,'policySha256':policy_hash,'weeks':weekly,'matchups':sum(x['matchups'] for x in weekly),'all':summary(allrows),'topFour':summary([p for p in allrows if p['rank']<=4]),'perfectCards':perfect,'newSelections':sum(x['newSelections'] for x in weekly),'productionEligible':False,'limitations':['Retrospective re-experiment designed after v1 outcomes were examined, not an independent blind validation','No archived historical sportsbook lines or authenticated availability; Week 15 stale role bridge','Opening week role-only','No independent official gamebook or identity grading; archived learning stats only','Personnel coverage and scheme unknown; not falsely scored as verified','Candidate universe expanded with reference RB and TE receiving yards; improvement cannot be attributed only to ranking']}
 dump(OUT/'summary.json',report)
if __name__=='__main__':main()
