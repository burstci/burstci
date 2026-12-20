import fs from "node:fs";
import { z } from "zod";
import type { Workspace } from "./workspace";

const reportSchema = z.looseObject({ testTool: z.string(), mode: z.string() });

export const writtenSelectionReports = ({ workspace }: { workspace: Workspace }) => {
  const { filePath: directory } = workspace.inside({ file: ".burstci" });
  return {
    reports: fs
      .readdirSync(directory)
      .filter((fileName) => fileName.startsWith("last-selection"))
      .map((fileName) =>
        reportSchema.parse(JSON.parse(workspace.read({ file: `.burstci/${fileName}` }).text)),
      ),
  };
};
