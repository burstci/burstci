import { z } from "zod";
import { attempt } from "./failure";

const jsonText = z.string().transform((text, context) => {
  const parsed = attempt({ run: () => JSON.parse(text) });
  if (parsed.kind === "succeeded") return parsed.value;
  context.addIssue({ code: "custom", message: `invalid JSON: ${parsed.message}` });
  return z.NEVER;
});

export const parseJson = <Output>({
  text,
  schema,
}: {
  text: string;
  schema: z.ZodType<Output>;
}): { value: Output | undefined } => {
  const result = jsonText.pipe(schema).safeParse(text);
  return { value: result.success ? result.data : undefined };
};
