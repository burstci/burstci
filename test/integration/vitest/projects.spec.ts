import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const READING_DATA = ["test/b.test.ts", "test/c.test.ts"];
const PLUGIN_PER_PROJECT = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
const project = (name: string, include: string[]) => ({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { name, include, setupFiles: ['test/setup.ts'] } })
export default defineConfig({ test: { projects: [project('first', ['test/a.test.ts']), project('second', ['test/b.test.ts', 'test/c.test.ts'])] } })
`;
const ROOT_PLUGIN = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({
  plugins: [burstci({ mode: process.env.FIXTURE_MODE })],
  test: {
    projects: [
      { test: { name: 'flat', include: ['test/*.test.ts'], setupFiles: ['test/setup.ts'] } },
      { plugins: [{ name: 'other' }], test: { name: 'nested', dir: 'test', include: ['*.test.ts'], setupFiles: ['test/setup.ts'] } },
      { plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { name: 'own', include: ['test/b.test.ts'], setupFiles: ['test/setup.ts'] } },
      'extra',
      { extends: true, test: { name: 'extended', include: ['test/*.test.ts'], setupFiles: ['test/setup.ts'] } },
    ],
  },
})
`;

const FILE_PROJECTS = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { reporters: ['default'], projects: ['extra'] } })
`;

const BROKEN_PROJECTS = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { projects: ['broken'] } })
`;

describe.each(VITEST_VERSIONS.filter(({ version }) => version !== "3.1.0"))(
  "vitest $version projects",
  ({ version, node }) => {
    const workspace = createWorkspace({ name: `vitest-projects-${version}`, node });
    const run = (options: { mode: string; args: string[] }) => runVitest({ workspace, ...options });
    const restore = () => {
      workspace.git({ args: ["checkout", "-q", "--", "."] });
      workspace.git({ args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci"] });
    };

    beforeAll(() => {
      prepareVitestFixture({ workspace, version });
      workspace.write({
        files: {
          "vitest.per-project.config.ts": PLUGIN_PER_PROJECT,
          "vitest.root.config.ts": ROOT_PLUGIN,
          "vitest.files.config.ts": FILE_PROJECTS,
          "extra/vitest.config.ts":
            "import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: { name: 'extra', include: ['*.spec.ts'] } })\n",
          "extra/one.spec.ts": "import { test } from 'vitest'\ntest('one', () => {})\n",
          "vitest.broken.config.ts": BROKEN_PROJECTS,
          "broken/vitest.config.ts": "throw new Error('broken project config')\n",
        },
      });
      workspace.commit();
    });

    test("a run filtered to one project still records", () => {
      const args = ["--config", "vitest.per-project.config.ts", "--project", "first"];
      expect(run({ mode: "all", args }).output).toContain("recorded dependencies of 1 test files");
    });

    test("projects that are only config files still record", () => {
      const { output } = workspace.run({
        command: "npx",
        args: ["vitest", "run", "--config", "vitest.files.config.ts"],
        environment: { FIXTURE_MODE: "all" },
      });
      expect(output).toContain("recorded dependencies of 1 test files");
    });

    test("projects that are only config files skip the record with a reporter on the command line", () => {
      const { output } = run({ mode: "all", args: ["--config", "vitest.files.config.ts"] });
      expect(output).toContain("did not save the record, because a --reporter option replaced");
      expect(output).not.toContain("recorded dependencies");
    });

    test("a project config that fails to load saves no record and blames no reporter", () => {
      const { output } = workspace.run({
        command: "npx",
        args: ["vitest", "run", "--config", "vitest.broken.config.ts"],
        environment: { FIXTURE_MODE: "all" },
      });
      expect(output).toContain("broken project config");
      expect(output).not.toContain("recorded dependencies");
      expect(output).not.toContain("--reporter");
    });

    test("inline projects under a root plugin run only the affected tests", () => {
      const args = ["--config", "vitest.root.config.ts"];
      run({ mode: "all", args });
      workspace.append({ file: "src/b.ts", content: "// x\n" });
      const { output, tests } = run({ mode: "select", args });
      restore();
      expect(tests).toEqual(READING_DATA);
      expect(output).not.toContain("test/a.test.ts");
    });

    test("inline projects without isolation keep one signal handler per worker", () => {
      const extraTests = Object.fromEntries(
        Array.from({ length: 12 }, (_, index) => [
          `test/extra${String.fromCharCode(97 + index)}.test.ts`,
          "import { test } from 'vitest'\ntest('extra', () => {})\n",
        ]),
      );
      workspace.write({ files: extraTests });
      const args = ["--config", "vitest.root.config.ts", "--no-isolate", "--maxWorkers=1"];
      const { output } = run({ mode: "all", args });
      restore();
      expect(output).toContain("recorded dependencies of 16 test files");
      expect(output).not.toContain("MaxListenersExceededWarning");
    });
  },
);
