# @burstci/vitest

**公式サイト: [burstci.com](https://burstci.com)**

[English](README.md) | 日本語

変更に関係するテストだけを流す Vitest のプラグインです。しくみは [burstci の README](../../README.ja.md) にあります。

## インストール

```sh
npm install --save-dev @burstci/vitest
```

Vitest 3.1〜5、Node 22.12 以降に対応しています。

## 設定

```ts
// vitest.config.ts
import burstci from "@burstci/vitest";
import { defineConfig } from "vitest/config";

const mode = process.env.TEST_MODE === "all" ? "all" : "select";

export default defineConfig({
  plugins: [burstci({ mode })],
});
```

`mode` は必須です。それぞれの値の意味は [モード](../../README.ja.md#モード) を見てください。
この例は `TEST_MODE` が `all` なら全部、それ以外なら関係するテストだけを流します。変数名は自由です。
`vitest run` はいつも通りのままです。
`vitest.config.cjs` のような CommonJS の設定では `const burstci = require("@burstci/vitest")` で読み込めます。
`test.projects` を使う時も、ルートの設定に入れたプラグインがその中に書いた project にも効きます。
設定ファイルだけの project はプラグインが Vitest の reporter に足す reporter で記録とテストの絞り込みをするため、そうした project で CLI に `--reporter` を渡すと記録を残さず、その project のテストを全部流します。reporter は設定の `reporters` で指定してください。
GitHub Actions では、記録を残すためにテストの step の前に [burstci/setup](https://github.com/burstci/setup) を足し、[GitHub Actions](../../README.ja.md#github-actions) の例のように workflow で `TEST_MODE` を渡します。

## script からモードを切り替える

環境変数の代わりに Vitest 自身の `--mode` で選べます。

```ts
export default defineConfig(({ mode }) => ({
  plugins: [burstci({ mode: mode === "all" ? "all" : "select" })],
}));
```

これで `vitest run --mode all` は全部流し、`vitest run` は関係するテストだけ流します。

## 関数単位の選択

ファイルの変更が関数の中だけなら、その関数を呼んだテストファイルだけを流します。
`all` モードの時に、Vitest が変換するソースの各関数へ呼び出しの印を差し込みます。source map も付けるので、エラーの位置は元のコードを指したままです。

関数の外の変更は、文ごとに比べます。

- コメント・書式・型だけの変更では、テストを選びません。ただし、関数のソースの文字列 (`toString()`) を読んだテストは選び、`typia` のように型をコードに変える依存がある repo では、型の変更をファイル単位に戻します。
- そのファイルの中だけで使う定数・クラス・関数の変更は、それを使う関数を呼んだテストファイルを選びます。

次の時はファイル単位に戻し、そのファイルを読み込んだテストファイルを全部流します。

- import・export・読み込みの時に動く文の変更、または `.vue` など JavaScript・TypeScript 以外のファイルの変更
- テストファイルが子プロセスや worker を起こした、または同じファイルを `fs` や `?raw` でも読んだ
- 記録した回か選ぶ回で、カバレッジが有効
- 記録した回が、ファイルの中の一部のテストだけを流した (`-t`・タグ・`file:行`)、または途中で止まった
- 記録した回が使っている間に、そのファイルを編集した
- project が設定ファイルだけ (`projects: ["packages/*"]`) で、その中でこのプラグインを使っていない

## カバレッジ

burstci が一部のテストだけ流すと、プロジェクト全体にかけたカバレッジの閾値は、流さなかったテストの分で落ちます。
そのため絞った回では、記録の後に変わったファイルだけカバレッジを見ます。変わったファイルを読み込んだテストは全部流すので、そのファイルは全体が測られます。
全部流す回 (`all` モードや、選び方に自信がない時) は、設定どおりプロジェクト全体を見ます。
このための設定はありません。`coverage` の設定はそのままで `vitest run --coverage` を流してください。

Vitest 3 では変わったファイルを git から求めるため、記録した commit が checkout に要ります (GitHub Actions では `fetch-depth: 0`)。

テストは `bun test` などの別の道具で流して記録し、Vitest ではカバレッジだけ測る場合は、`burstci({ record: false })` にすると Vitest はその記録を読み、自分では書きません。

## 分かっている制約

- `vmThreads`・`vmForks` の pool では記録が取れません (その時は全部流します)。
- browser mode のテストファイルは記録できないため、毎回流します。記録の後にその数を表示します。

## 選んだ理由の記録

毎回、各テストを流した理由と流さなかったテストを `.burstci/last-selection.json` に書きます。[選んだ理由の記録](../../README.ja.md#選んだ理由の記録) を見てください。
