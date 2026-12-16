import { createHash } from "node:crypto";
import { guardedAsync, type ReportFailure } from "@burstci/core";
import { z } from "zod";

const sourceMapSchema = z.object({
  sources: z.array(z.string().nullable()).default([]),
  sourceRoot: z.string().default(""),
});

export type SourceMapSummary = { sources: string[]; sourceRoot: string };

type JsonValue = z.core.util.JSONType;

const parseSourceMap = ({ value }: { value?: JsonValue }): { summary?: SourceMapSummary } => {
  const result = sourceMapSchema.safeParse(value);
  return result.success
    ? {
        summary: {
          sources: result.data.sources.filter((source): source is string => source !== null),
          sourceRoot: result.data.sourceRoot,
        },
      }
    : {};
};

const decodeDataUrl = ({ url }: { url: string }): { value?: JsonValue } => {
  const commaIndex = url.indexOf(",");
  const body = url.slice(commaIndex + 1);
  const text = url.slice(0, commaIndex).includes(";base64")
    ? Buffer.from(body, "base64").toString()
    : decodeURIComponent(body);
  return { value: z.json().parse(JSON.parse(text)) };
};

const fetchJson = async ({ url }: { url: string }): Promise<{ value?: JsonValue }> => {
  const response = await fetch(url);
  return { value: response.ok ? z.json().parse(await response.json()) : undefined };
};

export const createSourceMapLoader = ({ report }: { report?: ReportFailure }) => {
  const loaded = new Map<string, Promise<{ summary?: SourceMapSummary }>>();
  const load = ({ url }: { url: string }): Promise<{ summary?: SourceMapSummary }> =>
    guardedAsync({
      label: `loading the source map ${sourceMapKey({ url }).key}`,
      run: async () => {
        const { value } = url.startsWith("data:")
          ? decodeDataUrl({ url })
          : await fetchJson({ url });
        return parseSourceMap({ value });
      },
      fallback: {},
      report,
    });
  return ({ url }: { url: string }) => {
    const existing = loaded.get(url);
    if (existing) return existing;
    const started = load({ url });
    loaded.set(url, started);
    return started;
  };
};

export const sourceMapKey = ({ url }: { url: string }): { key: string } => ({
  key: url.startsWith("data:")
    ? `data:${createHash("sha1").update(url).digest("hex").slice(0, 16)}`
    : url,
});
