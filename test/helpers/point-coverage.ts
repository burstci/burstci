import fs from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { afterAll } from "vitest";
import { attempt } from "../../packages/core/dist/index.js";
import { REPOSITORY } from "./workspace";

const INSTALLED_PACKAGE = /^file:\/\/.*\/node_modules\/@burstci\/([a-z]+)\/dist\//;
const REPOSITORY_PACKAGES = `file://${REPOSITORY}packages/`;

const UNFINISHED_WRITE_WAIT_IN_MILLISECONDS = 1000;

type ScriptCoverage = { url: string };

const pointFileAtRepository = ({ filePath }: { filePath: string }): { pointed: boolean } => {
  const coverage = attempt({
    run: (): { result: ScriptCoverage[] } => JSON.parse(fs.readFileSync(filePath, "utf8")),
  });
  if (coverage.kind === "failed") return { pointed: false };
  const result = coverage.value.result
    .filter(({ url }) => INSTALLED_PACKAGE.test(url) || url.startsWith(REPOSITORY_PACKAGES))
    .map((script) => ({
      ...script,
      url: script.url.replace(INSTALLED_PACKAGE, `${REPOSITORY_PACKAGES}$1/dist/`),
    }));
  fs.writeFileSync(filePath, JSON.stringify({ result }));
  return { pointed: true };
};

const pointCoverageAtRepository = async () => {
  const directory = process.env.NODE_V8_COVERAGE;
  if (directory === undefined || !fs.existsSync(directory)) return;
  const unfinished = fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(directory, name))
    .filter((filePath) => !pointFileAtRepository({ filePath }).pointed);
  if (unfinished.length === 0) return;
  await setTimeout(UNFINISHED_WRITE_WAIT_IN_MILLISECONDS);
  unfinished
    .filter((filePath) => !pointFileAtRepository({ filePath }).pointed)
    .forEach((filePath) => {
      process.stderr.write(
        `removing coverage that a stopped process left unfinished: ${filePath}\n`,
      );
      fs.rmSync(filePath);
    });
};

afterAll(pointCoverageAtRepository);
