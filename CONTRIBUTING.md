# Contributing

Thanks for your interest in contributing to mf2_i18n.

## Ways to help

- Report bugs and regressions
- Improve documentation and examples
- Add new builders or framework bindings
- Improve tests and packaging polish

## Development setup

Use Rust 1.99.0, the pinned development toolchain and minimum supported version.

This repository contains Rust and pnpm workspaces. Typical tasks:

- `cargo fmt --check`
- `cargo test --workspace --locked`
- `pnpm install --frozen-lockfile`
- `pnpm run test:js`

Language bindings are maintained under [bindings/](bindings/README.md).

## Documentation

- keep `README.md` short and crates.io-focused
- put deeper integration details under `docs/`
- keep public terminology simple and consistent across the repo

## Hybrid web targets

For the explicit Vite profile and offline bundle workflow, see
[Hybrid Vite catalog](docs/vite-hybrid.md).

Astro and SvelteKit can consume the same generated hybrid module. Use
`prepareTranslator(locale, namespaces, loadRuntime)` to preload messages and
receive a synchronous, typed `t`. The runtime loader is called only for
namespaces with formatted messages. `requiredPackAssets(locale)` lists the
locale and its declared parent packs. Pass those verified assets, the manifest,
and the ID map to `Mf2Runtime.fromLocaleParts` from the web WASM package.

Generate the WASM package with `wasm-pack build crates/mf2_i18n_wasm --target web
--locked`. Use the same pinned source revision for the WASM package and the
compiler. The application supplies bundled bytes during SSR and versioned asset
URLs in the browser. Set `require_complete_catalogs = true` on a hybrid target
to require every selected catalog to match the default message IDs, arguments,
and static or runtime delivery mode.

Web date/time arguments use a tagged `datetime` object with exactly one of
`unixMilliseconds` and `unixSeconds`. Currency arguments use a tagged `currency`
object with `value` and `code`. Use an explicit time zone in date messages that
must render identically on the server and in a browser. The web binding currently
rejects unit arguments and the generated types mark them as `never`.

## Publishing

Publishing is maintainer-only, local, and contract-gated.

Do not publish with ad hoc `cargo publish` commands. A release candidate must pass
formatting, tests, package verification, and crates.io registry checks before any
crate version is published. Hosted publish workflows are not the release
authority for this project.

## Pull request checklist

- Keep changes focused and well-scoped
- Add or update tests when behavior changes
- Keep public docs and package metadata in sync
- Avoid introducing new unsafe code

## Code style

- Use idiomatic Rust
- Prefer small, composable helpers
- Favor clear, explicit APIs over cleverness

## License

By contributing, you agree that your contributions are released under the
project license (MIT OR Apache-2.0).
