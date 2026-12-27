import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { attempt } from "../failure";
import { readdirSync, statSync } from "./original-fs";

export type FileRead = { kind: "read" | "list"; value: string };

const { O_RDWR, O_WRONLY } = fs.constants;
const OPEN_METHODS = new Set(["openSync", "open"]);
const FOLDER_COPY_METHODS = new Set(["cpSync", "cp"]);

const flagsSchema = z.union([z.string(), z.number()]);

const onlyWrites = <Flags>({ flags }: { flags: Flags }): boolean => {
  const { data = "r" } = flagsSchema.safeParse(flags);
  return typeof data === "number" ? (data & (O_WRONLY | O_RDWR)) === O_WRONLY : /[wa]/.test(data);
};

const readsWithin = ({ directory }: { directory: string }): FileRead[] => {
  const listed = attempt({ run: () => readdirSync(directory, { withFileTypes: true }) });
  if (listed.kind === "failed") return [{ kind: "read", value: directory }];
  return [
    { kind: "list", value: directory },
    ...listed.value.flatMap((entry): FileRead[] => {
      const value = path.join(directory, entry.name);
      if (entry.name === ".git") return [{ kind: "list", value }];
      if (entry.isFile()) return [{ kind: "read", value }];
      return entry.isDirectory() && entry.name !== "node_modules"
        ? readsWithin({ directory: value })
        : [
            { kind: "read", value },
            { kind: "read", value: directory },
          ];
    }),
  ];
};

export const readsOf = <Flags>({
  name,
  target,
  flags,
}: {
  name: string;
  target: string;
  flags: Flags;
}): FileRead[] => {
  if (OPEN_METHODS.has(name) && onlyWrites({ flags })) return [];
  const filePath = target.startsWith("file://") ? fileURLToPath(target) : target;
  return FOLDER_COPY_METHODS.has(name) &&
    statSync(filePath, { throwIfNoEntry: false })?.isDirectory()
    ? readsWithin({ directory: path.resolve(filePath) })
    : [{ kind: "read", value: target }];
};
