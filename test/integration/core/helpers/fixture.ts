import fs from "node:fs";
import path from "node:path";
import { installBurstci, REPOSITORY, type Workspace } from "../../../helpers/workspace";
import { coreTestFiles } from "./test-files";

export const RUNNER = path.join(REPOSITORY, "test", "integration", "core", "helpers", "runner.mjs");

const GENERATE_MIDDLE = `import fs from 'node:fs'
const template = fs.readFileSync('src/template.txt', 'utf8')
const previous = fs.existsSync('gen/output.txt') ? fs.readFileSync('gen/output.txt', 'utf8') : ''
fs.mkdirSync('gen', { recursive: true })
fs.writeFileSync('gen/middle.txt', template + previous.length)
`;

const GENERATE_OUTPUT = `import fs from 'node:fs'
fs.writeFileSync('gen/output.txt', fs.readFileSync('gen/middle.txt', 'utf8'))
`;

const LIB = `import fs from 'node:fs'
export const lib = () => fs.readFileSync(new URL('./cache.txt', import.meta.url), 'utf8')
`;

const UNREADABLE_EXECUTABLE = 0o711;

const IGNORED = [
  "node_modules/",
  ".burstci/",
  "gen/",
  "packages/lib/cache.txt",
  "/package.json",
  "/package-lock.json",
  "local.env",
];

const prepareOutside = ({ outside }: { outside: string }) => {
  fs.rmSync(outside, { recursive: true, force: true });
  fs.mkdirSync(path.join(outside, "node_modules", "outside-package"), { recursive: true });
  fs.writeFileSync(path.join(outside, "data.txt"), "outside\n");
  fs.writeFileSync(
    path.join(outside, "node_modules", "outside-package", "index.js"),
    "export const outside = 1\n",
  );
};

export const prepareCoreFixture = ({ workspace }: { workspace: Workspace }) => {
  const outside = `${workspace.directory}.outside`;
  workspace.reset();
  prepareOutside({ outside });
  workspace.write({
    files: {
      "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
      ".gitignore": `${IGNORED.join("\n")}\n`,
      "local.env": "LOCAL=1\n",
      "tsconfig.json": '{ "extends": "./configs/tsconfig.root.json" }\n',
      "configs/tsconfig.root.json": '{ "compilerOptions": {} }\n',
      "configs/tsconfig.base.json": '{ "compilerOptions": {} }\n',
      "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
      "scripts/generate-middle.mjs": GENERATE_MIDDLE,
      "scripts/generate-output.mjs": GENERATE_OUTPUT,
      "scripts/child-script": "process.exitCode = 0\n",
      "tools/bin/true x": "#!/usr/bin/env node\n",
      "tools/unreadable-tool": "#!/bin/sh\n",
      "src/template.txt": "template\n",
      "src/shared.json": '{"shared":1}\n',
      "src/rewritten.txt": "rewritten\n",
      "src/listing/one.txt": "one\n",
      "packages/legacy/index.cjs": "module.exports = { legacy: () => 1 }\n",
      ".github/workflows/ci.yml": "name: ci\n",
      "packages/lib/package.json":
        '{ "name": "lib", "type": "module", "main": "index.js", "devDependencies": { "builder": "workspace:*", "helper": "workspace:@fixture/aliased@*", "linked": "file:../linked-folder/", "outside": "link:../../vendor-outside", "registry": "1.0.0" } }\n',
      "packages/aliased/package.json": '{ "name": "@fixture/aliased" }\n',
      "packages/aliased/helper.txt": "helper\n",
      "packages/linked-folder/package.json": "{}\n",
      "packages/linked-folder/linked.txt": "linked\n",
      "packages/builder/package.json":
        '{ "name": "builder", "dependencies": { "lib": "workspace:*" } }\n',
      "packages/builder/template.txt": "template\n",
      "examples/builder/package.json": '{ "name": "builder" }\n',
      "packages/lib/index.js": LIB,
      "packages/lib/cache.txt": "cache\n",
      "packages/lib/notes.txt": "notes\n",
      "packages/lib/tsconfig.json": '{ "extends": "../../configs/tsconfig.base.json" }\n',
      "packages/other/package.json": '{ "name": "other", "type": "module", "main": "index.js" }\n',
      "packages/other/index.js": "export const other = () => 1\n",
      "packages/other/tsconfig.json": '{ "extends": ["../shared"] }\n',
      "packages/shared/tsconfig.json": '{ "compilerOptions": {} }\n',
      "apps/web/package.json": '{ "name": "web", "private": true, "type": "module" }\n',
      "apps/web/vitest.config.mjs": "export default {}\n",
      "apps/web/web.mjs": "export const web = () => 1\n",
      "apps/empty/package.json": '{ "name": "empty", "private": true }\n',
      "apps/empty/test/.gitkeep": "",
      ...coreTestFiles({ outside }).files,
    },
  });
  installBurstci({ workspace, packages: ["core"] });
  workspace.write({
    files: {
      "node_modules/.bin/sh": "#!/usr/bin/env node\n",
    },
  });
  fs.chmodSync(workspace.inside({ file: "tools/unreadable-tool" }).filePath, UNREADABLE_EXECUTABLE);
  workspace.commit();
};
