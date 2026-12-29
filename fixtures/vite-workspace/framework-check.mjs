import assert from "node:assert/strict";
import { fixtureHttp } from "./fixture-http.ts";

const { requests, serve, listen, close } = fixtureHttp();

const astro = await listen(serve("apps/astro/dist"));
const vite = await listen(serve("apps/browser/dist", "/nested/"));
let kitHandler;
const kit = await listen((request, response) => kitHandler(request, response));
process.env.ORIGIN = kit;
const http = globalThis.fetch;
globalThis.fetch = () => { throw new Error("Unexpected SSR asset HTTP"); };
try {
  ({ handler: kitHandler } = await import("./apps/kit/build/handler.js"));
  const staticAr = await http(`${astro}/ar/`).then(r => r.text());
  assert.match(staticAr, /<html lang="ar" dir="rtl">/);
  assert.match(staticAr, /مرحبًا Ada/);
  assert.match(staticAr, /href="\/en\//);

  const kitRead = (language, headers = {}) => http(kit, {
    headers: { "accept-language": language, ...headers },
  });
  const [en, fr, ar] = await Promise.all([
    kitRead("en").then(r => r.text()),
    kitRead("fr-CA").then(r => r.text()),
    kitRead("ar").then(r => r.text()),
  ]);
  assert.match(en, /<html lang="en" dir="ltr">/);
  assert.match(en, /Hello Ada/);
  assert.match(fr, /<html lang="fr-CA" dir="ltr">/);
  assert.match(fr, /Salut Ada/);
  assert.match(ar, /<html lang="ar" dir="rtl">/);
  assert.match(ar, /مرحبًا Ada/);
  assert.match(ar, /ready-ar/);
  const saved = await http(kit, {
    method: "POST",
    redirect: "manual",
    headers: { origin: kit, accept: "text/html" },
    body: new URLSearchParams({ locale: "ar" }),
  });
  assert.equal(saved.status, 303, await saved.text());
  assert.match(saved.headers.get("set-cookie"), /locale=ar/);
  assert.match(await kitRead("fr-CA", { cookie: "locale=ar" }).then(r => r.text()), /lang="ar"/);
  console.log("Packaged Astro and SvelteKit HTML, concurrent SSR and preference form passed");
  if (!process.argv.includes("--no-browser")) {
    const { chromium } = await import("@playwright/test");
    const executablePath = process.env.MF2_CHROMIUM_EXECUTABLE;
    if (!executablePath && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
      throw new Error("Use the managed Playwright runtime or supply MF2_CHROMIUM_EXECUTABLE");
    }
    const browser = await chromium.launch({ executablePath });
    try {
      console.log(`Chromium ${browser.version()}`);
      const noJs = await browser.newContext({ javaScriptEnabled: false });
      const page = await noJs.newPage();
      await page.goto(`${astro}/ar/`);
      await page.getByRole("link", { name: "English" }).click();
      assert.equal(await page.locator("html").getAttribute("lang"), "en");
      await page.goto(kit);
      await page.getByLabel("Language").selectOption("ar");
      await page.getByRole("button", { name: "Apply" }).click();
      assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
      await noJs.close();

      const browserPage = await browser.newPage();
      const assets = () => requests.filter(({ pathname }) => /\.(wasm|mf2pack)$/.test(pathname));
      await browserPage.goto(`${vite}/nested/labels.html`);
      await browserPage.getByText("Home", { exact: true }).waitFor();
      assert.deepEqual(assets(), []);
      await browserPage.goto(`${vite}/nested/`);
      assert.deepEqual(assets(), []);
      await browserPage.route("**/*.mf2pack", async route => {
        if (/\/fr-CA-/.test(route.request().url())) await route.fulfill({ status: 503 });
        else await route.continue();
      });
      await browserPage.getByRole("button", { name: "Format" }).click();
      await browserPage.getByText(/503/).waitFor();
      await browserPage.unroute("**/*.mf2pack");
      await browserPage.getByRole("button", { name: "Format" }).click();
      await browserPage.getByText("Salut Ada | 2 articles | 1\u00a0234,5 | 1970 | 12,00\u00a0$", { exact: true }).waitFor();
      const formattedAssets = assets();
      assert.equal(formattedAssets.filter(asset => asset.contentType === "application/wasm").length, 1);
      const packNames = new Set(formattedAssets.filter(asset => asset.pathname.endsWith(".mf2pack"))
        .map(asset => asset.pathname.replace(/^\/nested\/assets\//, "").replace(/-[\w-]{8}\.mf2pack$/, "")));
      assert.deepEqual(packNames, new Set(["fr-CA", "fr"]));
      console.log(JSON.stringify({ formattedAssets }));
    } finally {
      await browser.close();
    }
  }
} finally {
  globalThis.fetch = http;
  await close();
}
