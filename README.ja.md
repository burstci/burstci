# burstci

**公式サイト: [burstci.com](https://burstci.com)**

[English](README.md) | 日本語

変更に関係するテストだけを流し、壊れうるテストは見落としません。

burstci は各テストが実行時に読んだファイルを記録し、PR では変わったファイルを読んだテストだけを流します。
CLI を包むのではなくテストツールのプラグインなので、設定に 1 行足すだけで、いつも通りのコマンドのまま動きます。

- **import の解析ではなく実行時の依存**: `fs` で読んだファイル、子プロセス、workspace 内のビルド済みパッケージ、ブラウザが読んだ script まで追います。
- **Vitest・Jest・Playwright のテスト側・bun・Node のモジュール読み込みを通るコードは関数単位**: 変更が関数の中だけなら、その関数を呼んだテストだけを流します。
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

値は外から渡します。たとえば [workflow](#github-actions) で入れた環境変数を受け取ります。

```ts
const mode = process.env.TEST_MODE === "all" ? "all" : "select";

burstci({ mode });
```

変数名は自由です。手元のように変数が無い時、この例は関係するテストだけを流します。

`mode` が無い・違う値の時は、全部のテストを流して理由を表示します。

## GitHub Actions

`actions/checkout` の後、テストを流す step の前に [burstci/setup](https://github.com/burstci/setup) を足すと、記録が GitHub Actions のキャッシュに残ります。
この action がするのは記録の保存と復元だけで、どのテストを流すかは設定の `mode` で決まります。

```yaml
steps:
  ...
  - uses: burstci/setup@v1
  ...
  - run: npx vitest run
    env:
      TEST_MODE: ${{ github.ref_name == 'main' && 'all' || 'select' }}
```

どちらの値にするかは workflow が決めます。この例では main なら全部、それ以外 (PR・merge queue・他のブランチ・タグ) なら関係するテストだけを流します。
変数名も条件も自由です。既定のブランチが別の名前なら `main` を置き換えます。

## 選んだ理由の記録

`select` でも `all` でも、毎回のテストで、各テストを流した理由と流さなかったテストを `.burstci/last-selection.json` (サブディレクトリのプロジェクトは `last-selection-<project>.json` で、`/` など英数字・`_`・`.`・`-` 以外の文字は `_` に置き換え。`packages/web` なら `last-selection-packages_web.json`) に書き、burstci の出力の最後にそのパスを出します。
形は [schemas/selection-report-v1.schema.json](schemas/selection-report-v1.schema.json) にあり、ファイル自体にも読み方 (`about`) と理由の種類の説明 (`reasonKinds`) が入るので、この説明が無くても読めます。

抜粋です (`about`・`reasonKinds`・`run` の一部の項目は省いています)。

```json
{
  "formatVersion": 1,
  "commitSha": "4be1…",
  "run": {
    "kind": "github-actions",
    "runUrl": "https://github.com/example/shop/actions/runs/42",
    "eventName": "pull_request",
    "baseRef": "main"
  },
  "testTool": "vitest",
  "mode": "select",
  "modeSource": "option",
  "runAll": false,
  "recordCommitSha": "9c0d…",
  "changedFiles": [{ "filePath": "src/cart.ts", "change": "modified" }],
  "selectedTestCount": 1,
  "skippedTestCount": 41,
  "selectedTests": [
    {
      "testFile": "test/cart.test.ts",
      "reasonKind": "function",
      "reasonSubject": "src/cart.ts#3",
      "reason": "function:src/cart.ts#3"
    }
  ],
  "skippedTests": ["test/user.test.ts"]
}
```

| 項目                                    | 意味                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `commitSha`, `run`                      | テストした commit (最初の commit の前や git の外では無し) と、GitHub Actions では run の URL・job・イベント・ref。 |
| `testTool`                              | 書いたプラグイン。                                                                                                 |
| `project`                               | テストのプロジェクトの、repo の root からのディレクトリ。root なら空。                                             |
| `mode`, `modeSource`                    | モードと、それが option から来たか、option が不正で `all` に戻したか。                                             |
| `runAll`, `shouldRecord`, `reason`      | 全件を流したか、この回で各テストが読むファイルを記録するかと、その理由 (ログに出る文)。                            |
| `recordCommitSha`, `recordCreatedAt`    | 比べた記録。                                                                                                       |
| `changedFiles`                          | git の blob hash が記録と違うファイル。`added`・`removed`・`modified`。                                            |
| `changedPackages`                       | lockfile の版が記録と違うパッケージ。                                                                              |
| `selectedTestCount`, `skippedTestCount` | 流したテストファイルと流さなかったテストファイルの数。                                                             |
| `selectedTests`                         | 流したテストごとに、理由の種類 (`reasonKind`) と指す先 (`reasonSubject`)。                                         |
| `skippedTests`                          | 記録した回に使ったものが何も変わらず、流さなかったテスト。                                                         |

GitHub Actions では、job のログにも `burstci selection report` の畳んだ group で、`burstci-selection-report:` で始まる 1 行の JSON を出し、step summary に選んだテストと理由の表、流さなかったテスト、残りの項目の JSON を足します。
AI に読ませるには、run の頁を開ける AI なら run のリンクを、そうでなければ下の upload したファイルを渡します。API で job のログを落とすにはトークンが要ります。

選び方を確かめるには、同じ commit で全件を流した結果と比べます。流さなかったテストがそこで落ちれば見落とし、理由が当てはまらないのに流したテストは無駄です。
たとえば AI に run のリンクを渡して「この run の burstci の選択の記録を読み、変わったファイルの影響を受けそうなのに流さなかったテストと、理由がおかしい流したテストを挙げて」と頼みます。

job の後にファイルを残すには upload します。

```yaml
- uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
  if: always()
  with:
    name: burstci-selection
    path: .burstci/last-selection*.json
    include-hidden-files: true
```

## しくみ

1. **`all`** (main への push など): 全部のテストを流しながら、テストファイルごとに読んだファイル・有無を確かめたパス・一覧を取ったフォルダを、その commit の全ファイルの blob hash と一緒に残します。
2. **`select`** (PR・手元): 記録の時と今の blob hash を比べ、変わったファイルを読んだテストと新しいテストを流します。
3. **関数単位の選択**: Vitest・Jest・Playwright (テスト側)・bun、それに Node 22.15 以上で Node 自身のモジュール読み込みを通るファイルでは、記録の時に各関数へ呼び出しの印を差し込み、関数の中身ごとと、関数の外の文ごとの hash を残します。変わったファイルを読み込んだテストのうち、変わった関数か、そのファイルの中の変わった定数・クラス・関数を使う関数を呼んだテストだけを流します。コメント・書式・型だけの変更では、テストを選びません。ただし、関数のソースの文字列 (`toString()`) を読んだテストと、型をコードに変える repo (Vue の部品か、`typia` などの依存がある repo) での型の変更は除きます。import・export・読み込みの時に動く文の変更・子プロセスや worker を起こしたテスト・`fs` でも読んだファイルは、ファイル単位に戻します。bun はテストファイルを 1 つのプロセスで流すので、前に流れたテストファイルの呼び出しも数えます。
4. **`select` が依存を追えない時**: 判断しにくい変更 (テストツールの設定・CI の手順・親プロセスだけが読むファイル・pnpm 以外の lockfile) や記録が無い時は、全部流します。git に commit された記録は使いません (PR が自分で記録を持ち込めないように)。bun で子プロセスや worker を起こしたテストは、その中を記録できないので毎回流します。Node 以外のプログラム (ネイティブのバンドラなど) を起動したテストも同じく毎回流します。ただし `cat` や `grep` のように引数のファイルだけを読む道具・この repo の外で動かす `git` (hook も、別のプログラムを動かす設定も無い一時的な repo など)・Playwright が起動するブラウザは除きます。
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
