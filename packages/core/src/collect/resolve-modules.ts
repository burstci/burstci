import type { NormalizedDependency } from "./normalize-dependency";

export const resolveModules = <Entry extends { dependency: NormalizedDependency }>({
  entries,
}: {
  entries: Entry[];
}): { resolved: Entry[] } => {
  const loaded = new Set(
    entries
      .filter(({ dependency }) => dependency.kind === "load")
      .map(({ dependency }) => dependency.value),
  );
  return {
    resolved: entries.map((entry) => {
      const { kind, value } = entry.dependency;
      return kind === "module"
        ? { ...entry, dependency: { kind: loaded.has(value) ? "load" : "read", value } }
        : entry;
    }),
  };
};
