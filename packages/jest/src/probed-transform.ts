import { attempt, guarded, probedSource, takesProbes } from "@burstci/core";
import remapping from "@jridgewell/remapping";
import { z } from "zod";

type Probed = ReturnType<typeof probedSource>;

const optionsSchema = z.looseObject({ collectCoverage: z.literal(false) });
const mapSchema = z.union([
  z.string().min(1),
  z.custom<object>((value) => value instanceof Object),
]);
const INLINE_MAP = /\/\/# sourceMapping(?:URL)=data:application\/json[^,\n]*;base64,([\w+/=]+)\s*$/;
const resultSchema = z.looseObject({
  code: z.string(),
  map: mapSchema.optional().catch(undefined),
});

export const probedFor = ({
  source,
  filename,
  options,
  addsProbes,
}: {
  source: string;
  filename: string;
  options: object;
  addsProbes: boolean;
}): { probed?: Probed } =>
  addsProbes && takesProbes({ filePath: filename }) && optionsSchema.safeParse(options).success
    ? {
        probed: guarded<Probed | undefined>({
          label: `adding call probes to ${filename}`,
          run: () => probedSource({ filePath: filename, source }),
          fallback: undefined,
        }),
      }
    : {};

export const withSourceMap = <Result>({
  result,
  probed,
}: {
  result: Result;
  probed: Probed;
}): Result => {
  const parsed = resultSchema.safeParse(result);
  if (!parsed.success) return result;
  const { code } = parsed.data;
  const inline = INLINE_MAP.exec(code)?.[1];
  const map = parsed.data.map ?? (inline && Buffer.from(inline, "base64").toString());
  if (!map) return code === probed.code ? { ...result, map: probed.map.toString() } : result;
  const combined = attempt({
    run: () =>
      remapping(
        [typeof map === "string" ? map : JSON.stringify(map), probed.map.toString()],
        () => null,
      ).toString(),
  });
  return combined.kind === "succeeded" ? { ...result, map: combined.value } : result;
};
