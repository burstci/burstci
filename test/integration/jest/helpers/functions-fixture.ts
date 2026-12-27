export const CART = `"use strict"
const { rate } = require('./rate')
exports.total = (price) => price * rate
exports.discount = (price) => {
  const reduced = price - 1
  return reduced
}
exports.fail = (reason) => { throw new Error(reason) }
exports.parse = (text) => JSON.parse(text)
`;

export const FILES = {
  "src/cart.js": CART,
  "src/rate.js": "exports.rate = 2\n",
  "src/label.js": "exports.label = () => { const text = 'label'; return text }\n",
  "src/plain.cjs": "exports.plain = () => 1\nexports.unused = () => 2\n",
  "transformers/label.js": `const fs = require('fs')
module.exports = {
  process: (source) => {
    if (source.includes('__burstciCall') && process.env.REFUSE_PROBES) throw new Error('refused')
    fs.readFileSync(__dirname + '/label.txt')
    const code = source.replace("'label'", "'made'")
    const allowsText = require('jest/package.json').version.startsWith('27.')
    return allowsText ? code : { code, map: process.env.LABEL_MAP }
  },
}
`,
  "transformers/label.txt": "one\n",
  "transformers/text-map.js": `const { default: babelJest } = require('babel-jest')
const toFunctions = () => ({ visitor: { ArrowFunctionExpression: (path) => { path.arrowFunctionToExpression() } } })
const { process } = babelJest.createTransformer({ plugins: [toFunctions] })
module.exports = {
  process: (source, filename, options) => {
    const { code, map } = process(source, filename, options)
    const text = JSON.stringify(map)
    const comment = '//# sourceMappingURL=data:application/json;charset=utf-8;base64,' + Buffer.from(text).toString('base64')
    const lines = code.split('\\n').filter((line) => !line.startsWith('//# sourceMappingURL'))
    return options.transformerConfig.inline ? { code: [...lines, comment].join('\\n') } : { code, map: text }
  },
}
`,
  "transformers/ts-jest/index.js": `module.exports = {
  process: (source) => {
    if (source.includes('__burstciCall')) throw new Error('unexpected type')
    return { code: source }
  },
}
`,
  "test/total.test.js":
    "const { total } = require('../src/cart')\ntest('total', () => expect(total(2)).toBe(4))\n",
  "test/discount.test.js":
    "const { discount } = require('../src/cart')\ntest('discount', () => expect(discount(2)).toBe(1))\n",
  "test/import.test.js":
    "const cart = require('../src/cart')\ntest('import', () => expect(Object.keys(cart)).toHaveLength(4))\n",
  "test/read.test.js": `const fs = require('fs')
const { discount, total } = require('../src/cart')
test('read', () => {
  expect(total(2)).toBe(4)
  expect(fs.readFileSync(require.resolve('../src/cart'), 'utf8')).toContain('total')
  expect(discount(2)).toBe(1)
})
`,
  "test/spawn.test.js": `const { execFileSync } = require('child_process')
const { discount } = require('../src/cart')
test('spawn', () => {
  execFileSync(process.execPath, ['--version'])
  expect(discount(2)).toBe(1)
})
`,
  "test/thread.test.js": `const { Worker } = require('worker_threads')
const { discount } = require('../src/cart')
test('thread', async () => {
  const worker = new Worker('', { eval: true })
  await new Promise((resolve) => worker.once('exit', resolve))
  expect(discount(2)).toBe(1)
})
`,
  "test/text.test.js": `const { fail, total } = require('../src/cart')
test('text', () => {
  expect(fail.toString() + total.toString()).not.toContain('__burstci')
  expect(Object.keys(globalThis).join()).not.toContain('__burstci')
})
`,
  "test/label.test.js":
    "const { label } = require('../src/label')\ntest('label', () => expect(label()).toBe('made'))\n",
  "test/exports.test.js":
    "const labels = require('../src/label')\ntest('exports', () => expect(Object.keys(labels)).toEqual(['label']))\n",
  "test/plain.test.js":
    "const { plain } = require('../src/plain.cjs')\ntest('plain', () => expect(plain()).toBe(1))\n",
};

export const config = ({ settings = "" }: { settings?: string } = {}) =>
  `module.exports = require('@burstci/jest')({ testEnvironment: 'node',${settings} }, { mode: process.env.FIXTURE_MODE })\n`;

const LABEL_TRANSFORM = "'label\\\\.js$': '<rootDir>/transformers/label.js'";
export const CONFIG = config({
  settings: ` transform: { ${LABEL_TRANSFORM}, '\\\\.js$': 'babel-jest' }`,
});
