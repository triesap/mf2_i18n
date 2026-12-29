# Vite catalog

The Vite profile is an explicit adapter for a named hybrid web target. One
generated catalog can serve Astro static rendering, SvelteKit adapter-node and
a Vite browser application. Application code selects the locale and renders
translated strings as text.

## Literal-only delivery

Set `delivery = "literal-only"` on a named Vite profile to build a typed
projection of static messages. The input can contain both static and formatted
messages. Strict completeness still checks IDs, arguments, and delivery across
the selected locales, and the compiler validates all selected messages.
Only literal IDs appear in the public `MessageId` type. Passing a formatted
ID to `loadLiterals`' lookup from JavaScript reports that it requires formatting.
If an app needs a few formatted strings, it can render them in its native
generator or server and pass the resulting strings into the UI.

Build a matching compiler, local launcher, and pure helper artifact from a
clean producer checkout. On an extbuild host, run `cargo extbuild doctor`
before the first install or build. Use Node 24.22.1 and pnpm 10.30.3 for the
qualified workflow.

```sh
cargo extbuild run --node-activity install -- pnpm install --frozen-lockfile
cargo extbuild run --scratch --node-activity read -- \
  node packages/mf2-i18n-web/package-runtime.ts --literal-only
```

This invocation uses Cargo and TypeScript and requires no WASM toolchain or
formatter artifact. It prints the bundle location. Copy its
`runtime-artifact/` directory as a unit. The manifest has
`kind: "literal-only"`, ABI 1, the producer source revision and hashes for
the six ESM and declaration files. The compiler's `doctor`, `build` and
`check` verify the kind, revision, version, ABI, file hashes and exact
membership. Use the adjacent `mf2_i18n_cli` binary or install
`mf2-i18n-cli-0.1.0.tgz` locally with `pnpm add -D --offline`.

```toml
version = 1
default_locale = "en"
source_dirs = ["locales"]

[[web.targets]]
name = "site"
mode = "hybrid"
framework = "vite"
out_dir = "generated"
locales = ["en", "fr"]
namespaces = ["demo"]
require_complete_catalogs = true

[web.vite.site]
delivery = "literal-only"
runtime_artifact = "runtime-artifact"
locale_order = ["en", "fr"]

[web.vite.site.locale.fr]
name = "Français"
direction = "ltr"
```

Resolve `runtime_artifact` relative to the recipe or use an absolute managed
path. A literal-only target needs neither a project salt nor a pack fallback
registry. Supply an existing managed parent for a fresh cohort directory.

```sh
"$bundle/mf2_i18n_cli" doctor --config mf2_i18n.toml --json
"$bundle/mf2_i18n_cli" build --target site --config mf2_i18n.toml --out "$cohort"
"$bundle/mf2_i18n_cli" check --target site --config mf2_i18n.toml --out "$cohort"
pnpm exec mf2-i18n check --target site --config mf2_i18n.toml --out "$cohort" \
  --cli-bin "$bundle/mf2_i18n_cli"
```

Use `./locales`, `./literals`, `./types`, and `./conformance` from the
same cohort on the server and in the browser. In a workspace wrapper, expose
those four subpaths. The literal cohort omits formatter entry points,
formatter argument types, ID maps, packs, and WASM. Include its
`vite-env.d.ts` with the application's TypeScript inputs.

```ts
import { documentAttributes, type Locale } from "@fixture/catalog/locales";
import { loadLiterals } from "@fixture/catalog/literals";

export async function pageCopy(locale: Locale) {
  const label = await loadLiterals(locale, "demo");
  return { ...documentAttributes(locale), title: label("demo.nested.label") };
}
```

Astro can call the helper during prerender. SvelteKit can call it in SSR or after hydration with a
validated locale chosen by the app. SSR reads bundled modules, while the
browser lazily fetches fingerprinted JSON under the configured Vite base.
Serve those files as `application/json`. A failed fetch is evicted so the
same lookup can be retried.

The [literal fixture overlays](../fixtures/vite-workspace/literal-only/)
show the direct subpath imports. To reproduce qualification with
`wasm-pack` absent from the child processes' PATH, use the checked-in browser
lock and run these commands. Use the bundle path printed by the first command
for the second.

