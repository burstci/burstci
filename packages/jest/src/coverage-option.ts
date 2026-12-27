import type { JestConfig } from "./shared-state";

const COVERAGE_ARGUMENT = /^--(coverage|collectCoverage|collect-coverage)(=(?!false$).*)?$/;
const JEST_COMMAND = /[\\/]jest(\.[cm]?js)?$/;

export const mayMeasureCoverage = ({ config }: { config: JestConfig }): boolean =>
  config.collectCoverage === true ||
  !JEST_COMMAND.test(process.argv[1]) ||
  process.argv.some((argument) => COVERAGE_ARGUMENT.test(argument));
