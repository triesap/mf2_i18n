import { error, redirect } from "@sveltejs/kit";
import { isLocale, locales, localeRegistry } from "@fixture/catalog/locales";
import { prepare } from "@fixture/catalog/server";

export async function load({ locals: { locale } }) {
  const { t } = await prepare(locale, ["demo"]);
  return {
    greeting: t("demo.greeting", { name: "Ada" }),
    choices: locales.map(value => ({ value, name: localeRegistry[value].name })),
    locale,
    streamed: new Promise(resolve => setTimeout(() => resolve(`ready-${locale}`), 15)),
  };
}

export const actions = {
  async default({ request, cookies }) {
    const locale = (await request.formData()).get("locale");
    if (!isLocale(locale)) error(400, "Unknown locale");
    cookies.set("locale", locale, { path: "/", sameSite: "lax" });
    redirect(303, "/");
  },
};
