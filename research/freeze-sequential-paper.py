"""Progressive paper-ranking experiment for archived Weeks 3-14; strictly earlier-week inputs."""
import json,zipfile,hashlib,statistics,datetime,math,collections,sys,importlib.util
from pathlib import Path
B=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('base',B/'freeze-week-two-paper.py')
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
def inputs(week):
 hist=collections.defaultdict(list)
 for w in range(1,week):
  f=B/('private-week-one-learning-records.json' if w==1 else f'private-week-{w}-learning-records.json')
  for r in json.load(open(f)):
   assert hashlib.sha256(r['body'].encode()).hexdigest()==r['sha256']
   d=json.loads(r['body']);assert d['week']==w and d['kind']=='postgame'
   for t in d['teamLearning']:hist[t['team']].append({**t,'week':w,'sourceHash':r['sha256']})
 with zipfile.ZipFile(B/'private-existing-replay.zip') as z:r=json.load(z.open('report.json'))
 games=[{'game':g['game'],'roles':[{k:p.get(k) for k in ('gsis_id','name','team','position','depth_rank','teamBelongsToMatchup','priorOffensiveSnaps','priorDefensiveSnaps','pregameAvailabilityStatus')}|{'group':group} for group in ('offensivePlayers','defensiveSnapRoleWatch','startingKickerRoleWatch') for p in g['bettingUniverseAudit'][group]]} for g in r['games'] if g['game']['week']==week]
 return hist,games
def avg(a):return statistics.mean(a) if a else None
def allowance_series(hist,team,pos,market):return [v for t in hist[team][-5:] if (v:=base.allowance(t,pos,market)) is not None]
def candidate(p,pos,market,line,team,opp,hist):
 logs=[]
 for t in hist[team]:
  a=[x for x in t['players'] if x['id']==p['gsis_id'] and x['name']==p['name']]
  if len(a)==1:
   v=base.n(a[0]['stats'].get(base.FIELDS[market]))
   if v is not None:logs.append((t['week'],a[0],v,t['sourceHash']))
 logs=logs[-5:]
 if not logs or logs[-1][0]!=hist[team][-1]['week']:return None # unresolved absence, do not infer availability or zero
 if not base.opportunity(p,logs[-1][1],pos,market):return None
 values=[x[2] for x in logs];mean=statistics.mean(values)
 allowed_series=allowance_series(hist,opp,pos,market)
 allowed=avg(allowed_series)
 peers=[v for t in hist if (v:=avg(allowance_series(hist,t,pos,market))) is not None]
 med=statistics.median(peers) if peers else None
 factor=base.clamp(allowed/med,.75,1.25) if allowed is not None and med and med>0 else 1
 projection=(line+mean*factor)/2
 if projection==line:return None
 side='over' if projection>line else 'under'
 agree=sum((v>line if side=='over' else v<line) for v in values)/len(values)
 # Experimental: reward repeated support and shrink single-game evidence.
 sample_factor=min(1, .5+.25*len(values))
 reliability={'DEF':.35,'K':.65,'QB':.9}.get(pos,1)
 if market in ('receptions','receiving_yards'):reliability=min(1,(logs[-1][1]['stats'].get('targets') or 0)/5)
 elif pos=='RB':reliability=min(1,(logs[-1][1]['stats'].get('carries') or 0)/10)
 score=min(abs(projection-line)/max(1,line),.75)*reliability*sample_factor*(.5+.5*agree)
 return {'player':p['name'],'archiveId':p['gsis_id'],'team':team,'opponent':opp,'position':pos,'market':market,'threshold':line,'side':side,'score':round(score,8),'projectedReference':round(projection,3),'lastAppearances':values,'appearanceWeeks':[x[0] for x in logs],'agreement':agree,'opponentAllowances':allowed_series,'opponentFactor':factor,'depthRank':p['depth_rank'],'priorLatestCarries':logs[-1][1]['stats'].get('carries'),'priorLatestTargets':logs[-1][1]['stats'].get('targets'),'confidence':'relative_low','sourceHashes':list(dict.fromkeys([x[3] for x in logs]+[x['sourceHash'] for x in hist[opp][-5:]])),'availabilityVerified':False}
