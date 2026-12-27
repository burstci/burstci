import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, ranTests } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";
import { CALLS, EDITS, NAMES, SHOP, testOf, WHOLE_FILE_EDITS } from "./helpers/shop-fixture";

const latest = createWorkspace({ name: "core-statements-latest", node: "current" });

describe("core statements outside functions on the latest Node", () => {
  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = latest.run({
      command: "node",
      args: ["runner.mjs"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, ...ranTests({ output }) };
  };

  const changed = ({ from, to }: { from: string; to: string }) => {
    const source = SHOP.replace(from, () => to);
    expect(source).not.toBe(SHOP);
    latest.write({ files: { "src/shop.mts": source } });
    return run({ mode: "select" });
  };

  beforeAll(() => {
    latest.reset();
    latest.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        "src/shop.mts": SHOP,
        ...Object.fromEntries(
          Object.entries(CALLS).map(([name, call]) => [
            testOf({ name }),
            `import * as shop from '../src/shop.mts'\nconst { ${call.replace(/[.(].*$/, "")} } = shop\n${call}\n`,
          ]),
        ),
      },
    });
    installBurstci({ workspace: latest, packages: ["core"] });
    latest.commit();
    expect(run({ mode: "all" }).tests).toEqual(NAMES.map((name) => testOf({ name })));
  });

  test.each(EDITS)("a change to $title runs the tests it can reach", ({ from, to, tests }) => {
    expect(changed({ from, to }).tests).toEqual(tests.map((name) => testOf({ name })));
  });

  test.each(WHOLE_FILE_EDITS)("a change to $title runs every test of the file", ({ from, to }) => {
    expect(changed({ from, to }).tests).toEqual(NAMES.map((name) => testOf({ name })));
  });

  test("a type change runs every test of the file when a dependency reads types", () => {
    latest.write({
      files: {
        "tools/package.json": '{ "name": "tools", "devDependencies": { "typia": "13.0.2" } }\n',
      },
    });
    expect(
      changed({ from: "return price * RATE", to: "return price * RATE // fee" }).tests,
    ).toEqual([]);
    expect(changed({ from: "price: Price }", to: "price: string }" }).tests).toEqual(
      NAMES.map((name) => testOf({ name })),
    );
    latest.git({ args: ["clean", "-fdq", "tools"] });
  });
});
