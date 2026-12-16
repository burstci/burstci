import { promisify } from "node:util";
import { z } from "zod";
import { guarded, type ReportFailure } from "../failure";

type Callable = (...args: never[]) => void;

type ArgumentsOf<Method> = Method extends (...args: infer Arguments) => void ? Arguments : never;

export type ArgumentList<Method> = ReadonlyArray<ArgumentsOf<Method>[number]>;

export type MethodName<Owner> = {
  [Name in keyof Owner]: Owner[Name] extends Callable ? Name : never;
}[keyof Owner] &
  string;

const callableSchema = z.custom<Callable>((value) => typeof value === "function");

export const wrapMethod = <Owner extends object, Name extends MethodName<Owner>>({
  owner,
  name,
  before,
  replaceArguments = ({ args }) => ({ args }),
  report,
}: {
  owner: Owner;
  name: Name;
  before: (input: { args: ArgumentList<Owner[Name]> }) => void;
  replaceArguments?: (input: { args: ArgumentList<Owner[Name]> }) => {
    args: ArgumentList<Owner[Name]>;
  };
  report?: ReportFailure;
}) => {
  const original = callableSchema.parse(owner[name]);
  const prepare = ({ args }: { args: ArgumentList<Owner[Name]> }) =>
    guarded({
      label: `recording the call to ${name}`,
      run: () => {
        before({ args });
        return replaceArguments({ args });
      },
      fallback: { args },
      report,
    });
  const wrapper = function (
    this: ThisParameterType<Owner[Name]>,
    ...args: ArgumentList<Owner[Name]>
  ) {
    return Reflect.apply(original, this, prepare({ args }).args);
  };
  Object.keys(original).forEach((key) => {
    Reflect.set(wrapper, key, Reflect.get(original, key));
  });
  const promisified = callableSchema.safeParse(Reflect.get(original, promisify.custom));
  if (promisified.success)
    Reflect.set(
      wrapper,
      promisify.custom,
      function (this: ThisParameterType<Owner[Name]>, ...args: ArgumentList<Owner[Name]>) {
        return Reflect.apply(promisified.data, this, prepare({ args }).args);
      },
    );
  Object.defineProperty(wrapper, "name", { value: name });
  Reflect.set(owner, name, wrapper);
  return { wrapper };
};
