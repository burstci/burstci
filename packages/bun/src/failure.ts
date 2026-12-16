export const whenFailing = <Result>({
  run,
  handle,
}: {
  run: () => Result;
  handle: () => void;
}): Result => {
  try {
    return run();
  } catch (error) {
    handle();
    throw error;
  }
};

export const whenFailingAsync = async <Result>({
  run,
  handle,
}: {
  run: () => Promise<Result>;
  handle: () => void;
}): Promise<Result> => {
  try {
    return await run();
  } catch (error) {
    handle();
    throw error;
  }
};
