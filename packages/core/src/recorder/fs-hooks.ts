import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { DependencyKind } from "../record";
import { type PathValue, pathValueSchema, toPathString } from "./entry-path";
import { readsOf } from "./file-reads";
import { type MethodName, wrapMethod } from "./wrap-function";
import type { Writer } from "./writer";

const READ_METHODS = [
  "readFileSync",
  "readFile",
  "openSync",
  "open",
  "createReadStream",
  "readlinkSync",
  "readlink",
  "realpathSync",
  "realpath",
] as const satisfies ReadonlyArray<MethodName<typeof fs>>;
const EXISTS_METHODS = [
  "existsSync",
  "exists",
  "statSync",
  "stat",
  "lstatSync",
  "lstat",
  "accessSync",
  "access",
] as const satisfies ReadonlyArray<MethodName<typeof fs>>;
const LIST_METHODS = [
  "readdirSync",
  "readdir",
  "opendirSync",
  "opendir",
  "globSync",
  "glob",
] as const satisfies ReadonlyArray<MethodName<typeof fs>>;
const WRITE_METHODS = [
  "writeFileSync",
  "writeFile",
  "appendFileSync",
  "appendFile",
  "createWriteStream",
  "copyFileSync",
  "copyFile",
  "cpSync",
  "cp",
  "renameSync",
  "rename",
] as const satisfies ReadonlyArray<MethodName<typeof fs>>;
const COPY_METHODS = new Set(["copyFileSync", "copyFile", "cpSync", "cp", "renameSync", "rename"]);
const GLOB_METHODS = new Set(["globSync", "glob"]);
const OPEN_METHODS = new Set(["openSync", "open"]);

const secondArgumentSchema = z.union([
  pathValueSchema,
  z.looseObject({ cwd: pathValueSchema.optional() }),
]);

type SecondArgument = z.infer<typeof secondArgumentSchema>;

const globDirectory = ({ options }: { options?: SecondArgument }): { directory: string } => ({
  directory:
    typeof options === "object" && !(options instanceof URL) && !Buffer.isBuffer(options)
      ? (toPathString({ value: options.cwd }).text ?? ".")
      : ".",
});

const recordCall = ({
  writer,
  name,
  kind,
  target,
  second,
}: {
  writer: Writer;
  name: string;
  kind: DependencyKind;
  target?: PathValue;
  second?: SecondArgument;
}) => {
  const { text } = toPathString({ value: target });
  if (text === undefined) return;
  if (GLOB_METHODS.has(name)) {
    writer.record({
      kind: "list",
      value: path.resolve(globDirectory({ options: second }).directory, text),
    });
    return;
  }
  if (COPY_METHODS.has(name) || OPEN_METHODS.has(name)) {
    const reads = readsOf({ name, target: text, flags: second });
    reads.forEach(writer.record);
    if (reads.length === 0) writer.record({ kind: "write", value: text });
    if (COPY_METHODS.has(name))
      writer.record({ kind: "write", value: pathValueSchema.safeParse(second).data });
    return;
  }
  writer.record({ kind, value: text });
};

const wrapAll = <Owner extends object>({
  writer,
  owner,
  names,
  kind,
}: {
  writer: Writer;
  owner: Owner;
  names: ReadonlyArray<MethodName<Owner>>;
  kind: DependencyKind;
}) => {
  names.forEach((name) => {
    wrapMethod({
      report: writer.reportFailure,
      owner,
      name,
      before: ({ args }) =>
        recordCall({
          writer,
          name,
          kind,
          target: pathValueSchema.safeParse(args[0]).data,
          second: secondArgumentSchema.safeParse(args[1]).data,
        }),
    });
  });
};

export const installFileSystemHooks = ({ writer }: { writer: Writer }) => {
  wrapAll({ writer, owner: fs, names: READ_METHODS, kind: "read" });
  wrapAll({ writer, owner: fs, names: EXISTS_METHODS, kind: "exists" });
  wrapAll({ writer, owner: fs, names: LIST_METHODS, kind: "list" });
  wrapAll({ writer, owner: fs, names: WRITE_METHODS, kind: "write" });
  wrapAll({
    writer,
    owner: fs.promises,
    names: ["readFile", "open", "readlink", "realpath"],
    kind: "read",
  });
  wrapAll({ writer, owner: fs.promises, names: ["stat", "lstat", "access"], kind: "exists" });
  wrapAll({ writer, owner: fs.promises, names: ["readdir", "opendir", "glob"], kind: "list" });
  wrapAll({
    writer,
    owner: fs.promises,
    names: ["writeFile", "appendFile", "copyFile", "cp", "rename"],
    kind: "write",
  });
  wrapAll({ writer, owner: fs.realpathSync, names: ["native"], kind: "read" });
};
