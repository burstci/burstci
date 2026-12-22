import { join } from "node:path";
import { pathToFileURL } from "node:url";
import workerThreads from "node:worker_threads";

const recorderPath = join(__dirname, "index.js");
const LATE_RECORDER_KEY = Symbol.for("burstci.lateRecorder");

const ignoreWarning = () => undefined;

const requireQuietly = ({ file }: { file: string }) => {
  const emitWarning = process.emitWarning;
  process.emitWarning = ignoreWarning;
  require(file);
  process.emitWarning = emitWarning;
};

const reportFailure = (error: Error) => {
  process.stderr.write(`burstci: loading the recorder failed: ${String(error)}\n`);
};

const importLater = () => {
  Reflect.set(globalThis, LATE_RECORDER_KEY, true);
  import(pathToFileURL(recorderPath).href).catch(reportFailure);
};

const loadRecorder = () => {
  if (Reflect.get(workerThreads, "isInternalThread") === true) return;
  if (Reflect.get(process.features, "require_module") === true)
    requireQuietly({ file: recorderPath });
  else importLater();
};

loadRecorder();
