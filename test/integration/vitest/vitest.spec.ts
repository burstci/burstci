import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { beforeAll, describe, expect, test } from "vitest";
import { writtenSelectionReports } from "../../helpers/selection-report";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const ALL = ["test/a.test.ts", "test/b.test.ts", "test/c.test.ts"];
const READING_DATA = ["test/b.test.ts", "test/c.test.ts"];
const RECORDS = ".burstci/records/_root";
const SIGNAL_TEST = `import { execFileSync } from 'node:child_process'
import { test } from 'vitest'
process.on('SIGTERM', () => process.exit(0))
test('signal', () => { execFileSync('env', ['-u', 'BURSTCI_RECORDING_DIRECTORY', process.execPath, '-e', '0']) })
`;
const PROJECTS_CONFIG = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
const project = (name: string, include: string[]) => ({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { name, include, setupFiles: ['test/setup.ts'] } })
export default defineConfig({ test: { projects: [project('first', ['test/a.test.ts']), project('second', ['test/b.test.ts', 'test/c.test.ts'])] } })
`;

type Change = { write?: Record<string, string>; append?: Record<string, string>; remove?: string };

describe.each(VITEST_VERSIONS)("vitest $version", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-${version}`, node });
  const run = (options: { mode?: string; args?: string[]; environment?: Record<string, string> }) =>
    runVitest({ workspace, ...options });
  const rerecord = () => run({ mode: "all" });
  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({ args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci"] });
  };
  const recordFile = () => {
    const [name] = fs.readdirSync(workspace.inside({ file: RECORDS }).filePath).sort();
    return { filePath: path.join(workspace.inside({ file: RECORDS }).filePath, name) };
  };
  const withRecord = ({ content }: { content: Buffer }) => {
    const { filePath } = recordFile();
    const original = fs.readFileSync(filePath);
    fs.writeFileSync(filePath, content);
    const result = run({ mode: "select" });
    fs.writeFileSync(filePath, original);
    return result;
  };

  beforeAll(() => {
    prepareVitestFixture({ workspace, version });
    rerecord();
  });

  test("no change runs nothing", () => {
    expect(run({ mode: "select" }).tests).toEqual([]);
    expect(writtenSelectionReports({ workspace }).reports).toContainEqual(
      expect.objectContaining({ testTool: "vitest", mode: "select" }),
    );
  });

  test.each<{ title: string; change: Change; tests: string[]; record?: boolean }>([
    {
      title: "src/b.ts runs b and c",
      change: { append: { "src/b.ts": "globalThis.changed = 1\n" } },
      tests: READING_DATA,
    },
    {
      title: "data.json read at runtime runs b and c",
      change: { write: { "src/data.json": '{"x":2}\n' } },
      tests: READING_DATA,
    },
    {
      title: "a new test runs only itself",
      change: {
        write: { "test/d.test.ts": "import { test } from 'vitest'\ntest('d', () => {})\n" },
      },
      tests: ["test/d.test.ts"],
    },
    {
      title: "a config change runs everything",
      change: { append: { "vitest.config.ts": "// y\n" } },
      tests: ALL,
      record: true,
    },
    {
      title: "a deleted file runs the tests that read it",
      change: { remove: "src/data.json" },
      tests: READING_DATA,
    },
    {
      title: "a CI workflow change runs everything",
      change: { append: { ".github/workflows/ci.yml": "# z\n" } },
      tests: ALL,
      record: true,
    },
    {
      title: "data read by a setup file runs every test",
      change: { write: { "src/setup.json": '{"y":2}\n' } },
      tests: ALL,
    },
    {
      title: "an npm lockfile change runs every test that uses a package",
      change: { append: { "package-lock.json": " \n" } },
      tests: ALL,
    },
  ])("$title", ({ change, tests, record }) => {
    workspace.write({ files: change.write ?? {} });
    Object.entries(change.append ?? {}).forEach(([file, content]) => {
      workspace.append({ file, content });
    });
    if (change.remove) workspace.remove({ file: change.remove });
    const result = run({ mode: "select" });
    restore();
    if (record) rerecord();
    expect(result.tests).toEqual(tests);
  });

  test.each<{ title: string; mode?: string; environment: Record<string, string>; tests: string[] }>(
    [
      {
        title: "CI does not change the mode",
        mode: "select",
        environment: { CI: "true", GITHUB_EVENT_NAME: "push", BURSTCI_MODE: "all" },
        tests: [],
      },
      {
        title: "a missing mode runs every test",
        environment: {},
        tests: ALL,
      },
      {
        title: "an unknown mode runs every test",
        mode: "sometimes",
        environment: {},
        tests: ALL,
      },
    ],
  )("$title", ({ mode, environment, tests }) => {
    expect(run({ mode, environment }).tests).toEqual(tests);
  });

  test("a missing mode says why every test runs", () => {
    expect(run({}).output).toContain('mode must be "select" or "all"');
  });

  test("a broken record runs everything", () => {
    expect(withRecord({ content: Buffer.from("broken\n") }).tests).toEqual(ALL);
  });

  test("a record in an older format runs everything", () => {
    const record = JSON.parse(zlib.gunzipSync(fs.readFileSync(recordFile().filePath)).toString());
    const older = zlib.gzipSync(JSON.stringify({ ...record, formatVersion: 2 }));
    expect(withRecord({ content: older }).tests).toEqual(ALL);
  });

  test("without isolation the files run together share their reads", () => {
    run({ mode: "all", args: ["--no-isolate", "--maxWorkers=1"] });
    workspace.write({ files: { "src/data.json": '{"x":3}\n' } });
    const { tests } = run({ mode: "select" });
    restore();
    expect(tests).toEqual(ALL);
  });

  test("a test with its own SIGTERM handler and an unrecorded child is recorded", () => {
    workspace.write({ files: { "test/signal.test.ts": SIGNAL_TEST } });
    const { output } = run({ mode: "all" });
    restore();
    rerecord();
    expect(output).toContain("recorded dependencies of 4 test files");
  });

  test("a failed test runs again", () => {
    workspace.write({
      files: {
        "test/e.test.ts":
          "import { test } from 'vitest'\ntest('e', () => { throw new Error('e') })\n",
      },
    });
    run({ mode: "all" });
    const { tests } = run({ mode: "select" });
    restore();
    rerecord();
    expect(tests).toEqual(["test/e.test.ts"]);
  });

  test.skipIf(version === "3.1.0")("projects that each use the plugin record once", () => {
    workspace.write({ files: { "vitest.projects.config.ts": PROJECTS_CONFIG } });
    const { output } = run({ mode: "all", args: ["--config", "vitest.projects.config.ts"] });
    restore();
    expect(output).toContain("recorded dependencies of 3 test files");
  });
});
