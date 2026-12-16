import fs from "node:fs";
import path from "node:path";
import { coreEnvironment } from "./environment";
import { guarded } from "./failure";
import type { Plan } from "./plan";
import { projectKey, storeDirectory } from "./store/index";

const SHOWN_IN_TERMINAL = 20;
const SHOWN_IN_SUMMARY = 100;
const SKIPPED_IN_SUMMARY = 500;

const headline = ({ plan }: { plan: Plan }): { text: string } => {
  const total = plan.selectedTests.length + plan.skippedTests.length;
  return {
    text: plan.runAll
      ? `burstci: ${plan.reason}`
      : `burstci: running ${plan.selectedTests.length} of ${total} test files (${plan.reason})`,
  };
};

const terminalLines = ({ plan }: { plan: Plan }): { lines: string[] } => {
  if (plan.runAll) return { lines: [] };
  const hidden = plan.selectedTests.length - SHOWN_IN_TERMINAL;
  return {
    lines: [
      ...plan.selectedTests
        .slice(0, SHOWN_IN_TERMINAL)
        .map(([testFile, reason]) => `  run ${testFile}  <- ${reason}`),
      ...(hidden > 0 ? [`  ... and ${hidden} more`] : []),
    ],
  };
};

const writeLastSelection = ({ plan }: { plan: Plan }) => {
  const { directory } = storeDirectory({ root: plan.root });
  const suffix = plan.project ? `-${projectKey({ project: plan.project }).key}` : "";
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, `last-selection${suffix}.json`),
    JSON.stringify({ ...plan, selectedTests: Object.fromEntries(plan.selectedTests) }, null, 1),
  );
};

const summaryMarkdown = ({ plan }: { plan: Plan }): { markdown: string } => {
  const title = `### ${headline({ plan }).text}${plan.project ? ` (${plan.project})` : ""}`;
  if (plan.runAll) return { markdown: `${title}\n\n` };
  const rows = plan.selectedTests
    .slice(0, SHOWN_IN_SUMMARY)
    .map(([testFile, reason]) => `| ${testFile} | ${reason.replace(/\|/g, "\\|")} |`);
  const table = rows.length ? `| Test file | Reason |\n|---|---|\n${rows.join("\n")}` : "";
  const skipped = plan.skippedTests.length
    ? `\n\n<details><summary>Skipped ${plan.skippedTests.length} test files (nothing they read changed)</summary>\n\n${plan.skippedTests.slice(0, SKIPPED_IN_SUMMARY).join("\n")}\n</details>`
    : "";
  return { markdown: `${title}\n\n${table}${skipped}\n\n` };
};

export const reportPlan = ({
  plan,
  write = (text: string) => process.stdout.write(`${text}\n`),
}: {
  plan: Plan;
  write?: (text: string) => void;
}) => {
  [headline({ plan }).text, ...terminalLines({ plan }).lines].forEach((line) => {
    write(line);
  });
  guarded({
    label: "writing the last selection",
    run: () => writeLastSelection({ plan }),
    fallback: undefined,
    report: ({ label, message }) => write(`burstci: ${label} failed: ${message}`),
  });
  const summaryFile = coreEnvironment.read().values.GITHUB_STEP_SUMMARY;
  if (summaryFile) fs.appendFileSync(summaryFile, summaryMarkdown({ plan }).markdown);
};
