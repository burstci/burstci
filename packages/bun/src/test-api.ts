import * as bunTest from "bun:test";
import { z } from "zod";
import { whenFailing, whenFailingAsync } from "./failure";

export * from "bun:test";

const FAILED_TESTS_KEY = Symbol.for("burstci.bun.failedTests");

const testFile = decodeURIComponent(new URL(import.meta.url).searchParams.get("file") ?? "");

const fileBinderSchema = z.custom<(file: string) => typeof bunTest>(
  (value) => typeof value === "function",
);
const failedTestsSchema = z.custom<Set<string>>((value) => value instanceof Set);

const fileBoundApi = (): typeof bunTest => {
  const fileBinder = fileBinderSchema.safeParse(Reflect.get(Bun, "jest"));
  return testFile && fileBinder.success ? Reflect.apply(fileBinder.data, Bun, [testFile]) : bunTest;
};

const failedTests = (): Set<string> => {
  const existing = failedTestsSchema.safeParse(Reflect.get(globalThis, FAILED_TESTS_KEY));
  if (existing.success) return existing.data;
  const created = new Set<string>();
  Reflect.set(globalThis, FAILED_TESTS_KEY, created);
  return created;
};

const markFailed = () => {
  failedTests().add(testFile);
};

type Callback = (...args: never[]) => void | Promise<void> | object;
type CallbackArgument = string | number | boolean | object | Callback | undefined;
type DoneError = Error | string | undefined;

const callbackSchema = z.custom<Callback>((value) => typeof value === "function");

const isCallback = (value: CallbackArgument): value is Callback => typeof value === "function";

const trackedDone =
  ({ done }: { done: Callback }) =>
  (error?: DoneError) => {
    if (error) markFailed();
    return Reflect.apply(done, undefined, [error]);
  };

const tracked = ({ body }: { body: Callback }): Callback => {
  const wrapper = (...argumentList: CallbackArgument[]) =>
    whenFailing({
      run: () => {
        const last = argumentList.at(-1);
        const result = Reflect.apply(
          body,
          undefined,
          isCallback(last) && argumentList.length === body.length
            ? [...argumentList.slice(0, -1), trackedDone({ done: last })]
            : argumentList,
        );
        return result instanceof Promise
          ? whenFailingAsync({ run: () => result, handle: markFailed })
          : result;
      },
      handle: markFailed,
    });
  Object.defineProperty(wrapper, "length", { value: body.length });
  return wrapper;
};

const trackedApi = <Api extends Callback>({
  original,
  receiver,
  bodyIndex,
}: {
  original: Api;
  receiver: object | undefined;
  bodyIndex: number;
}): Api =>
  new Proxy(original, {
    apply: (target, _thisArgument, argumentList: CallbackArgument[]) => {
      const result = Reflect.apply(
        target,
        receiver,
        argumentList.map((argument, index) =>
          index === bodyIndex && isCallback(argument) ? tracked({ body: argument }) : argument,
        ),
      );
      return isCallback(result) ? trackedApi({ original: result, receiver, bodyIndex: 1 }) : result;
    },
    get: (target, property) => {
      const method = callbackSchema.safeParse(Reflect.get(target, property));
      const descriptor = Reflect.getOwnPropertyDescriptor(target, property);
      return method.success && descriptor?.configurable !== false
        ? trackedApi({ original: method.data, receiver: target, bodyIndex })
        : Reflect.get(target, property);
    },
  });

const api = fileBoundApi();

const testApi = <Api extends Callback>({ original }: { original: Api }) =>
  trackedApi({ original, receiver: undefined, bodyIndex: 1 });
const hookApi = <Api extends Callback>({ original }: { original: Api }) =>
  trackedApi({ original, receiver: undefined, bodyIndex: 0 });

export const test = testApi({ original: api.test });
export const it = test;
export const describe = testApi({ original: api.describe });
export const beforeAll = hookApi({ original: api.beforeAll });
export const beforeEach = hookApi({ original: api.beforeEach });
export const afterAll = hookApi({ original: api.afterAll });
export const afterEach = hookApi({ original: api.afterEach });
export const { expect } = api;
