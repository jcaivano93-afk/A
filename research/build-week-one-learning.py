import json, zipfile, gzip,csv,collections,hashlib
from pathlib import Path
BASE=Path(__file__).resolve().parent
def n(x):
 try:return float(x) if '.' in x else int(x)
 except (TypeError,ValueError):return None
stats=['attempts','completions','passing_yards','passing_tds','passing_interceptions','carries','rushing_yards','rushing_tds','targets','receptions','receiving_yards','receiving_tds','fg_att','fg_made','def_sacks','sacks_suffered']
with zipfile.ZipFile(BASE/'private-raw-stats.zip') as z:
 with gzip.open(z.open('stats_player.csv.gz'),'rt') as f:r=[x for x in csv.DictReader(f) if x['season']=='2026' and x['week']=='1']
 with gzip.open(z.open('snap_counts.csv.gz'),'rt') as f:s=[x for x in csv.DictReader(f) if x['season']=='2026' and x['week']=='1']
 groups=collections.defaultdict(list);snaps=collections.defaultdict(list)
 for x in r:groups[(x['game_id'],x['team'])].append(x)
 for x in s:snaps[(x['game_id'],x['team'],x['player'])].append(x)
g=json.load(open(BASE/'private-week-one-graded.json'));records=[]
for card in g['cards']:
 gid=card['gameId'];teams=[]
 for (game,team),rows in groups.items():
  if game!=gid:continue
  def agg(k,rs):
   a=[n(x.get(k)) for x in rs];return sum(a) if a and None not in a else None
  totals={k:agg(k,rows) for k in stats}
  pos={}
  for p in ('QB','RB','WR','TE'):
   rr=[x for x in rows if x['position']==p]
   pos[p]={k:agg(k,rr) for k in ('carries','rushing_yards','targets','receptions','receiving_yards')}
  players=[]
  for x in rows:
   if x['position'] not in ('QB','RB','FB','WR','TE','K') and not (n(x['def_sacks']) or 0)>0:continue
   snap=snaps.get((gid,team,x['player_display_name']),[])
   players.append({'id':x['player_id'],'name':x['player_display_name'],'position':x['position'],'stats':{k:n(x.get(k)) for k in stats},'snaps':{k:n(snap[0].get(k)) for k in ('offense_snaps','defense_snaps','st_snaps')} if len(snap)==1 else None})
  teams.append({'team':team,'offenseTeamTotals':totals,'positionOffense':pos,'players':players})
 assert len(teams)==2
 for a,b in (teams,teams[::-1]):a['opponent']=b['team'];a['opponentOffenseTotals']=b['offenseTeamTotals'];a['opponentPositionOffense']=b['positionOffense']
 rows=[x for x in g['grades'] if x['gameId']==gid]
 record={'schemaVersion':1,'kind':'postgame','id':gid+'-paper-grade-learning-v1','status':'retrospective_archive_graded','week':1,'gameId':gid,'parent':rows[0]['frozenHash'],'sourceSha256':g['archiveSha256'],'scope':'Postgame only; raw archive position labels not NFL-certified. Use as evidence for later weeks, not pregame Week 1.','gradeSummary':card,'grades':[{k:x.get(k) for k in ('rank','player','team','position','market','side','threshold','actual','grade','gradeEvidence')} for x in rows],'teamLearning':teams,'productionEligible':False}
 body=json.dumps(record,separators=(',',':'),ensure_ascii=False);records.append({'sha256':hashlib.sha256(body.encode()).hexdigest(),'bytes':len(body.encode()),'body':body})
(BASE/'private-week-one-learning-records.json').write_text(json.dumps(records,ensure_ascii=False))
print('records',len(records),'teams',sum(len(json.loads(r['body'])['teamLearning']) for r in records),'players',sum(len(t['players']) for r in records for t in json.loads(r['body'])['teamLearning']))
