export const constructible = <Instance extends object, Argument>({
  create,
}: {
  create: (input: { args: Argument[] }) => Instance;
}) =>
  new Proxy(Object, {
    construct: (_target, args) => create({ args }),
  });
