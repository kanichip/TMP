import { allowedFormats, matchFormat } from './formats.js';

export function inspectRound(plan, slot, round, historical = false) {
  const errors = [];
  if (round?.number !== slot.number || !Array.isArray(round.matches)
      || !Array.isArray(round.resting) || !Array.isArray(round.unusedCourts)) {
    return [`R${slot.number}: invalid round structure`];
  }
  const eligible = new Set(slot.eligible);
  const seen = new Set();
  const courts = new Set();
  function checkPlayer(id) {
    if (!eligible.has(id)) errors.push(`R${slot.number}: ineligible player ${id}`);
    if (seen.has(id)) errors.push(`R${slot.number}: duplicate player ${id}`);
    seen.add(id);
  }
  for (const match of round.matches) {
    const { court, teams } = match ?? {};
    if (!Number.isInteger(court) || court < 1 || court > plan.courts || courts.has(court)) {
      errors.push(`R${slot.number}: invalid or duplicate court ${court}`);
    }
    courts.add(court);
    if (!Array.isArray(teams) || teams.length !== 2
        || !Array.from(teams).every(team => Array.isArray(team) && team.length === 2)) {
      errors.push(`R${slot.number}: expected two teams of two`);
      continue;
    }
    const ids = [...teams[0], ...teams[1]];
    for (const id of ids) checkPlayer(id);
    if (!historical && ids.every(id => eligible.has(id))
        && !allowedFormats(plan.rules).includes(matchFormat(teams, plan.players))) {
      errors.push(`R${slot.number}: disallowed match format`);
    }
  }
  for (const id of round.resting) checkPlayer(id);
  if (slot.eligible.some(id => !seen.has(id))) errors.push(`R${slot.number}: missing eligible player`);
  const unused = Array.from({ length: plan.courts }, (_, i) => i + 1).filter(court => !courts.has(court));
  if (unused.length !== round.unusedCourts.length || unused.some(court => !round.unusedCourts.includes(court))) {
    errors.push(`R${slot.number}: incorrect unused courts`);
  }
  if (!historical && round.matches.length !== slot.used) errors.push(`R${slot.number}: incorrect match count`);
  return errors;
}

function countRelation(counts, a, b) {
  counts.get(a).set(b, (counts.get(a).get(b) ?? 0) + 1);
  counts.get(b).set(a, (counts.get(b).get(a) ?? 0) + 1);
}

function totals(counts) {
  let unique = 0;
  let repeated = 0;
  for (const related of counts.values()) {
    unique += related.size;
    for (const count of related.values()) repeated += count - 1;
  }
  return { unique: unique / 2, repeated: repeated / 2 };
}

function sameRound(a, b) {
  return JSON.stringify([a.number, a.matches.map(match => [match.court, match.teams]), a.resting, a.unusedCourts])
    === JSON.stringify([b.number, b.matches.map(match => [match.court, match.teams]), b.resting, b.unusedCourts]);
}

export function validate(plan, schedule) {
  if (!Array.isArray(schedule) || schedule.length !== plan.slots.length) {
    return { valid: false, errors: ['Incorrect number of rounds'] };
  }
  const errors = plan.slots.flatMap((slot, index) => {
    const round = schedule[index];
    const fixed = plan.fixed.get(slot.number);
    const issues = inspectRound(plan, slot, round, Boolean(fixed));
    if (fixed && !issues.length && !sameRound(round, fixed)) issues.push(`R${slot.number}: fixed round changed`);
    return issues;
  });
  if (errors.length) return { valid: false, errors };

  const players = new Map([...plan.players.keys()].map(id => [id, { id, played: 0, rests: [], consecutiveRests: 0 }]));
  const partners = new Map([...players.keys()].map(id => [id, new Map()]));
  const opponents = new Map([...players.keys()].map(id => [id, new Map()]));
  let matches = 0;
  let womenMatches = 0;
  let womenPairs = 0;
  for (const round of schedule) {
    for (const id of round.resting) {
      const player = players.get(id);
      if (player.rests.at(-1) === round.number - 1) player.consecutiveRests++;
      player.rests.push(round.number);
    }
    for (const { teams: [first, second] } of round.matches) {
      matches++;
      const firstWomen = first.every(id => plan.players.get(id).gender === 'F');
      const secondWomen = second.every(id => plan.players.get(id).gender === 'F');
      womenMatches += Number(firstWomen && secondWomen);
      womenPairs += Number(firstWomen) + Number(secondWomen);
      for (const [a, b] of [first, second]) {
        players.get(a).played++;
        players.get(b).played++;
        countRelation(partners, a, b);
      }
      for (const a of first) for (const b of second) countRelation(opponents, a, b);
    }
  }
  if (womenMatches < plan.rules.womenMinimum) errors.push(`Women’s doubles: ${womenMatches} < ${plan.rules.womenMinimum}`);
  const details = [...players.values()].map(player => {
    const target = plan.targets.get(player.id);
    return {
      ...player, target, difference: player.played - target,
      partners: [...partners.get(player.id)].map(([id, count]) => ({ id, count })),
      opponents: [...opponents.get(player.id)].map(([id, count]) => ({ id, count })),
    };
  });
  return {
    valid: !errors.length,
    errors,
    stats: {
      matches, appearances: matches * 4, womenMatches, womenPairs,
      partners: totals(partners), opponents: totals(opponents),
      consecutiveRests: details.reduce((sum, player) => sum + player.consecutiveRests, 0),
      players: details,
    },
  };
}
