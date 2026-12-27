import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, type NodeVersion } from "../../helpers/workspace";
import { transformsFixture } from "./helpers/transforms-fixture";

const JEST_VERSIONS: { version: string; node: NodeVersion; esm: boolean }[] = [
  { version: "27.5.1", node: "oldest", esm: false },
  { version: "28.1.3", node: "current", esm: false },
  { version: "29.7.0", node: "current", esm: true },
  { version: "30.2.0", node: "current", esm: true },
];
const TEST_RESULT = /(?:PASS|FAIL) .*?(test\/(?:esm\/)?[a-z]+\.test\.m?js)/g;
const READING_BUNDLE = ["test/first.test.js", "test/second.test.js"];
const IMPORTING_ESM_BUNDLE = ["test/esm/first.test.mjs", "test/esm/second.test.mjs"];

describe.each(JEST_VERSIONS)("jest $version transforms", ({ version, node, esm }) => {
  const workspace = createWorkspace({ name: `jest-transforms-${version}`, node });
  const run = ({
    mode,
    args = [],
    environment = {},
  }: {
    mode: string;
    args?: string[];
    environment?: Record<string, string>;
  }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--verbose", "--runInBand", ...args],
      environment: {
        FIXTURE_MODE: mode,
        ...(esm ? { NODE_OPTIONS: "--experimental-vm-modules" } : {}),
        ...environment,
      },
    });
    return { output, tests: [...output.matchAll(TEST_RESULT)].map((match) => match[1]).sort() };
  };
  const changed = ({ files }: { files: Record<string, string> }) => {
    workspace.write({ files });
    const { output, tests } = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({
      args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci", "-e", ".jest-cache"],
    });
    expect(output).not.toContain("previous-failure");
    return { tests };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write(transformsFixture({ esm }));
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
  });

  test("the all mode passes with every transform wrapped", () => {
    const { output } = run({ mode: "all" });
    expect(output).not.toContain("FAIL ");
    expect(output).toContain("PASS test/second.test.js");
  });

  test.each<{ title: string; files: Record<string, string> }>([
    { title: "a file the transform reads", files: { "src/part.txt": "two\n" } },
    {
      title: "a file a process started by the transform reads",
      files: { "src/child-part.txt": "other\n" },
    },
    { title: "a file the transform checks for", files: { "src/maybe.txt": "maybe\n" } },
    {
      title: "a source of the transformed file when a test also generates it",
      files: { "src/generated-source.txt": "changed\n" },
    },
  ])("$title runs every test that loaded the transformed file", ({ files }) => {
    expect(changed({ files }).tests).toEqual(READING_BUNDLE);
  });

  test("a process the transform starts that burstci cannot record runs those tests", () => {
    const recorded = run({ mode: "all", environment: { FIXTURE_SHELL: "1" } });
    const { tests } = run({ mode: "select" });
    run({ mode: "all" });
    expect(recorded.output).not.toContain("FAIL ");
    expect(tests).toEqual(READING_BUNDLE);
  });

  test("a warm transform cache still records the transform", () => {
    run({ mode: "all" });
    expect(changed({ files: { "src/part.txt": "two\n" } }).tests).toEqual(READING_BUNDLE);
  });

  test.runIf(esm)("a file an asynchronous transform reads runs every test importing it", () => {
    expect(changed({ files: { "src/esm-part.txt": "other\n" } }).tests).toEqual(
      IMPORTING_ESM_BUNDLE,
    );
  });

  test.runIf(esm)("an asynchronous transform that fails on the probes gets the source", () => {
    const { output } = run({ mode: "all", environment: { REFUSE_PROBES: "1" } });
    const { tests } = changed({ files: { "src/esm-part.txt": "other\n" } });
    expect(output).not.toContain("FAIL ");
    expect(tests).toEqual(IMPORTING_ESM_BUNDLE);
  });

  test.runIf(esm)("an asynchronous transform gets the source as it is in a coverage run", () => {
    const { output } = run({ mode: "all", args: ["--coverage"] });
    expect(output).not.toContain("FAIL ");
    expect(output).not.toContain("recording problem");
  });
});
