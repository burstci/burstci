import path from "node:path";
import { TRANSFORM_TARGET_PREFIX } from "../record";
import { realPathOrSelf } from "./normalize-dependency";

export const GLOBAL_TARGET = "";

export const targetKey = ({ target, root }: { target: string; root: string }): { key: string } => {
  if (target === GLOBAL_TARGET) return { key: GLOBAL_TARGET };
  const transformed = target.startsWith(TRANSFORM_TARGET_PREFIX);
  const filePath = transformed ? target.slice(TRANSFORM_TARGET_PREFIX.length) : target;
  const relative = path.relative(root, realPathOrSelf({ filePath }).realPath);
  return { key: transformed ? `${TRANSFORM_TARGET_PREFIX}${relative}` : relative };
};
