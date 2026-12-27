import { guarded, type Writer } from "@burstci/core/recorder-handle";
import { z } from "zod";

const VITEST_STATE_KEY = "__vitest_worker__";
const POLL_INTERVAL_MS = 500;

type ModuleMap = Map<string, object>;

const moduleMapSchema = z.custom<ModuleMap>((value) => value instanceof Map);
const workerStateSchema = z.object({
  ctx: z
    .object({ files: z.array(z.object({ filepath: z.string() })).default([]) })
    .default({ files: [] }),
  evaluatedModules: z.object({ idToModuleMap: moduleMapSchema.optional() }).optional(),
  moduleCache: moduleMapSchema.optional(),
});
const moduleEntrySchema = z.object({ file: z.string() });

type WorkerState = z.infer<typeof workerStateSchema>;

type RawWorkerState = object | undefined;

const EMPTY_STATE: WorkerState = { ctx: { files: [] } };

const parseState = ({ value }: { value: RawWorkerState }): { state: WorkerState } => ({
  state: workerStateSchema.catch(EMPTY_STATE).parse(value),
});

const moduleDependency = ({ id, module }: { id: string; module: object }) => {
  const parsed = moduleEntrySchema.safeParse(module);
  return {
    kind: id.includes("?") ? ("read" as const) : ("module" as const),
    value: parsed.success ? parsed.data.file : id.split("?")[0],
  };
};

const testsOf = ({ state }: { state: WorkerState }): { tests: string[] } => ({
  tests: state.ctx.files.map((file) => file.filepath),
});

export const installWorkerStateHooks = ({
  writer,
  onWorkerStarted,
}: {
  writer: Writer;
  onWorkerStarted: () => void;
}) => {
  const tracked: { raw: RawWorkerState } = { raw: undefined };
  const wrappedMaps = new WeakSet<ModuleMap>();
  const inRecorder = ({ label, run }: { label: string; run: () => void }) => {
    guarded({ label, run, fallback: undefined, report: writer.reportFailure });
  };

  const recordModules = () => {
    const { state } = parseState({ value: tracked.raw });
    [...(state.evaluatedModules?.idToModuleMap ?? []), ...(state.moduleCache ?? [])].forEach(
      ([id, module]) => {
        writer.record(moduleDependency({ id, module }));
      },
    );
  };

  const followTests = () => {
    const { tests } = testsOf({ state: parseState({ value: tracked.raw }).state });
    if (tests.length > 0) writer.switchTests({ tests, beforeSwitch: recordModules });
  };

  const watchMap = ({ map }: { map?: ModuleMap }) => {
    if (!map || wrappedMaps.has(map)) return;
    wrappedMaps.add(map);
    const originalSet = map.set;
    Reflect.set(map, "set", (key: string, value: object) => {
      inRecorder({
        label: "recording a module that Vitest loaded",
        run: () => writer.record(moduleDependency({ id: key, module: value })),
      });
      return Reflect.apply(originalSet, map, [key, value]);
    });
  };

  const onState = ({ value }: { value: RawWorkerState }) => {
    tracked.raw = value;
    onWorkerStarted();
    const { state } = parseState({ value });
    watchMap({ map: state.evaluatedModules?.idToModuleMap });
    watchMap({ map: state.moduleCache });
    recordModules();
    followTests();
  };

  const originalDefineProperty = Object.defineProperty;
  Object.defineProperty = <Target>(
    target: Target,
    key: PropertyKey,
    descriptor: PropertyDescriptor,
  ): Target => {
    const result = originalDefineProperty(target, key, descriptor);
    if (target === globalThis && key === VITEST_STATE_KEY && "value" in descriptor)
      inRecorder({
        label: "following the Vitest worker state",
        run: () => onState({ value: descriptor.value }),
      });
    return result;
  };

  const finish = () => {
    inRecorder({
      label: "finishing the Vitest recording",
      run: () => {
        followTests();
        recordModules();
        writer.flush();
      },
    });
  };

  setInterval(finish, POLL_INTERVAL_MS).unref();

  return { finish };
};
