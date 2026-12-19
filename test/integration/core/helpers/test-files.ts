const SHARED_TEST = `import assert from 'node:assert'
import fs from 'node:fs'
assert.match(fs.readFileSync('src/shared.json', 'utf8'), /shared/)
`;

export const SHARED_TESTS = Array.from(
  { length: 22 },
  (_, index) => `test/shared-${String(index + 1).padStart(2, "0")}.test.mjs`,
);

const HOOKS_TEST = `import fs from 'node:fs'
import { promisify } from 'node:util'
import { exec, execFileSync, execSync, fork, spawnSync } from 'node:child_process'
import path from 'node:path'
import workerThreads from 'node:worker_threads'
import assert from 'node:assert'

class BrokenUrl extends URL {
  get href() {
    throw new Error('broken href')
  }
}
const brokenCalls = [
  'existsSync', 'statSync', 'lstatSync', 'accessSync', 'readFileSync', 'openSync',
  'readdirSync', 'opendirSync', 'realpathSync', 'readlinkSync', 'createReadStream', 'globSync',
]
const finished = (worker) => new Promise((resolve) => worker.on('exit', resolve))

brokenCalls.forEach((name) => {
  try {
    Reflect.apply(Reflect.get(fs, name), fs, [new BrokenUrl('file:///burstci-missing')])
  } catch {}
})
const descriptor = fs.openSync('scripts/generate-output.mjs', 'r')
assert.match(fs.readFileSync(descriptor, 'utf8'), /output/)
fs.closeSync(descriptor)
fs.existsSync('')
fs.existsSync('data:text/plain,burstci')
Array.from({ length: 2100 }, (_, index) => fs.existsSync(\`missing/\${index}.txt\`))
fs.existsSync('file://remote-host/burstci')
assert.equal(fs.globSync('*.mjs', { cwd: 'scripts' }).length, 2)
assert.equal(fs.globSync('configs/*.json').length, 2)
assert.equal(fs.globSync('configs/*.json', {}).length, 2)
assert.match(fs.readFileSync('.git/HEAD', 'utf8'), /ref/)
await new Promise((resolve) => exec('true', resolve))
await promisify(exec)('true')
assert.equal(await promisify(fs.exists)('src/template.txt'), true)
execFileSync('true')
execFileSync('true', { env: { PATH: process.env.PATH } })
execFileSync('true', { env: {} })
spawnSync('true x', ['y'], { env: { ...process.env, PATH: \`\${path.resolve('tools/bin')}:\${process.env.PATH}\` } })
spawnSync('true', ['&&', 'true'], { shell: true })
execSync('true ignored')
execSync('LOCAL=1; LOCAL=1 true && true;')
execSync('echo "a|b" \\'c|d\\' e\\\\ f > /dev/null 2>&1')
execSync('echo $(true) \\\`true\\\` > /dev/null')
await finished(fork('scripts/child-script'))
fs.existsSync('fs')
fs.existsSync('http://example.invalid/burstci')
await finished(new workerThreads.Worker('1', { eval: true }))
await finished(new workerThreads.Worker('1', { eval: true, env: { ...process.env } }))
await finished(new workerThreads.Worker('1', { eval: true, env: workerThreads.SHARE_ENV }))
await finished(new workerThreads.Worker(new URL('data:text/javascript,0')))
assert.throws(() => new workerThreads.Worker(1))
await import(\`\${import.meta.resolve('@burstci/core/recorder')}?again\`)
`;

export const coreTestFiles = ({ outside }: { outside: string }) => ({
  files: {
    ...Object.fromEntries(SHARED_TESTS.map((file) => [file, SHARED_TEST])),
    "test/setup.mjs": `import { execFileSync } from 'node:child_process'
execFileSync(process.execPath, ['scripts/generate-middle.mjs'])
execFileSync(process.execPath, ['scripts/generate-output.mjs'])
`,
    "test/template.test.mjs": `import assert from 'node:assert'
import fs from 'node:fs'
assert.match(process.env.FAIL_TEMPLATE ? '' : fs.readFileSync('src/template.txt', 'utf8'), /template/)
const { execFileSync, execSync, spawnSync } = await import('node:child_process')
if (process.env.UNRECORDED_TEMPLATE) {
  execFileSync('/bin/sh', ['-c', 'exit 0'])
  spawnSync('burstci-missing-program')
}
if (process.env.UNRECORDED_COMMAND) execSync(\`\${process.env.UNRECORDED_COMMAND} || true\`, { stdio: 'ignore' })
`,
    "test/generated.test.mjs": `import assert from 'node:assert'
import fs from 'node:fs'
assert.match(fs.readFileSync('gen/output.txt', 'utf8'), /template/)
`,
    "test/listing.test.mjs": `import assert from 'node:assert'
import fs from 'node:fs'
assert.ok(fs.readdirSync('src/listing').length > 0)
fs.existsSync('src/maybe.txt')
assert.match(fs.readFileSync('local.env', 'utf8'), /LOCAL/)
`,
    "test/hooks.test.mjs": HOOKS_TEST,
    "test/rewrite.test.mjs": `import assert from 'node:assert'
import fs from 'node:fs'
const text = fs.readFileSync('src/rewritten.txt', 'utf8')
fs.writeFileSync('src/rewritten.txt', text)
assert.match(text, /rewritten/)
`,
    "test/legacy.test.mjs": `import assert from 'node:assert'
import { createRequire } from 'node:module'
const { legacy } = createRequire(import.meta.url)('../packages/legacy/index.cjs')
assert.equal(legacy(), 1)
`,
    "test/lib.test.mjs": `import assert from 'node:assert'
import { lib } from '../packages/lib/index.js'
assert.match(lib(), /cache/)
`,
    "test/other.test.mjs": `import assert from 'node:assert'
import { other } from '../packages/other/index.js'
assert.equal(other(), 1)
`,
    "apps/web/test/web.test.mjs": `import assert from 'node:assert'
import { web } from '../web.mjs'
assert.equal(web(), process.env.FAIL_WEB ? 0 : 1)
`,
    "test/outside.test.mjs": `import assert from 'node:assert'
import fs from 'node:fs'
assert.equal(fs.readFileSync('${outside}/data.txt', 'utf8'), 'outside\\n')
assert.equal((await import('${outside}/node_modules/outside-package/index.js')).outside, 1)
`,
  },
});
