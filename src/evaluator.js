import { levels } from './player.js';
import { matchFormat } from './formats.js';

export const defaultWeights = Object.freeze({
  fairness: 100,
  partnerRepeats: 80,
  opponentRepeats: 60,
  levelGap: 80,
  consecutiveRests: 50,
  finalConsecutiveRests: 0,
  womenShortfall: 100,
  womenPairVsOther: 30,
  longPlayStreak: 0,
});

function record(counts, a, b) {
  const key = JSON.stringify(a < b ? [a, b] : [b, a]);
  const count = counts.get(key) ?? 0;
  counts.set(key, count + 1);
  return Number(count > 0);
}

export function evaluate(plan, schedule, weights = {}, maxPlayStreak = 3) {
  const resolved = { ...defaultWeights, ...weights };
  const penalties = Object.fromEntries(Object.keys(defaultWeights).map(key => [key, 0]));
  const appearances = new Map([...plan.players.keys()].map(id => [id, 0]));
  const streaks = new Map();
  const partners = new Map();
  const opponents = new Map();
  let previousRest = new Set();
  let womenMatches = 0;
  let unratedMatches = 0;
  for (const round of schedule) {
    const rest = new Set(round.resting);
    for (const id of rest) {
      if (!previousRest.has(id)) continue;
      penalties.consecutiveRests++;
      // 最終ラウンドでも休んだ選手は、通常の連続休憩に加えて1人ずつ数える。
      if (round.number === plan.slots.length) penalties.finalConsecutiveRests++;
    }
    previousRest = rest;
    const playing = new Map();
    for (const { teams } of round.matches) {
      const [first, second] = teams;
      const format = matchFormat(teams, plan.players);
      womenMatches += Number(format === 'FFFF');
      penalties.womenPairVsOther += Number(format === 'FFMM' || format === 'FFFM');
      for (const [a, b] of teams) penalties.partnerRepeats += record(partners, a, b);
      for (const a of first) for (const b of second) penalties.opponentRepeats += record(opponents, a, b);
      const ratings = teams.flat().map(id => levels[plan.players.get(id).level]);
      if (ratings.includes(undefined)) unratedMatches++;
      else penalties.levelGap += (ratings[0] + ratings[1] - ratings[2] - ratings[3]) ** 2;
      for (const id of teams.flat()) {
        appearances.set(id, appearances.get(id) + 1);
        const streak = (streaks.get(id) ?? 0) + 1;
        playing.set(id, streak);
        penalties.longPlayStreak += Number(streak > maxPlayStreak);
      }
    }
    streaks.clear();
    for (const [id, streak] of playing) streaks.set(id, streak);
  }
  for (const [id, target] of plan.targets) {
    const actual = appearances.get(id);
    const gap = plan.sameAvailability ? Math.max(0, Math.floor(target) - actual, actual - Math.ceil(target)) : actual - target;
    penalties.fairness += gap ** 2;
  }
  penalties.womenShortfall = Math.max(0, plan.rules.womenTarget - womenMatches);
  const weighted = Object.fromEntries(Object.entries(penalties).map(([key, value]) => [key, value * resolved[key]]));
  return { score: Object.values(weighted).reduce((sum, value) => sum + value, 0), penalties, weighted, womenMatches, unratedMatches };
}
