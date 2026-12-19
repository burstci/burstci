export const checkVersion = async (): Promise<{ supported: boolean }> => {
  const { version } = await import("vitest/node");
  const supported = Number.parseFloat(String(version)) >= 3.1;
  if (!supported)
    process.stdout.write(
      "burstci: this Vitest version is not supported (3.1.0 or later is needed), so every test runs and nothing is recorded\n",
    );
  return { supported };
};
