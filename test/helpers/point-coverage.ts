import fs from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { afterAll } from "vitest";
import { REPOSITORY } from "./workspace";

const INSTALLED_PACKAGE = /^file:\/\/.*\/node_modules\/@burstci\/([a-z]+)\/dist\//;
const REPOSITORY_PACKAGES = `file://${REPOSITORY}packages/`;
const UNFINISHED_WRITE_WAIT_IN_MILLISECONDS = 1000;

type ScriptCoverage = { url: string };

const pointFileAtRepository = async ({
  filePath,
}: {
  filePath: string;
}): Promise<{ unfinishedFiles: string[] }> => {
  const coverage: { result: ScriptCoverage[] } | undefined = await fs.promises
    .readFile(filePath, "utf8")
    .then(JSON.parse)
    .catch(() => undefined);
  if (coverage === undefined) return { unfinishedFiles: [filePath] };
  const result = coverage.result
    .filter(({ url }) => INSTALLED_PACKAGE.test(url) || url.startsWith(REPOSITORY_PACKAGES))
    .map((script) => ({
      ...script,
      url: script.url.replace(INSTALLED_PACKAGE, `${REPOSITORY_PACKAGES}$1/dist/`),
    }));
  fs.writeFileSync(filePath, JSON.stringify({ result }));
  return { unfinishedFiles: [] };
};

const pointFilesAtRepository = async ({ directory }: { directory: string }) => {
  const pointed = await Promise.all(
    fs
      .readdirSync(directory)
      .filter((name) => name.endsWith(".json"))
      .map((name) => pointFileAtRepository({ filePath: path.join(directory, name) })),
  );
  return { unfinishedFiles: pointed.flatMap(({ unfinishedFiles }) => unfinishedFiles) };
};

const pointCoverageAtRepository = async () => {
  const directory = process.env.NODE_V8_COVERAGE;
  if (directory === undefined || !fs.existsSync(directory)) return;
  const { unfinishedFiles } = await pointFilesAtRepository({ directory });
  if (unfinishedFiles.length === 0) return;
  await setTimeout(UNFINISHED_WRITE_WAIT_IN_MILLISECONDS);
  const { unfinishedFiles: abandonedFiles } = await pointFilesAtRepository({ directory });
  abandonedFiles.forEach((filePath) => {
    process.stderr.write(`removing coverage that a stopped process left unfinished: ${filePath}\n`);
    fs.rmSync(filePath, { force: true });
  });
};

afterAll(pointCoverageAtRepository);
