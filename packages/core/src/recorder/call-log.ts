export const createCallLog = () => {
  const seenInTests = new Map<string, Set<number>>();
  const seenBetweenTests = new Map<string, Set<number>>();
  const pending = new Map<string, Set<number>>();
  const phase = { betweenTests: false };
  return {
    pending,
    isBetweenTests: () => phase.betweenTests,
    add: ({ filePath, index }: { filePath: string; index: number }): { added: boolean } => {
      const seen = phase.betweenTests ? seenBetweenTests : seenInTests;
      if (seen.get(filePath)?.has(index)) return { added: false };
      [seen, pending].forEach((calls) => {
        calls.set(filePath, (calls.get(filePath) ?? new Set()).add(index));
      });
      return { added: true };
    },
    take: (): { calls: Record<string, number[]>; ofEveryTest: boolean } => {
      const calls = Object.fromEntries(
        [...pending].map(([filePath, indices]) => [filePath, [...indices]]),
      );
      pending.clear();
      return { calls, ofEveryTest: phase.betweenTests };
    },
    leaveTests: () => {
      phase.betweenTests = true;
    },
    enterTests: ({ sameAsBefore }: { sameAsBefore: boolean }) => {
      phase.betweenTests = false;
      if (!sameAsBefore) seenInTests.clear();
    },
  };
};
