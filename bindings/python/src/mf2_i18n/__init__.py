"""Python interface to the compiled MessageFormat 2 runtime."""

from ._native import (
    Catalog as Catalog,
    InvalidArgumentError as InvalidArgumentError,
    InvalidBundleError as InvalidBundleError,
    MissingMessageError as MissingMessageError,
    UnsupportedLocaleError as UnsupportedLocaleError,
)
