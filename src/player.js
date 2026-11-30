export const levels = Object.freeze({ A: 4, B: 3, C: 2, D: 1 });

export function integer(value, name, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new TypeError(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

export function readPlayer(player, rounds) {
  const { id, name = id, gender, level = null, start = 1, end = rounds } = player;
  if (typeof id !== 'string' || !id.trim() || typeof name !== 'string') {
    throw new TypeError('Each player needs a non-empty string ID and a string name');
  }
  if (!['F', 'M'].includes(gender) || (level !== null && (typeof level !== 'string' || !Object.hasOwn(levels, level)))) {
    throw new TypeError(`Invalid gender or level for ${id}`);
  }
  integer(start, 'start', 1, rounds);
  integer(end, 'end', start, rounds);
  return { id, name, gender, level, start, end };
}
