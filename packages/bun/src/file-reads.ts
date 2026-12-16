import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { type MethodName, type PathValue, pathValueSchema, wrapMethod } from "@burstci/core";

type DependencyKind = "read" | "exists" | "list";

const FILE_SYSTEM_METHODS: Array<[MethodName<typeof fs>, DependencyKind]> = [
  ["readFileSync", "read"],
  ["readFile", "read"],
  ["existsSync", "exists"],
  ["statSync", "exists"],
  ["stat", "exists"],
  ["readdirSync", "list"],
  ["readdir", "list"],
];
const PROMISE_METHODS: Array<[MethodName<typeof fs.promises>, DependencyKind]> = [
  ["readFile", "read"],
  ["stat", "exists"],
  ["access", "exists"],
  ["readdir", "list"],
];

export const watchFileReads = ({ current }: { current: { test: string; loading: boolean } }) => {
  const readsByTest = new Map<string, Set<string>>();
  const loadingReadsByTest = new Map<string, Set<string>>();
  const addTo = ({ map, entry }: { map: Map<string, Set<string>>; entry: string }) => {
    const entries = map.get(current.test);
    if (entries) entries.add(entry);
    else map.set(current.test, new Set([entry]));
  };
  const recordRead = ({ kind, target }: { kind: DependencyKind; target?: PathValue }) => {
    if (!current.test || !(typeof target === "string" || target instanceof URL)) return;
    const entry = `${kind}:${path.resolve(String(target).replace(/^file:\/\//, ""))}`;
    addTo({ map: readsByTest, entry });
    if (current.loading) addTo({ map: loadingReadsByTest, entry });
  };
  FILE_SYSTEM_METHODS.forEach(([name, kind]) => {
    wrapMethod({
      owner: fs,
      name,
      before: ({ args }) => recordRead({ kind, target: pathValueSchema.safeParse(args[0]).data }),
    });
  });
  PROMISE_METHODS.forEach(([name, kind]) => {
    wrapMethod({
      owner: fs.promises,
      name,
      before: ({ args }) => recordRead({ kind, target: pathValueSchema.safeParse(args[0]).data }),
    });
  });
  wrapMethod({
    owner: Bun,
    name: "file",
    before: ({ args }) =>
      recordRead({ kind: "read", target: pathValueSchema.safeParse(args[0]).data }),
  });
  syncBuiltinESMExports();

  return { readsByTest, loadingReadsByTest };
};
