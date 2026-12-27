import module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import workerThreads from "node:worker_threads";
import { z } from "zod";
import { guarded } from "../failure";
import { instrumentSource } from "../functions/function-map";
import { toPathString } from "./entry-path";
import { repositoryRoot } from "./git-command";
import type { Writer } from "./writer";

type ResolveFilename = (request: string, parent?: object, isMain?: boolean) => string;

const resolveFilenameSchema = z.custom<ResolveFilename>((value) => typeof value === "function");

type LoadResult = module.LoadFnOutput;

const INSTRUMENTED_FORMATS = new Set<LoadResult["format"]>([
  "module",
  "commonjs",
  "module-typescript",
  "commonjs-typescript",
]);
const SCRIPT_PATTERN = /\.[cm]?[jt]sx?$/;

const instrumentedLoad = ({
  url,
  loaded,
  writer,
}: {
  url: string;
  loaded: LoadResult;
  writer: Writer;
}): { loaded: LoadResult } => {
  const instruments = writer.instrumentsModules();
  const filePath = url.startsWith("file:") ? fileURLToPath(url) : "";
  const source = loaded.source;
  if (
    !instruments ||
    filePath === "" ||
    filePath.includes("/node_modules/") ||
    !SCRIPT_PATTERN.test(filePath) ||
    !INSTRUMENTED_FORMATS.has(loaded.format) ||
    source === undefined ||
    source === null
  ) {
    if (url.startsWith("file:"))
      writer.record({ kind: instruments ? "read" : "module", value: url });
    return { loaded };
  }
  const text = typeof source === "string" ? source : new TextDecoder().decode(source);
  const { code, functionMap } = instrumentSource({ filePath, source: text });
  writer.record({ kind: "load", value: url });
  writer.recordFunctionMap({ filePath, functionMap });
  return { loaded: { ...loaded, source: code } };
};

const registerResolveHook = ({ writer }: { writer: Writer }): { registered: boolean } => {
  if (typeof module.registerHooks !== "function") return { registered: false };
  module.registerHooks({
    resolve: (specifier, context, nextResolve) =>
      writer.silently({ run: () => nextResolve(specifier, context) }),
    load: (url, context, nextLoad) =>
      instrumentedLoad({
        url,
        loaded: writer.silently({ run: () => nextLoad(url, context) }),
        writer,
      }).loaded,
  });
  return { registered: true };
};

const patchCommonJsResolve = ({ writer }: { writer: Writer }) => {
  const commonJsModule: object = createRequire(import.meta.url)("node:module");
  const resolveFilename = resolveFilenameSchema.parse(
    Reflect.get(commonJsModule, "_resolveFilename"),
  );
  Reflect.set(
    commonJsModule,
    "_resolveFilename",
    function (this: object, ...args: Parameters<ResolveFilename>) {
      const resolved = Reflect.apply(resolveFilename, this, args);
      writer.record({ kind: "module", value: resolved });
      return resolved;
    },
  );
};

export const installModuleHooks = ({ writer }: { writer: Writer }) => {
  if (registerResolveHook({ writer }).registered) return;
  guarded({
    label: "following CommonJS modules",
    run: () => patchCommonJsResolve({ writer }),
    fallback: undefined,
    report: writer.reportFailure,
  });
};

export const installWorkerThreadHook = ({
  writer,
  directory,
}: {
  writer: Writer;
  directory: string;
}) => {
  const OriginalWorker = workerThreads.Worker;
  const WorkerWithTests = new Proxy(OriginalWorker, {
    construct: (
      target,
      [file, options = {}]: ConstructorParameters<typeof OriginalWorker>,
      newTarget,
    ) => {
      const { text } = toPathString({ value: file });
      writer.record({ kind: "read", value: text });
      writer.record({ kind: "command", value: `worker ${text}` });
      const environment =
        options.env && typeof options.env === "object" ? options.env : process.env;
      return Reflect.construct(
        target,
        [
          file,
          {
            ...options,
            env: {
              ...environment,
              BURSTCI_RECORDING_DIRECTORY: directory,
              BURSTCI_REPOSITORY_ROOT: repositoryRoot,
              BURSTCI_CURRENT_TESTS: writer.currentTests().join("\n"),
            },
          },
        ],
        newTarget,
      );
    },
  });
  Reflect.set(workerThreads, "Worker", WorkerWithTests);
};
