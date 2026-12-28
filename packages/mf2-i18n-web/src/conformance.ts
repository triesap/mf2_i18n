import type { Route } from "./messages.ts";

export interface CatalogInventory<L extends string, N extends string> {
  readonly locales: readonly L[];
  readonly routes: Readonly<Record<string, Route & { readonly namespace: N }>>;
}

export async function checkCatalog<L extends string, N extends string>(
  inventory: CatalogInventory<L, N>,
  load: (locale: L, namespace: N) => Promise<(id: never) => string>,
) {
  let literals = 0;
  let runtime = 0;
  const routes = Object.entries(inventory.routes);
  const namespaces = [...new Set(routes.map(([, route]) => route.namespace))];
  for (const locale of inventory.locales) {
    for (const namespace of namespaces) {
      const lookup = await load(locale, namespace) as (id: string) => string;
      for (const [id, route] of routes) {
        if (route.namespace !== namespace) continue;
        if (route.delivery === "static-json") {
          if (typeof lookup(id) !== "string") throw new Error(`Missing MF2 literal ${locale}/${id}`);
          literals++;
        } else {
          let refused = false;
          try {
            lookup(id);
          } catch {
            refused = true;
          }
          if (!refused) throw new Error(`MF2 literal lookup accepted runtime message ${id}`);
          runtime++;
        }
      }
    }
  }
  return { literals, runtime };
}
