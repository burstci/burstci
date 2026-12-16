# @burstci/jest

[English](README.md) | 日本語

Jest の設定を包んで、変更に関係するテストだけを流します。しくみは [burstci の README](../../README.ja.md) にあります。

## インストール

```sh
npm install --save-dev @burstci/jest
```

Jest 27〜30、Node 22.12 以降に対応しています。

## 設定

```js
// jest.config.js
module.exports = require("@burstci/jest")({
  // 今の設定
});
```

設定を返す関数も渡せます: `require("@burstci/jest")(async () => ({ ... }))`。
`jest` はいつも通りのままです。
GitHub Actions では、記録を残すためにテストの step の前に [burstci/setup](https://github.com/burstci/setup-dev) を足します。

## 分かっている制約

- CLI に `--reporters` を渡すと burstci の reporter が外れ、記録が残りません (選ぶ方は動きます)。
