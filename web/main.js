const form = document.querySelector('form');
const config = document.querySelector('#config');
const upload = document.querySelector('#upload');
const submit = form.querySelector('button[type=submit]');
const output = document.querySelector('#output');
const status = document.querySelector('#status');
const download = document.querySelector('#download');
let latest;

config.value = JSON.stringify({
  input: {
    courts: 2,
    rounds: 6,
    players: Array.from('ABCDEFGHIJK', (id, index) => ({
      id, name: id, gender: index < 8 ? 'M' : 'F',
    })),
  },
  options: { seed: 13, timeLimitMs: 1000 },
}, null, 2);

function renderTable(selector, headings, rows, totals) {
  const table = document.createElement('table');
  const header = table.createTHead().insertRow();
  for (const heading of headings) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = heading;
    header.append(cell);
  }
  const body = table.createTBody();
  function addRow(section, [label, ...values]) {
    const row = section.insertRow();
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = label;
    row.append(heading);
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value;
    }
  }
  for (const values of rows) addRow(body, values);
  if (totals) addRow(table.createTFoot(), totals);
  document.querySelector(selector).replaceChildren(table);
}

function renderCards(matches, list, levels) {
  if (!matches.length) return '—';
  const strength = { A: 4, B: 3, C: 2, D: 1 };
  const cards = document.createDocumentFragment();
  for (const { court, teams } of matches) {
    const ratings = teams.map(team => team.map(id => levels.get(id) ?? '?'));
    const totals = ratings.map(team => team.reduce((sum, level) => sum + strength[level], 0));
    const card = document.createElement('div');
    card.textContent = `コート ${court}  ${teams.map(list).join(' vs ')}  （${ratings.map(team => team.join('.')).join(' vs ')}）`;
    if (totals.every(Number.isFinite) && totals[0] !== totals[1]) {
      card.className = 'level-gap';
    }
    cards.append(card);
  }
  return cards;
}

function render(input, result) {
  const names = new Map(input.players.map(player => [player.id, player.name?.trim() || player.id]));
  const name = id => names.get(id) ?? id;
  const levels = new Map(input.players.map(player => [player.id, player.level ?? '?']));
  const list = ids => ids.map(name).join('、') || '—';
  renderTable('#schedule', ['ラウンド', '試合', '休憩', '空きコート'],
    result.schedule.map(round => [
      round.number,
      renderCards(round.matches, list, levels),
      list(round.resting),
      round.unusedCourts.join('、') || '—',
    ]));
  const players = result.validation.stats.players;
  const genders = new Map(input.players.map(player => [player.id, player.gender]));
  const formatLabel = teams => {
    const femaleCounts = teams.map(team => team.filter(id => genders.get(id) === 'F').length);
    if (femaleCounts.includes(0) && femaleCounts.includes(2)) return 'MW';
    if (femaleCounts[0] !== femaleCounts[1]) return '＊';
    return ['MD', 'MIX', 'WD'][femaleCounts[0]];
  };
  const rounds = result.schedule.map(round => {
    const assignments = new Map();
    for (const { court, teams } of round.matches) {
      for (const id of teams[0]) assignments.set(id, { court, left: true });
      for (const id of teams[1]) assignments.set(id, { court, left: false });
    }
    const formats = [...round.matches].sort((a, b) => a.court - b.court)
      .map(({ teams }) => formatLabel(teams)).join(' / ');
    return [round.number, ...players.map(({ id }) => {
      const assignment = assignments.get(id);
      if (!assignment) return '';
      const number = document.createElement('span');
      number.textContent = assignment.court;
      if (assignment.left) number.className = 'court-left';
      number.setAttribute('aria-label', `コート${assignment.court}・${assignment.left ? '左' : '右'}のペア`);
      return number;
    }), formats || '—'];
  });
  const sameAvailability = new Set(input.players.map(({ start = 1, end = input.rounds }) =>
    `${start}:${end}`)).size <= 1;
  const totals = players.map(({ played, target }) => {
    const min = sameAvailability ? Math.floor(target) : target;
    const max = sameAvailability ? Math.ceil(target) : target;
    const count = document.createElement('span');
    count.textContent = played;
    if (played < min || played > max) {
      count.className = 'appearance-gap';
      count.title = `目標試合数 ${Number(min.toFixed(2))}${min === max ? '' : `〜${max}`}`;
    }
    return count;
  });
  renderTable('#players', ['ラウンド', ...players.map(({ id }) => name(id)), '種目'],
    rounds, ['計', ...totals, '']);
  document.querySelector('#result-score').textContent = `スコア ${result.score}`;
  document.querySelector('#summary').textContent =
    `${result.validation.stats.matches}試合・女子ダブルス ${result.womenMatches}試合・検証済み`;
  renderEvaluation(result, name);
  latest = result;
  output.hidden = false;
}

