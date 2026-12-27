import fs from "node:fs";
import path from "node:path";
import { threadId } from "node:worker_threads";
import { attempt, type ReportFailure, reportToStandardError } from "../failure";

export const FAILURE_FILE_EXTENSION = ".failures";

export const createOutput = ({ directory }: { directory: string }) => {
  const appendFileSync = fs.appendFileSync;
  const outputFile = path.join(directory, `${process.pid}-${threadId}.jsonl`);
  const failureFile = path.join(directory, `${process.pid}-${threadId}${FAILURE_FILE_EXTENSION}`);
  const reportedLabels = new Set<string>();
  const state = { closed: false };

  const append = ({
    label,
    filePath,
    text,
    report,
  }: {
    label: string;
    filePath: string;
    text: string;
    report: ReportFailure;
  }) => {
    const result = attempt({ run: () => appendFileSync(filePath, text) });
    if (result.kind === "succeeded") return;
    if (result.code === "ENOENT") {
      state.closed = true;
      return;
    }
    report({ label, message: result.message });
  };

  const reportFailure: ReportFailure = (failure) => {
    if (state.closed || reportedLabels.has(failure.label)) return;
    reportedLabels.add(failure.label);
    append({
      label: "writing a recording failure",
      filePath: failureFile,
      text: `${JSON.stringify(failure)}\n`,
      report: reportToStandardError,
    });
  };

  return {
    reportFailure,
    isClosed: () => state.closed,
    close: () => {
      state.closed = true;
    },
    write: ({ text }: { text: string }) =>
      append({ label: "writing the recording", filePath: outputFile, text, report: reportFailure }),
  };
};
