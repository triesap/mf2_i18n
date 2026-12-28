import assert from "node:assert/strict";
import test from "node:test";
import { createLocales } from "../src/locales.ts";
import { createMessages } from "../src/messages.ts";
import { createPreparation } from "../src/prepare.ts";
import { createRuntimeLoader, inlineBytes, requiredPacks } from "../src/assets.ts";

test("exact locale selection, ordered lookup and HTTP preference are independent", () => {
  const registry = createLocales(["en", "fr", "zh-Hant", "ar", "fr-x-local"], "en", {
    en: { name: "English", direction: "ltr" },
    fr: { name: "Français", direction: "ltr" },
    "zh-Hant": { name: "繁體中文", direction: "ltr" },
    ar: { name: "العربية", direction: "rtl" },
    "fr-x-local": { name: "Local", direction: "ltr" },
  });
  assert.equal(registry.isLocale("ZH-hant"), false);
  assert.equal(registry.isLocale("constructor"), false);
  assert.deepEqual(registry.documentAttributes("ar"), { lang: "ar", dir: "rtl" });
  assert.equal(registry.negotiateLocale(["zh-Hant-TW-u-nu-hanidec", "fr"]), "zh-Hant");
  assert.equal(registry.negotiateLocale(["es", "fr-CA"]), "fr");
  assert.equal(registry.negotiateLocale(["fr-X-LOCAL"]), "fr-x-local");
  for (const [header, locale] of [
    ["en;q=0.3, fr-CA;q=0.8", "fr"],
    ["fr;q=0.4,en;q=0.4", "fr"],
    ["fr;q=0,FR;q=1,ar;q=0.2", "ar"],
    ["fr;q=0.2,en;q=0.8,fr;q=0.8", "en"],
    ["zh-Hant-TW-u-nu-hanidec, en", "zh-Hant"],
    ["en;q=0,*", "fr"],
    ["*;q=0, ar;q=1", "ar"],
  ]) assert.deepEqual(registry.acceptLanguage(header), { kind: "match", locale });
  assert.deepEqual(registry.acceptLanguage("*;q=0"), { kind: "not-acceptable" });
  assert.deepEqual(registry.acceptLanguage("en;q=0,fr;q=0,zh-Hant;q=0,ar;q=0,fr-x-local;q=0"), {
    kind: "not-acceptable",
  });
  assert.deepEqual(registry.acceptLanguage("*;q=0,*;q=1"), { kind: "not-acceptable" });
  assert.deepEqual(registry.acceptLanguage("fr_CA, fr;Q=1.1, ar;q=.5, en;q=1;x=y"), {
    kind: "no-preference",
  });
  assert.deepEqual(registry.acceptLanguage("en;q=0,*", { wildcard: "ignore" }), {
    kind: "no-preference",
  });
});

const routes = {
  "demo.nested.label": { namespace: "demo", path: ["nested", "label"], delivery: "static-json" },
  "demo.nested.own": { namespace: "demo.nested", path: ["own"], delivery: "static-json" },
  "demo.constant": { namespace: "demo", path: ["constant"], delivery: "runtime" },
  "demo.invalid": { namespace: "demo", path: ["inherited"], delivery: "static-json" },
};

test("exact routes isolate mixed-namespace literals and reject inherited data", async () => {
  const bundles = createMessages(["en"], ["demo", "demo.nested"], routes, { en: {
    demo: async () => Object.assign(Object.create({ inherited: "unexpected" }), {
      nested: { label: "Label" },
    }),
  } });
  const lookup = await bundles.loadLiterals("en", "demo");
  assert.equal(lookup("demo.nested.label"), "Label");
  for (const id of ["demo.constant", "unknown", "demo.nested.own", "constructor"]) {
    assert.throws(() => lookup(id), /Expected an MF2 literal/);
  }
  assert.throws(() => lookup("demo.invalid"), /Missing MF2 literal/);
  await assert.rejects(bundles.loadLiterals("EN", "demo"), /Unknown MF2 locale/);
});

test("preparation retries and isolates requests and providers", async () => {
  const messages = createMessages(["en", "fr"], ["demo", "demo.nested"], routes, {});
  const calls = [];
  const metadata = [{ id: "demo.constant", args: [] }];
  const prepare = createPreparation(messages, async (locale) => {
    calls.push(locale);
    if (calls.length === 1) throw new Error("transient");
    return { format: (selected) => selected };
  }, metadata);
  await prepare("en", ["demo.nested"]);
  await assert.rejects(prepare("en", ["demo"]), /transient/);
  const [en, fr, repeated] = await Promise.all([
    prepare("en", ["demo"]), prepare("fr", ["demo"]), prepare("en", ["demo"]),
  ]);
  assert.equal(en.t("demo.constant"), "en");
  assert.equal(fr.t("demo.constant"), "fr");
  assert.equal(repeated.t("demo.constant"), "en");
  assert.deepEqual(calls, ["en", "en", "fr"]);
  assert.throws(() => en.t("demo.nested.own"), /was not prepared/);
  const second = createPreparation(messages, async () => ({ format: () => "second" }), metadata);
  assert.equal((await second("en", ["demo"])).t("demo.constant"), "second");
});

test("runtime provider loads only declared packs and retries invalid bytes", async () => {
  const packs = [{ locale: "fr-CA", parent: "fr" }, { locale: "fr" }, { locale: "en" }];
  const reads = [];
  const load = createRuntimeLoader(packs, {
    "fr-CA": async () => "child",
    fr: async () => "parent",
    en: async () => "unrelated",
  }, async (url) => {
    reads.push(url);
    return new Uint8Array([1]);
  }, async () => ({
    fromLocaleParts(_locale, { packs: selected }) {
      assert.deepEqual(Object.keys(selected), ["fr-CA", "fr"]);
      if (reads.length === 2) throw new Error("invalid bytes");
      return { format: () => "ok" };
    },
  }), async () => ({}), async () => ({}));
  await assert.rejects(load("fr-CA"), /invalid bytes/);
  assert.equal((await load("fr-CA")).format(), "ok");
  assert.deepEqual(reads, ["child", "parent", "child", "parent"]);
  assert.throws(() => requiredPacks([{ locale: "fr", parent: "fr" }], "fr"), /Cyclic/);
  await assert.rejects(inlineBytes("https://example.invalid/asset"), /Expected inline/);
  assert.deepEqual(await inlineBytes("data:application/wasm;base64,AAE="), new Uint8Array([0, 1]));
});
