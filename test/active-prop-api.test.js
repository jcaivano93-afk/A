'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { filterSnapshotPayload } = require('../api');

test('snapshot recommendation endpoints remove out-of-scope legacy markets', () => {
  const picks = filterSnapshotPayload('picks/15', {
    week: 15,
    picks: [
      { gameId: 'g1', pick: {
        player: { gsis_id: 'p1', position: 'RB' }, prop: 'anytime_td',
        candidateProps: [
          { player: { gsis_id: 'p1', position: 'RB' }, prop: 'anytime_td' },
          { player: { gsis_id: 'p1', position: 'RB' }, prop: 'rushing_yards' },
          { player: { gsis_id: 'p1', position: 'RB' }, prop: 'rush_rec_yards' },
          { player: { gsis_id: 'p1', position: 'RB' }, prop: 'rush_attempts' },
        ],
      } },
      { gameId: 'g2', pick: {
        player: { gsis_id: 'p2', position: 'WR' }, prop: 'receiving_tds',
      } },
    ],
  });
  assert.equal(picks.picks.length, 1);
  assert.equal(picks.picks[0].pick.prop, 'rushing_yards');
  assert.deepEqual(picks.picks[0].pick.candidateProps.map(x => x.prop), ['rushing_yards']);

  const props = filterSnapshotPayload('props/15', {
    week: 15,
    props: [
      { player: { gsis_id: 'p1', position: 'RB' }, prop: 'anytime_td' },
      { player: { gsis_id: 'p1', position: 'RB' }, prop: 'rushing_yards' },
      { player: { gsis_id: 'p3', position: 'DL' }, prop: 'sacks' },
      { player: { gsis_id: 'p4', position: 'QB' }, prop: 'interceptions' },
      { player: { gsis_id: 'p4', position: 'QB' }, prop: 'completions' },
      { player: { gsis_id: 'p4', position: 'QB' }, prop: 'attempts' },
      { player: { gsis_id: 'p4', position: 'QB' }, prop: 'rush_attempts' },
    ],
  });
  assert.equal(props.total, 1);
  assert.deepEqual(props.props.map(x => x.prop), ['rushing_yards']);

  const matchupResearch = [{ prop: 'anytime_td' }, { prop: 'rushing_yards' }];
  const matchup = filterSnapshotPayload('matchups/g1/p1', {
    pick: { player: { gsis_id: 'p1', position: 'RB' }, prop: 'anytime_td' },
    allProps: matchupResearch,
  });
  assert.equal(matchup.pick, null, 'out-of-scope market is not presented as the selected matchup recommendation');
  assert.deepEqual(matchup.allProps, matchupResearch, 'the broader prop breakdown remains available as research context');

  const games = filterSnapshotPayload('games/15', {
    week: 15,
    games: [
      { gameId: 'g1', bestPick: { player: { gsis_id: 'p1', position: 'QB' }, prop: 'longest_pass' } },
      { gameId: 'g2', bestPick: { player: { gsis_id: 'p2', position: 'WR' }, prop: 'receiving_yards' } },
    ],
  });
  assert.equal(games.games[0].bestPick, null);
  assert.equal(games.games[1].bestPick.prop, 'receiving_yards');
});

test('historical results remain untouched for immutable grading and audit', () => {
  const historical = {
    week: 15,
    results: [{ gameId: 'g1', pick: { player: { gsis_id: 'p1', position: 'RB' }, prop: 'anytime_td', actual: 1, hit: true } }],
  };
  const filtered = filterSnapshotPayload('results/15', historical);
  assert.deepEqual(filtered, historical);
});
