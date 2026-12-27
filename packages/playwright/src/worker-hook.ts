import Module from "node:module";
import path from "node:path";
import type { ReportFailure } from "@burstci/core";
import { activeRecorder, guarded } from "@burstci/core/recorder-handle";
import { z } from "zod";
import { createBrowserScriptRecorder } from "./browser-scripts";
import { playwrightEnvironment } from "./playwright-state";

const INSTALLED_KEY = Symbol.for("burstci.playwright.worker");
const ON_TEST_INFO_KEY = Symbol.for("burstci.playwright.onTestInfo");
const SET_CURRENT_TESTS_KEY = Symbol.for("burstci.setCurrentTests");
const WORKER_ENTRY_PATTERN =
  /[\\/]playwright[\\/]lib[\\/](common[\\/]process|worker[\\/]workerProcessEntry)\.js$/;
const GLOBALS_FILE_PATTERN = /[\\/]playwright[\\/]lib[\\/](common[\\/])?globals\.js$/;
const SET_CURRENT_TEST_INFO = "function setCurrentTestInfo(testInfo) {";
const INJECTED_CALL = `${SET_CURRENT_TEST_INFO}\n  globalThis[Symbol.for("burstci.playwright.onTestInfo")]?.(testInfo, __filename);`;

const testInfoSchema = z.object({ file: z.string() });
const setCurrentTestsSchema = z.custom<(input: { tests: string[] }) => void>(
  (value) => typeof value === "function",
);
const compileSchema = z.custom<(content: string, filename: string) => object>(
  (value) => typeof value === "function",
);

const MODULE_READER =
  /[\\/]playwright[\\/]lib[\\/](transform|common)[\\/]|node:internal\/modules\//;
const RECORDER_FRAME = /[\\/]@burstci[\\/]/;

const isModuleRead = (): boolean => {
  const [, ...frames] = String(new Error().stack).split("\n");
  return MODULE_READER.test(frames.find((frame) => !RECORDER_FRAME.test(frame)) ?? "");
};

const install = ({ directory }: { directory: string }) => {
  playwrightEnvironment.write({ values: { BURSTCI_CURRENT_TESTS: undefined } });
  const tests: { last?: string } = {};
  const report: ReportFailure = (failure) => {
    activeRecorder().recorder?.writer.reportFailure(failure);
  };
  const browserScripts = createBrowserScriptRecorder({
    directory: path.join(directory, "playwright-scripts"),
    currentTest: () => tests.last,
    report,
  });
  const onTestInfo = ({ testInfo, globalsFile }: { testInfo: object; globalsFile: string }) => {
    browserScripts.install({ fromFile: globalsFile });
    const parsed = testInfoSchema.safeParse(testInfo);
    if (!parsed.success) return;
    tests.last = parsed.data.file;
    setCurrentTestsSchema.parse(Reflect.get(globalThis, SET_CURRENT_TESTS_KEY))({
      tests: [parsed.data.file],
    });
  };
  Reflect.set(globalThis, ON_TEST_INFO_KEY, (testInfo: object, globalsFile: string) =>
    guarded({
      label: "following the current Playwright test",
      run: () => onTestInfo({ testInfo, globalsFile }),
      fallback: undefined,
      report,
    }),
  );
  const prototype: object = Module.prototype;
  const originalCompile = compileSchema.parse(Reflect.get(prototype, "_compile"));
  Reflect.set(prototype, "_compile", function (this: Module, content: string, filename: string) {
    const isGlobals = GLOBALS_FILE_PATTERN.test(filename);
    if (isGlobals) activeRecorder().recorder?.writer.followModuleReads({ isModuleRead });
    const compiled = isGlobals ? content.replace(SET_CURRENT_TEST_INFO, INJECTED_CALL) : content;
    return Reflect.apply(originalCompile, this, [compiled, filename]);
  });
};

const { values } = playwrightEnvironment.read();
const directory = values.BURSTCI_RECORDING_DIRECTORY;
if (
  directory &&
  WORKER_ENTRY_PATTERN.test(process.argv[1]) &&
  !Reflect.get(globalThis, INSTALLED_KEY)
) {
  Reflect.set(globalThis, INSTALLED_KEY, true);
  guarded({
    label: "following the Playwright worker",
    run: () => install({ directory }),
    fallback: undefined,
  });
}
