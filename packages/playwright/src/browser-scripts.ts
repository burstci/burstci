import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { guarded, guardedAsync, type ReportFailure } from "@burstci/core";
import type { BrowserContext, Page } from "playwright-core";
import { z } from "zod";
import { createSourceMapLoader, sourceMapKey } from "./source-maps";

const scriptParsedSchema = z.object({ url: z.string(), sourceMapURL: z.string().optional() });

type ScriptLine = {
  test: string;
  url: string;
  sourceMapUrl?: string;
  sources?: string[];
  sourceRoot?: string;
};

type InstrumentationListener = {
  runAfterCreateBrowserContext: (context: BrowserContext) => Promise<void>;
  onDidCreateBrowserContext: (context: BrowserContext) => Promise<void>;
};

const instrumentationSchema = z.custom<object>(
  (value) => typeof value === "object" && value !== null,
);
const addListenerSchema = z.custom<(listener: InstrumentationListener) => void>(
  (value) => typeof value === "function",
);

export const createBrowserScriptRecorder = ({
  directory,
  currentTest,
  report,
}: {
  directory: string;
  currentTest: () => string | undefined;
  report?: ReportFailure;
}) => {
  const outputFile = path.join(directory, `${process.pid}.jsonl`);
  fs.mkdirSync(directory, { recursive: true });
  const seen = new Set<string>();
  const loadSourceMap = createSourceMapLoader({ report });
  const installation = { installed: false };

  const write = ({ line }: { line: ScriptLine }) => {
    guarded({
      label: "writing a browser script",
      run: () => fs.appendFileSync(outputFile, `${JSON.stringify(line)}\n`),
      fallback: undefined,
      report,
    });
  };

  const recordScript = async (event: object) => {
    const parsed = scriptParsedSchema.safeParse(event);
    const test = currentTest();
    if (!parsed.success || !test || !/^https?:/.test(parsed.data.url)) return;
    const { url, sourceMapURL } = parsed.data;
    const seenKey = `${test}\n${url}`;
    if (seen.has(seenKey)) return;
    seen.add(seenKey);
    if (!sourceMapURL) return write({ line: { test, url } });
    const mapUrl = sourceMapURL.startsWith("data:")
      ? sourceMapURL
      : new URL(sourceMapURL, url).href;
    const { key } = sourceMapKey({ url: mapUrl });
    const { summary } = await loadSourceMap({ url: mapUrl });
    write({
      line: summary
        ? { test, url, sourceMapUrl: key, sources: summary.sources, sourceRoot: summary.sourceRoot }
        : { test, url, sourceMapUrl: key },
    });
  };

  const onScriptParsed = (event: object) =>
    guardedAsync({
      label: "recording a browser script",
      run: () => recordScript(event),
      fallback: undefined,
      report,
    });

  const attach = async ({ page }: { page: Page }) => {
    await guardedAsync({
      label: "following the scripts of a page",
      run: async () => {
        const session = await page.context().newCDPSession(page);
        session.on("Debugger.scriptParsed", (event) => {
          void onScriptParsed(event);
        });
        await session.send("Debugger.enable");
      },
      fallback: undefined,
      report,
    });
  };

  const onBrowserContext = async (context: BrowserContext) => {
    if (context.browser()?.browserType().name() !== "chromium") return;
    context.pages().forEach((page) => {
      void attach({ page });
    });
    context.on("page", (page) => {
      void attach({ page });
    });
  };

  const install = ({ fromFile }: { fromFile: string }) => {
    if (installation.installed) return;
    installation.installed = true;
    const playwrightCore: object = createRequire(fromFile)("playwright-core");
    const instrumentation = instrumentationSchema.parse(
      Reflect.get(playwrightCore, "_instrumentation"),
    );
    const addListener = addListenerSchema.parse(Reflect.get(instrumentation, "addListener"));
    Reflect.apply(addListener, instrumentation, [
      {
        runAfterCreateBrowserContext: onBrowserContext,
        onDidCreateBrowserContext: onBrowserContext,
      },
    ]);
  };

  return { install };
};
