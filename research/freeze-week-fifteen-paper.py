"""Week 15 bridge: old roster-role leads + completed Weeks 1–14 only. No current roster certification."""
import json,zipfile,csv,io,datetime,importlib.util,sys
from zoneinfo import ZoneInfo
from pathlib import Path
B=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('ranker',B/'freeze-market-relative-no-sacks-paper.py')
ranker=importlib.util.module_from_spec(spec);spec.loader.exec_module(ranker)
orig=ranker.seq.inputs
def bridge(week):
 assert week==15
 hist,_=orig(15)
 with zipfile.ZipFile(B/'private-existing-replay.zip') as z:report=json.load(z.open('report.json'))
 latest={}
 for g in report['games']:
  gm=g['game'];w=gm['week']
  if w>=15:continue
  away,home=gm['matchup'].split(' @ ')
  for t in (away,home):
   if t in latest and latest[t][0]>=w:continue
   roles=[]
   for group in ('offensivePlayers','defensiveSnapRoleWatch','startingKickerRoleWatch'):
    for p in g['bettingUniverseAudit'][group]:
     if p['team']!=t:continue
     r={k:p.get(k) for k in ('gsis_id','name','team','position','depth_rank','teamBelongsToMatchup','priorOffensiveSnaps','priorDefensiveSnaps','pregameAvailabilityStatus')}
     r['group']=group
     # Update historical workload through last completed game, but never infer Week 15 active.
     logs=[x for a in hist[t] for x in a['players'] if x['id']==p['gsis_id'] and x['name']==p['name']][-5:]
     for attr,field in [('priorOffensiveSnaps','offense_snaps'),('priorDefensiveSnaps','defense_snaps')]:
      vals=[x['snaps'][field] for x in logs if x.get('snaps') and x['snaps'].get(field) is not None]
      r[attr]=sum(vals) if vals else None
     r['pregameAvailabilityStatus']='unknown'
     roles.append(r)
   latest[t]=(w,roles)
 with zipfile.ZipFile(B/'private-raw-stats.zip') as z:
  # Explicit projection of only schedule identity/time columns; do not retain scores or QB result fields.
  schedule=[{k:r[k] for k in ('game_id','away_team','home_team','gameday','gametime')} for r in csv.DictReader(io.TextIOWrapper(z.open('schedules.csv'))) if r['season']=='2026' and r['week']=='15' and r['game_type']=='REG']
 games=[]
 for r in schedule:
  a,b=r['away_team'],r['home_team'];time=datetime.datetime.fromisoformat(r['gameday']+'T'+r['gametime']).replace(tzinfo=ZoneInfo('America/New_York')).astimezone(datetime.timezone.utc).isoformat()
  games.append({'game':{'gameId':r['game_id'],'week':15,'matchup':a+' @ '+b,'kickoff':time},'roles':latest[a][1]+latest[b][1]})
 assert len(games)==16
 return hist,games
ranker.seq.inputs=bridge
# Explicitly relax the original week bound in a local copy of the method; unchanged ranking.
src=(B/'freeze-market-relative-no-sacks-paper.py').read_text().replace('assert 5<=w<=14','assert w==15').replace("target week roster role leads only; no outcome inputs","last known Weeks 13–14 role leads only plus Week 15 schedule fields; no Week 15 availability or outcome inputs").replace("Ranking score not probability; small, unequal market/side samples; mix changes between weeks","Ranking score not probability; prior role leads may be stale; no Week 15 roster snapshot")
# Execute only main body from modified source by defining under a module name; inject the bridge before call.
ns={'__file__':str(B/'freeze-market-relative-no-sacks-paper.py'),'__name__':'week15_bridge'}
exec(compile(src,'week15_bridge','exec'),ns)
ns['seq'].inputs=bridge
ns['main'](15)
