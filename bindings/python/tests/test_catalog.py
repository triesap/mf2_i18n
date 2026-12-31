"""Exercise the installed wheel against a bundle produced by the Rust CLI."""

from collections import UserDict
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest

from mf2_i18n import (
    Catalog, InvalidArgumentError, InvalidBundleError, MissingMessageError,
    UnsupportedLocaleError,
)


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.bundle = Path(os.environ["MF2_TEST_BUNDLE"])
        self.catalog = Catalog.load(self.bundle)

    def test_shared_binding_cases(self):
        fixtures = Path(__file__).resolve().parents[3] / "crates/mf2_i18n_runtime/tests/fixtures/catalog"
        cases = json.loads((fixtures / "cases.json").read_text(encoding="utf-8"))
        for case in cases:
            with self.subTest(locale=case["locale"]):
                requests = [(key, args) for key, args in case["requests"]]
                self.assertEqual(
                    self.catalog.format_batch(case["locale"], requests),
                    (case["resolved_locale"], case["messages"]),
                )

    def test_python_mapping_arguments(self):
        self.assertEqual(self.catalog.default_locale, "en")
        self.assertEqual(set(self.catalog.supported_locales), {"en", "fr"})
        request = [("demo.greeting", UserDict(name="Ana"))]
        self.assertEqual(self.catalog.format_batch("en", request), ("en", ["Hello Ana"]))

    def test_failed_batch_is_atomic_and_errors_are_typed(self):
        with self.assertRaises(UnsupportedLocaleError):
            self.catalog.format_batch("de", [])
        with self.assertRaises(MissingMessageError):
            self.catalog.format_batch("en", [("demo.greeting", {"name": "Ana"}), ("demo.missing", {})])
        for count in (None, True, 2**53 + 1, float("nan"), float("inf"), []):
            with self.subTest(count=count), self.assertRaises(InvalidArgumentError):
                self.catalog.format_batch("en", [("demo.item_count", {"count": count})])
        with self.assertRaises(InvalidArgumentError):
            self.catalog.format_batch("en", [("demo.greeting", {})])

    def test_rejects_escaped_or_invalid_bundle_members(self):
        working = Path(self.enterContext(tempfile.TemporaryDirectory(dir=os.environ.get("EXTBUILD_OUTPUT_DIR"))))
        bundle = working / "catalog"
        shutil.copytree(self.bundle, bundle)
        manifest = bundle / "manifest.json"
        data = json.loads(manifest.read_text())
        original_url = data["mf2_packs"]["en"]["url"]
        for url in ("../en.mf2pack", str(self.bundle / original_url), "packs/../en.mf2pack"):
            with self.subTest(url=url), self.assertRaises(InvalidBundleError):
                data["mf2_packs"]["en"]["url"] = url
                manifest.write_text(json.dumps(data))
                Catalog.load(bundle)
        data["mf2_packs"]["en"]["url"] = original_url
        manifest.write_text(json.dumps(data))
        pack = bundle / original_url
        pack.unlink()
        pack.symlink_to(self.bundle / original_url)
        with self.assertRaises(InvalidBundleError):
            Catalog.load(bundle)
        pack.unlink()
        pack.write_bytes(b"broken")
        with self.assertRaises(InvalidBundleError):
            Catalog.load(bundle)
