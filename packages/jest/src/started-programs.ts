import childProcess from "node:child_process";
import workerThreads from "node:worker_threads";
import { type MethodName, wrapMethod } from "@burstci/core";

const METHODS = [
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "fork",
  "exec",
  "execSync",
] as const satisfies ReadonlyArray<MethodName<typeof childProcess>>;

export const followStartedPrograms = ({
  onStart,
}: {
  onStart: (input: { name: string }) => void;
}) => {
  METHODS.forEach((name) => {
    wrapMethod({ owner: childProcess, name, before: () => onStart({ name }) });
  });
  Reflect.set(
    workerThreads,
    "Worker",
    new Proxy(workerThreads.Worker, {
      construct: (target, args, newTarget) => {
        onStart({ name: "worker" });
        return Reflect.construct(target, args, newTarget);
      },
    }),
  );
};
