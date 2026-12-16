const SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT"];

export const flushOnExit = ({ finish }: { finish: () => void }) => {
  process.on("exit", finish);
};

export const flushOnSignals = ({ finish }: { finish: () => void }) => {
  SIGNALS.forEach((signal) => {
    const handler = () => {
      finish();
      if (process.listenerCount(signal) === 1) {
        process.removeListener(signal, handler);
        process.kill(process.pid, signal);
      }
    };
    process.on(signal, handler);
  });
};
