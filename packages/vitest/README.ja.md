# @burstci/vitest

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

export default defineConfig({
  plugins: [burstci()],
});
```

`vitest run` はいつも通りのままです。
`test.projects` を使う時も、ルートの設定に入れたプラグインがその中に書いた project にも効きます。
GitHub Actions では、記録を残すためにテストの step の前に [burstci/setup](https://github.com/burstci/setup) を足します。

## カバレッジ

burstci が一部のテストだけ流すと、プロジェクト全体にかけたカバレッジの閾値は、流さなかったテストの分で落ちます。
そのため絞った回では、記録の後に変わったファイルだけカバレッジを見ます。変わったファイルを通ったテストは全部流すので、そのファイルは全体が測られます。
全部流す回 (`all` モードや、選び方に自信がない時) は、設定どおりプロジェクト全体を見ます。
このための設定はありません。`coverage` の設定はそのままで `vitest run --coverage` を流してください。

Vitest 3 では変わったファイルを git から求めるため、記録した commit が checkout に要ります (GitHub Actions では `fetch-depth: 0`)。

テストは `bun test` などの別の道具で流して記録し、Vitest ではカバレッジだけ測る場合は、`burstci({ record: false })` にすると Vitest はその記録を読み、自分では書きません。

## 分かっている制約

- `vmThreads`・`vmForks` の pool では記録が取れません (その時は全部流します)。
