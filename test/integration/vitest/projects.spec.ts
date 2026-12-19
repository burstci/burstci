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
          "extra/vitest.config.ts":
            "import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: { name: 'extra', include: ['*.spec.ts'] } })\n",
          "extra/one.spec.ts": "import { test } from 'vitest'\ntest('one', () => {})\n",
        },
      });
      workspace.commit();
    });

    test("a run filtered to one project still records", () => {
      const args = ["--config", "vitest.per-project.config.ts", "--project", "first"];
      expect(run({ mode: "all", args }).output).toContain("recorded dependencies of 1 test files");
    });

    test("inline projects under a root plugin run only the affected tests", () => {
      const args = ["--config", "vitest.root.config.ts"];
      run({ mode: "all", args });
      workspace.append({ file: "src/b.ts", content: "// x\n" });
      const { output, tests } = run({ mode: "select", args });
      restore();
      expect(tests).toEqual(READING_DATA);
      expect(output).not.toContain("test/a.test.ts");
      expect(output).not.toContain('The "flat" project applies the same plugin');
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
