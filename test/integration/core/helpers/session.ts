import fs from "node:fs";
import { createWorkspace, type NodeVersion, ranTests } from "../../../helpers/workspace";
import { prepareCoreFixture } from "./fixture";

export const CORE_VERSIONS: { name: string; node: NodeVersion }[] = [
  { name: "oldest", node: "oldest" },
  { name: "latest", node: "current" },
];
const KEPT_ON_RESTORE = ["node_modules", ".burstci", "gen", "packages/lib/cache.txt"];

type Environment = Record<string, string | undefined>;

export const createCoreSession = ({ name, node }: { name: string; node: NodeVersion }) => {
  const workspace = createWorkspace({ name, node });
  const summary = `${workspace.directory}.summary`;

  const runner = ({
    mode,
    project = [],
    environment = {},
  }: {
    mode?: "all" | "select";
    project?: string[];
    environment?: Environment;
  }) => {
    const { output } = workspace.run({
      command: "node",
      args: ["runner.mjs", ...project],
      environment: { FIXTURE_MODE: mode, ...environment },
    });
    return { output, ...ranTests({ output }) };
  };

  const select = ({ project = [] }: { project?: string[] } = {}) =>
    runner({ mode: "select", project, environment: { GITHUB_STEP_SUMMARY: summary } });

  const rerecord = () => runner({ mode: "all" });

  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({ args: ["clean", "-qfd", ...KEPT_ON_RESTORE.flatMap((kept) => ["-e", kept])] });
  };

  const changed = ({
    files = {},
    appended = {},
    project = [],
  }: {
    files?: Record<string, string>;
    appended?: Record<string, string>;
    project?: string[];
  }) => {
    workspace.write({ files });
    Object.entries(appended).forEach(([file, content]) => {
      workspace.append({ file, content });
    });
    const result = select({ project });
    restore();
    return result;
  };

  const summaryText = () => ({ text: fs.readFileSync(summary, "utf8") });

  const prepare = () => {
    fs.rmSync(summary, { force: true });
    prepareCoreFixture({ workspace });
  };

  return { workspace, summary, runner, select, rerecord, restore, changed, summaryText, prepare };
};
