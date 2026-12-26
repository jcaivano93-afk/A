"""Grade a separately frozen sequential reference-line slate, never change picks."""
import csv,gzip,hashlib,json,zipfile,collections,sys
from pathlib import Path
B=Path(__file__).resolve().parent
FIELDS={'passing_yards':'passing_yards','pass_attempts':'attempts','pass_completions':'completions','rushing_yards':'rushing_yards','rush_attempts':'carries','receptions':'receptions','receiving_yards':'receiving_yards','field_goals_made':'fg_made','sacks':'def_sacks'}
STATS=['attempts','completions','passing_yards','passing_tds','passing_interceptions','carries','rushing_yards','rushing_tds','targets','receptions','receiving_yards','receiving_tds','fg_att','fg_made','pat_att','def_sacks','sacks_suffered']
SOURCE='cba3ef6c3ad53616ad2047e9593ee3b07c1efe87bd2a0758fd287c64bec1bf9a'
def num(v):
 try:return float(v) if '.' in str(v) else int(v)
 except (ValueError,TypeError):return None
def load(z,name,week):
 with gzip.open(z.open(name),'rt') as f:return [r for r in csv.DictReader(f) if r['season']=='2026' and r['week']==str(week)]
def summary(rows):
 c=collections.Counter(x['grade'] for x in rows);n=c['hit']+c['miss'];return {'selections':len(rows),'hits':c['hit'],'misses':c['miss'],'held':c['held'],'pushes':c['push'],'rate':c['hit']/n if n else None}
def main(week,path):
 raw=json.load(open(path));frozen=[]
 for e in raw:
  assert hashlib.sha256(e['body'].encode()).hexdigest()==e['sha256']
  d=json.loads(e['body']);assert d['week']==week and d['status']=='paper_prediction_frozen_before_grade'
  assert len({p['rank'] for p in d['picks']})==len(d['picks'])
  frozen.append((e['sha256'],d))
 assert len({d['gameId'] for _,d in frozen})==len(frozen)
 src=B/'private-raw-stats.zip';assert hashlib.sha256(src.read_bytes()).hexdigest()==SOURCE
 with zipfile.ZipFile(src) as z:
  for line in z.read('SHA256SUMS').decode().splitlines():
   h,f=line.split();assert hashlib.sha256(z.read(f)).hexdigest()==h
  stats=load(z,'stats_player.csv.gz',week);snaps=load(z,'snap_counts.csv.gz',week)
 si=collections.defaultdict(list);sn=collections.defaultdict(list);groups=collections.defaultdict(list)
 for r in stats:si[(r['game_id'],r['team'],r['player_id'])].append(r);groups[(r['game_id'],r['team'])].append(r)
 for r in snaps:sn[(r['game_id'],r['team'],r['player'])].append(r)
 records=[];allgrades=[];cards=[]
 for frozenhash,d in frozen:
  rows=[];gid=d['gameId']
  for p in d['picks']:
   match=si[(gid,p['team'],p['archiveId'])];v=None;reason='missing_or_ambiguous_box_row'
   if len(match)==1:
    x=match[0]
    if x['player_display_name']!=p['player']:reason='identity_label_conflict'
    else:
     snap=sn[(gid,p['team'],p['player'])]
     scope={'K':'st_snaps','DEF':'defense_snaps'}.get(p['position'],'offense_snaps')
     keys=('def_sacks','def_tackles_solo','def_tackles_with_assist','def_qb_hits') if p['position']=='DEF' else ('attempts','carries','targets','receptions','fg_att','pat_att')
     positive=any((num(x.get(k)) or 0)>0 for k in keys)
     if positive or (len(snap)==1 and (num(snap[0].get(scope)) or 0)>0):
      v=num(x.get(FIELDS[p['market']]));reason='archive_box_stat' if v is not None else 'missing_stat'
     else:reason='participation_unverified'
   grade='held' if v is None else 'push' if v==p['threshold'] else 'hit' if (v>p['threshold'])==(p['side']=='over') else 'miss'
   rows.append({**p,'actual':v,'grade':grade,'gradeEvidence':reason,'gameId':gid,'matchup':d['matchup']})
  allgrades+=rows
  card={'gameId':gid,'matchup':d['matchup'],'all':summary(rows),'topFour':summary([x for x in rows if x['rank']<=4]),'rest':summary([x for x in rows if x['rank']>4])};cards.append(card)
  teams=[]
  def agg(k,rs):
   a=[num(x.get(k)) for x in rs];return sum(a) if a and None not in a else None
  for (game,team),rr in groups.items():
   if game!=gid:continue
   pp={}
   for pos in ('QB','RB','WR','TE'):
    pr=[x for x in rr if x['position']==pos];pp[pos]={k:agg(k,pr) for k in ('carries','rushing_yards','targets','receptions','receiving_yards')}
   pl=[]
   for x in rr:
    snap=sn[(gid,team,x['player_display_name'])]
    pl.append({'id':x['player_id'],'name':x['player_display_name'],'position':x['position'],'stats':{k:num(x.get(k)) for k in STATS},'snaps':{k:num(snap[0].get(k)) for k in ('offense_snaps','defense_snaps','st_snaps')} if len(snap)==1 else None})
   teams.append({'team':team,'offenseTeamTotals':{k:agg(k,rr) for k in STATS},'positionOffense':pp,'players':pl})
  assert len(teams)==2
  for a,b in (teams,teams[::-1]):a['opponent']=b['team'];a['opponentOffenseTotals']=b['offenseTeamTotals'];a['opponentPositionOffense']=b['positionOffense']
  record={'schemaVersion':1,'kind':'postgame','id':gid+'-paper-grade-learning-v1','status':'retrospective_archive_graded','week':week,'gameId':gid,'parent':frozenhash,'sourceSha256':SOURCE,'gradeSummary':card,'grades':rows,'teamLearning':teams,'productionEligible':False}
  body=json.dumps(record,separators=(',',':'),ensure_ascii=False);records.append({'sha256':hashlib.sha256(body.encode()).hexdigest(),'bytes':len(body.encode()),'body':body})
 top=[x for x in allgrades if x['rank']<=4];rest=[x for x in allgrades if x['rank']>4]
 report={'week':week,'sourceSha256':SOURCE,'all':summary(allgrades),'topFour':summary(top),'remaining':summary(rest),'perfectCards':sum(x['topFour']['hits']==4 for x in cards),'cards':cards,'bySide':{s:{'all':summary([x for x in allgrades if x['side']==s]),'topFour':summary([x for x in top if x['side']==s])} for s in ('over','under')},'byMarket':{m:{'all':summary([x for x in allgrades if x['market']==m]),'topFour':summary([x for x in top if x['market']==m])} for m in sorted({x['market'] for x in allgrades})},'heldReasons':dict(collections.Counter(x['gradeEvidence'] for x in allgrades if x['grade']=='held')),'grades':allgrades}
 (B/f'private-week-{week}-graded.json').write_text(json.dumps(report,separators=(',',':')))
 (B/f'private-week-{week}-learning-records.json').write_text(json.dumps(records,ensure_ascii=False))
 print(json.dumps({k:v for k,v in report.items() if k not in ('grades','cards')},indent=2));print([(x['matchup'],x['all']['hits'],x['topFour']['hits'],x['topFour']['held']) for x in cards])
if __name__=='__main__':main(int(sys.argv[1]),sys.argv[2])
