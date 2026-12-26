"""Research-only retrospective replay; does not certify genuine blind predictions."""
import json, math, statistics, sys, zipfile
from collections import Counter

def number(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)

def score(c, rule):
    evidence = c.get('evidence', {}).get(c['recommendedSide'], {})
    recent, season = evidence.get('recent', {}), evidence.get('season', {})
    if rule == 'original' or rule == 'distinct_player':
        return -c['candidateRank']
    if rule == 'recent_wilson':
        v = recent.get('wilsonLower')
    elif rule == 'season_wilson':
        v = season.get('wilsonLower')
    elif rule == 'balanced_wilson':
        a,b=recent.get('wilsonLower'),season.get('wilsonLower')
        v=min(a,b) if number(a) and number(b) else None
    elif rule == 'standardized_margin':
        vals=c.get('last5',[]); t=c.get('referenceThreshold')
        if len(vals)<4 or not all(number(x) for x in vals) or not number(t):
            return -math.inf
        sign=1 if c['recommendedSide']=='over' else -1
        v=sign*(statistics.mean(vals)-t)/max(1,statistics.pstdev(vals))
    else:
        raise ValueError(rule)
    return v if number(v) else -math.inf

RULES=('original','distinct_player','recent_wilson','season_wilson','balanced_wilson','standardized_margin')

def pick(board,rule):
    ranked=sorted(board,key=lambda c:(-score(c,rule),c['candidateRank']))
    if rule!='distinct_player':
        return ranked[:4]
    selected=[]; seen=set()
    for c in ranked:
        player=c.get('playerId')
        if not player or player in seen: continue
        seen.add(player); selected.append(c)
        if len(selected)==4:return selected
    return ranked[:4] # exact common coverage; fall back rather than cherry-pick

def grade(cards):
    statuses=Counter(); complete=Counter()
    for card in cards:
        st=[c['outcomes']['model_recommended']['status'] for c in card]
        statuses.update(st)
        if all(x in ('hit','miss') for x in st):complete[st.count('hit')]+=1
    n=len(cards)
    return {'games':n,'hits':statuses['hit'],'misses':statuses['miss'],'pushes':statuses['push'],'missing_or_other':sum(v for k,v in statuses.items() if k not in ('hit','miss','push')),'four_hits':complete[4],'fully_graded_cards':sum(complete.values()),'four_hits_per_card':complete[4]/n if n else None}

def run(report):
    assert report['reportType']=='historical_replay_not_frozen_walk_forward'
    games=[]
    for g in report['games']:
        board=sorted(g['candidates'],key=lambda c:c['candidateRank'])[:20]
        if len(board)<4:continue
        assert len({c['candidateRank'] for c in board})==len(board)
        games.append((g['game']['week'],board))
    # Predefined rules. Choose each week using only preceding weeks. Primary
    # criterion is confirmed 4/4 per attempted card, secondary individual hit rate.
    selected=[]; original=[]; weeks=[]
    for week in range(1,15):
        prior=[b for w,b in games if w<week]
        now=[b for w,b in games if w==week]
        if not now:continue
        rule='original'
        if len(prior)>=20:
            def quality(r):
                m=grade([pick(b,r) for b in prior]);den=m['hits']+m['misses']
                return (m['four_hits_per_card'],m['hits']/den if den else 0,-RULES.index(r))
            rule=max(RULES,key=quality)
        cards=[pick(b,rule) for b in now]; baseline=[pick(b,'original') for b in now]
        selected+=cards;original+=baseline
        weeks.append({'week':week,'prior_games':len(prior),'chosen_rule':rule,'selected':grade(cards),'original':grade(baseline)})
    return {'scope':'retrospective reference thresholds, no genuine blind claim','selection':'top 20 existing ranks, minimum four; fixed original side and line','rules':RULES,'minimum_training_games':20,'weeks':weeks,'walk_forward':grade(selected),'original_same_games':grade(original),'complete_20_games':sum(len(b)==20 for _,b in games),'fixed_rule_diagnostics':{r:grade([pick(b,r) for _,b in games]) for r in RULES}}
if __name__=='__main__':
    with zipfile.ZipFile(sys.argv[1]) as z: report=json.load(z.open('report.json'))
    print(json.dumps(run(report),indent=2))
