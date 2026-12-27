const STACK_DEPTH = 50;
const PASSED_THROUGH = /[\\/]@burstci[\\/]|node:(?!internal\/modules\/)/;

export const callerStack = (): { caller: string; stack: string } => {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_DEPTH;
  const stack = String(new Error().stack);
  Error.stackTraceLimit = limit;
  const [, ...frames] = stack.split("\n");
  return { caller: String(frames.find((frame) => !PASSED_THROUGH.test(frame))), stack };
};
