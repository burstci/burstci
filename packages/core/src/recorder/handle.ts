import { z } from "zod";
import { guarded } from "../failure";
import { callerStack } from "./caller-frame";
import type { Writer } from "./writer";

const RECORDER_KEY = Symbol.for("burstci.recorder");

export type RecorderHandle = {
  writer: Writer;
  addFinisher: (input: { finish: () => void }) => void;
  finishOnSignals: () => void;
};

const recorderHandleSchema = z.custom<RecorderHandle>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    "writer" in value &&
    "addFinisher" in value &&
    "finishOnSignals" in value,
);

export const activeRecorder = (): { recorder?: RecorderHandle } => ({
  recorder: recorderHandleSchema.safeParse(Reflect.get(globalThis, RECORDER_KEY)).data,
});

export const registerRecorder = ({ recorder }: { recorder: RecorderHandle }) => {
  Reflect.set(globalThis, RECORDER_KEY, recorder);
};

export { callerStack, guarded, type Writer };
