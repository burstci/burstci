export const LOADERS = { ts: "ts", tsx: "tsx", jsx: "jsx", js: "js" } as const;

export type Loader = (typeof LOADERS)[keyof typeof LOADERS];

export const loaderOf = ({ file }: { file: string }): { loader: Loader } => {
  const extension = (file.match(/\.([cm]?[jt]sx?)$/)?.[1] ?? "js").replace(/^[cm]/, "");
  return { loader: Object.hasOwn(LOADERS, extension) ? Reflect.get(LOADERS, extension) : "js" };
};
