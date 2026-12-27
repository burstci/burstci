const STACK_DEPTH = 50;
const PASSED_THROUGH = /[\\/]@burstci[\\/]|node:(?!internal\/modules\/)/;

export const callerStack = (): { caller: string; stack: string } => {
  const { stackTraceLimit, prepareStackTrace } = Error;
  Reflect.set(Error, "prepareStackTrace", undefined);
  Error.stackTraceLimit = STACK_DEPTH;
  const stack = String(new Error().stack);
  Error.stackTraceLimit = stackTraceLimit;
  Reflect.set(Error, "prepareStackTrace", prepareStackTrace);
  const [, ...frames] = stack.split("\n");
  return { caller: String(frames.find((frame) => !PASSED_THROUGH.test(frame))), stack };
};
