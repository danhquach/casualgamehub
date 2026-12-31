const TIMERS = ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask'] as const;
const REPLACED = ['Date', 'performance', 'crypto', ...TIMERS] as const;

/** Runs game code with the global sources of time and chance, and the timers, switched off. */
export function pure<T>(work: () => T): T {
  const RealDate = Date;
  const realRandom = Math.random;
  const real = REPLACED.map((name) => [name, globalThis[name]] as const);
  const forbid = (name: string) => () => {
    throw new Error(`uses ${name}; time and chance must come from ctx`);
  };
  const set = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

  Math.random = forbid('Math.random()');
  set('performance', new Proxy({}, { get: forbid('performance') }));
  set('crypto', new Proxy({}, { get: forbid('crypto') }));
  for (const name of TIMERS) set(name, forbid(`${name}()`));
  set(
    'Date',
    new Proxy(RealDate, {
      apply: forbid('Date()'),
      construct: (target, args) =>
        args.length > 0 ? Reflect.construct(target, args) : forbid('new Date()')(),
      get: (target, key) => (key === 'now' ? forbid('Date.now()') : Reflect.get(target, key)),
    }),
  );
  try {
    return work();
  } finally {
    Math.random = realRandom;
    for (const [name, value] of real) set(name, value);
  }
}
