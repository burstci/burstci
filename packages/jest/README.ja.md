# @burstci/jest

**公式サイト: [burstci.com](https://burstci.com)**

[English](README.md) | 日本語

Jest の設定を包んで、変更に関係するテストだけを流します。しくみは [burstci の README](../../README.ja.md) にあります。

## インストール

```sh
npm install --save-dev @burstci/jest
```

Jest 27〜30、Node 22.12 以降に対応しています。それより古い Jest では、その旨を表示し、記録せずに全件を流します。

## 設定

```js
// jest.config.js
const mode = process.env.TEST_MODE === "all" ? "all" : "select";

module.exports = require("@burstci/jest")(
  {
    // 今の設定
  },
  { mode },
);
```

`mode` は必須です。それぞれの値の意味は [モード](../../README.ja.md#モード) を見てください。
この例は `TEST_MODE` が `all` なら全部、それ以外なら関係するテストだけを流します。変数名は自由です。

設定を返す関数も渡せます: `require("@burstci/jest")(async () => ({ ... }), { mode })`。
`jest` はいつも通りのままです。
`projects` を使う時も、その中に書いた project に効き、Jest 29.3 以上ならパスや glob で書いた project (`"<rootDir>/packages/*"` など) にも効きます。
独自の `transform` があるファイルを変換する時に読んだファイル (変換が起動したプロセスが読んだ物も含む) は、Jest がメモリ上の変換結果を使い回した時も、その変換後のファイルを読み込んだ全テストの依存として記録します。
記録する時は、Jest が前回の実行でキャッシュした変換結果を使わないので、これらの変換をもう一度実行します。
GitHub Actions では、記録を残すためにテストの step の前に [burstci/setup](https://github.com/burstci/setup) を足し、[GitHub Actions](../../README.ja.md#github-actions) の例のように workflow で `TEST_MODE` を渡します。

## 分かっている制約

- CLI に `--reporters` を渡すと burstci の reporter が外れ、記録が残りません (選ぶ方は動きます)。
- Jest のランタイムを使わない独自の `runner` (テストファイルごとに子プロセスで流すものなど) は記録できないため、全件流し続け、その旨を表示します。

## 選んだ理由の記録

毎回、各テストを流した理由と流さなかったテストを `.burstci/last-selection.json` に書きます。[選んだ理由の記録](../../README.ja.md#選んだ理由の記録) を見てください。
