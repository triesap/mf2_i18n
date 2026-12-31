# mf2_i18n for Python

Load a local bundle from `mf2_i18n_cli build-native --target NAME` and format a batch
of MessageFormat 2 keys. The bundle directory contains `manifest.json`,
`id-map.json`, and its `packs/` files.

```python
from mf2_i18n import Catalog

catalog = Catalog.load("catalog")
locale, messages = catalog.format_batch("en", [
    ("demo.greeting", {"name": "Sam"}),
    ("demo.item_count", {"count": 2}),
])
```

Each call takes an explicit supported locale and returns messages in the
original order, including repeated keys. Python strings, booleans, and finite
numbers map to MF2 arguments. Integers must convert exactly to the runtime's
numeric representation. The runtime may use declared parent packs for missing
messages. Consumers requiring complete translations should validate their
catalog sources against their required message keys.

Build a wheel with maturin from this directory and use uv to install and test
the wheel on CPython 3.12 or later. Keep the bundle and wheel from compatible
source revisions.

The extension delegates bundle loading and batch formatting to the shared
Rust runtime. It converts Python mappings and scalar values, checks integer
conversion, and exposes typed Python exceptions.

For installed-package verification, use the following commands from the
repository root. Set `OUTPUT_DIR` to an empty build directory:

```sh
cargo run --locked -p mf2_i18n_cli -- build-native --target fixture \
  --config crates/mf2_i18n_runtime/tests/fixtures/catalog/mf2_i18n.toml --out "$OUTPUT_DIR"
uv run --no-project --python 3.12 --with 'maturin>=1.12,<2' maturin build \
  --locked --release -m bindings/python/Cargo.toml --out "$OUTPUT_DIR"
```

From a clean directory outside the checkout, set `WHEEL` to the exact built
wheel and `MF2_REPO` to the source checkout. Run the installed tests on the
minimum and current target Python interpreters:

```sh
MF2_TEST_BUNDLE="$OUTPUT_DIR/fixture" uv run --isolated --no-project \
  --python 3.12 --with "$WHEEL" python -B -m unittest discover -s "$MF2_REPO/bindings/python/tests"
```
