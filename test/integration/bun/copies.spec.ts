import { beforeAll, describe, expect, test } from "vitest";
import { COPIED_FILE, COPIED_FILES, copyTests, NEW_FILE, otherTests } from "../../helpers/copies";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

const STYLE = {
  extension: "ts",
  header:
    "import { test } from 'bun:test'\nimport fs from 'node:fs'\nimport os from 'node:os'\nimport path from 'node:path'\nimport { pathToFileURL } from 'node:url'",
};

describe("bun tests that open and copy files", () => {
  const workspace = createWorkspace({ name: "bun-copies", node: "current" });
  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = workspace.run({
      command: "bun",
      args: ["test"],
      environment: { FIXTURE_MODE: mode },
    });
    return [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" ");
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "burstci.ts":
          'import burstci from "@burstci/bun";\nawait burstci({ mode: process.env.FIXTURE_MODE });\n',
        "bunfig.toml": '[test]\npreload = ["./burstci.ts"]\n',
        ".gitignore": "node_modules/\n.burstci/\ndist/\n",
        "notes.js": "notes\n",
        ...COPIED_FILES,
        ...copyTests(STYLE),
        ...otherTests(STYLE),
      },
    });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.commit();
    run({ mode: "all" });
  });

  test("a change to the file runs each of them", () => {
    workspace.write({ files: { [COPIED_FILE]: "mug\n" } });
    expect(run({ mode: "select" })).toBe("4 pass 2 skip 0 fail");
  });

  test("a change to another file runs none of them", () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.write({ files: { "notes.js": "changed\n" } });
    expect(run({ mode: "select" })).toBe("0 pass 6 skip 0 fail");
  });

  test("a new file runs the tests that listed its folder", () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.write({ files: { [NEW_FILE]: "pot\n" } });
    expect(run({ mode: "select" })).toBe("3 pass 3 skip 0 fail");
  });
});
