# TennisMatchManager

テニスのダブルス組合せを生成・検証する JavaScript エンジンです。

## 実行とテスト

Node.js 22 以降で動作します。外部依存やビルドは不要です。プロジェクトのルートから `npm test` または `node --test tests/*.test.js` を実行してください。

Node.js の REPL をプロジェクトのルートで起動すると、次のように試せます。

```js
const { optimize } = await import('./index.js')
const { input } = await import('./tests/fixture.js')
const result = optimize(input, { seed: 13, timeLimitMs: 500 })
console.table(result.schedule)
console.log(result.penalties, result.search)
```

## 入力

- `courts` はコート数、`rounds` はラウンド数。ラウンド番号とコート番号は 1 始まりです。
- `players` は `{ id, name?, gender, level?, start?, end? }` の配列です。ID は一意の文字列、性別は `F` または `M`、実力級は `A`〜`D` または `null`。参加区間の両端を含み、省略すると全ラウンドです。
- `fixedRounds` には以前の出力のラウンドをそのまま渡せます。各ラウンドは `{ number, matches, resting, unusedCourts }`、各試合は `{ court, teams: [[id, id], [id, id]] }` です。途中退出者の ID は選手一覧に残し、`end` を実際の最終参加ラウンドに設定します。
- `womenTarget` は女子ダブルスの希望数、`womenMinimum` は必須の最低数です。初期値はどちらも 0 です。
- `allowMixedVsMen` はミックスペア対男子ペアの許否で、初期値は `true` です。`allowWomenPairVsOther` は女子ペア対男子またはミックスペアの許否で、初期値は `false` です。ミックスペア同士は許容します。

未固定ラウンドは参加人数に応じた最大面数を使います。許可された形式ではその面数を埋められない場合や、女子ダブルスの必須最低数を達成できない場合は、`InfeasibleScheduleError` に理由を入れて返します。希望数だけが不可能な場合は有効な組合せと警告を返します。固定ラウンドの実績には当時のコート使用状況と試合形式を保持し、参加条件・構造・重複を検証します。

## 探索と結果

`optimize(input, options)` は組合せ、独立検証による選手別の出場・休憩・対戦集計、ペナルティの内訳、探索の終了理由を返します。`prepare`、`validate`、`evaluate` は個別にも利用できます。後者の二つには `prepare(input)` の結果とラウンド順の組合せを渡します。評価には検証済みの組合せを渡してください。

- 標準は `strategy: 'women-first'` です。女子の出場と形式を決め、残りの枠を男子で埋めてから、焼きなまし法で入れ替えます。`'random'` は比較用で、無作為配置が制約違反なら実行可能な形式を無作為に選びます。
- `seed` と `maxIterations` を固定して、時間制限や外部停止なしで再実行すると同じ組合せを再現できます。時間上限は `timeLimitMs` で指定でき、実行可能性の判定と初期解の作成後に探索を打ち切ります。
- `onProgress` には反復回数と最良スコアを通知します。同期実行中は `shouldStop` または `onProgress` 内からの `AbortController.abort()` で停止できます。別タスクからの非同期割り込みには、将来の Worker 統合が必要です。
- `weights` には `defaultWeights` の項目を個別に指定でき、0 で評価から外せます。女子ダブルス希望不足の初期重みは 100、実力差は 80、長い連続出場は 0 です。実力不明の選手を含む試合は実力差を評価せず、`unratedMatches` に計上します。
- `weights.finalConsecutiveRests` は、最終2ラウンドを両方休む選手1人あたりの追加ペナルティです。通常の連続休憩の重みに上乗せされ、既定値は 0 です。
- 同一参加区間の選手は目標出場数の切り捨て・切り上げ範囲で評価します。参加区間が異なる場合は、各ラウンドの出場枠を参加可能人数で割った機会の合計を目標にします。

探索は終了時点の最良解を返します。スコア 0 の場合、その重みで定義した評価関数の下限に達しています。
