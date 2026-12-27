import { createHash } from "node:crypto";

export const textHash = ({ text }: { text: string }) => ({
  hash: createHash("sha1").update(text).digest("hex").slice(0, 16),
});
