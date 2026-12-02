import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, InfeasibleScheduleError, optimize, prepare, validate } from '../index.js';
import { input, schedule } from './fixture.js';

const players = (men, women) => Array.from({ length: men + women }, (_, i) => ({
  id: String(i), gender: i < men ? 'M' : 'F',
}));

test('議事録の11人の組合せを独立した検証処理で確認する', () => {
  const plan = prepare(input);
  const { valid, stats } = validate(plan, schedule);
  assert.equal(valid, true);
  assert.equal(stats.matches, 12);
  assert.equal(stats.appearances, 48);
  assert.deepEqual(stats.partners, { unique: 24, repeated: 0 });
  assert.deepEqual(stats.opponents, { unique: 48, repeated: 0 });
  assert.deepEqual(stats.players.map(player => player.played), [5, 4, 5, 5, 5, 4, 4, 4, 4, 4, 4]);
  assert.equal(stats.consecutiveRests, 0);
  assert.equal(stats.womenPairs, 0);
  assert.ok(schedule.every(round => round.resting.length === 3));
  const evaluation = evaluate(plan, schedule);
  assert.equal(evaluation.score, 0);
  assert.equal(evaluation.unratedMatches, 12);
});

test('検証処理が不正なID、選手の重複・欠落、コートの重複を検出する', () => {
  const broken = structuredClone(schedule);
  broken[0].matches[0].teams[0][0] = 'Z';
  broken[0].matches[1].court = 1;
  broken[0].resting[0] = 'D';
  const result = validate(prepare(input), broken);
  assert.equal(result.valid, false);
  for (const message of ['ineligible player Z', 'duplicate player D', 'missing eligible player', 'duplicate court']) {
    assert.ok(result.errors.some(error => error.includes(message)), message);
  }
});

test('ペアと対戦相手の重複ペナルティを別々に数える', () => {
  const repeated = [schedule[0], { ...schedule[0], number: 2 }];
  const plan = prepare({ ...input, rounds: 2 });
  const { stats } = validate(plan, repeated);
  const result = evaluate(plan, repeated);
  assert.deepEqual(stats.partners, { unique: 4, repeated: 4 });
  assert.deepEqual(stats.opponents, { unique: 8, repeated: 8 });
  assert.equal(result.penalties.partnerRepeats, 4);
  assert.equal(result.penalties.opponentRepeats, 8);
  assert.equal(result.penalties.consecutiveRests, 3);
  assert.equal(result.penalties.finalConsecutiveRests, 3);
  assert.equal(result.weighted.finalConsecutiveRests, 0);
  assert.equal(evaluate(plan, repeated, { finalConsecutiveRests: 100 }).score, result.score + 300);
  const earlier = evaluate(prepare({ ...input, rounds: 3 }), [...repeated, { ...schedule[1], number: 3 }]);
  assert.equal(earlier.penalties.consecutiveRests, 3);
  assert.equal(earlier.penalties.finalConsecutiveRests, 0);
});

test('実力差を評価し、重みを調整できる', () => {
  const plan = prepare({
    courts: 1, rounds: 1,
    players: [...'ABCD'].map(id => ({ id, gender: 'M', level: id })),
  });
  const game = (teams) => [{ number: 1, matches: [{ court: 1, teams }], resting: [], unusedCourts: [] }];
  assert.equal(evaluate(plan, game([['A', 'B'], ['C', 'D']])).penalties.levelGap, 16);
  assert.equal(evaluate(plan, game([['A', 'D'], ['B', 'C']])).penalties.levelGap, 0);
  assert.equal(evaluate(plan, game([['A', 'B'], ['C', 'D']]), { levelGap: 0 }).score, 0);
});

test('女性優先の初期配置が男女の人数構成ごとに試合形式の制約を守る', () => {
  for (const [men, women] of [[8, 0], [8, 1], [8, 2], [8, 3], [4, 4], [4, 5], [0, 8]]) {
    const womenMinimum = women >= 4 ? 2 : 0;
    const result = optimize({ courts: 2, rounds: 3, players: players(men, women), womenMinimum }, { maxIterations: 0, seed: 21 });
    assert.equal(result.validation.valid, true);
    assert.equal(result.validation.stats.matches, 6);
    assert.ok(result.womenMatches >= womenMinimum);
    if (women < 4) assert.equal(result.validation.stats.womenPairs, 0);
  }
});

