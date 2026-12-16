import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { coreEnvironment } from "../environment";
import { guarded } from "../failure";
import { trackedFiles } from "../git";
import type { RecordData } from "../record";
import { readStoredRecord, storedRecordText } from "./path-table";

const KEPT_RECORDS = 5;
const RECORD_SUFFIX = ".json.gz";

export const storeDirectory = ({ root }: { root: string }): { directory: string } => ({
  directory: coreEnvironment.read().values.BURSTCI_STORE_DIRECTORY || path.join(root, ".burstci"),
});

export const projectKey = ({ project }: { project: string }): { key: string } => ({
  key: project === "" || project === "." ? "_root" : project.replace(/[^\w.-]+/g, "_"),
});

const recordsDirectory = ({ root, project }: { root: string; project: string }) =>
  path.join(storeDirectory({ root }).directory, "records", projectKey({ project }).key);

const recordFileNames = ({ directory }: { directory: string }): { fileNames: string[] } => ({
  fileNames: fs.existsSync(directory)
    ? fs.readdirSync(directory).filter((fileName) => fileName.endsWith(RECORD_SUFFIX))
    : [],
});

export const saveRecord = ({
  root,
  record,
}: {
  root: string;
  record: RecordData;
}): { filePath: string } => {
  const directory = recordsDirectory({ root, project: record.project });
  fs.mkdirSync(directory, { recursive: true });
  const filePath = path.join(directory, `${record.commitSha}${RECORD_SUFFIX}`);
  fs.writeFileSync(`${filePath}.tmp`, zlib.gzipSync(storedRecordText({ record }).text));
  fs.renameSync(`${filePath}.tmp`, filePath);
  recordFileNames({ directory })
    .fileNames.map((fileName) => ({
      fileName,
      modifiedAt: fs.statSync(path.join(directory, fileName)).mtimeMs,
    }))
    .sort((left, right) => right.modifiedAt - left.modifiedAt)
    .slice(KEPT_RECORDS)
    .forEach(({ fileName }) => {
      fs.rmSync(path.join(directory, fileName), { force: true });
    });
  return { filePath };
};

const readRecord = ({ filePath }: { filePath: string }): { record: RecordData | undefined } => {
  const { text } = gunzipText({ filePath });
  return readStoredRecord({ text });
};

const gunzipText = ({ filePath }: { filePath: string }): { text: string } => {
  return {
    text: guarded({
      label: `reading the record ${filePath}`,
      run: () => zlib.gunzipSync(fs.readFileSync(filePath)).toString("utf8"),
      fallback: "",
    }),
  };
};

export type LoadedRecord =
  | { kind: "found"; record: RecordData }
  | { kind: "missing"; reason: string };

export const loadLatestRecord = ({
  root,
  project,
}: {
  root: string;
  project: string;
}): LoadedRecord => {
  const directory = recordsDirectory({ root, project });
  const { fileNames: allFileNames } = recordFileNames({ directory });
  if (allFileNames.length === 0) return { kind: "missing", reason: "no record yet" };
  const { files: tracked } = trackedFiles({ root });
  const fileNames = allFileNames.filter(
    (fileName) => !tracked.has(path.relative(root, path.join(directory, fileName))),
  );
  if (fileNames.length === 0)
    return { kind: "missing", reason: "records committed to git are ignored" };
  const [latest] = fileNames
    .flatMap((fileName) => {
      const { record } = readRecord({ filePath: path.join(directory, fileName) });
      return record ? [record] : [];
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return latest
    ? { kind: "found", record: latest }
    : { kind: "missing", reason: "records are unreadable or in an old format" };
};
