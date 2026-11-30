export function allowedFormats(rules) {
  const formats = ['MMMM', 'FMFM', 'FFFF'];
  if (rules.allowMixedVsMen) formats.push('FMMM');
  if (rules.allowWomenPairVsOther) formats.push('FFMM', 'FFFM');
  return formats;
}

export function matchFormat(teams, players) {
  const women = teams.map(team => team.filter(id => players.get(id).gender === 'F').length);
  const [first, second] = women.sort((a, b) => b - a);
  return ['MM', 'FM', 'FF'][first] + ['MM', 'FM', 'FF'][second];
}
