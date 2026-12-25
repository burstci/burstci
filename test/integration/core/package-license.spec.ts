import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { REPOSITORY } from "../../helpers/workspace";

const PACKAGES = fs.readdirSync(path.join(REPOSITORY, "packages")).sort();
const ROOT_LICENSE = fs.readFileSync(path.join(REPOSITORY, "LICENSE"), "utf8");

describe("published packages", () => {
  const packs = fs.mkdtempSync(path.join(os.tmpdir(), "burstci-license-"));
  afterAll(() => fs.rmSync(packs, { recursive: true, force: true }));

  test.each(PACKAGES)("%s declares its repository and ships the license", (packageName) => {
    const destination = path.join(packs, packageName);
    fs.mkdirSync(destination);
    execFileSync("pnpm", ["pack", "--pack-destination", destination], {
      cwd: path.join(REPOSITORY, "packages", packageName),
      stdio: "ignore",
    });
    const [tarball] = fs.readdirSync(destination);
    execFileSync("tar", ["-xzf", tarball], { cwd: destination });
    const read = ({ file }: { file: string }) =>
      fs.readFileSync(path.join(destination, "package", file), "utf8");
    const manifest = JSON.parse(read({ file: "package.json" }));
    expect(manifest.license).toBe("MIT");
    expect(manifest.repository).toEqual({
      type: "git",
      url: "git+https://github.com/burstci/burstci.git",
      directory: `packages/${packageName}`,
    });
    expect(read({ file: "LICENSE" })).toBe(ROOT_LICENSE);
  });
});
