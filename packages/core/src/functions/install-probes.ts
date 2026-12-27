import { hideCallProbes } from "./hidden-probes";
import { CALL_PROBE_NAME, LOAD_PROBE_NAME } from "./probes";

export const installProbes = ({
  scope = globalThis,
  recordCall,
  recordLoadedSource,
}: {
  scope?: object;
  recordCall: (input: { filePath: string; index: number }) => void;
  recordLoadedSource: (input: { filePath: string; sourceHash: string }) => void;
}) => {
  const define = ({ name, value }: { name: string; value: object }) =>
    Object.defineProperty(scope, name, { configurable: true, writable: true, value });
  define({
    name: CALL_PROBE_NAME,
    value: (filePath: string, index: number) => recordCall({ filePath, index }),
  });
  define({
    name: LOAD_PROBE_NAME,
    value: (filePath: string, sourceHash: string) => recordLoadedSource({ filePath, sourceHash }),
  });
  hideCallProbes({ scope });
};
