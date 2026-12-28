export interface LocaleDefinition {
  readonly name: string;
  readonly direction: "ltr" | "rtl";
}

export type LanguagePreference<L> =
  | { readonly kind: "match"; readonly locale: L }
  | { readonly kind: "no-preference" }
  | { readonly kind: "not-acceptable" };

const rangePattern = /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i;
const qualityPattern = /^q=(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i;

export function createLocales<const L extends string>(
  locales: readonly L[],
  defaultLocale: L,
  definitions: Readonly<Record<L, LocaleDefinition>>,
) {
  const order = Object.freeze([...locales]);
  const tags = new Map(order.map((locale) => [locale.toLowerCase(), locale]));
  const isLocale = (value: unknown): value is L =>
    typeof value === "string" && order.some((locale) => locale === value);

  function match(tag: string, allowed: (locale: L) => boolean, stripExtensions: boolean) {
    if (!rangePattern.test(tag)) return undefined;
    const normalized = tag.toLowerCase();
    const explicit = tags.get(normalized);
    if (explicit !== undefined && allowed(explicit)) return explicit;
    const parts = normalized.split("-");
    if (stripExtensions) {
      const extension = parts.findIndex((part, index) => index > 0 && part.length === 1);
      if (extension !== -1) parts.splice(extension);
    }
    while (parts.length) {
      const locale = tags.get(parts.join("-"));
      if (locale !== undefined && allowed(locale)) return locale;
      parts.pop();
    }
    return undefined;
  }

  function negotiateLocale(requested: readonly string[]): L {
    for (const tag of requested) {
      const locale = match(tag.trim(), () => true, true);
      if (locale !== undefined) return locale;
    }
    return defaultLocale;
  }

  function acceptLanguage(
    header: string | null,
    options: { readonly wildcard?: "match" | "ignore" } = {},
  ): LanguagePreference<L> {
    const candidates: { range: string; weight: number }[] = [];
    for (const entry of (header ?? "").split(",")) {
      const [range, quality = "q=1", ...extra] = entry.trim().toLowerCase().split(/\s*;\s*/);
      if (extra.length || !qualityPattern.test(quality)) continue;
      if (range === "*") {
        if (options.wildcard === "ignore") continue;
      } else if (!rangePattern.test(range)) {
        continue;
      }
      candidates.push({ range, weight: Number(quality.slice(2)) });
    }
    const excludes = new Set(candidates.filter(({ weight }) => weight === 0).map(({ range }) => range));
    const allowed = (locale: L) => !excludes.has(locale.toLowerCase());
    for (const { range, weight } of candidates.sort((a, b) => b.weight - a.weight)) {
      if (weight === 0) continue;
      const locale = range === "*"
        ? excludes.has("*") ? undefined : order.find(allowed)
        : match(range, allowed, options.wildcard !== "ignore");
      if (locale !== undefined) return { kind: "match", locale };
    }
    if (excludes.has("*") || !order.some(allowed)) return { kind: "not-acceptable" };
    return { kind: "no-preference" };
  }

  function documentAttributes(locale: L) {
    if (!isLocale(locale)) throw new Error(`Unknown MF2 locale: ${locale}`);
    return { lang: locale, dir: definitions[locale].direction };
  }

  return { locales: order, defaultLocale, isLocale, negotiateLocale, acceptLanguage, documentAttributes };
}
