const CHILD_SCRIPT = [
  "if (process.env.FIXTURE_SHELL) require('child_process').execFileSync('/bin/sh', ['-c', 'exit 0'])",
  "process.stdout.write(require('fs').readFileSync('src/child-part.txt', 'utf8').trim())",
].join(";");

const FACTORY = `const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
module.exports = {
  createTransformer: (options) => ({
    getCacheKey: (source, filename) => source + filename,
    process: (source, filename, { transformerConfig }) => {
      const part = fs.readFileSync(path.join(path.dirname(filename), 'part.txt'), 'utf8').trim()
      const child = execFileSync(process.execPath, ['-e', ${JSON.stringify(CHILD_SCRIPT)}]).toString()
      fs.existsSync(path.join(path.dirname(filename), 'maybe.txt'))
      const matched = String(transformerConfig.pattern.test(filename))
      return { code: 'module.exports = ' + JSON.stringify(options.prefix + transformerConfig.prefix + part + child + matched) }
    },
  }),
}
`;

const ASYNC_FACTORY = `import fs from 'node:fs'
import path from 'node:path'
const transformer = {
  processAsync: async (source, filename, { transformerConfig }) => {
    if (source.includes('__burstci') && process.env.REFUSE_PROBES) throw new Error('refused')
    const part = (await fs.promises.readFile(path.join(path.dirname(filename), 'esm-part.txt'), 'utf8')).trim()
    return { code: 'export default ' + JSON.stringify(transformerConfig.prefix + part) }
  },
}
export default { createTransformer: async () => transformer }
`;

const PLAIN = "export default { process: (source) => ({ code: source }) }\n";

const config = ({ esm }: { esm: boolean }) => `module.exports = require('@burstci/jest')({
  cacheDirectory: '<rootDir>/.jest-cache',
  testMatch: ['<rootDir>/test/**/*.test.?(m)js'],
  moduleFileExtensions: ['js', 'mjs', 'json'],
  transform: {
    'bundle\\\\.js$': ['<rootDir>/transformers/factory.js', { prefix: '-', pattern: /bundle/ }],
    '\\\\.js$': '<rootDir>/transformers/plain.mjs',${esm ? "\n    'esm-bundle\\\\.mjs$': ['<rootDir>/transformers/async-factory.mjs', { prefix: '-' }]," : ""}
  },
}, { mode: process.env.FIXTURE_MODE })
`;

const READER =
  "const value = require('../src/bundle.js')\ntest('reads', () => expect(value).toBe('--onechildtrue'))\n";
const WRITER = `require('child_process').execFileSync(process.execPath, ['scripts/write-bundle.js'])\n${READER}`;
const WRITE_BUNDLE = `const fs = require('fs')
fs.readFileSync('src/generated-source.txt', 'utf8')
fs.writeFileSync('src/bundle.js', "module.exports = 'placeholder'\\n")
`;
const ESM_READER = `import fs from 'node:fs'
import value from '../../src/esm-bundle.mjs'
fs.readFileSync(new URL('../../src/esm-bundle.mjs', import.meta.url))
test('reads', () => expect(value).toBe('-esm'))
`;

export const transformsFixture = ({ esm }: { esm: boolean }) => ({
  files: {
    "package.json": '{ "name": "fixture", "private": true }\n',
    "jest.config.js": config({ esm }),
    "transformers/factory.js": FACTORY,
    "transformers/plain.mjs": PLAIN,
    "scripts/write-bundle.js": WRITE_BUNDLE,
    "src/bundle.js": "module.exports = 'placeholder'\n",
    "src/part.txt": "one\n",
    "src/child-part.txt": "child\n",
    "src/generated-source.txt": "generated\n",
    "test/first.test.js": WRITER,
    "test/second.test.js": READER,
    "test/other.test.js": "test('other', () => expect(1).toBe(1))\n",
    ".gitignore": "node_modules/\n.burstci/\n.jest-cache/\n",
    ...(esm
      ? {
          "transformers/async-factory.mjs": ASYNC_FACTORY,
          "src/esm-bundle.mjs": "export default 'placeholder'\n",
          "src/esm-part.txt": "esm\n",
          "test/esm/first.test.mjs": ESM_READER,
          "test/esm/second.test.mjs": ESM_READER,
        }
      : {}),
  },
});