test('必須条件が実現不可能なら理由を示し、希望条件の場合は有効な代替案を返す', () => {
  const basic = { courts: 1, rounds: 2, players: players(3, 3) };
  assert.throws(() => optimize({ ...basic, womenMinimum: 1 }), error =>
    error instanceof InfeasibleScheduleError && error.details.maximumWomenMatches === 0);
  assert.throws(() => optimize({ ...basic, players: players(3, 1), allowMixedVsMen: false }),
    /cannot use 1 courts/);
  assert.ok(optimize({ ...basic, players: players(2, 2) }, { maxIterations: 0 }).validation.valid);
  const fallback = optimize({ ...basic, womenTarget: 2 }, { maxIterations: 0 });
  assert.equal(fallback.penalties.womenShortfall, 2);
  assert.match(fallback.warnings.join(' '), /exceeds maximum/);
  assert.ok(optimize({ ...basic, players: players(1, 3), allowWomenPairVsOther: true }, { maxIterations: 0 }).validation.valid);
});

test('参加可能ラウンド、未使用コート、参加機会に応じた目標出場数を反映する', () => {
  const roster = players(6, 0).map((player, i) => ({
    ...player, start: i >= 3 ? 2 : 1, end: i === 0 ? 2 : 3,
  }));
  const result = optimize({ courts: 2, rounds: 3, players: roster }, { seed: 91, maxIterations: 200 });
  assert.deepEqual(result.schedule.map(round => round.unusedCourts), [[1, 2], [2], [2]]);
  assert.equal(result.validation.stats.players[0].target, 4 / 6);
  assert.equal(result.validation.stats.players[3].target, 4 / 6 + 4 / 5);
  assert.equal(result.validation.valid, true);
  const empty = optimize({ courts: 1, rounds: 1, players: [] });
  assert.equal(empty.score, 0);
  assert.deepEqual(empty.schedule[0].unusedCourts, [1]);
});

test('参加可能ラウンドが変わっても固定ラウンドを維持し、履歴を評価に含める', () => {
  const first = structuredClone(schedule[0]);
  const roster = input.players.map(player => ({ ...player, end: player.id === 'A' ? 1 : 6 }));
  roster.push({ id: 'L', gender: 'M', start: 2 });
  const result = optimize({ ...input, players: roster, fixedRounds: [first] }, { seed: 5, maxIterations: 400 });
  assert.deepEqual(result.schedule[0], first);
  assert.notEqual(result.schedule[0], first);
  assert.ok(result.schedule.slice(1).every(round => !round.matches.some(match => match.teams.flat().includes('A'))));
  const playerA = result.validation.stats.players.find(player => player.id === 'A');
  assert.equal(playerA.played, 1);
  assert.deepEqual(playerA.partners, [{ id: 'D', count: 1 }]);
  const changed = structuredClone(result.schedule);
  changed[0].matches[0].teams.reverse();
  assert.match(validate(prepare({ ...input, players: roster, fixedRounds: [first] }), changed).errors.join(' '), /fixed round changed/);
});

test('両方の探索方式でシードによる再現性があり、停止条件を守って最良解を返す', () => {
  for (const strategy of ['women-first', 'random']) {
    const options = { strategy, seed: 13, maxIterations: 350, restartEvery: 100 };
    const first = optimize(input, options);
    const second = optimize(input, options);
    assert.equal(first.validation.valid, true);
    assert.deepEqual(first.schedule, second.schedule);
    assert.equal(first.score, second.score);
    assert.ok(first.score <= first.search.initialScore);
    const controller = new AbortController();
    let lastBest;
    const stopped = optimize(input, {
      ...options, signal: controller.signal,
      onProgress({ iterations, bestScore }) {
        if (iterations === 25) { lastBest = bestScore; controller.abort(); }
      },
    });
    assert.equal(stopped.search.status, 'stopped');
    assert.equal(stopped.search.iterations, 25);
    assert.equal(stopped.score, lastBest);
    assert.equal(stopped.validation.valid, true);
    const timed = optimize(input, { ...options, timeLimitMs: 0 });
    assert.equal(timed.search.status, 'time-limit');
    assert.equal(timed.search.iterations, 0);
    assert.equal(timed.validation.valid, true);
  }
});

test('不正な入力と固定ラウンドを拒否する', () => {
  assert.throws(() => prepare({ ...input, courts: 0 }), TypeError);
  assert.throws(() => prepare({ ...input, players: [input.players[0], input.players[0]] }), /Duplicate player ID/);
  assert.throws(() => optimize({ ...input, fixedRounds: [{ ...schedule[0], resting: [] }] }), /missing eligible player/);
  assert.throws(() => optimize(input, { weights: { fairness: -1 } }), /Invalid weight/);
});
