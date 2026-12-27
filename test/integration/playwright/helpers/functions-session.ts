import { expect } from "vitest";
import { createWorkspace, type NodeVersion, ranTests } from "../../../helpers/workspace";
import { installPlaywright, runPlaywright } from "./session";

const TEST_RESULT = /[✓✘] .*?([a-z]-[a-z]+\.spec\.ts)/g;

export const createFunctionsSession = ({
  name,
  version,
  node,
  files,
  everyTest,
}: {
  name: string;
  version: string;
  node: NodeVersion;
  files: Record<string, string>;
  everyTest: string[];
}) => {
  const workspace = createWorkspace({ name: `${name}-${version}`, node });
  const run = (input: {
    mode: "all" | "select";
    args?: string[];
    environment?: Record<string, string>;
  }) => {
    const { output } = runPlaywright({ workspace, ...input });
    return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
  };
  return {
    workspace,
    run,
    select: ({ file, from, to }: { file: string; from: string; to: string }) => {
      workspace.write({ files: { [file]: files[file].replace(from, to) } });
      const result = run({ mode: "select" });
      workspace.write({ files: { [file]: files[file] } });
      return result;
    },
    prepare: () => {
      workspace.reset();
      workspace.write({ files });
      installPlaywright({ workspace, version });
      workspace.commit();
      const { output, tests } = run({ mode: "all" });
      expect(tests).toEqual(everyTest);
      expect(output).not.toContain("✘");
      expect(output).not.toContain("recording problem");
    },
  };
};
