import fs from "node:fs";
import path from "node:path";
import { guarded, parseJson, recordingBase, recordSchema } from "@burstci/core";
import { z } from "zod";

const storedBaseSchema = z.object({
  snapshot: recordSchema
    .pick({ pnpmVersions: true, packageJsonResolveFields: true, tsconfigTexts: true })
    .extend({
      tree: z.array(z.tuple([z.string(), z.string()])),
      localPackageLinks: z.record(z.string(), z.array(z.string())),
      readsComments: z.boolean(),
      readsTypes: z.boolean(),
    }),
  previous: recordSchema.optional(),
});

type RecordingBase = ReturnType<typeof recordingBase>["base"];

export const sharedRecordingBase = ({
  root,
  project,
  runDirectory,
}: {
  root: string;
  project: string;
  runDirectory: string;
}): { base: RecordingBase } => {
  const file = path.join(runDirectory, "recording-base.json");
  const stored = fs.existsSync(file)
    ? parseJson({ text: fs.readFileSync(file, "utf8"), schema: storedBaseSchema }).value
    : undefined;
  if (stored)
    return {
      base: {
        previous: stored.previous,
        snapshot: { ...stored.snapshot, tree: new Map(stored.snapshot.tree) },
      },
    };
  const { base } = recordingBase({ root, project });
  guarded({
    label: `writing ${file}`,
    run: () =>
      fs.writeFileSync(
        file,
        JSON.stringify({ ...base, snapshot: { ...base.snapshot, tree: [...base.snapshot.tree] } }),
      ),
    fallback: undefined,
  });
  return { base };
};
