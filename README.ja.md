# burstci

[English](README.md) | 日本語

変更に関係するテストだけを流し、壊れうるテストは見落としません。

burstci は各テストが実行時に読んだファイルを記録し、PR では変わったファイルを読んだテストだけを流します。
CLI を包むのではなくテストツールのプラグインなので、設定に 1 行足すだけで、いつも通りのコマンドのまま動きます。

- **import の解析ではなく実行時の依存**: `fs` で読んだファイル、子プロセス、workspace 内のビルド済みパッケージ、ブラウザが読んだ script まで追います。
- **bun と Node のモジュール読み込みを通るコードは関数単位**: 変更が関数の中だけなら、その関数を呼んだテストだけを流します。
- **依存を追えない時は全部流す**: 記録が無い時、テストツールの設定や CI の手順が変わった時は、全部のテストを流します。
- **浅い clone や未 commit の変更でも動く**: git の差分ではなく blob hash で変更を見つけます。

## パッケージ

使っているテストツールのパッケージを選び、それぞれの入れ方に沿って設定します。

| テストツール | パッケージ            | 対応版      | 入れ方                                                  |
| ------------ | --------------------- | ----------- | ------------------------------------------------------- |
| Vitest       | `@burstci/vitest`     | 3.1〜5      | [packages/vitest](packages/vitest/README.ja.md)         |
| Jest         | `@burstci/jest`       | 27〜30      | [packages/jest](packages/jest/README.ja.md)             |
| bun test     | `@burstci/bun`        | 1.2.22〜1.4 | [packages/bun](packages/bun/README.ja.md)               |
| Playwright   | `@burstci/playwright` | 1.40〜1.65  | [packages/playwright](packages/playwright/README.ja.md) |

どのパッケージも Node 22.12 以降が要ります。

## モード

どのプラグインも `mode` を必ず受け取ります。

- `"all"` は全部のテストを流し、それぞれが読んだ物を記録します。
- `"select"` は記録の後の変更に関係するテストだけを流します。

burstci はこれを環境変数から決めないので、決め方を設定に書きます。例:

```ts
burstci({ mode: process.env.XXX === "all" ? "all" : "select" });
```

変数名は自由です (burstci は読みません)。

値が無い・違う時は、全部のテストを流して理由を表示します。

## GitHub Actions

テストを流す step の前に [burstci/setup](https://github.com/burstci/setup) を足すと、記録が GitHub Actions のキャッシュに残ります。
output の `mode` は PR と merge queue で `select`、それ以外で `all` です。設定が読む名前でテストに渡します。

```yaml
steps:
  - uses: actions/checkout@v7
  - id: burstci
    uses: burstci/setup@v1
  - run: npm test
    env:
      XXX: ${{ steps.burstci.outputs.mode }}
```

## しくみ

1. **`all`** (main への push など): 全部のテストを流しながら、テストファイルごとに読んだファイル・有無を確かめたパス・一覧を取ったフォルダを、その commit の全ファイルの blob hash と一緒に残します。
2. **`select`** (PR・手元): 記録の時と今の blob hash を比べ、変わったファイルを読んだテストと新しいテストを流します。
3. **関数単位の選択**: bun と、Node 22.15 以上で Node 自身のモジュール読み込みを通るファイルでは、記録の時に各関数へ呼び出しの印を差し込み、関数の中身ごとと関数の外の hash を残します。ファイルの変更が関数の中だけなら、そのファイルを読み込んだテストのうち、その関数を呼んだテストだけを流します。関数の外の変更・子プロセスや worker を起こしたテスト・`fs` でも読んだファイルは、ファイル単位に戻します。bun はテストファイルを 1 つのプロセスで流すので、前に流れたテストファイルの呼び出しも数えます。
4. **`select` が依存を追えない時**: 判断しにくい変更 (テストツールの設定・CI の手順・親プロセスだけが読むファイル・pnpm 以外の lockfile) や記録が無い時は、全部流します。git に commit された記録は使いません (PR が自分で記録を持ち込めないように)。bun で子プロセスや worker を起こしたテストは、その中を記録できないので毎回流します。Node 以外のプログラム (ネイティブのバンドラなど) を起動したテストも同じく毎回流します。ただし `cat` や `grep` のように引数のファイルだけを読む道具と、Playwright が起動するブラウザは除きます。
5. **`all` の回ごとの答え合わせ**: 新しい記録を残す前に、前の記録で `select` ならどのテストを選んだかを出し、落ちたテストファイルが全部その中にあるかを確かめます。結果と累計 (確かめた回数・落ちた回数・見落としたテストファイル) をログと GitHub の step summary に出し、見落としがあれば警告も出します。Vitest 3.0 は落ちたテストをプラグインに渡さないので、確かめずに飛ばします。

## 開発に加わる

```sh
mise install && pnpm install
pnpm run ci                        # tsdown・tsc・biome・gitleaks
pnpm run build && pnpm exec vitest run test/integration/core   # 本物のテストツールで記録と選択を通す (ツールごとのフォルダ)
pnpm run coverage                  # integration テストを全部流してカバレッジ 100% を確かめる (mise か BURSTCI_OLDEST_NODE_BIN で Node 22.12.0 が要る)
```

統合テスト (`test/integration/<ツール>/*.spec.ts`) は `/tmp` に小さな repo を作り、対応する版ごとにテストツールを入れて流し、burstci が選んだテストを確かめます。
単体テストはありません。CI は各統合テストをツールの 1 版で流し、カバレッジも確かめます。版ごとの互換テスト (compat) は公開の前に手元で、対応する一番古い版と新しい版で統合テストを流して確かめます。

## ライセンス

MIT
