import fs from "node:fs";
import { coreEnvironment } from "../environment";
import { guarded } from "../failure";
import type { Plan } from "../plan";
import { reasonText } from "../select/reason-kinds";
import { selectionReportOf, writeSelectionReport } from "./selection-report";
import { REPORT_LOG_MARKER, type SelectionReport, type TestTool } from "./selection-report-schema";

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
        .map(({ testFile, reason }) => `  run ${testFile}  <- ${reasonText({ reason }).text}`),
      ...(hidden > 0 ? [`  ... and ${hidden} more`] : []),
    ],
  };
};

const AI_GUIDE =
  "For AI review: the selection report JSON below holds why each test file ran or was skipped. Check it for missed tests (skipped here, failing in a run of every test on the same commit) and for tests run without need.";

const reportDetails = ({ report }: { report: SelectionReport }): { markdown: string } => {
  const shown = {
    ...report,
    changedFiles: report.changedFiles.slice(0, SKIPPED_IN_SUMMARY),
    selectedTests: report.selectedTests.slice(0, SHOWN_IN_SUMMARY),
    skippedTests: report.skippedTests.slice(0, SKIPPED_IN_SUMMARY),
  };
  return {
    markdown: `\n\n<details><summary>Selection report JSON (lists cut to ${SHOWN_IN_SUMMARY} selected and ${SKIPPED_IN_SUMMARY} skipped tests and changed files; the full JSON is in the job log after "${REPORT_LOG_MARKER.trim()}")</summary>\n\n\`\`\`json\n${JSON.stringify(shown, null, 1)}\n\`\`\`\n</details>`,
  };
};

type SavedReport = { kind: "saved"; report: SelectionReport } | { kind: "failed" };

const summaryMarkdown = ({
  plan,
  saved,
}: {
  plan: Plan;
  saved: SavedReport;
}): { markdown: string } => {
  const title = `### ${headline({ plan }).text}${plan.project ? ` (${plan.project})` : ""}`;
  const guide = `\n\n${AI_GUIDE}`;
  const { markdown: details } =
    saved.kind === "saved" ? reportDetails({ report: saved.report }) : { markdown: "" };
  if (plan.runAll) return { markdown: `${title}${guide}${details}\n\n` };
  const rows = plan.selectedTests
    .slice(0, SHOWN_IN_SUMMARY)
    .map(
      ({ testFile, reason }) =>
        `| ${testFile} | ${reasonText({ reason }).text.replace(/\|/g, "\\|")} |`,
    );
  const table = rows.length ? `\n\n| Test file | Reason |\n|---|---|\n${rows.join("\n")}` : "";
  const skipped = plan.skippedTests.length
    ? `\n\n<details><summary>Skipped ${plan.skippedTests.length} test files (nothing they read changed)</summary>\n\n${plan.skippedTests.slice(0, SKIPPED_IN_SUMMARY).join("\n")}\n</details>`
    : "";
  return { markdown: `${title}${guide}${table}${skipped}${details}\n\n` };
};

const savedReport = ({
  plan,
  testTool,
  write,
}: {
  plan: Plan;
  testTool?: TestTool;
  write: (text: string) => void;
}): { saved: SavedReport } =>
  guarded<{ saved: SavedReport }>({
    label: "writing the selection report",
    run: () => {
      const { report } = selectionReportOf({ plan, testTool });
      const { relativePath } = writeSelectionReport({ root: plan.root, report });
      write(`burstci: selection report in ${relativePath}`);
      return { saved: { kind: "saved", report } };
    },
    fallback: { saved: { kind: "failed" } },
    report: ({ label, message }) => write(`burstci: ${label} failed: ${message}`),
  });

export const reportPlan = ({
  plan,
  testTool,
  write = (text: string) => process.stdout.write(`${text}\n`),
}: {
  plan: Plan;
  testTool?: TestTool;
  write?: (text: string) => void;
}) => {
  [headline({ plan }).text, ...terminalLines({ plan }).lines].forEach((line) => {
    write(line);
  });
  const { saved } = savedReport({ plan, testTool, write });
  const { values } = coreEnvironment.read();
  if (values.GITHUB_ACTIONS === "true" && saved.kind === "saved") {
    write("::group::burstci selection report");
    write(`${REPORT_LOG_MARKER}${JSON.stringify(saved.report)}`);
    write("::endgroup::");
  }
  if (values.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(values.GITHUB_STEP_SUMMARY, summaryMarkdown({ plan, saved }).markdown);
};
