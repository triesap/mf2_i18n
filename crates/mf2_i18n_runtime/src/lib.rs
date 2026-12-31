#![forbid(unsafe_code)]

mod batch;
mod bundle;
mod error;
mod id_map;
mod loader;
mod manifest;
mod runtime;
mod signing;

pub use crate::batch::{BatchFormatError, BatchFormatter, BatchRequest, BatchValue};
pub use crate::error::{RuntimeError, RuntimeResult};
pub use crate::id_map::IdMap;
pub use crate::loader::{load_id_map, load_manifest, parse_sha256, parse_sha256_literal};
pub use crate::manifest::{Manifest, ManifestSigning, PackEntry};
pub use crate::runtime::{BasicFormatBackend, Runtime, RuntimeParts, UnsupportedFormatBackend};
pub use crate::signing::verify_manifest_signature;
pub use mf2_i18n_std::StdFormatBackend;
