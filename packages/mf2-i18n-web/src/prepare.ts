import { memoize, own } from "./messages.ts";
import type { createMessages, IdIn, LiteralId, Route } from "./messages.ts";

type ArgsTuple<A> = A extends undefined ? [] : [A];

export interface Formatter {
  format(locale: string, id: string, args: unknown): string;
}

export function createPreparation<
  L extends string,
  N extends string,
  R extends Readonly<Record<string, Route>>,
  A extends Record<keyof R & string, unknown>,
>(
  messages: ReturnType<typeof createMessages<L, N, R>>,
  loadRuntime: (locale: L) => Promise<Formatter>,
) {
  const runtimeFor = memoize(loadRuntime);
  const runtimeNamespaces = new Set(Object.values(messages.routes)
    .filter((route) => route.delivery === "runtime").map((route) => route.namespace));
  return async function prepare<const S extends readonly N[]>(locale: L, namespaces: S) {
    if (!Array.isArray(namespaces) || namespaces.length === 0) {
      throw new Error("MF2 preparation requires at least one namespace");
    }
    const selected = [...new Set<N>(namespaces)];
    for (const namespace of selected) messages.validate(locale, namespace);
    const [runtime, entries] = await Promise.all([
      selected.some((namespace) => runtimeNamespaces.has(namespace)) ? runtimeFor.get(locale) : undefined,
      Promise.all(selected.map(async (namespace) =>
        [namespace, await messages.loadLiterals(locale, namespace)] as const)),
    ]);
    const bundles = new Map(entries);

    return Object.freeze({
      locale,
      t<K extends IdIn<R, S[number]>>(id: K, ...args: ArgsTuple<A[K]>): string {
        const route = own(messages.routes, id) as Route | undefined;
        if (!route) throw new Error(`Unknown MF2 message: ${id}`);
        const literal = bundles.get(route.namespace as N);
        if (!literal) throw new Error(`MF2 namespace ${route.namespace} was not prepared`);
        if (route.delivery === "static-json") {
          if (args.length) throw new Error(`Unexpected arguments for MF2 literal: ${id}`);
          return literal(id as unknown as IdIn<R, N> & LiteralId<R>);
        }
        if (!runtime) throw new Error(`MF2 formatter is unavailable for ${id}`);
        return runtime.format(locale, id, args[0] ?? {});
      },
    });
  };
}
