import fs from "node:fs";
import vm from "node:vm";
import {
  type MethodName,
  type PathValue,
  pathValueSchema,
  recordingEntry,
  wrapMethod,
} from "@burstci/core";
import { z } from "zod";

type DependencyKind = "read" | "exists" | "list";
type ActiveEnvironment = { record: (input: { entry: string }) => void };

const activeEnvironments = new Set<ActiveEnvironment>();
const installation: {
  installed: boolean;
  toEntry?: (input: { kind: DependencyKind; value: PathValue }) => { entry?: string };
} = { installed: false };

const recordAll = ({ kind, value }: { kind: DependencyKind; value: PathValue }) => {
  if (activeEnvironments.size === 0 || !installation.toEntry) return;
  const { entry } = installation.toEntry({ kind, value });
  if (entry === undefined) return;
  activeEnvironments.forEach((environment) => {
    environment.record({ entry });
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
          kind: "read",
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
        kind: "read",
        value: filenameOf({ options: filenameSourceSchema.safeParse(args[2]).data }).filename,
      }),
  });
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

export const activate = async ({ environment }: { environment: ActiveEnvironment }) => {
  if (!installation.installed) {
    installation.installed = true;
    install();
  }
  activeEnvironments.add(environment);
};

export const deactivate = ({ environment }: { environment: ActiveEnvironment }) => {
  activeEnvironments.delete(environment);
};
