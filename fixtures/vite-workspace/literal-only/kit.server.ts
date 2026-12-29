import { error, redirect } from "@sveltejs/kit";
import { isLocale, locales, localeRegistry } from "@fixture/catalog/locales";
import { loadLiterals } from "@fixture/catalog/literals";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const locale = locals.locale as (typeof locales)[number];
  const label = await loadLiterals(locale, "demo");
  return {
    label: label("demo.nested.label"),
    choices: locales.map(value => ({ value, name: localeRegistry[value].name })),
    locale,
  };
};

export const actions: Actions = {
  async default({ request, cookies }) {
    const locale = (await request.formData()).get("locale");
    if (!isLocale(locale)) error(400, "Unknown locale");
    cookies.set("locale", locale, { path: "/", sameSite: "lax" });
    redirect(303, "/");
  },
};
