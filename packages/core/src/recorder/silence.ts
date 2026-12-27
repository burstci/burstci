import { withCleanup } from "../failure";

export const createSilence = () => {
  const state = { depth: 0 };
  const silently = <Result>({ run }: { run: () => Result }): Result => {
    state.depth += 1;
    return withCleanup({
      run,
      cleanup: () => {
        state.depth -= 1;
      },
    });
  };
  return { silently, isSilent: () => state.depth > 0 };
};
