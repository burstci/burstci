import childProcess from "node:child_process";
import workerThreads from "node:worker_threads";
import { COMMAND_METHODS, wrapMethod } from "@burstci/core";

export const followStartedPrograms = ({
  onStart,
}: {
  onStart: (input: { name: string }) => void;
}) => {
  COMMAND_METHODS.forEach((name) => {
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
