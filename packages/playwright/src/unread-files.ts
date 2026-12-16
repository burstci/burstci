import path from "node:path";
import type { TestDependencies } from "@burstci/core";

const NOT_AN_INPUT =
  /(^|\/)(docs?\/|[^/]*\.(md|mdx)$|LICENSE[^/]*$|CHANGELOG[^/]*$)|(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$/;

export const unreadFiles = ({
  tree,
  collected,
  root,
}: {
  tree: Map<string, string>;
  collected: { global: TestDependencies; tests: Record<string, TestDependencies> };
  root: string;
}): { files: string[] } => {
  const touched = new Set([
    ...collected.global.readFiles,
    ...Object.values(collected.tests).flatMap((dependencies) => [
      ...dependencies.readFiles,
      ...dependencies.checkedPaths,
      ...dependencies.listedDirectories,
    ]),
  ]);
  return {
    files: [...tree.keys()]
      .filter(
        (filePath) =>
          !touched.has(filePath) &&
          !NOT_AN_INPUT.test(filePath) &&
          !filePath.startsWith(".github/") &&
          !filePath.includes("node_modules/"),
      )
      .map((filePath) => path.join(root, filePath)),
  };
};
