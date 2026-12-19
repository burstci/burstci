import fs from "node:fs";
import { selectionReportJsonSchema } from "../dist/index.js";

fs.writeFileSync(
  new URL("../../../schemas/selection-report-v1.schema.json", import.meta.url),
  `${JSON.stringify(selectionReportJsonSchema().jsonSchema, null, 2)}\n`,
);
