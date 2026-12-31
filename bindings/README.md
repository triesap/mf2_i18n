# Language bindings

Each binding owns its language packaging, public API documentation, and
consumer tests. The Rust runtime and compiled catalog format are shared.

- [Python](python/README.md)

## Shared native API

Load a compiled directory with `Runtime::load_bundle` or supply already read
artifacts through `Runtime::from_parts`. Use `Runtime::prepare_batch` for
an exact locale, then pass ordered `BatchRequest` values to the prepared
formatter. The runtime owns catalog containment and validation, locale and
parent-pack selection, scalar formatting, and batch error categories.

Language adapters convert host values into shared scalars and translate the
result or error to idiomatic host types. Keep the adapters and their native
package manifests under `bindings/<language>/`. The Rust runtime can
also be consumed directly. Browser formatting continues to use its Intl
backend.

The [shared fixture](../crates/mf2_i18n_runtime/tests/fixtures/catalog) is built
with the native catalog compiler. Reuse its catalogs and expected results
for each binding. Qualify the installed package outside the workspace and
record the producer revision, toolchain, package target, and artifact digest.
If a binding uses generated source, pin the generator and verify fresh
output against the packaged source.
