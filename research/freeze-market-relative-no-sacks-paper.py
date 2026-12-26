"""Market-relative sequential ranking hypothesis; prior grades only, no target outcome."""
import json,hashlib,datetime,statistics,collections,importlib.util,sys
from pathlib import Path
B=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('seq',B/'freeze-sequential-paper.py')
seq=importlib.util.module_from_spec(spec);spec.loader.exec_module(seq)
base=seq.base
def past_grades(week):
 out=[]
 for w in range(1,week):
  f=B/('private-week-one-graded.json' if w==1 else f'private-week-{w}-graded.json')
  d=json.load(open(f));assert d['week']==w
  out.extend(x for x in d['grades'] if x['grade'] in ('hit','miss'))
 return out
def key(p):return (p['position'],p['market'],p['side'])
def grade_prior(grades):
 stats=collections.defaultdict(collections.Counter)
 for p in grades:stats[key(p)][p['grade']]+=1
 return stats
def rank_pools(pools,prior):
 groups=collections.defaultdict(list)
 for p in pools:groups[key(p)].append(p['score'])
 for p in pools:
  g=groups[key(p)];a=p['score']
  percentile=(sum(x<a for x in g)+0.5*sum(x==a for x in g))/len(g)
  c=prior[key(p)];n=c['hit']+c['miss']
  # Weak symmetric prior avoids treating tiny groups as certainties.
  rate=(c['hit']+4)/(n+8)
  p['marketRelativePercentile']=round(percentile,6)
  p['priorMarketSideHits']=c['hit'];p['priorMarketSideMisses']=c['miss']
  p['priorMarketSideSmoothedRate']=round(rate,6)
  p['rawMarginScore']=p['score']
  p['score']=round(rate+.2*(percentile-.5),8) # rank score, never probability
def pick_team(pool,maxn=10,preselected=None):
 selected=list(preselected or []);player=collections.Counter(p['archiveId'] for p in selected);market=collections.Counter(p['market'] for p in selected);used={(p['archiveId'],p['market']) for p in selected}
 for p in sorted(pool,key=lambda x:(-x['score'],x['player'],x['market'])):
  if (p['archiveId'],p['market']) in used or player[p['archiveId']]>=2:continue
  if p['market']=='sacks' and market['sacks']>=2:continue
  if p['market']=='field_goals_made' and market['field_goals_made']>=1:continue
  if len(selected)>=maxn:break
  selected.append(p);player[p['archiveId']]+=1;market[p['market']]+=1;used.add((p['archiveId'],p['market']))
 return selected
def main(w):
 assert 5<=w<=14
 hist,games=seq.inputs(w);prior=grade_prior(past_grades(w));all_pools=[];game_pools=[]
 for g in games:
  game=g['game'];away,home=game['matchup'].split(' @ ');pools={away:[],home:[]}
  for p in g['roles']:
   t=p['team'];pos='DEF' if p['group']=='defensiveSnapRoleWatch' else p['position'];rank=p['depth_rank']
   if t not in pools or not p['teamBelongsToMatchup'] or not p['gsis_id'] or pos not in base.MARKETS:continue
   if (pos in ('QB','K') and rank!=1) or (pos in ('RB','WR','TE') and (not rank or rank>2)):continue
   opp=home if t==away else away
   for m,line in (base.RESERVES[pos] if pos in base.RESERVES and rank==2 else base.MARKETS[pos]).items():
    c=seq.candidate(p,pos,m,line,t,opp,hist)
    if c:pools[t].append(c);all_pools.append(c)
  game_pools.append((game,away,home,pools))
 rank_pools(all_pools,prior)
 out=[];short=[]
 for game,away,home,pools in game_pools:
  a,b=pick_team(pools[away]),pick_team(pools[home])
  if len(a)<10:b=pick_team(pools[home],20-len(a),b)
  if len(b)<10:a=pick_team(pools[away],20-len(b),a)
  chosen=sorted(a+b,key=lambda p:(-p['score'],p['player'],p['market']))
  unbounded=[(p['archiveId'],p['market']) for p in chosen if p['market']!='sacks'][:4]
  # Preregister a market concentration ceiling before looking at outcomes.
  best=[];market_counts=collections.Counter()
  for p in chosen:
   if p['market']=='sacks':continue
   cap=1 if p['market']=='field_goals_made' else 2
   if market_counts[p['market']]>=cap:continue
   best.append(p);market_counts[p['market']]+=1
   if len(best)==4:break
  chosen=best+[p for p in chosen if p not in best]
  if len(best)<4:raise ValueError('Insufficient non-sack candidates for top four')
  assert all(p['market']!='sacks' for p in chosen[:4])
  if len(chosen)<20:short.append((game['matchup'],len(chosen)))
  distinct=[];seen=set()
  for p in chosen:
   if p['market']!='sacks' and p['archiveId'] not in seen:distinct.append((p['archiveId'],p['market']));seen.add(p['archiveId'])
   if len(distinct)==4:break
  raw=sorted([p for p in chosen if p['market']!='sacks'],key=lambda p:(-p['rawMarginScore'],p['player'],p['market']))[:4]
  for i,p in enumerate(chosen,1):p['rank']=i
  d={'schemaVersion':1,'kind':'checkpoint','id':game['gameId']+f'-week{w}-paper-freeze-v1','status':'paper_prediction_frozen_before_grade','week':w,'gameId':game['gameId'],'matchup':game['matchup'],'kickoff':game['kickoff'],'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sourceScope':f'Weeks 1–{w-1} archived grades and performance; target week roster role leads only; no outcome inputs','policy':'Previous five appearance and opponent-game margin score ranked within same position/market/side; add smoothed prior same-group hit rate using earlier weeks only. Max two sack selections per team, one FG, two props per player; User rule: sacks excluded from all top-four variants but allowed in 20; primary top four capped at two per market and one FG; non-sack unrestricted, distinct and raw-margin alternatives frozen.', 'holds':['Reference lines not actual sportsbook lines; pregame availability not authenticated','Ranking score not probability; small, unequal market/side samples; mix changes between weeks'],'picks':chosen,'topFourRanks':list(range(1,min(4,len(chosen))+1)),'unrestrictedAlternative':unbounded,'distinctAlternative':distinct,'rawMarginAlternative':[(p['archiveId'],p['market']) for p in raw],'productionEligible':False}
  body=json.dumps(d,separators=(',',':'),ensure_ascii=False);out.append({'sha256':hashlib.sha256(body.encode()).hexdigest(),'bytes':len(body.encode()),'body':body})
 (B/f'private-week-{w}-frozen.json').write_text(json.dumps(out,ensure_ascii=False))
 print('week',w,'games',len(out),'picks',sum(len(json.loads(x['body'])['picks']) for x in out),'top',sum(len(json.loads(x['body'])['topFourRanks']) for x in out),'short',short)
 print('top markets',collections.Counter(p['market'] for e in out for p in json.loads(e['body'])['picks'][:4]))
if __name__=='__main__':main(int(sys.argv[1]))
