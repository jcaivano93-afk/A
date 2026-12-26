"""Outcome-masked Week 1 opening research board. Candidate slots, not bets."""
import json, sys, zipfile
MARKETS={'QB':['passing_yards','pass_attempts','pass_completions'],
         'RB':['rushing_yards','rush_attempts','receptions'],
         'WR':['receiving_yards','receptions'],
         'TE':['receptions'],'K':['field_goals_made']}
def build(report):
    if report['season']!=2026:raise ValueError('unexpected season')
    boards=[]
    for row in report['games']:
        game=row['game']
        if game['week']!=1:continue
        away,home=game['matchup'].split(' @ ')
        a=row['bettingUniverseAudit']
        players=a['offensivePlayers']+a['startingKickerRoleWatch']
        slots=[]
        for team in (away,home):
            for pos,markets in MARKETS.items():
                matches=[p for p in players if p.get('team')==team and p.get('position')==pos and p.get('teamBelongsToMatchup') is True]
                p=matches[0] if len(matches)==1 else None
                hold='ambiguous_or_missing_role' if p is None else ('depth_rank_not_one' if p.get('depth_rank')!=1 else None)
                for market in markets:
                    slots.append({'team':team,'position':pos,'player':p.get('name') if p else None,'archivePlayerId':p.get('gsis_id') if p else None,'market':market,'depthRank':p.get('depth_rank') if p else None,'roleHold':hold,'threshold':None,'side':None,'confidenceRank':None,'availabilityVerified':False,'eligibleForFreeze':False})
        if len(slots)!=20:raise ValueError('board size mismatch')
        boards.append({'gameId':game['gameId'],'matchup':game['matchup'],'kickoff':game['kickoff'],'slots':slots,'topFour':[],'status':'candidate_board_only'})
    return {'week':1,'season':2026,'sourceScope':'retrospective archived depth-chart role leads only; no results or postgame metrics copied','boards':sorted(boards,key=lambda x:(x['kickoff'],x['gameId']))}
if __name__=='__main__':
    with zipfile.ZipFile(sys.argv[1]) as z:r=json.load(z.open('report.json'))
    print(json.dumps(build(r),separators=(',',':')))
