import csv,gzip,hashlib,json,zipfile,collections
from pathlib import Path
BASE=Path(__file__).resolve().parent
FIELDS={'passing_yards':'passing_yards','pass_attempts':'attempts','pass_completions':'completions','rushing_yards':'rushing_yards','rush_attempts':'carries','receptions':'receptions','receiving_yards':'receiving_yards','field_goals_made':'fg_made'}
def num(x):
 try:
  n=float(x);return int(n) if n.is_integer() else n
 except (ValueError,TypeError,OverflowError):return None
def load_week(z,name):
 with gzip.open(z.open(name),'rt',encoding='utf-8') as f:return [r for r in csv.DictReader(f) if r.get('season')=='2026' and r.get('week')=='1']
def load_frozen():
 first=json.load(open(BASE/'private-week-one-first-frozen.json'));other=json.load(open(BASE/'private-week-one-rest-frozen.json'))
 out=[]
 for row in [first]+other:
  assert hashlib.sha256(row['body'].encode()).hexdigest()==row['sha256']
  d=json.loads(row['body']);assert len(d['picks'])==20 and d['topFourRanks']==[1,2,3,4] and len({p['rank'] for p in d['picks']})==20
  out.append((row['sha256'],d))
 assert len({d['gameId'] for h,d in out})==16
 return out
def grade_pick(p,game,archive_id,stats,snaps,pbp):
 rows=stats.get((game,p['team'],archive_id),[]) if archive_id else []
 if len(rows)!=1:return None,'missing_or_ambiguous_box_row'
 r=rows[0]
 if r['player_display_name']!=p['player']:return None,'identity_label_conflict'
 # Actual positive recorded usage or matching game/team/name snap evidence.
 snap=snaps.get((game,p['team'],p['player']),[])
 scope='st_snaps' if p['position']=='K' else 'offense_snaps'
 positive=any((num(r.get(k)) or 0)>0 for k in ('attempts','carries','targets','receptions','fg_att','pat_att'))
 if not positive and not (len(snap)==1 and (num(snap[0].get(scope)) or 0)>0):return None,'participation_unverified'
 if p['market']=='longest_reception':
  catches=[x for x in pbp.get((game,p['team'],archive_id),[]) if x['complete_pass']=='1' and x['play_type']=='pass' and x['two_point_attempt']!='1']
  vals=[num(x.get('receiving_yards')) for x in catches]
  if not vals or any(v is None for v in vals) or any(x.get('lateral_reception')=='1' for x in catches) or len(vals)!=num(r['receptions']) or sum(vals)!=num(r['receiving_yards']):return None,'longest_reception_coverage_unverified'
  return max(vals),'archive_pbp_reconciled'
 k=FIELDS[p['market']]; v=num(r.get(k))
 return (v,'archive_box_stat') if v is not None else (None,'missing_stat')
def summary(rows):
 c=collections.Counter(r['grade'] for r in rows); n=c['hit']+c['miss']
 return {'selections':len(rows),'hits':c['hit'],'misses':c['miss'],'pushes':c['push'],'held':c['held'],'hitRate':c['hit']/n if n else None}
def main():
 frozen=load_frozen(); boards=json.load(open(BASE/'private-week-one-candidate-boards.json'))['boards']
 ids={(b['gameId'],s['team'],s['player']):s['archivePlayerId'] for b in boards for s in b['slots'] if s['player']}
 src=BASE/'private-raw-stats.zip'
 assert hashlib.sha256(src.read_bytes()).hexdigest()=='cba3ef6c3ad53616ad2047e9593ee3b07c1efe87bd2a0758fd287c64bec1bf9a'
 with zipfile.ZipFile(src) as z:
  for line in z.read('SHA256SUMS').decode().splitlines():
   h,name=line.split();assert hashlib.sha256(z.read(name)).hexdigest()==h
  stat_rows=load_week(z,'stats_player.csv.gz');snap_rows=load_week(z,'snap_counts.csv.gz');play_rows=load_week(z,'pbp.csv.gz')
 stats=collections.defaultdict(list);snaps=collections.defaultdict(list);pbp=collections.defaultdict(list)
 for r in stat_rows:stats[(r['game_id'],r['team'],r['player_id'])].append(r)
 for r in snap_rows:snaps[(r['game_id'],r['team'],r['player'])].append(r)
 for r in play_rows:pbp[(r['game_id'],r['posteam'],r['receiver_player_id'])].append(r)
 graded=[];cards=[]
 for hash_,b in frozen:
  rows=[]
  for p in b['picks']:
   v,e=grade_pick(p,b['gameId'],ids.get((b['gameId'],p['team'],p['player'])),stats,snaps,pbp)
   status='held' if v is None else 'push' if v==p['threshold'] else 'hit' if (v>p['threshold'])==(p['side']=='over') else 'miss'
   rows.append({**p,'gameId':b['gameId'],'matchup':b['matchup'],'frozenHash':hash_,'actual':v,'grade':status,'gradeEvidence':e})
  graded+=rows;cards.append({'gameId':b['gameId'],'matchup':b['matchup'],'all':summary(rows),'topFour':summary([r for r in rows if r['rank']<=4]),'rest':summary([r for r in rows if r['rank']>4])})
 top=[r for r in graded if r['rank']<=4]
 rest=[r for r in graded if r['rank']>4]
 report={'week':1,'source':'restored existing 2026 retrospective nflverse stats archive (not independent NFL certification)','archiveSha256':'cba3ef6c3ad53616ad2047e9593ee3b07c1efe87bd2a0758fd287c64bec1bf9a','all':summary(graded),'topFour':summary(top),'remaining':summary(rest),'perfectCards':sum(c['topFour']['hits']==4 for c in cards),'cards':cards,'byMarket':{m:{'all':summary([r for r in graded if r['market']==m]),'topFour':summary([r for r in top if r['market']==m])} for m in sorted({r['market'] for r in graded})},'bySide':{s:{'all':summary([r for r in graded if r['side']==s]),'topFour':summary([r for r in top if r['side']==s])} for s in ('over','under')},'heldReasons':dict(collections.Counter(r['gradeEvidence'] for r in graded if r['grade']=='held')),'grades':graded}
 (BASE/'private-week-one-graded.json').write_text(json.dumps(report,separators=(',',':')))
 print(json.dumps({k:v for k,v in report.items() if k not in ('grades','cards')},indent=2))
 print([(c['matchup'],c['all']['hits'],c['topFour']['hits'],c['topFour']['held']) for c in cards])
if __name__=='__main__':main()