def main(week):
 assert 3<=week<=14
 hist,games=inputs(week);out=[];short=[]
 for g in games:
  game=g['game'];away,home=game['matchup'].split(' @ ');pools={away:[],home:[]}
  for p in g['roles']:
   t=p['team'];pos='DEF' if p['group']=='defensiveSnapRoleWatch' else p['position'];rank=p['depth_rank']
   if t not in pools or not p['teamBelongsToMatchup'] or not p['gsis_id'] or pos not in base.MARKETS:continue
   if (pos in ('QB','K') and rank!=1) or (pos in ('RB','WR','TE') and (not rank or rank>2)):continue
   opp=home if t==away else away
   for m,line in (base.RESERVES[pos] if pos in base.RESERVES and rank==2 else base.MARKETS[pos]).items():
    c=candidate(p,pos,m,line,t,opp,hist)
    if c:pools[t].append(c)
  chosen=base.pick_team(pools[away])+base.pick_team(pools[home]);counts=collections.Counter(p['archiveId'] for p in chosen);used={(p['archiveId'],p['market']) for p in chosen}
  for p in sorted(pools[away]+pools[home],key=lambda x:(-x['score'],x['player'],x['market'])):
   if len(chosen)>=20:break
   k=(p['archiveId'],p['market'])
   if k in used or counts[p['archiveId']]>=2:continue
   chosen.append(p);used.add(k);counts[p['archiveId']]+=1
  raw=sorted(chosen,key=lambda p:(-p['score'],p['player'],p['market']))
  # Keep unmodified-score alternative frozen to compare correlation trade-off.
  alt=[(p['archiveId'],p['market']) for p in raw[:4]]
  top=[];seen=set()
  for p in raw:
   if p['archiveId'] not in seen:
    top.append(p);seen.add(p['archiveId'])
   if len(top)==4:break
  final=top+[p for p in raw if p not in top]
  for i,p in enumerate(final,1):p['rank']=i
  if len(final)<20:short.append((game['matchup'],len(final)))
  d={'schemaVersion':1,'kind':'checkpoint','id':game['gameId']+f'-week{week}-paper-freeze-v1','status':'paper_prediction_frozen_before_grade','week':week,'gameId':game['gameId'],'matchup':game['matchup'],'kickoff':game['kickoff'],'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'policy':'Prior last five available same-team appearances and opponent last five games; mean reference margin shrunk toward paper line, clipped opponent ratio, support frequency and sample-size adjustment; opportunity gate and latest recorded team-game presence; distinct-player top four experimental constraint; score-only alternative frozen','sourceScope':f'Weeks 1–{week-1} postgame evidence and retrospective Week {week} pregame-role leads only; no target-week actuals','holds':['Reference lines not sportsbook lines; availability unverified','Heuristic ranks not calibrated; small sample; raw archive position labels not independently certified'],'picks':final,'topFourRanks':list(range(1,min(4,len(top))+1)),'scoreOnlyAlternative':alt,'productionEligible':False}
  body=json.dumps(d,separators=(',',':'),ensure_ascii=False);out.append({'sha256':hashlib.sha256(body.encode()).hexdigest(),'bytes':len(body.encode()),'body':body})
 (B/f'private-week-{week}-frozen.json').write_text(json.dumps(out,ensure_ascii=False))
 print('week',week,'games',len(out),'picks',sum(len(json.loads(x['body'])['picks']) for x in out),'top',sum(len(json.loads(x['body'])['topFourRanks']) for x in out),'short',short)
 print('score-only differs',sum(set(tuple(x) for x in d['scoreOnlyAlternative'])!={(p['archiveId'],p['market']) for p in d['picks'][:4]} for d in (json.loads(x['body']) for x in out)))
if __name__=='__main__':main(int(sys.argv[1]))
