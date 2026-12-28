import assert from "node:assert/strict";
import { createServer } from "vite";
import { fixtureVite } from "./fixture-vite.mjs";

const settings = fixtureVite();
const isolate = process.argv.includes("--literal");
const sparse = process.argv.includes("--sparse");
const server = await createServer({
  ...settings,
  configFile: false,
  root: new URL("apps/browser", import.meta.url).pathname,
  server: { ...settings.server, middlewareMode: true, ws: false },
  plugins: [{
    name: "refuse-formatter-in-literal-graph",
    enforce: "pre",
    resolveId(id) {
      if (isolate && /(?:wasm|mf2pack|\/server|runtime\/(?:assets|prepare))/.test(id)) {
        throw new Error(`Unexpected formatter import: ${id}`);
      }
    },
  }],
});
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { throw new Error("Asset HTTP is forbidden in SSR"); };
try {
  const { loadLiterals } = await server.ssrLoadModule("@fixture/catalog/literals");
  const { checkCatalogLiterals } = await server.ssrLoadModule("@fixture/catalog/conformance");
  if (!sparse) assert.deepEqual(await checkCatalogLiterals(), { literals: 8, runtime: 24 });
  const label = await loadLiterals("en", "demo");
  assert.equal(label("demo.nested.label"), "Home");
  assert.throws(() => label("demo.constant"), /Expected an MF2 literal/);
  if (!isolate) {
    const { prepare } = await server.ssrLoadModule("@fixture/catalog/server");
    const [en, fr, empty] = await Promise.all([
      prepare("en", ["demo", "format"]), prepare("fr-CA", ["demo"]), prepare("en", ["empty"]),
    ]);
    assert.equal(en.t("demo.greeting", { name: "Ada" }), "Hello Ada");
    assert.equal(fr.t("demo.greeting", { name: "Ada" }), sparse ? "Bonjour Ada" : "Salut Ada");
    if (sparse) {
      const localLabel = await loadLiterals("fr-CA", "demo");
      assert.throws(() => localLabel("demo.nested.label"), /Missing MF2 literal/);
      console.log("Sparse catalog inherited declared runtime parent and reported missing literal");
    }
    assert.equal(en.t("demo.constant"), "1");
    assert.equal(en.t("format.plural", { count: 2 }), "2 items");
    assert.equal(en.t("format.number", { value: 1234.5 }), "1,234.5");
    assert.equal(en.t("format.date", { value: { type: "datetime", unixSeconds: 0 } }), "1970");
    assert.equal(en.t("format.money", { value: { type: "currency", value: 12, code: "USD" } }), "$12.00");
    assert.throws(() => en.t("demo.greeting"), /./);
    assert.throws(() => en.t("format.number", { value: "wrong" }), /./);
    assert.throws(() => fr.t("format.number", { value: 4 }), /was not prepared/);
    assert.throws(() => empty.t("demo.constant"), /was not prepared/);
  }
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
