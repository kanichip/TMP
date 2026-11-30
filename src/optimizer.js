import { makeRound, prepare } from './allocator.js';
import { defaultWeights, evaluate } from './evaluator.js';
import { allowedFormats, matchFormat } from './formats.js';
import { initialOrders, layoutsFor } from './initializer.js';
import { integer } from './player.js';
import { inspectRound, validate } from './validator.js';

export class InfeasibleScheduleError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'InfeasibleScheduleError';
    this.details = details;
  }
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function optimize(input, options = {}) {
  const start = performance.now();
  const plan = prepare(input);
  const seed = integer(options.seed ?? Math.floor(Math.random() * 2 ** 32), 'seed', 0, 2 ** 32 - 1);
  const maxIterations = integer(options.maxIterations ?? 20000, 'maxIterations');
  const timeLimitMs = options.timeLimitMs ?? Infinity;
  if (timeLimitMs !== Infinity && (!Number.isFinite(timeLimitMs) || timeLimitMs < 0)) {
    throw new TypeError('timeLimitMs must be non-negative');
  }
  const maxPlayStreak = integer(options.maxPlayStreak ?? 3, 'maxPlayStreak', 1);
  const restartEvery = integer(options.restartEvery ?? 4000, 'restartEvery', 1);
  const strategy = options.strategy ?? 'women-first';
  if (!['women-first', 'random'].includes(strategy)) throw new TypeError('Unknown initial strategy');
  for (const [key, weight] of Object.entries(options.weights ?? {})) {
    if (!Object.hasOwn(defaultWeights, key) || !Number.isFinite(weight) || weight < 0) {
      throw new TypeError(`Invalid weight: ${key}`);
    }
  }
  const random = seededRandom(seed);
  const mutable = [];
  let fixedWomen = 0;
  const layouts = plan.slots.map((slot, index) => {
    const fixed = plan.fixed.get(slot.number);
    if (fixed) {
      const issues = inspectRound(plan, slot, fixed, true);
      if (issues.length) throw new InfeasibleScheduleError(issues.join('; '), { round: slot.number });
      fixedWomen += fixed.matches.filter(match => matchFormat(match.teams, plan.players) === 'FFFF').length;
      return null;
    }
    if (slot.used) mutable.push(index);
    const states = layoutsFor(plan, slot, random);
    if (!states.length) {
      throw new InfeasibleScheduleError(`R${slot.number}: cannot use ${slot.used} courts with the allowed match formats`, { round: slot.number });
    }
    return { states, max: states.reduce((max, state) => Math.max(max, state.doubles), 0) };
  });
  const maximumWomenMatches = layouts.reduce((sum, layout) => sum + (layout?.max ?? 0), fixedWomen);
  if (maximumWomenMatches < plan.rules.womenMinimum) {
    throw new InfeasibleScheduleError(
      `Women’s doubles minimum ${plan.rules.womenMinimum} exceeds maximum ${maximumWomenMatches}`,
      { maximumWomenMatches },
    );
  }
  const warnings = [];
  if (plan.rules.womenTarget > maximumWomenMatches) {
    warnings.push(`Women’s doubles target ${plan.rules.womenTarget} exceeds maximum ${maximumWomenMatches}`);
  }
  const desired = Math.min(maximumWomenMatches, Math.max(plan.rules.womenMinimum, plan.rules.womenTarget));
  const scoreSchedule = schedule => evaluate(plan, schedule, options.weights, maxPlayStreak);
  function initialize(target) {
    const orders = initialOrders(plan, layouts, fixedWomen, random, strategy, target);
    const schedule = plan.slots.map((slot, index) => plan.fixed.get(slot.number) ?? makeRound(slot, orders[index], plan.courts));
    return { orders, schedule, evaluation: scoreSchedule(schedule) };
  }
  let current = initialize(strategy === 'women-first' ? desired : plan.rules.womenMinimum);
  let best = current;
  const initialScore = current.evaluation.score;
  const formats = allowedFormats(plan.rules);
  let iterations = 0;
  let status = 'iteration-limit';
  const choose = array => array[Math.floor(random() * array.length)];
  while (true) {
    if (options.signal?.aborted || options.shouldStop?.()) { status = 'stopped'; break; }
    if (best.evaluation.score === 0) { status = 'zero-score'; break; }
    if (!mutable.length) { status = 'no-mutable-matches'; break; }
    if (performance.now() - start >= timeLimitMs) { status = 'time-limit'; break; }
    if (iterations >= maxIterations) break;
    iterations++;
    const phase = (iterations - 1) % restartEvery;
    if (iterations > 1 && phase === 0) {
      const target = strategy === 'women-first' ? choose([plan.rules.womenMinimum, desired]) : plan.rules.womenMinimum;
      current = initialize(target);
    } else {
      const orders = [...current.orders];
      const schedule = [...current.schedule];
      const changed = new Set([choose(mutable)]);
      if (random() < 0.2) changed.add(choose(mutable));
      let permitted = true;
      for (const index of changed) {
        const slot = plan.slots[index];
        const order = [...orders[index]];
        const a = Math.floor(random() * slot.used * 4);
        const b = Math.floor(random() * (order.length - 1));
        const other = b >= a ? b + 1 : b;
        [order[a], order[other]] = [order[other], order[a]];
        orders[index] = order;
        const round = makeRound(slot, order, plan.courts);
        permitted &&= round.matches.every(match => formats.includes(matchFormat(match.teams, plan.players)));
        schedule[index] = round;
      }
      if (permitted) {
        const evaluation = scoreSchedule(schedule);
        const delta = evaluation.score - current.evaluation.score;
        const temperature = Math.max(1, initialScore / 10) * 0.005 ** (phase / Math.min(restartEvery, maxIterations));
        if (evaluation.womenMatches >= plan.rules.womenMinimum
            && (delta <= 0 || random() < Math.exp(-delta / temperature))) {
          current = { orders, schedule, evaluation };
        }
      }
    }
    if (current.evaluation.score < best.evaluation.score) best = current;
    options.onProgress?.({ iterations, bestScore: best.evaluation.score });
  }
  const schedule = structuredClone(best.schedule);
  const validation = validate(plan, schedule);
  if (!validation.valid) throw new Error(`Optimizer produced an invalid schedule: ${validation.errors.join('; ')}`);
  if (best.evaluation.penalties.fairness > 0) {
    warnings.push('Appearance targets differ from the selected schedule; see player differences and applicable constraints');
  }
  return {
    schedule, validation, warnings, ...best.evaluation,
    search: { seed, strategy, initialScore, iterations, status, elapsedMs: performance.now() - start },
  };
}
