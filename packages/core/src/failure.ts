import { z } from "zod";

export const failureSchema = z.object({ label: z.string(), message: z.string() });

export type Failure = z.infer<typeof failureSchema>;
export type ReportFailure = (failure: Failure) => void;

export type Attempt<Result> =
  | { kind: "succeeded"; value: Result }
  | { kind: "failed"; message: string; code: string };

const errorCodeSchema = z.object({ code: z.string() });

const failedAttempt = <Thrown>({ error }: { error: Thrown }) => ({
  kind: "failed" as const,
  message: String(error),
  code: errorCodeSchema.safeParse(error).data?.code ?? "",
});

export const reportToStandardError: ReportFailure = ({ label, message }) => {
  process.stderr.write(`burstci: ${label} failed: ${message}\n`);
};

export const attempt = <Result>({ run }: { run: () => Result }): Attempt<Result> => {
  try {
    return { kind: "succeeded", value: run() };
  } catch (error) {
    return failedAttempt({ error });
  }
};

export const withCleanup = <Result>({
  run,
  cleanup,
}: {
  run: () => Result;
  cleanup: () => void;
}): Result => {
  try {
    return run();
  } finally {
    cleanup();
  }
};

export const withCleanupAsync = async <Result>({
  run,
  cleanup,
}: {
  run: () => Promise<Result>;
  cleanup: () => void;
}): Promise<Result> => {
  try {
    return await run();
  } finally {
    cleanup();
  }
};

export const attemptAsync = async <Result>({
  run,
}: {
  run: () => Promise<Result>;
}): Promise<Attempt<Result>> => {
  try {
    return { kind: "succeeded", value: await run() };
  } catch (error) {
    return failedAttempt({ error });
  }
};

export const guarded = <Result>({
  label,
  run,
  fallback,
  report = reportToStandardError,
}: {
  label: string;
  run: () => Result;
  fallback: Result;
  report?: ReportFailure;
}): Result => {
  const result = attempt({ run });
  if (result.kind === "succeeded") return result.value;
  report({ label, message: result.message });
  return fallback;
};

export const guardedAsync = async <Result>({
  label,
  run,
  fallback,
  report = reportToStandardError,
}: {
  label: string;
  run: () => Promise<Result>;
  fallback: Result;
  report?: ReportFailure;
}): Promise<Result> => {
  const result = await attemptAsync({ run });
  if (result.kind === "succeeded") return result.value;
  report({ label, message: result.message });
  return fallback;
};
