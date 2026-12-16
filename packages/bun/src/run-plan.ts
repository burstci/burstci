import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPlan, guarded, type Plan, parseJson, planSchema } from "@burstci/core";
import { z } from "zod";

const SAME_PROCESS_TOLERANCE_MS = 1000;

const runPlanSchema = z.object({
  processId: z.number(),
  startedAtMs: z.number(),
  plan: planSchema,
});

const runPlanFile = ({ cwd }: { cwd: string }): { file: string } => ({
  file: path.join(
    os.tmpdir(),
    `burstci-bun-plan-${createHash("sha1").update(cwd).digest("hex").slice(0, 16)}.json`,
  ),
});

const storedPlan = ({ file }: { file: string }) =>
  parseJson({
    text: guarded({
      label: `reading ${file}`,
      run: () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""),
      fallback: "",
    }),
    schema: runPlanSchema,
  }).value;

export const planForRun = ({ cwd }: { cwd: string }): { plan: Plan; isFirstFile: boolean } => {
  const { file } = runPlanFile({ cwd });
  const startedAtMs = Date.now() - process.uptime() * 1000;
  const stored = storedPlan({ file });
  if (
    stored &&
    stored.processId === process.pid &&
    Math.abs(stored.startedAtMs - startedAtMs) < SAME_PROCESS_TOLERANCE_MS
  )
    return { plan: stored.plan, isFirstFile: false };
  const { plan } = createPlan({ cwd, projectRoot: cwd });
  guarded({
    label: `writing ${file}`,
    run: () =>
      fs.writeFileSync(file, JSON.stringify({ processId: process.pid, startedAtMs, plan })),
    fallback: undefined,
  });
  return { plan, isFirstFile: true };
};
