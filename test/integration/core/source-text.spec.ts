import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";

const SHAPES = `export const shapes = [
  (value) => value + 1,
  function named(text) {
    "use strict"
    return text // a comment with ( in it
  },
  (left, right) => ({ left, right: \`\${left + "("}\` }),
  (text) => text.split(")").map((part) => /* ) */ part.trim()),
  (text) => /\\(/.test(text),
]
`;
const SHAPES_TEST = `import fs from 'node:fs'
import { shapes } from '../src/shapes.mjs'
const source = fs.readFileSync(new URL('../src/shapes.mjs', import.meta.url), 'utf8')
console.log('kept: ' + JSON.stringify(shapes.map((shape) => source.includes(String(shape)))))
`;

describe("core source text on the latest Node", () => {
  const workspace = createWorkspace({ name: "core-source-text", node: "current" });

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        "src/shapes.mjs": SHAPES,
        "test/shapes.test.mjs": SHAPES_TEST,
      },
    });
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
  });

  test("recording keeps the source text of functions except one with an unbalanced regex", () => {
    const { output } = workspace.run({
      command: "node",
      args: ["runner.mjs"],
      environment: { BURSTCI_MODE: "all" },
    });
    expect(output).toContain("kept: [true,true,true,true,false]");
  });
});
