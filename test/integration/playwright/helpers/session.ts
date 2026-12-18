import fs from "node:fs";
import { installBurstci, type NodeVersion, type Workspace } from "../../../helpers/workspace";

export const PLAYWRIGHT_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "1.40.1", node: "oldest" },
  { version: "1.65.2", node: "current" },
];
const BUNDLED_CHROME = "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";

const chromePath = () => ({ chrome: process.env.BURSTCI_CHROME ?? BUNDLED_CHROME });

export const launchOptions = () => {
  const { chrome } = chromePath();
  return { options: fs.existsSync(chrome) ? `{ executablePath: '${chrome}' }` : "{}" };
};

export const installPlaywright = ({
  workspace,
  version,
  extraPackages = [],
}: {
  workspace: Workspace;
  version: string;
  extraPackages?: string[];
}) => {
  workspace.succeed({
    command: "npm",
    args: ["install", "--save-dev", `@playwright/test@${version}`, ...extraPackages],
  });
  if (!fs.existsSync(chromePath().chrome))
    workspace.succeed({
      command: "npx",
      args: ["playwright", "install", "--with-deps", "chromium"],
    });
  installBurstci({ workspace, packages: ["core", "playwright"] });
};

export const runPlaywright = ({
  workspace,
  mode,
  args = [],
  environment = {},
}: {
  workspace: Workspace;
  mode: "all" | "select";
  args?: string[];
  environment?: Record<string, string>;
}) =>
  workspace.run({
    command: "npx",
    args: ["playwright", "test", ...args],
    environment: { FIXTURE_MODE: mode, ...environment },
  });
