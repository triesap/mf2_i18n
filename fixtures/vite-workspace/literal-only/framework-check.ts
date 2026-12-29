import assert from "node:assert/strict";
import type { RequestListener } from "node:http";
import { chromium, expect } from "@playwright/test";
import { fixtureHttp } from "../fixture-http.ts";

const { requests, serve, listen, close } = fixtureHttp();
const astro = await listen(serve("apps/astro/dist"));
const vite = await listen(serve("apps/browser/dist", "/nested/"));
let handler: RequestListener;
const kit = await listen((request, response) => handler(request, response));
process.env.ORIGIN = kit;
const http = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Unexpected SSR asset HTTP"); };
try {
  ({ handler } = await import("../apps/kit/build/handler.js"));
  for (const [locale, label, dir] of [
    ["en", "Home", "ltr"], ["fr", "Accueil", "ltr"], ["ar", "الرئيسية", "rtl"],
  ]) {
    const astroResponse = await http(`${astro}/${locale}/`);
    assert.equal(astroResponse.status, 200);
    const html = await astroResponse.text();
    assert.ok(html.includes(`<html lang="${locale}" dir="${dir}">`), html);
    assert.ok(html.includes(`<h1>${label}</h1>`), html);
  }

  const [en, fr, ar] = await Promise.all(["en", "fr", "ar"].map(async locale => {
    const response = await http(kit, { headers: { "accept-language": locale } });
    assert.equal(response.status, 200);
    return response.text();
  }));
  assert.match(en, /<html lang="en" dir="ltr">[\s\S]*<h1>Home<\/h1>/);
  assert.match(fr, /<html lang="fr" dir="ltr">[\s\S]*<h1>Accueil<\/h1>/);
  assert.match(ar, /<html lang="ar" dir="rtl">[\s\S]*<h1>الرئيسية<\/h1>/);
  console.log("Literal Astro and concurrent SvelteKit SSR passed with asset HTTP denied");

  if (!process.argv.includes("--no-browser")) {
    const executablePath = process.env.MF2_CHROMIUM_EXECUTABLE;
    if (!executablePath && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
      throw new Error("Use a verified browser runtime");
    }
    const browser = await chromium.launch({ executablePath });
    try {
      const page = await browser.newPage();
      console.log(`Chromium ${browser.version()}`);
      const formatterRequests: string[] = [];
      page.on("request", request => {
        if (/mf2_i18n_wasm|\.(wasm|mf2pack)(?:[?#]|$)/.test(request.url())) {
          formatterRequests.push(request.url());
        }
      });
      await page.goto(kit, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading")).toHaveText("Home");
      const raw = await http(kit, { headers: { "accept-language": "fr" } });
      assert.match(await raw.text(), /<h1>Accueil<\/h1>/);
      let navigations = 0;
      page.on("request", request => { if (request.isNavigationRequest()) navigations++; });
      await page.getByRole("button", { name: "French in place" }).click();
      await expect(page.getByRole("heading")).toHaveText("Accueil");
      await expect(page.locator("html")).toHaveAttribute("lang", "fr");
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
      assert.equal(navigations, 0);

      await page.goto(`${vite}/nested/labels.html`);
      await expect(page.locator("output")).toHaveText("Home");
      const route = "**/assets/*.json";
      const failed = page.waitForResponse(response => response.status() === 503);
      await page.route(route, request => request.fulfill({ status: 503, body: "retry later" }));
      const french = page.getByRole("button", { name: "French", exact: true });
      await french.click();
      const failedUrl = (await failed).url();
      await expect(page.locator("output")).toContainText("503");
      await page.unroute(route);
      const recovered = page.waitForResponse(response => response.url() === failedUrl && response.ok());
      await french.click();
      assert.match((await recovered).headers()["content-type"], /application\/json/);
      await expect(page.locator("output")).toHaveText("Accueil");
      await expect(page.locator("html")).toHaveAttribute("lang", "fr");
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
      assert.deepEqual(formatterRequests, []);
      assert.ok(requests.some(request => request.pathname.startsWith("/nested/assets/") &&
        request.contentType === "application/json"));
      console.log("Literal SvelteKit hydration switched in place, and Vite retried the same JSON asset after HTTP 503");
    } finally {
      await browser.close();
    }
  }
} finally {
  globalThis.fetch = http;
  await close();
}