```sh
extbuild runtime status --lock fixtures/vite-workspace/playwright-macos-26-aarch64.json --format json
cargo extbuild run --scratch --node-activity read -- \
  node fixtures/vite-workspace/without-formatter.ts packages/mf2-i18n-web/package-runtime.ts --literal-only
cargo extbuild run --scratch --node-activity install \
  --runtime-lock fixtures/vite-workspace/playwright-macos-26-aarch64.json -- \
  node fixtures/vite-workspace/without-formatter.ts fixtures/vite-workspace/qualify.ts "$bundle" --literal-only
```

## Build and check

Use the same checkout for the compiler, TypeScript runtime and WASM. From the
upstream checkout, install the locked pnpm workspace and package into a new
directory. On an extbuild host, run `cargo extbuild doctor` before the first
build or install.

```sh
cargo extbuild run --node-activity install -- pnpm install --frozen-lockfile
cargo extbuild run --scratch --node-activity read -- node packages/mf2-i18n-web/package-runtime.mjs
```

The package script prints the managed bundle directory. It uses the clean
producer revision as the compiler's `MF2_I18N_WEB_REVISION` and builds the WASM
package with `wasm-pack build --target web --locked --no-opt`. The bundle has
the platform's `mf2_i18n_cli` executable, the local
`mf2-i18n-cli-0.1.0.tgz` launcher and a portable `runtime-artifact` directory.
The runtime manifest records ABI 1, the compiler version and full source
revision, and the SHA-256 of each compiled ESM, declaration, glue and WASM
file. Distribution is a local artifact workflow. Use a trusted bundle source
and verify its manifest or separately supplied digest.
This full formatter bundle is selected by the default Vite delivery
`"hybrid"`.

Copy the runtime artifact beside the consuming recipe, or set
`runtime_artifact` to its destination. Paths resolve relative to the config.

```toml
version = 1
default_locale = "en"
source_dirs = ["locales"]
project_salt_path = "id_salt.txt"

[[web.targets]]
name = "site"
mode = "hybrid"
framework = "vite"
out_dir = "generated"
locales = ["en", "fr", "ar"]
namespaces = ["demo"]
require_complete_catalogs = true

[web.vite.site]
runtime_artifact = "runtime-artifact"
locale_order = ["en", "fr", "ar"]

[web.vite.site.locale.ar]
name = "العربية"
direction = "rtl"
```

The corresponding preset-based target can use `vite`, `astro` or
`sveltekit` and opt into `[web.vite.<name>]`. Use the explicit
`[[web.targets]]` form for locale and namespace filtering or strict catalog
parity. Each selected pack's declared parents must be selected too. Keep the
original catalog spelling for route keys and lookups. The configured tags use
ASCII hyphen-separated subtags and Rust's case normalization to detect aliases.
Absent display metadata defaults to the configured tag and left-to-right
direction. Supply direction explicitly for right-to-left locales.

```sh
"$bundle/mf2_i18n_cli" doctor --config mf2_i18n.toml --json
"$bundle/mf2_i18n_cli" build --target site --config mf2_i18n.toml --out "$cohort"
"$bundle/mf2_i18n_cli" check --target site --config mf2_i18n.toml --out "$cohort"
```

Install the launcher from a local tarball in the consuming package with
`pnpm add -D --offline /absolute/path/to/mf2-i18n-cli-0.1.0.tgz`. The
launcher can then run `pnpm exec mf2-i18n build --target site --out "$cohort"
--cli-bin "$bundle/mf2_i18n_cli"` and the corresponding `check`. An installed
launcher and the matching executable need no access to the producer checkout
or a package registry. `build-web` and the launcher's `check-web` alias also
work. `doctor` and `detect` now report results in text or with `--json`.
Build and check retain their existing success and error interfaces.

For the Vite profile, `--out` is one complete generation directory. Give it
an existing trusted parent directory and a fresh name when inputs change.
Identical concurrent writers converge. Check compares regenerated bytes and
walks the exact file and directory membership, including the artifact
manifest, and refuses stale, missing, extra or changed members. It writes
intermediate compilation output to the process temporary directory.
The producer writes a private sibling stage and renames it after verification.
Activate the verified cohort with your own atomic pointer replacement. Leave
any generation in use alone until dependent processes finish. An interrupted
producer can leave an unreferenced `.mf2-stage-*` directory in the parent.
The regular hybrid, JSON, runtime and Docusaurus writers keep their existing
output contracts.

