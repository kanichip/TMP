import { allowedFormats, matchFormat } from './formats.js';
import { levels } from './player.js';

export function shuffle(items, random) {
  const order = [...items];
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

// Retain one witness per (number of women playing, number of women's matches).
export function layoutsFor(plan, slot, random) {
  const women = slot.eligible.filter(id => plan.players.get(id).gender === 'F').length;
  const men = slot.eligible.length - women;
  const formats = shuffle(allowedFormats(plan.rules), random).map(pattern => ({
    pattern, women: [...pattern].filter(gender => gender === 'F').length,
  }));
  let states = [{ women: 0, doubles: 0, patterns: [] }];
  for (let court = 1; court <= slot.used; court++) {
    const next = new Map();
    for (const state of states) {
      for (const format of formats) {
        const placed = state.women + format.women;
        if (placed > women || court * 4 - placed > men) continue;
        const doubles = state.doubles + Number(format.women === 4);
        const key = `${placed}:${doubles}`;
        if (!next.has(key)) next.set(key, { women: placed, doubles, patterns: [...state.patterns, format.pattern] });
      }
    }
    states = [...next.values()];
  }
  return states;
}

function pairingHistory(plan) {
  const counts = new Map();
  const formats = allowedFormats(plan.rules);
  const key = (type, a, b) => JSON.stringify(a < b ? [type, a, b] : [type, b, a]);
  function relations([[a, b], [c, d]]) {
    return [key('partner', a, b), key('partner', c, d),
      key('opponent', a, c), key('opponent', a, d), key('opponent', b, c), key('opponent', b, d)];
  }
  function record(teams) {
    for (const relation of relations(teams)) counts.set(relation, (counts.get(relation) ?? 0) + 1);
  }
  for (const round of plan.fixed.values()) {
    for (const { teams } of round.matches) record(teams);
  }
  return ([a, b, c, d]) => {
    const candidates = [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
    const score = teams => {
      const repeats = relations(teams).reduce((sum, relation) => sum + (counts.get(relation) ?? 0), 0);
      const ratings = teams.flat().map(id => levels[plan.players.get(id).level]);
      const gap = ratings.includes(undefined) ? 0 : (ratings[0] + ratings[1] - ratings[2] - ratings[3]) ** 2;
      return repeats + gap / 16;
    };
    const best = candidates.filter(teams => formats.includes(matchFormat(teams, plan.players)))
      .reduce((first, second) => score(second) < score(first) ? second : first);
    record(best);
    return best.flat();
  };
}

export function initialOrders(plan, layouts, fixedWomen, random, strategy, desiredWomen) {
  const arrange = strategy === 'women-first' ? pairingHistory(plan) : null;
  const played = new Map([...plan.players.keys()].map(id => [id, 0]));
  for (const round of plan.fixed.values()) {
    for (const { teams } of round.matches) for (const id of teams.flat()) played.set(id, played.get(id) + 1);
  }
  let needed = Math.max(0, desiredWomen - fixedWomen);
  const capacityAfter = Array(plan.slots.length + 1).fill(0);
  for (let index = plan.slots.length - 1; index >= 0; index--) {
    capacityAfter[index] = capacityAfter[index + 1] + (layouts[index]?.max ?? 0);
  }
  let previousRest = new Set();
  return plan.slots.map((slot, index) => {
    const fixed = plan.fixed.get(slot.number);
    if (fixed) {
      previousRest = new Set(fixed.resting);
      return null;
    }
    const required = Math.max(0, needed - capacityAfter[index + 1]);
    const eligible = layouts[index].states.filter(layout => layout.doubles >= required);
    const order = shuffle(slot.eligible, random);
    if (strategy === 'random') {
      const allowed = allowedFormats(plan.rules);
      let doubles = 0;
      let valid = true;
      for (let offset = 0; offset < slot.used * 4; offset += 4) {
        const teams = [order.slice(offset, offset + 2), order.slice(offset + 2, offset + 4)];
        const format = matchFormat(teams, plan.players);
        valid &&= allowed.includes(format);
        doubles += Number(format === 'FFFF');
      }
      if (valid && doubles >= required) {
        needed -= doubles;
        previousRest = new Set(order.slice(slot.used * 4));
        return order;
      }
    }
    const priority = id => played.get(id) - plan.targets.get(id) - Number(previousRest.has(id)) * 0.75;
    if (strategy === 'women-first') order.sort((a, b) => priority(a) - priority(b));
    const women = order.filter(id => plan.players.get(id).gender === 'F');
    const men = order.filter(id => plan.players.get(id).gender === 'M');
    const candidates = shuffle(eligible, random);
    if (strategy === 'women-first') {
      const preference = layout => {
        const selected = [...women.slice(0, layout.women), ...men.slice(0, slot.used * 4 - layout.women)];
        const quotaGap = Math.abs(layout.doubles - Math.max(0, needed) / (plan.slots.length - index));
        return selected.reduce((sum, id) => sum + priority(id), 0) + quotaGap;
      };
      candidates.sort((a, b) => preference(a) - preference(b));
    }
    const chosen = candidates[0];
    const selected = chosen.patterns.flatMap(pattern => {
      const ids = [...pattern].map(gender => (gender === 'F' ? women : men).shift());
      return arrange ? arrange(ids) : ids;
    });
    for (const id of selected) played.set(id, played.get(id) + 1);
    needed -= chosen.doubles;
    const resting = [...women, ...men];
    previousRest = new Set(resting);
    return [...selected, ...resting];
  });
}
