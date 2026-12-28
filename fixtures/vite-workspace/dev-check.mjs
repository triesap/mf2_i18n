import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";

const requireAstro = createRequire(new URL("apps/astro/package.json", import.meta.url));
const { dev } = await import(pathToFileURL(requireAstro.resolve("astro")).href);
const host = "127.0.0.1";
const http = globalThis.fetch;
globalThis.fetch = () => { throw new Error("Unexpected asset HTTP in framework dev SSR"); };
const astro = await dev({
  root: resolve("apps/astro"),
  server: { host, port: 0 },
  logLevel: "warn",
});
try {
  const a = await http(`http://${host}:${astro.address.port}/fr-CA/`).then(r => r.text());
  assert.match(a, /Salut Ada/);
  assert.match(a, /<html lang="fr-CA" dir="ltr">/);
} finally {
  await astro.stop();
}
try {
  process.chdir(resolve("apps/kit"));
  const kit = await createServer({
    server: { host, port: 0, ws: false },
    logLevel: "warn",
  });
  try {
    await kit.listen();
    const b = await http(`http://${host}:${kit.httpServer.address().port}/`, {
      headers: { "accept-language": "ar" },
    }).then(r => r.text());
    assert.match(b, /مرحبًا Ada/);
    assert.match(b, /<html lang="ar" dir="rtl">/);
  } finally {
    await kit.close();
  }
} finally {
  globalThis.fetch = http;
}
console.log("Astro and SvelteKit dev SSR used the external workspace cohort");
