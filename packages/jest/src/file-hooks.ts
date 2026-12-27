import { AsyncLocalStorage } from "node:async_hooks";
import vm from "node:vm";
import {
  coreEnvironment,
  followFileReads,
  installChildProcessHooks,
  type PathValue,
  recordingEntry,
  reportToStandardError,
  UNRECORDED_SUBPROCESS,
  wrapMethod,
} from "@burstci/core";
import { z } from "zod";
import { jestRecordingEnvironment } from "./shared-state";
import { followWorkerThreads } from "./worker-threads";

type DependencyKind = "read" | "exists" | "list" | "module" | "command";
type ActiveRecorder = { record: (input: { entry?: string }) => void };

const activeRecorders = new Set<ActiveRecorder>();
const installation: {
  installed: boolean;
  toEntry?: (input: { kind: DependencyKind; value: PathValue }) => { entry?: string };
} = { installed: false };

const recordAll = ({ kind, value }: { kind: DependencyKind; value: PathValue }) => {
  if (activeRecorders.size === 0 || !installation.toEntry) return;
  const { entry } = installation.toEntry({ kind, value });
  activeRecorders.forEach((recorder) => {
    recorder.record({ entry });
  });
};

const currentTests = (): string[] =>
  coreEnvironment.read().values.BURSTCI_CURRENT_TESTS?.split("\n") ?? [];

const transforms = new AsyncLocalStorage<string>();

export const duringTransform = <Result>({
  target,
  run,
}: {
  target: string;
  run: () => Result;
}): Result => transforms.run(target, run);

const filenameSourceSchema = z.union([
  z.string(),
  z.looseObject({ filename: z.string().optional() }),
]);

const filenameOf = ({ options }: { options?: z.infer<typeof filenameSourceSchema> }) => ({
  filename: typeof options === "string" ? options : options?.filename,
});

const install = () => {
  installation.toEntry = recordingEntry;
  const OriginalScript = vm.Script;
  Reflect.set(
    vm,
    "Script",
    new Proxy(OriginalScript, {
      construct: (target, args, newTarget) => {
        recordAll({
          kind: "module",
          value: filenameOf({ options: filenameSourceSchema.safeParse(args[1]).data }).filename,
        });
        return Reflect.construct(target, args, newTarget);
      },
    }),
  );
  wrapMethod({
    owner: vm,
    name: "compileFunction",
    before: ({ args }) =>
      recordAll({
        kind: "module",
        value: filenameOf({ options: filenameSourceSchema.safeParse(args[2]).data }).filename,
      }),
  });
  const isRecording = () => activeRecorders.size > 0;
  followWorkerThreads({ onStart: () => recordAll({ kind: "command", value: "worker" }) });
  installChildProcessHooks({
    isRecording,
    directory: jestRecordingEnvironment.read().values.BURSTCI_RECORDING_DIRECTORY,
    writer: {
      record: ({ kind, value }) => {
        if (value === UNRECORDED_SUBPROCESS && transforms.getStore() !== undefined) return;
        recordAll({ kind, value });
      },
      silently: ({ run }) => run(),
      reportFailure: reportToStandardError,
      currentTests,
    },
  });
  followFileReads({ isRecording, record: recordAll });
};

export const activate = ({ recorder }: { recorder: ActiveRecorder }) => {
  if (!installation.installed) {
    installation.installed = true;
    install();
  }
  activeRecorders.add(recorder);
};

export const deactivate = ({ recorder }: { recorder: ActiveRecorder }) => {
  activeRecorders.delete(recorder);
};
