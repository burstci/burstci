import workerThreads from "node:worker_threads";

export const followWorkerThreads = ({ onStart }: { onStart: () => void }) => {
  Reflect.set(
    workerThreads,
    "Worker",
    new Proxy(workerThreads.Worker, {
      construct: (target, args, newTarget) => {
        onStart();
        return Reflect.construct(target, args, newTarget);
      },
    }),
  );
};
