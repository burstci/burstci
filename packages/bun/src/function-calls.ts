import { createRequire } from "node:module";
import { CALL_PROBE_NAME, type FunctionMap, hideCallProbes } from "@burstci/core";

const SPAWN_METHODS = ["spawn", "spawnSync", "$"] as const;

const watchCalls = ({
  owner,
  name,
  onCall,
}: {
  owner: object;
  name: string;
  onCall: () => void;
}) => {
  const original = Reflect.get(owner, name);
  if (typeof original !== "function") return;
  Reflect.set(
    owner,
    name,
    new Proxy(original, {
      apply: (target, thisArgument, argumentList) => {
        onCall();
        return Reflect.apply(target, thisArgument, argumentList);
      },
      construct: (target, argumentList, newTarget) => {
        onCall();
        return Reflect.construct(target, argumentList, newTarget);
      },
    }),
  );
};

export const createFunctionCalls = ({
  currentTest,
  instrumentSource,
}: {
  currentTest: () => string;
  instrumentSource: (input: { file: string; source: string }) => {
    code: string;
    functionMap: FunctionMap;
  };
}) => {
  const functionMaps = new Map<string, FunctionMap>();
  const callsInOrder = new Map<string, Map<string, Set<number>>>([["", new Map()]]);
  const spawningTests = new Set<string>();
  const state = { stopped: false };

  const callsOf = ({ test }: { test: string }) => {
    const existing = callsInOrder.get(test);
    if (existing) return existing;
    const created = new Map<string, Set<number>>();
    callsInOrder.set(test, created);
    return created;
  };

  const recordCall = (filePath: string, index: number) => {
    if (state.stopped) return;
    const calls = callsOf({ test: currentTest() });
    const indices = calls.get(filePath);
    if (indices) indices.add(index);
    else calls.set(filePath, new Set([index]));
  };

  const markSpawn = () => {
    if (state.stopped) return;
    spawningTests.add(currentTest());
  };

  Reflect.set(globalThis, CALL_PROBE_NAME, recordCall);
  hideCallProbes();
  SPAWN_METHODS.forEach((name) => {
    watchCalls({ owner: Bun, name, onCall: markSpawn });
  });
  watchCalls({ owner: globalThis, name: "Worker", onCall: markSpawn });
  watchCalls({
    owner: createRequire(import.meta.url)("node:worker_threads"),
    name: "Worker",
    onCall: markSpawn,
  });

  const instrument = ({ file, source }: { file: string; source: string }) => {
    const { code, functionMap } = instrumentSource({ file, source });
    functionMaps.set(file, functionMap);
    return { contents: code };
  };

  const callsUpTo = ({ test }: { test: string }) => {
    const order = [...callsInOrder.keys()];
    const visible = order.slice(0, order.indexOf(test) + 1);
    const merged = Map.groupBy(
      visible.flatMap((visibleTest) =>
        [...(callsInOrder.get(visibleTest) ?? [])].flatMap(([filePath, indices]) =>
          [...indices].map((index) => ({ filePath, index })),
        ),
      ),
      ({ filePath }) => filePath,
    );
    return {
      calls: Object.fromEntries(
        [...merged].map(([filePath, entries]) => [
          filePath,
          [...new Set(entries.map(({ index }) => index))],
        ]),
      ),
    };
  };

  return {
    instrument,
    startTest: ({ test }: { test: string }) => callsOf({ test }),
    callsUpTo,
    spawned: ({ test }: { test: string }) => ({
      spawned: spawningTests.has(test) || spawningTests.has(""),
    }),
    functionMaps: () => Object.fromEntries(functionMaps),
    stop: () => {
      state.stopped = true;
    },
  };
};
