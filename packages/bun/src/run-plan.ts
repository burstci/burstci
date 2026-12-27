import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createPlan,
  guarded,
  type ModeOption,
  type Narrowing,
  type Plan,
  parseJson,
  planSchema,
} from "@burstci/core";

const projectDirectory = ({ cwd }: { cwd: string }): { directory: string } => ({
  directory: path.join(
    os.tmpdir(),
    `burstci-bun-${createHash("sha1").update(cwd).digest("hex").slice(0, 16)}`,
  ),
});

const removeOtherRuns = ({ directory, runName }: { directory: string; runName: string }) => {
  guarded({
    label: `removing earlier runs in ${directory}`,
    run: () => {
      fs.readdirSync(directory)
        .filter((name) => name !== runName)
        .forEach((name) => {
          fs.rmSync(path.join(directory, name), { recursive: true, force: true });
        });
    },
    fallback: undefined,
  });
};

export const planForRun = ({
  cwd,
  identity,
  narrowing,
  modeOption,
}: {
  cwd: string;
  identity: string;
  narrowing: Narrowing;
  modeOption: ModeOption;
}): { plan: Plan; isFirstFile: boolean; runDirectory: string } => {
  const { directory } = projectDirectory({ cwd });
  const runDirectory = path.join(directory, identity);
  const file = path.join(runDirectory, "plan.json");
  const stored = fs.existsSync(file)
    ? parseJson({ text: fs.readFileSync(file, "utf8"), schema: planSchema }).value
    : undefined;
  if (stored) return { plan: stored, isFirstFile: false, runDirectory };
  const { plan } = createPlan({ cwd, projectRoot: cwd, narrowing, modeOption });
  guarded({
    label: `writing ${file}`,
    run: () => {
      fs.mkdirSync(runDirectory, { recursive: true });
      removeOtherRuns({ directory, runName: identity });
      fs.writeFileSync(file, JSON.stringify(plan));
    },
    fallback: undefined,
  });
  return { plan, isFirstFile: true, runDirectory };
};
