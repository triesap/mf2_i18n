use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use mf2_i18n_core::LanguageTag;

use crate::{Runtime, RuntimeError, RuntimeParts, RuntimeResult, load_manifest};

impl Runtime {
    /// Load an immutable local bundle produced by the native catalog builder.
    ///
    /// Only the native artifact layout is accepted. Every member is checked for
    /// containment before reading. The caller must keep the directory stable
    /// while it is being loaded.
    pub fn load_bundle(directory: &Path) -> RuntimeResult<Self> {
        let root = directory.canonicalize()?;
        let manifest = load_manifest(&bundle_file(&root, "manifest.json")?)?;
        let id_map = fs::read(bundle_file(&root, "id-map.json")?)?;
        let mut packs = BTreeMap::new();

        for (locale, entry) in &manifest.mf2_packs {
            LanguageTag::parse(locale)?;
            let relative = format!("packs/{locale}.mf2pack");
            if entry.url != relative {
                return Err(RuntimeError::InvalidManifest(format!(
                    "invalid local pack location for locale {locale}"
                )));
            }
            let path = bundle_file(&root, &relative)?;
            if fs::metadata(&path)?.len() != entry.size {
                return Err(RuntimeError::PackSizeMismatch(locale.clone()));
            }
            packs.insert(locale.clone(), fs::read(path)?);
        }
        Self::from_parts(RuntimeParts::new(manifest, id_map, packs))
    }
}

fn bundle_file(root: &Path, relative: &str) -> RuntimeResult<PathBuf> {
    let path = root.join(relative).canonicalize()?;
    if !path.starts_with(root) || !path.is_file() {
        return Err(RuntimeError::InvalidManifest(
            "bundle member must be a contained regular file".to_owned(),
        ));
    }
    Ok(path)
}
