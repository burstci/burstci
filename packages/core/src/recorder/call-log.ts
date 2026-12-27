export const createCallLog = () => {
  const seen = new Map<string, Set<number>>();
  const pending = new Map<string, Set<number>>();
  const phase = { betweenTests: false };
  return {
    pending,
    isBetweenTests: () => phase.betweenTests,
    add: ({ filePath, index }: { filePath: string; index: number }): { added: boolean } => {
      if (seen.get(filePath)?.has(index)) return { added: false };
      [seen, pending].forEach((calls) => {
        calls.set(filePath, (calls.get(filePath) ?? new Set()).add(index));
      });
      return { added: true };
    },
    take: (): { callsOfEveryTest: string; calls: Record<string, number[]> } => {
      const calls = Object.fromEntries(
        [...pending].map(([filePath, indices]) => [filePath, [...indices]]),
      );
      pending.clear();
      return phase.betweenTests
        ? {
            callsOfEveryTest: `${JSON.stringify({ tests: [], dependencies: [], calls })}\n`,
            calls: {},
          }
        : { callsOfEveryTest: "", calls };
    },
    start: ({ betweenTests }: { betweenTests: boolean }) => {
      seen.clear();
      phase.betweenTests = betweenTests;
    },
  };
};
