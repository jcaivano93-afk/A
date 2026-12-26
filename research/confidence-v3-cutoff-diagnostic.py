"""Check historical date scope and perform forward-only indicator validation; not Experiment 3."""
import json,hashlib,zipfile,csv,io,datetime,statistics as st,collections as C
from pathlib import Path
from zoneinfo import ZoneInfo
import numpy as np
from sklearn.preprocessing import OneHotEncoder,StandardScaler
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.metrics import brier_score_loss,log_loss
B=Path(__file__).resolve().parent;A=B/'private-confidence-replay-v2'
with zipfile.ZipFile(B/'private-raw-stats.zip') as z:
 schedule={x['game_id']:datetime.datetime.fromisoformat(x['gameday']+'T'+x['gametime']).replace(tzinfo=ZoneInfo('America/New_York')).astimezone(datetime.timezone.utc) for x in csv.DictReader(io.TextIOWrapper(z.open('schedules.csv'))) if x['season']=='2026' and x['game_type']=='REG' and 1<=int(x['week'])<=15}
 vintage=z.read('retrieved-at.txt').decode().strip()
hist={};byhash={};weeks={};rows=[];checks=C.Counter();cuts=[]
for w in range(1,16):
 f=B/('private-week-one-learning-records.json' if w==1 else f'private-week-{w}-learning-records.json')
 for e in json.loads(f.read_text()):
  assert hashlib.sha256(e['body'].encode()).hexdigest()==e['sha256']
  d=json.loads(e['body']);byhash[e['sha256']]=(w,d['gameId'])
  for t in d['teamLearning']:hist[w,t['team']]=t
for w in range(1,16):
 frozen=json.loads((A/f'week-{w:02d}-frozen.json').read_text())
 for g in frozen:
  cut=schedule[g['gameId']];bad=0;refs=0
  for x in g['picks']:
   for h in x['sourceHashes']:
    refs+=1
    rec=byhash.get(h)
    if not rec or rec[0]>=w or schedule[rec[1]]>=cut:bad+=1
   if any(a>=w for a in x['appearanceWeeks']):bad+=1
  checks['matchups']+=1;checks['sourceReferences']+=refs;checks['bad']+=bad;checks['matchupsWithNoPriorSource']+=refs==0
  cuts.append({'gameId':g['gameId'],'week':w,'kickoffUTC':cut.isoformat(),'priorSourceLinks':refs,'sourceScopeViolations':bad,'historicalSourceVintage':vintage,'pregameAvailabilityCertified':False,'scope':'prior-game archive only; no historical as-of certification'})
 weeks[w]=json.loads((A/f'week-{w:02d}-graded.json').read_text())['grades'];rows+=weeks[w]
V={'receiving_yards':'targets','receptions':'targets','rushing_yards':'carries','rush_attempts':'carries','passing_yards':'attempts','pass_attempts':'attempts','pass_completions':'attempts','field_goals_made':'fg_att'}
def participant(t,x):return next((z for z in t['players'] if z['id']==x['archiveId'] and z['name']==x['player']),None)
miss=[]
for x in weeks[15]:
 if x['rank']>4 or x['grade']!='miss':continue
 k=V.get(x['market']);prev=[]
 for w in x['appearanceWeeks']:
  t=hist.get((w,x['team']));p=participant(t,x) if t else None
  if p is None or not k:continue
  a=p['stats'].get(k);b=t['offenseTeamTotals'].get(k)
  if a is not None and b is not None and b>0:prev.append((a,b,a/b))
 t=hist[15,x['team']];p=participant(t,x);a=p['stats'].get(k) if p and k else None;b=t['offenseTeamTotals'].get(k) if k else None
 priorShare=st.median([z[2] for z in prev]) if prev else None;priorTeam=st.median([z[1] for z in prev]) if prev else None
 sign=1 if x['side']=='over' else -1
 # Exact additive diagnostic with baseline median share and volume. Not causal.
 teamEffect=shareEffect=None
 if priorShare is not None and a is not None and b is not None and b>0:
  teamEffect=priorShare*(b-priorTeam);shareEffect=a-priorShare*b
 delta=teamEffect+shareEffect if teamEffect is not None else None
 if delta is None:category='unresolved_workload'
 elif sign*delta>=0:category='volume_not_adverse'
 elif abs(teamEffect)>abs(shareEffect):category='team_volume_dominant'
 else:category='player_share_dominant'
 miss.append({'gameId':x['gameId'],'player':x['player'],'market':x['market'],'side':x['side'],'threshold':x['threshold'],'actual':x['actual'],'opportunityMetric':k,'priorMedianTeamVolume':priorTeam,'actualTeamVolume':b,'priorMedianPlayerShare':priorShare,'actualPlayerShare':a/b if a is not None and b else None,'actualOpportunity':a,'teamVolumeComponent':teamEffect,'playerShareComponent':shareEffect,'diagnosticCategory':category,'personnelCause':'unverified','coverageCause':'unverified'})