upload.addEventListener('change', async () => {
  const file = upload.files[0];
  if (!file) return;
  try {
    loadSettings(JSON.parse(await file.text()));
    status.textContent = '設定を読み込みました。';
  } catch (error) {
    status.textContent = `設定を読み込めませんでした。${error.message}`;
  } finally {
    upload.value = '';
  }
});

form.addEventListener('submit', event => {
  event.preventDefault();
  let worker;
  let url;
  const finish = () => {
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
    submit.disabled = false;
    upload.disabled = false;
  };
  output.hidden = true;
  try {
    if (config.value !== syncedJson) loadSettings(JSON.parse(config.value));
    const { input, options = {} } = settings;
    if (!input || typeof input !== 'object') throw new Error('input を指定してください。');
    url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = ({ data }) => {
      finish();
      try {
        if (data.error) throw new Error(data.error);
        render(input, data.result);
        status.textContent = '組み合わせを生成しました。';
      } catch (error) {
        status.textContent = error.message;
      }
    };
    worker.onerror = event => {
      finish();
      status.textContent = `探索を実行できませんでした。${event.message}`;
    };
    submit.disabled = true;
    upload.disabled = true;
    status.textContent = '探索中…';
    worker.postMessage({ input, options });
  } catch (error) {
    finish();
    status.textContent = error.message;
  }
});

