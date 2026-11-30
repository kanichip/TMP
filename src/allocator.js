import { integer, readPlayer } from './player.js';

export function prepare(input) {
  const courts = integer(input.courts, 'courts', 1);
  const rounds = integer(input.rounds, 'rounds', 1);
  const players = new Map();
  const targets = new Map();
  for (const raw of input.players) {
    const player = readPlayer(raw, rounds);
    if (players.has(player.id)) throw new TypeError(`Duplicate player ID: ${player.id}`);
    players.set(player.id, player);
    targets.set(player.id, 0);
  }
  const fixed = new Map();
  for (const round of input.fixedRounds ?? []) {
    integer(round.number, 'fixed round number', 1, rounds);
    if (fixed.has(round.number)) throw new TypeError(`Duplicate fixed round: ${round.number}`);
    fixed.set(round.number, structuredClone(round));
  }
  const rules = {
    womenTarget: integer(input.womenTarget ?? 0, 'womenTarget'),
    womenMinimum: integer(input.womenMinimum ?? 0, 'womenMinimum'),
    allowWomenPairVsOther: input.allowWomenPairVsOther ?? false,
    allowMixedVsMen: input.allowMixedVsMen ?? true,
  };
  for (const key of ['allowWomenPairVsOther', 'allowMixedVsMen']) {
    if (typeof rules[key] !== 'boolean') throw new TypeError(`${key} must be a boolean`);
  }
  const slots = Array.from({ length: rounds }, (_, index) => {
    const number = index + 1;
    const eligible = [...players.values()]
      .filter(player => player.start <= number && number <= player.end)
      .map(player => player.id);
    const used = Math.min(courts, Math.floor(eligible.length / 4));
    for (const id of eligible) targets.set(id, targets.get(id) + 4 * used / eligible.length);
    return { number, eligible, used };
  });
  const sameAvailability = new Set([...players.values()].map(({ start, end }) => `${start}:${end}`)).size <= 1;
  if (sameAvailability && players.size) {
    const target = slots.reduce((total, slot) => total + slot.used * 4, 0) / players.size;
    for (const id of players.keys()) targets.set(id, target);
  }
  return { courts, players, targets, sameAvailability, slots, fixed, rules };
}

export function makeRound(slot, order, courtCount) {
  const matches = Array.from({ length: slot.used }, (_, index) => {
    const offset = index * 4;
    return { court: index + 1, teams: [order.slice(offset, offset + 2), order.slice(offset + 2, offset + 4)] };
  });
  return {
    number: slot.number,
    matches,
    resting: order.slice(slot.used * 4),
    unusedCourts: Array.from({ length: courtCount - slot.used }, (_, index) => slot.used + index + 1),
  };
}
