# @burstci/bun

[English](README.md) | 日本語

変更に関係するテストだけを流す `bun test` の preload です。しくみは [burstci の README](../../README.ja.md) にあります。

## インストール

```sh
bun add --dev @burstci/bun
```

bun 1.2.22〜1.4 に対応しています。

## 設定

```toml
# bunfig.toml
[test]
preload = ["@burstci/bun"]
```

`bun test` はいつも通りのままです。
GitHub Actions では、記録を残すためにテストの step の前に [burstci/setup](https://github.com/burstci/setup-dev) を足します。

## 絞り込み

bun はテストファイル間でモジュールの状態を共有するため、前のファイルが呼んだ関数も呼んだものとして数え、飛ばせるテストが減ります。
`bun test --isolate` で流すとテストファイルごとの呼び出しだけを記録し、変えた関数を呼んだテストまで絞れます。

## カバレッジ

`bunfig.toml` の `coverageThreshold` は、burstci が一部のテストだけ流すと落ちます。
全体のカバレッジは全部流す回 (main で `bun test --coverage` など) だけで見るか、Vitest と [`burstci({ record: false })`](../vitest/README.ja.md#カバレッジ) で変わったファイルだけ測ってください。
