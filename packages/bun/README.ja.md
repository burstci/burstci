# @burstci/bun

**公式サイト: [burstci.com](https://burstci.com)**

[English](README.md) | 日本語

変更に関係するテストだけを流す `bun test` の preload です。しくみは [burstci の README](../../README.ja.md) にあります。

## インストール

```sh
bun add --dev @burstci/bun
```

bun 1.2.22〜1.4 に対応しています。

## 設定

```ts
// burstci.ts
import burstci from "@burstci/bun";

const mode = process.env.TEST_MODE === "all" ? "all" : "select";

await burstci({ mode });
```

```toml
# bunfig.toml
[test]
preload = ["./burstci.ts"]
```

`mode` は必須です。それぞれの値の意味は [モード](../../README.ja.md#モード) を見てください。
この例は `TEST_MODE` が `all` なら全部、それ以外なら関係するテストだけを流します。変数名は自由です。

`bun test` はいつも通りのままです。
GitHub Actions では、記録を残すためにテストの step の前に [burstci/setup](https://github.com/burstci/setup) を足し、[GitHub Actions](../../README.ja.md#github-actions) の例のように workflow で `TEST_MODE` を渡します。

## 絞り込み

bun はテストファイル間でモジュールの状態を共有するため、前のファイルが呼んだ関数も呼んだものとして数え、飛ばせるテストが減ります。
`bun test --isolate` で流すとテストファイルごとの呼び出しだけを記録し、変えた関数を呼んだテストまで絞れます。この時 bun には最後のファイルの後に動く仕組みが無いので、記録はテストファイルごとに保存し直します。

## カバレッジ

`bunfig.toml` の `coverageThreshold` はそのままで、これまでどおり `bun test --coverage` を流してください。ほかの設定は要りません。
burstci が一部のテストだけ流す回は、記録の後に変わったファイルだけに閾値をかけます。変わったファイルを呼んだテストは全部流すので、そのファイルは全体が測られます。
それ以外のファイルは `.burstci/node_modules/` の下の道から読み込むので、bun のカバレッジの表に入りません。
変わっていないファイルは記録と比べます。今流したテストと、飛ばしたテストが記録の中で呼んでいた関数を合わせて数え、テストを消したり書き換えたりして呼ばれなくなった関数があり、そのファイルが関数の閾値を下回ったら、行番号を出して失敗にします。行のカバレッジは変わったファイルだけ bun が測ります。一部のテストだけ流す時 (ファイルの指定・`-t`・`--shard`・`--only`) は比べず、その旨を表示します。
全部流す回 (`all` モードや、依存を追えない時) は、プロジェクト全体を見ます。
bun 1.4 より前では、`bun test --coverage` は毎回すべてのテストを流します。`--coverage` を付けない回は、これまで通り絞り込みます。

## 選んだ理由の記録

毎回、各テストを流した理由と流さなかったテストを `.burstci/last-selection.json` に書きます。[選んだ理由の記録](../../README.ja.md#選んだ理由の記録) を見てください。
