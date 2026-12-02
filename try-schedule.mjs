import { optimize } from './index.js'
import { matchFormat } from './src/formats.js'

const input = {
    courts: 2,
    rounds: 8,
    players: [
        { id: 'A', name: '伊藤 大輔', gender: 'M', level:  'A'},
        { id: 'B', name: '加藤 葵', gender: 'M', level:  'A'},
        { id: 'C', name: '吉田 蓮', gender: 'M', level:  'A'},
        { id: 'D', name: '高橋 誠', gender: 'M', level:  'A'},
        { id: 'E', name: '佐々木 陸', gender: 'M', level:  'A'},
        { id: 'F', name: '佐藤 健太', gender: 'M', level:  'B'},
        { id: 'G', name: '山本 翔太', gender: 'M', level:  'B'},
        { id: 'H', name: '小林 拓海', gender: 'M', level:  'B'},
        { id: 'I', name: '中村 凛', gender: 'M', level:  'D'},
        { id: 'j', name: '山田 芽依', gender: 'F', level:  'C'},
        { id: 'k', name: '田中 結衣', gender: 'F', level:  'C'},
        { id: 'l', name: '渡辺 陽菜', gender: 'F', level:  'C'},
        { id: 'm', name: '鈴木 美咲', gender: 'F', level:  'C'},
        { id: 'n', name: '鈴木 明子', gender: 'F', level:  'D'},
    ],
    womenMinimum: 1,
    allowMixedVsMen: true,　/* 「男子ダブルス vs ミックス」を組合せに入れないようにする*/
}

const result = optimize(input, {
    seed: 13,
    weights: {
        opponentRepeats: 100, // 対戦相手の重複
        // 最終2ラウンドを両方休む選手1人あたりの追加点。0で追加分を無効にする。
        finalConsecutiveRests: 300,
    },
    maxIterations: 20_000,
})
console.log('探索の終了理由', result.search.status)
const playersById = new Map(input.players.map(player => [player.id, player]))
const scheduleForDisplay = result.schedule.map(round => ({
  ...round,
  matches: round.matches.map(match => ({
    ...match,
    levels: match.teams.map(team => team.map(id => playersById.get(id)?.level ?? '?').join('')).join('-'),
  })),
}))
console.dir(scheduleForDisplay, { depth: null })

const { matches, players } = result.validation.stats
const namesById = new Map(input.players.map(({ id, name }) => [id, name ?? id]))
const formatLabels = {
  MMMM: 'MD',
  FFFF: 'WD',
  FMFM: 'MIX',
  FMMM: '*',
  FFMM: 'WD対MD',
  FFFM: 'WD対MIX',
}
const roundWidth = Math.max('合計'.length * 2, String(result.schedule.length).length)
const courtNumbers = Array.from({ length: input.courts }, (_, i) => i + 1)
const columnWidths = players.map(({ id, played }) => Math.max(
  id.length, String(played).length, String(input.courts).length,
))
const columns = values => values.map((value, index) =>
  String(value ?? '').padStart(columnWidths[index]),
).join(' ')
const header = columns(players.map(({ id }) => id))
const divider = `${'-'.repeat(roundWidth)}-+-${'-'.repeat(header.length)}-+`

console.log('\nラウンド別コート一覧')
console.log(`${' '.repeat(roundWidth)} | ${header} | 試合形式（コート順）`)
console.log(divider)
for (const { number, matches: roundMatches } of result.schedule) {
  const courtsByPlayer = new Map()
  const formatsByCourt = new Map()
  for (const { court, teams } of roundMatches) {
    for (const id of teams.flat()) courtsByPlayer.set(id, court)
    formatsByCourt.set(court, formatLabels[matchFormat(teams, playersById)])
  }
  const assignments = columns(players.map(({ id }) => courtsByPlayer.get(id)))
  const formats = courtNumbers.map(court => formatsByCourt.get(court) ?? '-').join(',')
  console.log(`${String(number).padStart(roundWidth)} | ${assignments} | ${formats}`)
}
console.log(divider)
console.log(`${' '.repeat(roundWidth - 4)}合計 | ${columns(players.map(({ played }) => played))} |`)
console.log('空欄は出場なし、- は未使用コート、* は男子ペア対ミックスペア')

console.log(`\n全体の試合数　${matches}試合`)
console.log()

const penaltyLabels = {
  fairness: '出場回数の偏り',
  partnerRepeats: 'ペアの重複',
  opponentRepeats: '対戦相手の重複',
  levelGap: '実力差',
  consecutiveRests: '連続休憩',
  finalConsecutiveRests: '最終2ラウンドの連続休憩',
  womenShortfall: '女子ダブルス希望数の不足',
  womenPairVsOther: '女子ペアと他形式の対戦',
  longPlayStreak: '連続出場の上限超過',
}

const labelWidth = Math.max(...Object.values(penaltyLabels).map(label => label.length))
console.log(`${'評価項目'.padEnd(labelWidth, '　')}  数値`)
for (const [key, value] of Object.entries(result.penalties)) {
  console.log(`${penaltyLabels[key].padEnd(labelWidth, '　')}  ${value}`)
}

const previousMeetings = new Map()
const repeatedMatches = []
const playerLabel = id => `${namesById.get(id)}（${id}）`

for (const { number, matches } of result.schedule) {
  for (const { court, teams } of matches) {
    const [first, second] = teams
    const meeting = { number, court, teams }
    const repeatedPairs = []
    for (const a of first) {
      for (const b of second) {
        const key = JSON.stringify([a, b].sort())
        const previous = previousMeetings.get(key)
        if (previous) repeatedPairs.push({ a, b, previous })
        previousMeetings.set(key, meeting)
      }
    }
    if (repeatedPairs.length) repeatedMatches.push({ number, court, repeatedPairs })
  }
}

console.log(`\n対戦相手が重複した試合　${repeatedMatches.length}試合`)
for (const { number, court, repeatedPairs } of repeatedMatches) {
  console.log(`  第${number}ラウンド・コート${court}（${repeatedPairs.length}件）`)
  for (const { a, b, previous } of repeatedPairs) {
    console.log(`    ${playerLabel(a)} 対 ${playerLabel(b)}（前回 第${previous.number}ラウンド・コート${previous.court}）`)
    const pairing = previous.teams.map(team => team.map(playerLabel).join('・')).join(' 対 ')
    console.log(`      前回の組合せ　${pairing}`)
  }
}

console.log('\n選手別の対戦相手の重複回数')
for (const { id, opponents } of players) {
  const repeats = opponents.reduce((total, { count }) => total + count - 1, 0)
  console.log(`  ${playerLabel(id)}　${repeats}件`)
}

console.log(`\n合計ペナルティ　${result.score}点`)
