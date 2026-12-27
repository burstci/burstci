import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export type FileRead = { kind: "read" | "list"; value: string };

const { readdirSync, statSync } = fs;
const { O_RDWR, O_WRONLY } = fs.constants;
const UNTRACKED_DIRECTORIES = new Set(["node_modules", ".git"]);
const OPEN_METHODS = new Set(["openSync", "open"]);
const FOLDER_COPY_METHODS = new Set(["cpSync", "cp"]);

const flagsSchema = z.union([z.string(), z.number()]);

const onlyWrites = <Flags>({ flags }: { flags: Flags }): boolean => {
  const { data = "r" } = flagsSchema.safeParse(flags);
  return typeof data === "number" ? (data & (O_WRONLY | O_RDWR)) === O_WRONLY : /[wa]/.test(data);
};

const readsWithin = ({ directory }: { directory: string }): FileRead[] => [
  { kind: "list", value: directory },
  ...readdirSync(directory, { withFileTypes: true })
    .filter(({ name }) => !UNTRACKED_DIRECTORIES.has(name))
    .flatMap((entry): FileRead[] => {
      const value = path.join(directory, entry.name);
      return entry.isDirectory() ? readsWithin({ directory: value }) : [{ kind: "read", value }];
    }),
];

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
    ? readsWithin({ directory: filePath })
    : [{ kind: "read", value: target }];
};
