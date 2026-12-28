import { acceptLanguage, defaultLocale, documentAttributes, isLocale } from "@fixture/catalog/locales";

export function handle({ event, resolve }) {
  const saved = event.cookies.get("locale");
  const preferred = acceptLanguage(event.request.headers.get("accept-language"), { wildcard: "ignore" });
  const locale = isLocale(saved) ? saved : preferred.kind === "match" ? preferred.locale : defaultLocale;
  const { lang, dir } = documentAttributes(locale);
  event.locals.locale = locale;
  event.setHeaders({ vary: "Accept-Language, Cookie" });
  const original = '<html lang="MF2_LANG" dir="MF2_DIR">';
  let pending = "";
  let replaced = false;
  // Hold only the prefix until the opening tag is complete, even across SSR chunks.
  return resolve(event, { transformPageChunk({ html, done }) {
    if (replaced) return html;
    pending += html;
    if (pending.includes(original)) {
      replaced = true;
      return pending.replace(original, `<html lang="${lang}" dir="${dir}">`);
    }
    if (done || pending.length > 1024) throw new Error("Missing locale markers in the document shell");
    return "";
  } });
}
