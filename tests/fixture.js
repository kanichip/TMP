export const input = {
  courts: 2,
  rounds: 6,
  players: [...'ABCDEFGHIJK'].map((id, index) => ({ id, gender: index < 8 ? 'M' : 'F' })),
};

export const schedule = [
  ['AD', 'FG', 'BI', 'CE', 'HJK'],
  ['DF', 'BK', 'AE', 'HJ', 'CGI'],
  ['CI', 'AH', 'DG', 'EJ', 'BFK'],
  ['CJ', 'FK', 'BG', 'HI', 'ADE'],
  ['AK', 'BE', 'DJ', 'CH', 'FGI'],
  ['CF', 'EG', 'DK', 'AI', 'BHJ'],
].map(([a, b, c, d, resting], index) => ({
  number: index + 1,
  matches: [{ court: 1, teams: [[...a], [...b]] }, { court: 2, teams: [[...c], [...d]] }],
  resting: [...resting],
  unusedCourts: [],
}));
