import { documentAttributes, type Locale } from "@fixture/catalog/locales";
import { loadLiterals } from "@fixture/catalog/literals";

const output = document.querySelector("output")!;
async function render(locale: Locale) {
  try {
    const text = await loadLiterals(locale, "demo");
    const { lang, dir } = documentAttributes(locale);
    Object.assign(document.documentElement, { lang, dir });
    output.textContent = text("demo.nested.label");
  } catch (error) {
    output.textContent = String(error);
  }
}
document.querySelector<HTMLButtonElement>("#french")!.onclick = () => render("fr");
await render("en");
