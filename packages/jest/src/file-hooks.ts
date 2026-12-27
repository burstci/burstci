import fs from "node:fs";
import vm from "node:vm";
import {
  type MethodName,
  type PathValue,
  pathValueSchema,
  recordingEntry,
  withCleanup,
  wrapMethod,
} from "@burstci/core";
import { z } from "zod";
import { followStartedPrograms } from "./started-programs";

type DependencyKind = "read" | "exists" | "list" | "module" | "command";
type ActiveRecorder = { record: (input: { entry: string }) => void };

const activeRecorders = new Set<ActiveRecorder>();
const installation: {
  installed: boolean;
  toEntry?: (input: { kind: DependencyKind; value: PathValue }) => { entry?: string };
} = { installed: false };

const moduleLoads = { depth: 0 };

export const readingModule = <Result>({ run }: { run: () => Result }): Result => {
  moduleLoads.depth += 1;
  return withCleanup({
    run,
    cleanup: () => {
      moduleLoads.depth -= 1;
    },
  });
};

const recordAll = ({ kind, value }: { kind: DependencyKind; value: PathValue }) => {
  if (activeRecorders.size === 0 || !installation.toEntry) return;
  const { entry } = installation.toEntry({
    kind: kind === "read" && moduleLoads.depth > 0 ? "module" : kind,
    value,
  });
  if (entry === undefined) return;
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
  const methods: Array<[MethodName<typeof fs>, DependencyKind]> = [
    ["readFileSync", "read"],
    ["readFile", "read"],
    ["existsSync", "exists"],
    ["statSync", "exists"],
    ["stat", "exists"],
    ["readdirSync", "list"],
    ["readdir", "list"],
  ];
  const promiseMethods: Array<[MethodName<typeof fs.promises>, DependencyKind]> = [
    ["readFile", "read"],
    ["stat", "exists"],
    ["access", "exists"],
    ["readdir", "list"],
  ];
  methods.forEach(([name, kind]) => {
    wrapMethod({
      owner: fs,
      name,
      before: ({ args }) => recordAll({ kind, value: pathValueSchema.safeParse(args[0]).data }),
    });
  });
  promiseMethods.forEach(([name, kind]) => {
    wrapMethod({
      owner: fs.promises,
      name,
      before: ({ args }) => recordAll({ kind, value: pathValueSchema.safeParse(args[0]).data }),
    });
  });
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
