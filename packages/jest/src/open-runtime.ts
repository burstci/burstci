const openRuntime: { close?: () => void } = {};

export const closeOpenRuntime = () => {
  const { close } = openRuntime;
  openRuntime.close = undefined;
  close?.();
};

export const trackOpenRuntime = ({ close }: { close: () => void }) => {
  closeOpenRuntime();
  openRuntime.close = close;
};
