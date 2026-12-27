import { coreEnvironment } from "@burstci/core";

const isText = (value?: string): value is string => value !== undefined;

export const currentTests = (): string[] =>
  [coreEnvironment.read().values.BURSTCI_CURRENT_TESTS]
    .filter(isText)
    .flatMap((text) => text.split("\n"));