## Imports

Use a linked workspace package with exports for `./locales`, `./literals`,
`./server`, `./browser`, `./types` and optionally `./conformance`. Its
exports can point into a `cohort` directory linked to the selected generation.
The generated package declares these subpaths as well.

```ts
import { defaultLocale, documentAttributes, isLocale } from "@fixture/catalog/locales";
import { loadLiterals } from "@fixture/catalog/literals";
import { prepare } from "@fixture/catalog/server";

const locale = isLocale(requestedLocale) ? requestedLocale : defaultLocale;
const attrs = documentAttributes(locale);
const label = await loadLiterals(locale, "demo");
const title = label("demo.nested.label");
const { t } = await prepare(locale, ["demo"]);
const greeting = t("demo.greeting", { name: "Ada" });
```

The literal and locale entries are independently usable. Literal IDs are
classified by delivery, and `LiteralMessageIdIn<N>` is derived from exact
namespace membership. An argument-free expression such as `{ 1 :number }`
requires the formatter. `prepare` loads literals and initializes WASM only
when selected namespaces need it. Its translator checks namespace admission
and generated argument metadata. Use the `browser` subpath in client code.
The server uses bundled inline bytes. The browser uses lazy Vite asset URLs
with separate fingerprinted WASM and locale packs. Both delegate validation
of the ID map and selected packs to Rust. Browser asset hosting should serve
`.wasm` as `application/wasm` and `.mf2pack` as binary.
For TypeScript 5.9.3 include the generated `vite-env.d.ts` in the project
and add `ESNext.Disposable` to the library list for the WASM declarations.

When completeness is disabled, a missing literal produces an error for the
requested locale. Runtime lookup can inherit a message from the selected
locale's declared parent chain. The legacy hybrid target's behavior is
unchanged. `checkCatalogLiterals` checks the generated locale/message
inventory. The compiler `check` command verifies filesystem membership.
Expected translated copy and HTTP behavior belong in consumer tests.

The [fixture workspace](../fixtures/vite-workspace/) demonstrates allowlisting
the real cohort location for Vite dev server access and using targeted
`ssr.noExternal` on the workspace wrapper. The Astro page prerenders locale
paths and renders both document attributes. The SvelteKit hook chooses locale
per request and replaces the opening tag even if it spans response chunks.
Keep your cookie, form, cache, origin, URL and navigation policies in app code.

## Locale preferences

`isLocale` accepts only configured spelling. `negotiateLocale` walks the
ordered list, tries an exact match before dropping extensions and returns the
configured default when none match. `acceptLanguage` parses ranges and weights, ignores malformed
entries and ranks equal weights by header order. An exact zero-weight range
excludes that configured tag even if a duplicate specifies a positive weight.
Other duplicates compete at their highest weight, with ties ranked by the
position of that occurrence. Lookup tries exact tags and then drops extensions
and truncates subtags.
A positive wildcard uses configured order of eligible locales. A zero
wildcard excludes the implicit remainder and permits explicit positive matches.
The result distinguishes `match`, `no-preference` and `not-acceptable`.
Use `{ wildcard: "ignore" }` and fall back to the configured default to retain
a policy that only considers explicit header ranges and truncates their subtags
one at a time.

## Qualification

```sh
extbuild runtime status --lock fixtures/vite-workspace/playwright-macos-26-aarch64.json --format json
cargo extbuild run --scratch --node-activity install \
  --runtime-lock fixtures/vite-workspace/playwright-macos-26-aarch64.json \
  -- node fixtures/vite-workspace/qualify.mjs "$bundle"
```

Use Node 24.22.1 and pnpm 10.30.3 for the fixture. On a cold dependency cache
add `--fetch-dependencies` for the fixture's frozen dependency install. The
launcher installation and its compiler checks remain offline. The command
prints the output and log paths. Other browser hosts require their own verified
Playwright runtime.
