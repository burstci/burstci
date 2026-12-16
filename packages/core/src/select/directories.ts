import { parentDirectory } from "./rules";

export const packageDirectoriesOf = ({
  tree,
}: {
  tree: Map<string, string>;
}): { directories: string[] } => ({
  directories: [
    ...new Set(
      [...tree.keys()]
        .filter(
          (filePath) => filePath.endsWith("package.json") && !filePath.includes("node_modules"),
        )
        .map((filePath) => parentDirectory({ filePath }).directory || "."),
    ),
  ].sort((left, right) => right.length - left.length),
});

export const ancestorDirectories = ({
  files,
  packageDirectories,
}: {
  files: Set<string>;
  packageDirectories: string[];
}): { directories: Set<string> } => {
  const nestedPackages = packageDirectories.filter((directory) => directory !== ".");
  const changesRootPackage =
    packageDirectories.includes(".") &&
    [...files].some(
      (filePath) => !nestedPackages.some((directory) => filePath.startsWith(`${directory}/`)),
    );
  return {
    directories: new Set([
      ...(changesRootPackage ? ["."] : []),
      ...[...files].flatMap((filePath) => {
        const parts = filePath.split("/");
        return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join("/"));
      }),
    ]),
  };
};
