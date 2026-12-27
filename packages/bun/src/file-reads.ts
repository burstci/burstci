import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { followFileReads, type PathValue, pathValueSchema, wrapMethod } from "@burstci/core";

type DependencyKind = "read" | "exists" | "list";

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
  followFileReads({
    isRecording: () => current.test !== "",
    record: ({ kind, value }) => recordRead({ kind, target: value }),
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
