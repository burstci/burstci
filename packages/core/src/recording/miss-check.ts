import fs from "node:fs";
import { coreEnvironment } from "../environment";
import type { MissCheckTotals, RecordData } from "../record";
import { selectTests } from "../select/index";
import type { Snapshot } from "../snapshot";

export type MissCheck =
  | { checked: false; reason: string }
  | {
      checked: true;
      failedTests: string[];
      missedTests: string[];
      changedFileCount: number;
      previousCommitSha: string;
    };

const EMPTY_TOTALS: MissCheckTotals = { checkedRuns: 0, runsWithFailures: 0, missedTests: 0 };

export const checkMisses = ({
  previous,
  snapshot,
  project,
  failedTests,
  root,
}: {
  previous: RecordData | undefined;
  snapshot: Snapshot;
  root?: string;
  project: string;
  failedTests: string[];
}): { missCheck: MissCheck } => {
  if (previous === undefined)
    return { missCheck: { checked: false, reason: "no earlier record to compare with" } };
  const { selection } = selectTests({ record: previous, snapshot, root });
  if (selection.runAll)
    return {
      missCheck: { checked: false, reason: `select would have run all tests: ${selection.reason}` },
    };
  const inProject = (testFile: string) => project === "" || testFile.startsWith(`${project}/`);
  const projectFailures = failedTests.filter(inProject);
  return {
    missCheck: {
      checked: true,
      failedTests: projectFailures,
      missedTests: projectFailures.filter(
        (testFile) => Object.hasOwn(previous.tests, testFile) && !selection.tests.has(testFile),
      ),
      changedFileCount: selection.changedFiles.size,
      previousCommitSha: previous.commitSha,
    },
  };
};

export const nextTotals = ({
  previous,
  missCheck,
}: {
  previous: RecordData | undefined;
  missCheck: MissCheck;
}): { totals: MissCheckTotals } => {
  const earlier = previous?.missCheckTotals ?? EMPTY_TOTALS;
  if (!missCheck.checked) return { totals: earlier };
  return {
    totals: {
      checkedRuns: earlier.checkedRuns + 1,
      runsWithFailures: earlier.runsWithFailures + (missCheck.failedTests.length > 0 ? 1 : 0),
      missedTests: earlier.missedTests + missCheck.missedTests.length,
    },
  };
};

const testFiles = ({ count }: { count: number }): { text: string } => ({
  text: `${count} ${count === 1 ? "test file" : "test files"}`,
});

const resultLine = ({ missCheck }: { missCheck: MissCheck }): { line: string } => {
  if (!missCheck.checked) return { line: `burstci check: skipped (${missCheck.reason})` };
  const against = `against record ${missCheck.previousCommitSha.slice(0, 10)}, ${missCheck.changedFileCount} files changed`;
  if (missCheck.failedTests.length === 0)
    return { line: `burstci check: no test failed, nothing to check (${against})` };
  if (missCheck.missedTests.length === 0)
    return {
      line: `burstci check: ${testFiles({ count: missCheck.failedTests.length }).text} failed, all would have been selected (${against})`,
    };
  return {
    line: `burstci check: ${missCheck.missedTests.length} of ${testFiles({ count: missCheck.failedTests.length }).text} that failed would have been missed: ${missCheck.missedTests.join(", ")} (${against})`,
  };
};

const totalsLine = ({ totals }: { totals: MissCheckTotals }): { line: string } => ({
  line: `burstci check totals: ${totals.checkedRuns} ${totals.checkedRuns === 1 ? "run" : "runs"} checked, ${totals.runsWithFailures} with failures, ${testFiles({ count: totals.missedTests }).text} missed`,
});

export const reportMissCheck = ({
  missCheck,
  totals,
  write = (text: string) => process.stderr.write(`${text}\n`),
}: {
  missCheck: MissCheck;
  totals: MissCheckTotals;
  write?: (text: string) => void;
}) => {
  const lines = [resultLine({ missCheck }).line, totalsLine({ totals }).line];
  lines.forEach((line) => {
    write(line);
  });
  const { values } = coreEnvironment.read();
  if (missCheck.checked && missCheck.missedTests.length > 0 && values.GITHUB_ACTIONS)
    process.stdout.write(`::warning title=burstci::${resultLine({ missCheck }).line}\n`);
  const summaryFile = values.GITHUB_STEP_SUMMARY;
  if (summaryFile) fs.appendFileSync(summaryFile, `${lines.join("\n\n")}\n\n`);
};
