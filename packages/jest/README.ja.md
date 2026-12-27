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

## 関数単位の選択

ファイルの変更が関数の中だけなら、その関数を呼んだテストファイルだけを流します。
`all` モードの時に、設定された `transform` の前に、ソースの各関数へ呼び出しの印を差し込みます。source map は元のコードを指したままです。

関数の外の変更は、文ごとに比べます。

- コメント・書式・型だけの変更では、テストを選びません。ただし、関数のソースの文字列 (`toString()`) を読んだテストは選び、`typia` のように型をコードに変える依存がある repo では、型の変更をファイル単位に戻します。
- そのファイルの中だけで使う定数・クラス・関数の変更は、それを使う関数を呼んだテストファイルを選びます。

次の時はファイル単位に戻し、そのファイルを読み込んだテストファイルを全部流します。

- import・export・読み込みの時に動く文の変更、または JavaScript・TypeScript 以外のファイルの変更
- テストファイルが子プロセスや worker を起こした、または同じファイルを `fs` でも読んだ
- 独自の `testEnvironment`・`globalSetup`・Jest の設定ファイルなど、テストファイルの外でも同じファイルを読み込んだ
- Node が 22.15 より古い
- `ts-jest` か `jest-preset-angular` が、オプションの `isolatedModules: true` なしで変換している (渡されたコードの型を調べるため)
- 記録した回か選ぶ回で、カバレッジが有効
- 記録した回が、ファイルの中の一部のテストだけを流した (`-t`)、または途中で止まった
- 記録した回が使っている間に、そのファイルを編集した

## 分かっている制約

- CLI に `--reporters` を渡すと burstci の reporter が外れ、記録が残りません (選ぶ方は動きます)。
- Jest のランタイムを使わない独自の `runner` (テストファイルごとに子プロセスで流すものなど) は記録できないため、全件流し続け、その旨を表示します。

## 選んだ理由の記録

毎回、各テストを流した理由と流さなかったテストを `.burstci/last-selection.json` に書きます。[選んだ理由の記録](../../README.ja.md#選んだ理由の記録) を見てください。
