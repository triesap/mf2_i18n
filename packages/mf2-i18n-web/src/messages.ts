export interface Route {
  readonly namespace: string;
  readonly path: readonly string[];
  readonly delivery: "static-json" | "runtime";
}

type Routes = Readonly<Record<string, Route>>;
export type IdIn<R extends Routes, N> = {
  [K in keyof R & string]: R[K]["namespace"] extends N ? K : never;
}[keyof R & string];

export type LiteralId<R extends Routes> = {
  [K in keyof R & string]: R[K]["delivery"] extends "static-json" ? K : never;
}[keyof R & string];

export function own(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

export async function fetchLiteralAsset(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load MF2 literals: ${response.status} ${url}`);
  return response.json();
}

export function memoize<K, V>(load: (key: K) => Promise<V>) {
  const pending = new Map<K, Promise<V>>();
  function get(key: K): Promise<V> {
    const cached = pending.get(key);
    if (cached) return cached;
    const promise = Promise.resolve().then(() => load(key)).catch((error: unknown) => {
      if (pending.get(key) === promise) pending.delete(key);
      throw error;
    });
    pending.set(key, promise);
    return promise;
  }
  return { get, clear: () => pending.clear() };
}

export function createMessages<L extends string, N extends string, const R extends Routes>(
  locales: readonly L[],
  namespaces: readonly N[],
  routes: R,
  loaders: Readonly<Record<string, Readonly<Record<string, () => Promise<unknown>>>>>,
) {
  function validate(locale: L, namespace: N) {
    if (!locales.includes(locale)) throw new Error(`Unknown MF2 locale: ${locale}`);
    if (!namespaces.includes(namespace)) throw new Error(`Unknown MF2 namespace: ${namespace}`);
  }

  const hasLiterals = new Set(Object.values(routes)
    .filter((route) => route.delivery === "static-json").map((route) => route.namespace));

  const loadBundle = memoize(async (key: string) => {
    const [locale, namespace] = JSON.parse(key) as [L, N];
    const loader = own(own(loaders, locale), namespace) as (() => Promise<unknown>) | undefined;
    return loader?.();
  });

  async function loadLiterals<const S extends N>(locale: L, namespace: S) {
    validate(locale, namespace);
    const bundle = hasLiterals.has(namespace)
      ? await loadBundle.get(JSON.stringify([locale, namespace]))
      : undefined;
    return (id: LiteralId<R> & IdIn<R, S>): string => {
      const route = own(routes, id) as Route | undefined;
      if (route?.namespace === namespace && route.delivery === "runtime") {
        throw new Error(`Expected an MF2 literal in ${namespace}: ${id} requires formatting`);
      }
      if (route?.namespace !== namespace || route.delivery !== "static-json") {
        throw new Error(`Expected an MF2 literal in ${namespace}: ${id}`);
      }
      const value = route.path.reduce(own, bundle);
      if (typeof value !== "string") throw new Error(`Missing MF2 literal ${id} for ${locale}`);
      return value;
    };
  }

  return { loadLiterals, validate, routes };
}
