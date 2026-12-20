export const resolveFromRoot = ({ name, rootDir }: { name: string; rootDir: string }) => ({
  resolved: require.resolve(name.replace("<rootDir>", rootDir), { paths: [rootDir] }),
});
