import fs from "node:fs";
import { guarded } from "@burstci/core";

const PROCESS_COMMAND_LINE = "/proc/self/cmdline";

export const commandLine = (): { argv: string[] } => ({
  argv: guarded({
    label: "reading the command line",
    run: () =>
      fs.existsSync(PROCESS_COMMAND_LINE)
        ? fs.readFileSync(PROCESS_COMMAND_LINE, "utf8").split("\0")
        : Bun.spawnSync(["ps", "-o", "args=", "-p", String(process.pid)])
            .stdout.toString()
            .trim()
            .split(/\s+/),
    fallback: [],
  }),
});

export const runsFilesSeparately = ({ argv }: { argv: string[] }): { separately: boolean } => ({
  separately: argv.some(
    (argument) => argument === "--isolate" || argument.startsWith("--parallel"),
  ),
});

const VALUE_FLAGS = new Set([
  "-t",
  "--test-name-pattern",
  "--timeout",
  "--rerun-each",
  "--retry",
  "--preload",
  "-r",
  "--config",
  "-c",
  "--coverage-reporter",
  "--coverage-dir",
  "--reporter",
  "--reporter-outfile",
  "--seed",
  "--max-concurrency",
  "--timings",
  "--path-ignore-patterns",
  "--env-file",
  "--cwd",
  "--define",
  "-d",
  "--parallel-delay",
]);

const PART_OF_FILE_FLAGS = /^(?:-t.*|(?:--test-name-pattern|--only)(?:=.*)?)$/s;

export const runsPartOfFiles = ({ argv }: { argv: string[] }): { partOfFiles: boolean } => ({
  partOfFiles: argv.some((argument) => PART_OF_FILE_FLAGS.test(argument)),
});

const FILTERING_FLAGS = ["-t", "--test-name-pattern", "--shard", "--only", "--changed"];

export const runsSomeTests = ({ argv }: { argv: string[] }): { partial: boolean } => {
  const testArguments = argv.slice(argv.indexOf("test") + 1).filter((argument) => argument);
  const positional = testArguments.filter(
    (argument, index) =>
      !argument.startsWith("-") && !VALUE_FLAGS.has(testArguments[index - 1] ?? ""),
  );
  return {
    partial:
      positional.length > 0 ||
      testArguments.some((argument) =>
        FILTERING_FLAGS.some((flag) => argument === flag || argument.startsWith(`${flag}=`)),
      ),
  };
};

const startTimeOf = ({ processId }: { processId: number }): { startTime: string } => ({
  startTime: guarded({
    label: `reading the start time of process ${processId}`,
    run: () => {
      const statFile = `/proc/${processId}/stat`;
      if (!fs.existsSync(statFile))
        return Bun.spawnSync(["ps", "-o", "lstart=", "-p", String(processId)])
          .stdout.toString()
          .trim();
      const stat = fs.readFileSync(statFile, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? "";
    },
    fallback: "",
  }),
});

export const runIdentity = ({ argv }: { argv: string[] }): { identity: string } => {
  const processId = argv.includes("--test-worker") ? process.ppid : process.pid;
  return {
    identity: `${processId}-${startTimeOf({ processId }).startTime.replace(/\W+/g, "-")}`,
  };
};
