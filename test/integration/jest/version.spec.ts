import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";

const ALL_TESTS = ["test/a.test.js", "test/b.test.js"];
const TEST_RESULT = /(?:PASS|FAIL) (test\/[a-z]+\.test\.js)/g;

describe("jest 26.6.3, older than 27.5.1", () => {
  const workspace = createWorkspace({ name: "jest-unsupported", node: "current" });

  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--verbose"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, tests: [...output.matchAll(TEST_RESULT)].map((match) => match[1]).sort() };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        "src/a.js": "module.exports = { a: () => 1 }\n",
        "test/a.test.js": "test('a', () => expect(require('../src/a').a()).toBe(1))\n",
        "test/b.test.js": "test('b', () => expect(2).toBe(2))\n",
        "jest.config.js": `const burstci = require('@burstci/jest')
module.exports = burstci({ testMatch: ['**/test/*.test.js'] }, { mode: process.env.FIXTURE_MODE })
`,
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.succeed({
      command: "npm",
      args: ["install", "--save-dev", "--legacy-peer-deps", "jest@26.6.3"],
    });
    workspace.commit();
  });

  test("says the version is not supported and runs every test without recording", () => {
    const { output, tests } = run({ mode: "all" });
    expect(output).toContain("this Jest version is not supported");
    expect(tests).toEqual(ALL_TESTS);
    expect(fs.existsSync(path.join(workspace.directory, ".burstci"))).toBe(false);
  });

  test("runs every test in select mode", () => {
    workspace.append({ file: "src/a.js", content: "// changed\n" });
    expect(run({ mode: "select" }).tests).toEqual(ALL_TESTS);
  });
});
