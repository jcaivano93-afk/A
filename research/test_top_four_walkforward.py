import importlib.util, pathlib, unittest, copy
spec=importlib.util.spec_from_file_location('wf', pathlib.Path(__file__).with_name('test-top-four-walkforward.py'))
wf=importlib.util.module_from_spec(spec);spec.loader.exec_module(wf)
def candidate(rank,vals,status='hit'):
 return {'candidateRank':rank,'playerId':str(rank),'recommendedSide':'over','referenceThreshold':10,'last5':vals,'evidence':{'over':{'recent':{'wilsonLower':0.1},'season':{'wilsonLower':0.2}}},'outcomes':{'model_recommended':{'status':status}}}
class Tests(unittest.TestCase):
 def test_rank_independent_of_results(self):
  a=[candidate(i,[10+i]*5) for i in range(1,7)]
  b=copy.deepcopy(a)
  for c in b:c['outcomes']['model_recommended']['status']='miss'
  for r in wf.RULES:self.assertEqual([x['candidateRank'] for x in wf.pick(a,r)],[x['candidateRank'] for x in wf.pick(b,r)])
 def test_missing_margin_not_zero(self):
  self.assertEqual(wf.score(candidate(1,[None,20,20,20,20]),'standardized_margin'),-float('inf'))
 def test_push_is_not_perfect_card(self):
  card=[candidate(i,[20]*5,'push' if i==1 else 'hit') for i in range(1,5)]
  self.assertEqual(wf.grade([card])['four_hits'],0);self.assertEqual(wf.grade([card])['pushes'],1)
 def test_week_selection_ignores_current_outcomes(self):
  g=lambda w: {'game':{'week':w},'candidates':[candidate(i,[10+i]*5) for i in range(1,7)]}
  a={'reportType':'historical_replay_not_frozen_walk_forward','games':[g(1) for _ in range(20)]+[g(2),g(3)]}
  b=copy.deepcopy(a)
  for c in b['games'][20]['candidates']:c['outcomes']['model_recommended']['status']='miss'
  self.assertEqual(wf.run(a)['weeks'][1]['chosen_rule'],wf.run(b)['weeks'][1]['chosen_rule'])
if __name__=='__main__':unittest.main()
