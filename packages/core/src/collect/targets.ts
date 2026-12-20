import path from "node:path";
import { TRANSFORM_TARGET_PREFIX } from "../record";
import { realPathOrSelf } from "./normalize-dependency";

export const GLOBAL_TARGET = "";

export const transformedFile = ({ target }: { target: string }): { filePath?: string } =>
  target.startsWith(TRANSFORM_TARGET_PREFIX)
    ? { filePath: target.slice(TRANSFORM_TARGET_PREFIX.length) }
    : {};

export const targetKey = ({ target, root }: { target: string; root: string }): { key: string } => {
  if (target === GLOBAL_TARGET) return { key: GLOBAL_TARGET };
  const { filePath } = transformedFile({ target });
  const relative = path.relative(root, realPathOrSelf({ filePath: filePath ?? target }).realPath);
  return { key: filePath === undefined ? relative : `${TRANSFORM_TARGET_PREFIX}${relative}` };
};
