import fs from "node:fs";
import path from "node:path";
import { type Failure, failureSchema } from "../failure";
import { parseJson } from "../parse-json";
import { FAILURE_FILE_EXTENSION } from "../recorder/writer";

export const readFailures = ({
  directory,
  fileNames,
}: {
  directory: string;
  fileNames: string[];
}): { failures: Failure[] } => {
  const failures = fileNames
    .filter((fileName) => fileName.endsWith(FAILURE_FILE_EXTENSION))
    .flatMap((fileName) =>
      fs
        .readFileSync(path.join(directory, fileName), "utf8")
        .split("\n")
        .flatMap((text) => {
          const { value } = parseJson({ text, schema: failureSchema });
          return value ? [value] : [];
        }),
    );
  return { failures: [...new Map(failures.map((failure) => [failure.label, failure])).values()] };
};
