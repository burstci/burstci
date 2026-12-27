import { z } from "zod";
import { CALL_PROBE_NAME, shownIndexOf } from "./probes";

const PROBE_CALL = String.raw`\(globalThis\.Reflect\.get\(globalThis,\s*"${CALL_PROBE_NAME}"\)\s*\|\|\s*globalThis\.Boolean\)\(("(?:\\.|[^"\\])*"),\s*(\d+)\)`;
const STATEMENT_PROBES = new RegExp(String.raw`^[ \t]*${PROBE_CALL};\n|;?${PROBE_CALL};`, "gm");
const EXPRESSION_PROBE = new RegExp(String.raw`\(${PROBE_CALL},\s*`);
const BARE_EXPRESSION_PROBES = new RegExp(String.raw`${PROBE_CALL},\s*`, "g");
const TOKENS =
  /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|(["'])(?:\\[\s\S]|(?!\1)[^\\])*\1?|`(?:\\[\s\S]|[^\\`])*`?|[\s\S]/g;
const DEPTH_CHANGES: Record<string, number> = { "(": 1, "[": 1, "{": 1, ")": -1, "]": -1, "}": -1 };

const closingOf = ({ text, start }: { text: string; start: number }): { end?: number } => {
  const depth = { value: 0 };
  const closing = [...text.slice(start).matchAll(TOKENS)].find((token) => {
    depth.value += DEPTH_CHANGES[token[0]] ?? 0;
    return depth.value === 0;
  });
  return { end: closing && start + closing.index };
};

const withoutExpressionProbes = ({ text }: { text: string }): { text?: string } => {
  const probe = EXPRESSION_PROBE.exec(text);
  if (!probe) return { text: text.replace(BARE_EXPRESSION_PROBES, "") };
  const { end } = closingOf({ text, start: probe.index });
  if (end === undefined) return {};
  const body = text.slice(probe.index + probe[0].length, end).replace(/^\{[\s\S]*$/, "($&)");
  return withoutExpressionProbes({ text: text.slice(0, probe.index) + body + text.slice(end + 1) });
};

export const stripCallProbes = ({ text }: { text: string }): { text: string } => ({
  text: withoutExpressionProbes({ text: text.replace(STATEMENT_PROBES, "") }).text ?? text,
});

const probeSchema = z.custom<(filePath: string, index: number) => void>(
  (value) => typeof value === "function",
);

const recordShownFunctions = ({ text, scope }: { text: string; scope: object }) => {
  const { data: recordCall } = probeSchema.safeParse(Reflect.get(scope, CALL_PROBE_NAME));
  [...text.matchAll(new RegExp(PROBE_CALL, "g"))].forEach(([, filePath, index]) => {
    const parsedPath = z.string().parse(JSON.parse(filePath));
    recordCall?.(parsedPath, Number(index));
    recordCall?.(parsedPath, shownIndexOf({ index: Number(index) }));
  });
};

const functionSchema = z.custom<FunctionConstructor>((value) => typeof value === "function");

export const hideCallProbes = ({ scope = globalThis }: { scope?: object } = {}) => {
  const { prototype } = functionSchema.parse(Reflect.get(scope, "Function"));
  prototype.toString = new Proxy(prototype.toString, {
    apply: (target, thisArgument, argumentList) => {
      const text: string = Reflect.apply(target, thisArgument, argumentList);
      if (!text.includes(CALL_PROBE_NAME)) return text;
      recordShownFunctions({ text, scope });
      return stripCallProbes({ text }).text;
    },
  });
};
