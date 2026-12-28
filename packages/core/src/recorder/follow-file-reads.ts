import fs from "node:fs";
import { callerStack } from "./caller-frame";
import { type PathValue, pathValueSchema, toPathString } from "./entry-path";
import { readsOf } from "./file-reads";
import { type MethodName, wrapMethod } from "./wrap-function";

type RecordRead = (input: { kind: "read" | "exists" | "list"; value: PathValue }) => void;
type MethodKinds<Owner> = Array<[MethodName<Owner>, "read" | "exists" | "list"]>;

const METHODS: MethodKinds<typeof fs> = [
  ["readFileSync", "read"],
  ["readFile", "read"],
  ["openSync", "read"],
  ["open", "read"],
  ["createReadStream", "read"],
  ["copyFileSync", "read"],
  ["copyFile", "read"],
  ["cpSync", "read"],
  ["cp", "read"],
  ["existsSync", "exists"],
  ["statSync", "exists"],
  ["stat", "exists"],
  ["readdirSync", "list"],
  ["readdir", "list"],
  ["opendirSync", "list"],
  ["opendir", "list"],
];
const PROMISE_METHODS: MethodKinds<typeof fs.promises> = [
  ["readFile", "read"],
  ["open", "read"],
  ["copyFile", "read"],
  ["cp", "read"],
  ["stat", "exists"],
  ["access", "exists"],
  ["readdir", "list"],
  ["opendir", "list"],
];

const OPENED_BY_READ_FILE = /readFileSync \(node:fs:/;

const isOpenedByReadFile = ({ name }: { name: string }): boolean =>
  name === "openSync" && OPENED_BY_READ_FILE.test(callerStack().stack);

const wrapAll = <Owner extends object>({
  owner,
  methods,
  isRecording,
  record,
}: {
  owner: Owner;
  methods: MethodKinds<Owner>;
  isRecording: () => boolean;
  record: RecordRead;
}) => {
  methods.forEach(([name, kind]) => {
    wrapMethod({
      owner,
      name,
      before: ({ args }) => {
        if (!isRecording() || isOpenedByReadFile({ name })) return;
        const value = pathValueSchema.safeParse(args[0]).data;
        const { text } = toPathString({ value });
        if (kind !== "read" || text === undefined) {
          record({ kind, value });
          return;
        }
        readsOf({ name, target: text, flags: args[1] }).forEach(record);
      },
    });
  });
};

export const followFileReads = ({
  isRecording,
  record,
}: {
  isRecording: () => boolean;
  record: RecordRead;
}) => {
  wrapAll({ owner: fs, methods: METHODS, isRecording, record });
  wrapAll({ owner: fs.promises, methods: PROMISE_METHODS, isRecording, record });
};
