import vm from "node:vm";
import { followFileReads, type PathValue, recordingEntry, wrapMethod } from "@burstci/core";
import { z } from "zod";
import { followStartedPrograms } from "./started-programs";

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
  followStartedPrograms({ onStart: ({ name }) => recordAll({ kind: "command", value: name }) });
  followFileReads({ isRecording: () => activeRecorders.size > 0, record: recordAll });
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
