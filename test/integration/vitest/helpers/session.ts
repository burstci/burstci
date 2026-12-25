import type { NodeVersion, Workspace } from "../../../helpers/workspace";

export const VITEST_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "3.1.0", node: "oldest" },
  { version: "4.1.12", node: "current" },
  { version: "5.1.2", node: "current" },
];

const TEST_FILE = /test\/[a-z]+\.test\.ts/g;

export const ranVitestTests = ({ output }: { output: string }) => ({
  tests: [
    ...new Set(
      output
        .split("\n")
        .filter((line) => !line.includes("exclude:"))
        .flatMap((line) => line.match(TEST_FILE) ?? []),
    ),
  ].sort(),
});

export const runVitest = ({
  workspace,
  mode,
  args = [],
  environment = {},
}: {
  workspace: Workspace;
  mode?: string;
  args?: string[];
  environment?: Record<string, string | undefined>;
}) => {
  const { output } = workspace.run({
    command: "npx",
    args: ["vitest", "run", "--reporter=verbose", ...args],
    environment: { FIXTURE_MODE: mode, ...environment },
  });
  return { output, ...ranVitestTests({ output }) };
};
