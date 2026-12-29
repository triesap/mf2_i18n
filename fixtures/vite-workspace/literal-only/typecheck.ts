import { documentAttributes } from "@fixture/catalog/locales";
import { loadLiterals, type LiteralMessageIdIn } from "@fixture/catalog/literals";
import type { MessageId } from "@fixture/catalog/types";
// @ts-expect-error literal cohorts have no formatter entry point
import type { prepare } from "@fixture/catalog/browser";

export async function verifyLiteralTypes() {
  const label = await loadLiterals("en", "demo");
  const id: LiteralMessageIdIn<"demo"> = "demo.nested.label";
  const anyLiteral: MessageId = id;
  label(anyLiteral);
  documentAttributes("fr");
  // @ts-expect-error formatter expressions cannot be used as literal IDs
  label("demo.constant");
  // @ts-expect-error runtime IDs are excluded from the public message type
  const formatted: MessageId = "demo.greeting";
  // @ts-expect-error namespaces have exact inventories
  label("demo.extra.title");
  // @ts-expect-error callers choose a known locale
  await loadLiterals("unknown", "demo");
  return formatted;
}
