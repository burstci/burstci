import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

const HANDLERS = `export const handlers = [
  (value: number) => value + 1,
  function named(text: string) {
    return text
  },
  (left: number, right: number) => ({ left, right: \`\${left + "("}\` }),
  (text: string) => text.split(")").map((part) => part.trim()),
]
`;
const SOURCE_TEST = `import { test, expect } from 'bun:test'
import { handlers } from '../src/handlers'
test('source text', () => {
  const texts = handlers.map(String)
  expect(texts.join('\\n')).not.toContain('__burstciCall')
  expect(texts[0]).toBe('(value) => value + 1')
  expect(texts[2]).toStartWith('(left, right) => ({')
})
`;

describe("bun source text", () => {
  const workspace = createWorkspace({ name: "bun-source-text", node: "current" });
  const run = ({ mode }: { mode: string }) => {
    const { output } = workspace.run({
      command: "bun",
      args: ["test", "./test/source.test.ts"],
      environment: { BURSTCI_MODE: mode },
    });
    return { summary: [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" ") };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "src/handlers.ts": HANDLERS,
        "test/source.test.ts": SOURCE_TEST,
        "bunfig.toml": '[test]\npreload = ["@burstci/bun"]\n',
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.commit();
  });

  test("recording keeps the source text of functions", () => {
    expect(run({ mode: "all" }).summary).toBe("1 pass 0 fail");
  });
});
