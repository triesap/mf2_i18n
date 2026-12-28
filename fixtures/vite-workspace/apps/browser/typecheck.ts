import { loadLiterals } from "@fixture/catalog/literals";
import { prepare } from "@fixture/catalog/browser";
import type { Namespace } from "@fixture/catalog/types";
import { checkCatalogLiterals } from "@fixture/catalog/conformance";

export async function verifyTypes(dynamic: readonly Namespace[]) {
  await checkCatalogLiterals();
  const label = await loadLiterals("en", "demo");
  label("demo.nested.label");
  // @ts-expect-error an argument-free MF2 expression still requires WASM
  label("demo.constant");
  // @ts-expect-error demo.extra is a distinct namespace
  label("demo.extra.title");
  // @ts-expect-error locale admission is exact
  await loadLiterals("EN", "demo");
  const { t } = await prepare("en", ["demo"]);
  t("demo.greeting", { name: "Ada" });
  t("demo.constant");
  // @ts-expect-error namespace not prepared
  t("format.plural", { count: 2 });
  // @ts-expect-error required argument missing
  t("demo.greeting");
  // @ts-expect-error argument has the wrong type
  t("demo.greeting", { name: 42 });
  const all = await prepare("en", dynamic);
  all.t("format.plural", { count: 2 });
}
