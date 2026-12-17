import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const reference = z.string().regex(/^\d+$/);
const entriesSchema = z.array(z.json());
const rootSchema = z.tuple([reference, reference, reference, reference]).rest(z.json());
const coverageSchema = z.record(z.string(), reference);
const fileCoverageSchema = z.object({ s: reference, f: reference });
const hitsSchema = z.record(z.string(), z.number());
const argumentsSchema = z.tuple([z.string(), z.string(), z.string()]);

const COVERAGE_POSITION = 3;

type Blob = {
  filePath: string;
  entries: z.infer<typeof entriesSchema>;
  coverageIndex: number;
  coverage: z.infer<typeof coverageSchema>;
};

const readBlob = ({ filePath }: { filePath: string }): { blob: Blob } => {
  const entries = entriesSchema.parse(JSON.parse(fs.readFileSync(filePath, "utf8")));
  const coverageIndex = Number(rootSchema.parse(entries[0])[COVERAGE_POSITION]);
  const coverage = coverageSchema.parse(entries[coverageIndex]);
  return { blob: { filePath, entries, coverageIndex, coverage } };
};

const hitCount = ({ blob, reference: index }: { blob: Blob; reference: string }) => ({
  count: Object.values(hitsSchema.parse(blob.entries[Number(index)])).reduce(
    (sum, hits) => sum + hits,
    0,
  ),
});

const loadedFiles = ({ blob }: { blob: Blob }): { files: Set<string> } => ({
  files: new Set(
    Object.entries(blob.coverage)
      .filter(([, index]) => {
        const { s, f } = fileCoverageSchema.parse(blob.entries[Number(index)]);
        return hitCount({ blob, reference: s }).count + hitCount({ blob, reference: f }).count > 0;
      })
      .map(([file]) => file),
  ),
});

const keepLoadedCoverage = ({ directory }: { directory: string }) => {
  const blobs = fs
    .readdirSync(directory)
    .map((name) => readBlob({ filePath: path.join(directory, name) }).blob);
  const loadedByBlob = new Map(blobs.map((blob) => [blob, loadedFiles({ blob }).files]));
  const loadedAnywhere = new Set([...loadedByBlob.values()].flatMap((files) => [...files]));
  blobs.forEach((blob) => {
    const loadedHere = loadedByBlob.get(blob) ?? new Set<string>();
    const coverage = Object.fromEntries(
      Object.entries(blob.coverage).filter(
        ([file]) => loadedHere.has(file) || !loadedAnywhere.has(file),
      ),
    );
    const entries = blob.entries.map((entry, index) =>
      index === blob.coverageIndex ? coverage : entry,
    );
    fs.writeFileSync(blob.filePath, JSON.stringify(entries));
  });
  return { blobs: blobs.length };
};

const [, , directory] = argumentsSchema.parse(process.argv);
keepLoadedCoverage({ directory });
