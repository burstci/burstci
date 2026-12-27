import { probedSource } from "@burstci/core";
import { z } from "zod";

type DefineCacheKey = (generator: () => string | undefined) => void;

const defineSchema = z.custom<DefineCacheKey>((value) => typeof value === "function");
const DEFINE_METHODS = ["defineCacheKeyGenerator", "experimental_defineCacheKeyGenerator"];

export const separateProbedCache = ({
  context,
  addsProbes,
}: {
  context: object;
  addsProbes: () => boolean;
}) => {
  const define = DEFINE_METHODS.map((name) => defineSchema.safeParse(Reflect.get(context, name)))
    .flatMap(({ data }) => (data ? [data] : []))
    .at(0);
  const { code: probeFormat } = probedSource({ filePath: "/probed.js", source: "() => {}" });
  define?.(() => (addsProbes() ? probeFormat : undefined));
};
