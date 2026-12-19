const SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT"];

const hiddenListeners = new WeakSet<object>();
const originalListenerCount = process.listenerCount;

const visible = ({ listeners }: { listeners: object[] }): object[] =>
  listeners.filter((listener) => !hiddenListeners.has(listener));

const hideListeners = () => {
  (["listeners", "rawListeners"] as const).forEach((name) => {
    Reflect.set(
      process,
      name,
      new Proxy(process[name], {
        apply: (target, thisArgument, argumentList) =>
          visible({ listeners: Reflect.apply(target, thisArgument, argumentList) }),
      }),
    );
  });
  process.listenerCount = new Proxy(process.listenerCount, {
    apply: (target, thisArgument, argumentList) =>
      argumentList.length > 1
        ? Reflect.apply(target, thisArgument, argumentList)
        : process.rawListeners(argumentList[0]).length,
  });
  process.eventNames = new Proxy(process.eventNames, {
    apply: (target, thisArgument, argumentList) =>
      Reflect.apply(target, thisArgument, argumentList).filter(
        (event: string | symbol) => process.listenerCount(event) > 0,
      ),
  });
};

export const flushOnExit = ({ finish }: { finish: () => void }) => {
  process.on("exit", finish);
};

export const flushOnSignals = ({ finish }: { finish: () => void }) => {
  hideListeners();
  SIGNALS.forEach((signal) => {
    const handler = () => {
      finish();
      if (Reflect.apply(originalListenerCount, process, [signal]) === 1) {
        process.removeListener(signal, handler);
        process.kill(process.pid, signal);
      }
    };
    hiddenListeners.add(handler);
    process.on(signal, handler);
  });
};
