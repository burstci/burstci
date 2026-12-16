import fs from "node:fs";
import path from "node:path";
import { afterAll } from "vitest";
import { REPOSITORY } from "./workspace";

const INSTALLED_PACKAGE = /^file:\/\/.*\/node_modules\/@burstci\/([a-z]+)\/dist\//;
const REPOSITORY_PACKAGES = `file://${REPOSITORY}packages/`;

type ScriptCoverage = { url: string };

const pointCoverageAtRepository = () => {
  const directory = process.env.NODE_V8_COVERAGE;
  if (directory === undefined || !fs.existsSync(directory)) return;
  fs.readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .forEach((name) => {
      const filePath = path.join(directory, name);
      const coverage: { result: ScriptCoverage[] } = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const result = coverage.result
        .filter(({ url }) => INSTALLED_PACKAGE.test(url) || url.startsWith(REPOSITORY_PACKAGES))
        .map((script) => ({
          ...script,
          url: script.url.replace(INSTALLED_PACKAGE, `${REPOSITORY_PACKAGES}$1/dist/`),
        }));
      fs.writeFileSync(filePath, JSON.stringify({ result }));
    });
};

afterAll(pointCoverageAtRepository);
