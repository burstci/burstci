import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { PLAYWRIGHT_VERSIONS, runPlaywright } from "./helpers/session";
import { prepareSourcesFixture } from "./helpers/sources-fixture";

const CHANGED_SOURCES = [
  "src/base64.ts",
  "src/percent.ts",
  "src/webpack.ts",
  "src/fileurl.ts",
  "src/rooted.ts",
  "src/absolute.ts",
  "src/nullable.ts",
  "src/memory.ts",
  "src/inline.ts",
  "src/vite.ts",
  "out/located.js",
  "public/twin.js",
];
const SHOW_CONFIGS = `
const burstci = require("@burstci/playwright");
const show = (config) => console.log(JSON.stringify(burstci(config, { mode: process.env.FIXTURE_MODE })));
show({ testDir: "tests", grepInvert: /never/, projects: [
  { name: "same", testDir: "tests" },
  { name: "elsewhere", testDir: "other" },
  { testDir: "tests", grepInvert: [/never/] },
  { name: "setup", teardown: "cleanup" },
  { name: "cleanup", dependencies: ["setup"] },
] });
show({ reporter: [["json"]] });
`;

describe.each(PLAYWRIGHT_VERSIONS)("playwright $version source maps", ({ version, node }) => {
  const workspace = createWorkspace({ name: `playwright-sources-${version}`, node });
  const run = (options: {
    mode: "all" | "select";
    args?: string[];
    environment?: Record<string, string>;
  }) => runPlaywright({ workspace, ...options });
  const restore = () => workspace.git({ args: ["checkout", "-q", "--", "."] });

  beforeAll(() => {
    prepareSourcesFixture({ workspace, version });
  });

  test("record", () => {
    const { output } = run({ mode: "all" });
    expect(output).toContain("scripts have no known source file");
    expect(output).toContain(
      "loading the source map http://127.0.0.1:4571/broken-map.js.map failed",
    );
  });

  test.each(CHANGED_SOURCES)("%s runs the page that loaded it", (source) => {
    workspace.append({ file: source, content: "// x\n" });
    const { output } = run({ mode: "select" });
    restore();
    expect(output).toContain(`run tests/maps.spec.js  <- read:${source}`);
  });

  test("no change passes without running", () => {
    expect(run({ mode: "select" }).output).toContain("no test is related to the changes");
  });

  test("a selected test that fails", () => {
    workspace.append({ file: "tests/plain.spec.js", content: "// x\n" });
    const { output } = run({ mode: "select", environment: { FAIL_PLAIN: "1" } });
    restore();
    expect(output).toContain("1 failed");
  });

  test("a failed test runs again", () => {
    run({ mode: "all", environment: { FAIL_PLAIN: "1" } });
    const { output } = run({ mode: "select" });
    run({ mode: "all" });
    expect(output).toContain("tests/plain.spec.js  <- previous-failure");
  });

  test("configs are narrowed per project", () => {
    workspace.append({ file: "src/base64.ts", content: "// x\n" });
    const show = ({ ci }: { ci: string }) =>
      workspace.run({
        command: "node",
        args: ["-e", SHOW_CONFIGS],
        environment: { CI: ci, FIXTURE_MODE: "select" },
      });
    const local = show({ ci: "" });
    const continuous = show({ ci: "true" });
    restore();
    expect(local.output).toContain('"reporter":[["list"]');
    expect(continuous.output).toContain('"reporter":[["dot"]');
  });

  test("a reporter that does not print", () => {
    const config = workspace
      .read({ file: "playwright.config.js" })
      .text.replace("reporter: 'list'", "reporter: [['json', { outputFile: 'report.json' }]]");
    workspace.write({ files: { "json.config.js": config } });
    run({ mode: "all", args: ["-c", "json.config.js"] });
    workspace.remove({ file: "json.config.js" });
    expect(fs.existsSync(workspace.inside({ file: "report.json" }).filePath)).toBe(true);
    workspace.remove({ file: "report.json" });
  });

  test("no test matches", () => {
    expect(run({ mode: "all", args: ["--grep", "nothing-matches"] }).output).toContain(
      "No tests found",
    );
  });
});
