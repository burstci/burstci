# @burstci/playwright

**公式サイト: [burstci.com](https://burstci.com)**

[English](README.md) | 日本語

Playwright の設定を包んで、変更に関係するテストファイルだけを流します。しくみは [burstci の README](../../README.ja.md) にあります。

## インストール

```sh
npm install --save-dev @burstci/playwright
```

Playwright 1.40〜1.65、Node 22.12 以降に対応しています。
対象は Chromium と、`webServer` で起こす Node のサーバーです。

## 設定

```js
// playwright.config.js
const { defineConfig } = require("@playwright/test");
const burstci = require("@burstci/playwright");

const mode = process.env.TEST_MODE === "all" ? "all" : "select";

module.exports = burstci(
  defineConfig({
    // 今の設定
  }),
  { mode },
);
```

`mode` は必須です。それぞれの値の意味は [モード](../../README.ja.md#モード) を見てください。
この例は `TEST_MODE` が `all` なら全部、それ以外なら関係するテストだけを流します。変数名は自由です。

`playwright test` はいつも通りのままです。
GitHub Actions では、記録を残すためにテストの step の前に [burstci/setup](https://github.com/burstci/setup) を足し、[GitHub Actions](../../README.ja.md#github-actions) の例のように workflow で `TEST_MODE` を渡します。

## 何を記録するか

| 読んだ所                                   | 記録のしかた                                                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| ワーカー (テストファイル・helper・fixture) | core の記録フック。テストの始まりに今のテストファイルを教えます                                                       |
| ブラウザ (画面の script)                   | CDP の `Debugger.scriptParsed` で script と sourcemap を取り、sourcemap の `sources` を全部そのテストの依存にします   |
| `webServer` (サーバー)                     | core の記録フック。サーバーは全テストで共有なので、読んだ物は全テストに付けます                                       |
| 準備の project (`dependencies`)            | 準備のテストの依存を、頼る側の project のテスト全部にも付けます                                                       |
| 誰も読まなかった追跡中のファイル           | build だけが読む物 (スタイル・build の設定など) は、変われば全部流します (Markdown・docs・他の道具のテストは除きます) |

選ぶ時は、飛ばすテストファイルを project ごとの `grepInvert` に足します (準備の project は絞りません)。
1 本も選ばれなかった時の「No tests found」の失敗は通します。

## 関数単位の選択

ページオブジェクトなどのテスト側の部品は、関数単位で追います。部品のファイルの変更が関数の中だけなら、その関数を呼んだテストファイルだけを流します。
`all` モードの時に、Playwright が持つ Babel プラグインの差し込み口 (`PW_TEST_SOURCE_TRANSFORM`) で各関数へ呼び出しの印を入れます。エラーの位置は元のコードを指したままです。

- 関数の外では、コメント・書式・型だけの変更はテストを選びません。そのファイルの中だけで使う定数・クラス・関数の変更は、それを使う関数を呼んだテストファイルを選びます。
- worker は 1 つのプロセスで複数のテストファイルを流すので、同じ worker で前に流れたテストファイルの呼び出しも数えます。
- import・export・読み込みの時に動く文の変更の時、テストが同じファイルを `fs` でも読んだか子プロセスを起こした時、`PW_TEST_SOURCE_TRANSFORM` を自分で設定している時は、ファイル単位に戻します。
- globalSetup や worker fixture の片付けのように、テストの外で呼ばれた関数は、全部のテストが呼んだものとして数えます。
- 設定ファイルが読み込むファイルはファイル単位です。ファイルの中の一部のテストだけを流した回 (`--grep`・`test.only`・`--shard`・途中で止まった回・設定の `grep`) の記録もファイル単位です。
- ES モジュールを別スレッドで読み込む版の Playwright では、ES モジュールで書いた部品はファイル単位です。
- ページの script とサーバーは、関数単位ではなくファイル単位で追います。

## 弱いところ

- CLI で `--reporter` を渡すと設定の reporter ごと置き換わり、記録を残せません (選ぶのは効きます)。
- ブラウザの script には sourcemap が要ります。無いと元のファイルが分からず、警告を出します。
- 読み込んだ画面の script は全部依存にするので、全部を 1 つに束ねる build では、画面の変更でほぼ全部のテストが選ばれます。
- サーバーの記録はテストごとに分けないので、サーバーの変更は全部流します。

## 選んだ理由の記録

毎回、各テストを流した理由と流さなかったテストを `.burstci/last-selection.json` に書きます。[選んだ理由の記録](../../README.ja.md#選んだ理由の記録) を見てください。