# Earlier weeks only: model coefficients learned by logistic regression, not manual rank weights.
features={'historicalSupport':lambda x:x['historicalSupport'],'stressedSupport':lambda x:x['stressedSupport'],'workloadStability':lambda x:x['workloadStability'],'directionalOpponent':lambda x:(x['opponentFactor']-1)*(1 if x['side']=='over' else -1),'priorMarketSideRate':lambda x:x['priorMarketSideRate']}
# Only resolved selections with all features; training on v2 boards, test future top four.
data=[x for x in rows if x['week']>=2 and x['grade'] in ('hit','miss') and all(fn(x) is not None for fn in features.values()) and x['market']!='sacks']
def frame(aa,feat):
 return np.array([[p['position'],p['market'],p['side']]+[float(features[f](p)) for f in feat] for p in aa],dtype=object)
def model(feat):
 return make_pipeline(ColumnTransformer([('category',OneHotEncoder(handle_unknown='ignore'),[0,1,2])]+([('numeric',StandardScaler(),list(range(3,3+len(feat))))] if feat else [])),LogisticRegression(max_iter=1000))
variants={'marketSideBaseline':[],**{k:[k] for k in features},'allExistingIndicators':list(features)}
preds=C.defaultdict(list);weekly=[]
for w in range(5,16):
 train=[x for x in data if x['week']<w];test=[x for x in data if x['week']==w and x['rank']<=4]
 y=[int(p['grade']=='hit') for p in test];entry={'week':w,'trainCount':len(train),'testCount':len(test),'variants':{}}
 for n,feat in variants.items():
  m=model(feat);m.fit(frame(train,feat),[int(p['grade']=='hit') for p in train])
  pr=m.predict_proba(frame(test,feat))[:,1];preds[n].extend(zip(y,pr))
  entry['variants'][n]={'brier':brier_score_loss(y,pr),'logLoss':log_loss(y,pr,labels=[0,1])}
 weekly.append(entry)
aggregate={}
for n,pp in preds.items():
 y,pr=zip(*pp);aggregate[n]={'n':len(y),'brier':brier_score_loss(y,pr),'logLoss':log_loss(y,pr)}
audit={'schemaVersion':1,'kind':'checkpoint','id':'confidence-v3-cutoff-and-forward-indicator-audit-v1','status':'retrospective_diagnostic_not_prediction_eligible','cutoffChecks':dict(checks),'archiveVintage':vintage,'matchupCutoffs':cuts,'week15WorkloadDecomposition':miss,'workloadCategories':dict(C.Counter(x['diagnosticCategory'] for x in miss)),'forwardIndicatorValidation':{'cohort':'v2 archived boards weeks 5–15; train on resolved non-sack v2 candidates from weeks 2 through preceding week; test resolved top-four only','variants':aggregate,'weekly':weekly,'caveat':'diagnostic on previously selected candidate boards, not a new candidate replay or independent validation; no causal interpretation; sklearn default L2 regularization not tuned'},'holds':['Historical kickoff and prior game scope checked, source vintage is postgame; point-in-time availability, coverage, personnel, line evidence not certified.','Team volume/share arithmetic identifies statistical mechanism only; not cause of role or availability changes.','No Experiment 3 run; no production adoption.'],'productionEligible':False}
f=B/'private-confidence-v3-cutoff-and-forward-indicator-audit.json';f.write_text(json.dumps(audit,separators=(',',':'),ensure_ascii=False))
print('cutoffs',checks,'workload',audit['workloadCategories'],'validation',aggregate)
for r in miss: print(r['player'],r['market'],r['diagnosticCategory'],round(r['teamVolumeComponent'],2) if r['teamVolumeComponent'] is not None else None,round(r['playerShareComponent'],2) if r['playerShareComponent'] is not None else None)
