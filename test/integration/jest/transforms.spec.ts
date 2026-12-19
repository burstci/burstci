import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, type NodeVersion } from "../../helpers/workspace";

const JEST_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "27.5.1", node: "oldest" },
  { version: "30.2.0", node: "current" },
];
const TEST_RESULT = /(?:PASS|FAIL) .*?(test\/[a-z]+\.test\.js)/g;
const READING_BUNDLE = ["test/first.test.js", "test/second.test.js"];
const FACTORY = `const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const childScript = "process.stdout.write(require('fs').readFileSync('src/child-part.txt', 'utf8').trim())"
module.exports = {
  createTransformer: (options) => ({
    getCacheKey: () => String(Math.random()),
    process: (source, filename, { transformerConfig }) => {
      const part = fs.readFileSync(path.join(path.dirname(filename), 'part.txt'), 'utf8').trim()
      const child = execFileSync(process.execPath, ['-e', childScript]).toString()
      return { code: 'module.exports = ' + JSON.stringify(options.prefix + transformerConfig.prefix + part + child) }
    },
  }),
}
`;
const PLAIN = "export default { process: (source) => ({ code: source }) }\n";
const CONFIG = `module.exports = require('@burstci/jest')({
  cache: false,
  transform: {
    'bundle\\\\.js$': ['<rootDir>/transformers/factory.js', { prefix: '-' }],
    '\\\\.js$': '<rootDir>/transformers/plain.mjs',
  },
}, { mode: process.env.FIXTURE_MODE })
`;
const READER =
  "const value = require('../src/bundle.js')\ntest('reads', () => expect(value).toBe('--onechild'))\n";

describe.each(JEST_VERSIONS)("jest $version transforms", ({ version, node }) => {
  const workspace = createWorkspace({ name: `jest-transforms-${version}`, node });
  const run = ({ mode }: { mode: string }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--verbose", "--runInBand"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, tests: [...output.matchAll(TEST_RESULT)].map((match) => match[1]).sort() };
  };
  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        "jest.config.js": CONFIG,
        "transformers/factory.js": FACTORY,
        "transformers/plain.mjs": PLAIN,
        "src/bundle.js": "module.exports = 'placeholder'\n",
        "src/part.txt": "one\n",
        "src/child-part.txt": "child\n",
        "test/first.test.js": READER,
        "test/second.test.js": READER,
        "test/other.test.js": "test('other', () => expect(1).toBe(1))\n",
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
    run({ mode: "all" });
  });

  test("each transform pattern keeps its own transformer", () => {
    const { output } = run({ mode: "all" });
    expect(output).toContain("Tests:       3 passed, 3 total");
  });

  test("a file the transform reads runs every test that loaded the transformed file", () => {
    workspace.write({ files: { "src/part.txt": "two\n" } });
    const { tests } = run({ mode: "select" });
    restore();
    expect(tests).toEqual(READING_BUNDLE);
  });

  test("a file a process started by the transform reads runs those tests too", () => {
    workspace.write({ files: { "src/child-part.txt": "other\n" } });
    const { tests } = run({ mode: "select" });
    restore();
    expect(tests).toEqual(READING_BUNDLE);
  });

  test("a transformer folder that cannot be made leaves the transforms as they were", () => {
    const folder = "node_modules/.cache/burstci-jest-transformers";
    workspace.remove({ file: folder });
    workspace.write({ files: { [folder]: "blocked\n" } });
    const { output } = run({ mode: "all" });
    workspace.remove({ file: folder });
    expect(output).toContain("preparing one burstci transformer per Jest transform pattern");
    expect(output).toContain("Tests:       3 passed, 3 total");
  });
});
