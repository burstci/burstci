import fs from "node:fs";
import path from "node:path";
import {
  CALL_PROBE_NAME,
  type FunctionMap,
  hideCallProbes,
  type Plan,
  parseJson,
} from "@burstci/core";
import { z } from "zod";
import {
  type CalledFunctions,
  droppedFunctions,
  reportDroppedFunctions,
} from "./dropped-functions";

const ranFileSchema = z.object({
  tests: z.array(z.string()),
  calls: z.record(z.string(), z.array(z.number().int().nonnegative())),
});

const readJsonFiles = ({ directory }: { directory: string }) =>
  fs.existsSync(directory)
    ? fs.readdirSync(directory).flatMap((fileName) => {
        const { value } = parseJson({
          text: fs.readFileSync(path.join(directory, fileName), "utf8"),
          schema: ranFileSchema,
        });
        return value ? [value] : [];
      })
    : [];

const mergedCalls = ({ callsList }: { callsList: CalledFunctions[] }): CalledFunctions =>
  Object.fromEntries(
    [
      ...Map.groupBy(
        callsList.flatMap((calls) => Object.entries(calls)),
        ([file]) => file,
      ),
    ].map(([file, entries]) => [file, [...new Set(entries.flatMap(([, indices]) => indices))]]),
  );

export const createFunctionCoverage = ({
  plan,
  runDirectory,
  instrumentSource,
  functionsThreshold,
  ignoredPatterns,
  cwd,
}: {
  plan: Plan;
  runDirectory: string;
  instrumentSource: (input: { file: string; source: string }) => {
    code: string;
    functionMap: FunctionMap;
  };
  functionsThreshold: number | undefined;
  ignoredPatterns: string[];
  cwd: string;
}) => {
  const active = !plan.runAll && functionsThreshold !== undefined;
  const directory = path.join(runDirectory, "function-coverage");
  const checkedFile = path.join(runDirectory, "function-coverage-checked");
  const globs = ignoredPatterns.map((pattern) => new Bun.Glob(pattern));
  const isIgnored = ({ file }: { file: string }) =>
    globs.some((glob) => glob.match(path.relative(cwd, path.join(plan.root, file))));
  const changedFiles = new Set(
    plan.changedFiles.map(({ filePath }) => path.join(plan.root, filePath)),
  );
  const calls = new Map<string, Set<number>>();
  const loadedTests = new Set<string>();

  if (active) {
    Reflect.set(globalThis, CALL_PROBE_NAME, (filePath: string, index: number) => {
      const indices = calls.get(filePath);
      if (indices) indices.add(index);
      else calls.set(filePath, new Set([index]));
    });
    hideCallProbes();
  }

  const instrument = ({ file, source }: { file: string; source: string }) => {
    const relative = path.relative(plan.root, file);
    if (!active || changedFiles.has(file) || relative.startsWith("..")) return { contents: source };
    return { contents: instrumentSource({ file, source }).code };
  };

  const startTest = ({ file }: { file: string }) => {
    loadedTests.add(path.relative(plan.root, file));
  };

  const finish = () => {
    if (!active || functionsThreshold === undefined || fs.existsSync(checkedFile)) return;
    fs.mkdirSync(directory, { recursive: true });
    if (loadedTests.size > 0)
      fs.writeFileSync(
        path.join(directory, `${[...loadedTests][0]?.replaceAll("/", "__")}.json`),
        JSON.stringify({
          tests: [...loadedTests],
          calls: Object.fromEntries(
            [...calls].map(([file, indices]) => [path.relative(plan.root, file), [...indices]]),
          ),
        }),
      );
    const ran = readJsonFiles({ directory });
    const ranTests = new Set(ran.flatMap(({ tests }) => tests));
    const existing = (testFile: string) => fs.existsSync(path.join(plan.root, testFile));
    const waiting = plan.selectedTests
      .map(({ testFile }) => testFile)
      .filter((testFile) => !ranTests.has(testFile) && existing(testFile));
    if (waiting.length > 0) return;
    fs.writeFileSync(checkedFile, "");
    const { files } = droppedFunctions({
      plan,
      freshCalls: mergedCalls({ callsList: ran.map((entry) => entry.calls) }),
      standInTests: plan.skippedTests.filter(existing),
      functionsThreshold,
      isIgnored,
    });
    if (files.length === 0) return;
    reportDroppedFunctions({ files });
    process.exitCode = 1;
  };

  return { instrument, startTest, finish };
};