function saveJson(value, filename) {
  const blob = new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

download.addEventListener('click', () => saveJson(latest, 'tennis-schedule.json'));

const fields = [...document.querySelectorAll('[data-setting]')];
const playerRows = document.querySelector('#player-settings tbody');
let settings;
let syncedJson;

function writeSettings() {
  config.value = JSON.stringify(settings, null, 2);
  syncedJson = config.value;
}

function settingObjects() {
  return {
    input: settings.input,
    options: settings.options ?? {},
    weights: settings.options?.weights ?? {},
  };
}

function loadSettings(value) {
  if (!Array.isArray(value?.input?.players) ||
      value.input.players.some(player => !player || typeof player !== 'object' || Array.isArray(player))) {
    throw new Error('設定JSONの input.players に選手の配列を指定してください。');
  }
  if ([value.options, value.options?.weights].some(item =>
    item != null && (typeof item !== 'object' || Array.isArray(item)))) {
    throw new Error('options と weights はオブジェクトで指定してください。');
  }
  settings = value;
  const groups = settingObjects();
  for (const field of fields) {
    const [group, key] = field.dataset.setting.split('.');
    const setting = groups[group][key];
    if (field.type === 'checkbox') field.checked = setting ?? (key === 'allowMixedVsMen');
    else field.value = setting ?? '';
  }
  renderPlayerSettings();
  writeSettings();
}

function renderPlayerSettings() {
  playerRows.replaceChildren();
  for (const player of settings.input.players) {
    const row = playerRows.insertRow();
    for (const [key, label, choices] of [
      ['id', 'ID'], ['name', '名前'], ['gender', '性別', [['M', '男性'], ['F', '女性']]],
      ['level', '実力級', [['', '未設定'], ...[...'ABCD'].map(level => [level, level])]],
      ['start', '参加開始'], ['end', '参加終了'],
    ]) {
      const field = document.createElement(choices ? 'select' : 'input');
      field.dataset.field = key;
      field.setAttribute('aria-label', label);
      const numeric = key === 'start' || key === 'end';
      if (numeric) {
        field.type = 'number';
        field.min = 1;
      }
      if (choices) {
        for (const [value, text] of choices) field.add(new Option(text, value));
      }
      field.value = player[key] ?? '';
      field.addEventListener('change', () => {
        if (field.value === '' && key !== 'id') delete player[key];
        else player[key] = numeric ? field.valueAsNumber : field.value;
        writeSettings();
      });
      row.insertCell().append(field);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '削除';
    remove.addEventListener('click', () => {
      settings.input.players.splice(settings.input.players.indexOf(player), 1);
      renderPlayerSettings();
      writeSettings();
    });
    row.insertCell().append(remove);
  }
}

for (const field of fields) {
  field.addEventListener('change', () => {
    const [group, key] = field.dataset.setting.split('.');
    const groups = settingObjects();
    if (group !== 'input') settings.options = groups.options;
    if (group === 'weights') settings.options.weights = groups.weights;
    if (field.type === 'checkbox') groups[group][key] = field.checked;
    else if (field.value === '') delete groups[group][key];
    else groups[group][key] = field.valueAsNumber;
    writeSettings();
  });
}

document.querySelector('#add-player').addEventListener('click', () => {
  let number = settings.input.players.length + 1;
  while (settings.input.players.some(player => player.id === `player-${number}`)) number++;
  settings.input.players.push({ id: `player-${number}`, gender: 'M' });
  renderPlayerSettings();
  writeSettings();
  playerRows.lastElementChild.querySelector('[data-field=name]').focus();
});

document.querySelector('#apply-json').addEventListener('click', () => {
  try {
    loadSettings(JSON.parse(config.value));
    status.textContent = 'JSONをフォームに反映しました。';
  } catch (error) {
    status.textContent = error.message;
  }
});

document.querySelector('#save-settings').addEventListener('click', () => {
  if (!form.reportValidity()) return;
  try {
    if (config.value !== syncedJson) loadSettings(JSON.parse(config.value));
    saveJson(settings, 'setting.json');
  } catch (error) {
    status.textContent = error.message;
  }
});

loadSettings(JSON.parse(bundledSettings ?? config.value));

async function loadAdjacentSettings() {
  if (!['http:', 'https:'].includes(location.protocol)) return;
  const initial = settings;
  const initialJson = config.value;
  try {
    const response = await fetch(new URL('setting.json', location.href), { cache: 'no-store' });
    if (response.status === 404) return;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const value = await response.json();
    if (settings === initial && config.value === initialJson && !submit.disabled) loadSettings(value);
  } catch (error) {
    if (settings === initial && config.value === initialJson && !submit.disabled) {
      status.textContent = `setting.json を読み込めませんでした。${error.message}`;
    }
  }
}

void loadAdjacentSettings();

const penaltyLabels = {
  fairness: '出場回数の偏り',
  partnerRepeats: 'ペアの重複',
  opponentRepeats: '対戦相手の重複',
  levelGap: '実力差',
  consecutiveRests: '連続休憩',
  womenShortfall: '女子ダブルス希望数の不足',
  womenPairVsOther: '女子ペアと他形式の対戦',
  longPlayStreak: '連続出場の上限超過',
};

function appendItem(list, label) {
  const item = document.createElement('li');
  item.textContent = label;
  list.append(item);
  return item;
}

function renderEvaluation({ penalties, schedule, warnings }, name) {
  renderTable('#penalties', ['評価項目', '数値'],
    Object.entries(penaltyLabels).map(([key, label]) => [label, penalties[key]]));
  const warning = document.querySelector('#warnings');
  warning.textContent = warnings.map(message =>
    message === 'Appearance targets differ from the selected schedule; see player differences and applicable constraints'
      ? '目標の試合数から外れた選手がいます。選手別集計の「計」で赤く表示された試合数を確認してください。'
      : message
  ).join(' ');
  warning.hidden = !warnings.length;

  const previousMeetings = new Map();
  const list = document.querySelector('#repeated-matches');
  list.replaceChildren();
  let repeatedMatches = 0;
  const playerLabel = id => `${name(id)}（${id}）`;
  const location = ({ number, court }) => `第${number}ラウンド・コート${court}`;

  for (const { number, matches } of schedule) {
    for (const { court, teams } of matches) {
      const meeting = { number, court, teams };
      const repeatedPairs = [];
      for (const a of teams[0]) {
        for (const b of teams[1]) {
          const key = JSON.stringify([a, b].sort());
          const previous = previousMeetings.get(key);
          if (previous) repeatedPairs.push({ a, b, previous });
          previousMeetings.set(key, meeting);
        }
      }
      if (!repeatedPairs.length) continue;

      repeatedMatches++;
      const item = appendItem(list, `${location(meeting)}（${repeatedPairs.length}件）`);
      const pairs = document.createElement('ul');
      item.append(pairs);
      for (const { a, b, previous } of repeatedPairs) {
        const pair = appendItem(pairs,
          `${playerLabel(a)} 対 ${playerLabel(b)}（前回 ${location(previous)}）`);
        const lineup = document.createElement('div');
        const pairing = previous.teams.map(team => team.map(playerLabel).join('・')).join(' 対 ');
        lineup.textContent = `前回の組合せ　${pairing}`;
        pair.append(lineup);
      }
    }
  }
  list.hidden = !repeatedMatches;
  document.querySelector('#repeat-count').textContent =
    `対戦相手が重複した試合　${repeatedMatches}試合`;
}