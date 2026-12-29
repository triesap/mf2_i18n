use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};

use mf2_i18n_core::LanguageTag;
use serde::Deserialize;
use serde_json::json;
use thiserror::Error;

use crate::config::{ViteDelivery, ViteLocale, ViteProfile, WritingDirection};
use crate::manifest::sha256_hex;
use crate::project::resolve_config_relative_path;
use crate::web::{WebArtifactError, WebArtifactFile};
use crate::web_metadata::{HybridMessagePlan, HybridMessageRoute};
use crate::web_runtime::RuntimeWebAssets;

const ABI: u32 = 1;
const VERSION: &str = env!("CARGO_PKG_VERSION");
const COMPILER_REVISION: Option<&str> = option_env!("MF2_I18N_WEB_REVISION");
const ARTIFACT_MANIFEST: &str = "runtime-artifact.json";
const LITERAL_MEMBERS: &[&str] = &[
    "runtime/conformance.d.ts",
    "runtime/conformance.js",
    "runtime/locales.d.ts",
    "runtime/locales.js",
    "runtime/messages.d.ts",
    "runtime/messages.js",
];
const FORMATTER_MEMBERS: &[&str] = &[
    "runtime/assets.d.ts",
    "runtime/assets.js",
    "runtime/prepare.d.ts",
    "runtime/prepare.js",
    "wasm/mf2_i18n_wasm.d.ts",
    "wasm/mf2_i18n_wasm.js",
    "wasm/mf2_i18n_wasm_bg.wasm",
    "wasm/mf2_i18n_wasm_bg.wasm.d.ts",
];

#[derive(Debug, Error)]
pub enum ViteProfileError {
    #[error("invalid MF2 Vite profile: {0}")]
    Config(String),
    #[error("invalid MF2 runtime artifact {path}: {message}")]
    Artifact { path: PathBuf, message: String },
    #[error(
        "MF2 compiler has no web revision; build it with MF2_I18N_WEB_REVISION set to the producer source commit"
    )]
    UnpinnedCompiler,
    #[error(transparent)]
    Output(#[from] WebArtifactError),
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RuntimeArtifact {
    #[serde(default)]
    kind: ViteDelivery,
    abi: u32,
    version: String,
    revision: String,
    files: BTreeMap<String, String>,
}

pub(crate) fn load_vite_artifact(
    config_path: &Path,
    profile: &ViteProfile,
) -> Result<Vec<WebArtifactFile>, ViteProfileError> {
    let revision = COMPILER_REVISION
        .filter(|revision| {
            revision.len() == 40 && revision.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
        .ok_or(ViteProfileError::UnpinnedCompiler)?;
    let root = resolve_config_relative_path(config_path, &profile.runtime_artifact);
    let error = |path: &Path, message: String| ViteProfileError::Artifact {
        path: path.into(),
        message,
    };
    let read = |name: &str| {
        let path = root.join(name);
        let result = (|| {
            if !root.symlink_metadata()?.is_dir()
                || !path.symlink_metadata()?.is_file()
                || !path
                    .parent()
                    .expect("artifact parent")
                    .symlink_metadata()?
                    .is_dir()
            {
                return Err(std::io::Error::other("expected regular artifact file"));
            }
            fs::read(&path)
        })();
        result.map_err(|source| error(&path, source.to_string()))
    };
    let manifest_bytes = read(ARTIFACT_MANIFEST)?;
    let artifact: RuntimeArtifact = serde_json::from_slice(&manifest_bytes)
        .map_err(|source| error(&root.join(ARTIFACT_MANIFEST), source.to_string()))?;
    if artifact.abi != ABI || artifact.version != VERSION || artifact.revision != revision {
        return Err(error(
            &root,
            format!(
                "expected compiler version {VERSION}, ABI {ABI}, revision {revision}; found version {}, ABI {}, revision {}",
                artifact.version, artifact.abi, artifact.revision
            ),
        ));
    }
    if artifact.kind != profile.delivery {
        return Err(error(
            &root,
            format!(
                "expected {:?} artifacts, found {:?}",
                profile.delivery, artifact.kind
            ),
        ));
    }
    let members = LITERAL_MEMBERS
        .iter()
        .copied()
        .chain(
            FORMATTER_MEMBERS
                .iter()
                .copied()
                .filter(|_| profile.delivery == ViteDelivery::Hybrid),
        )
        .collect::<BTreeSet<_>>();
    if !members
        .iter()
        .copied()
        .eq(artifact.files.keys().map(String::as_str))
    {
        return Err(error(
            &root,
            "runtime manifest has incorrect file membership".into(),
        ));
    }
    let mut files = Vec::with_capacity(members.len() + 1);
    for name in members {
        let bytes = read(name)?;
        if artifact.files[name] != sha256_hex(&bytes) {
            return Err(error(&root.join(name), "SHA-256 mismatch".into()));
        }
        files.push(WebArtifactFile::new(name, bytes)?);
    }
    files.push(WebArtifactFile::new(ARTIFACT_MANIFEST, manifest_bytes)?);
    let paths = files
        .iter()
        .map(WebArtifactFile::relative_path)
        .collect::<BTreeSet<_>>();
    verify_artifact_members(&root, Path::new(""), &paths)?;
    Ok(files)
}

fn verify_artifact_members(
    root: &Path,
    relative: &Path,
    paths: &BTreeSet<&Path>,
) -> Result<(), ViteProfileError> {
    let directory = root.join(relative);
    let io = |error: std::io::Error| ViteProfileError::Artifact {
        path: directory.clone(),
        message: error.to_string(),
    };
    for entry in fs::read_dir(&directory).map_err(io)? {
        let entry = entry.map_err(io)?;
        let member = relative.join(entry.file_name());
        let kind = entry.file_type().map_err(io)?;
        if kind.is_dir() && paths.iter().any(|path| path.starts_with(&member)) {
            verify_artifact_members(root, &member, paths)?;
        } else if !kind.is_file() || !paths.contains(member.as_path()) {
            return Err(ViteProfileError::Artifact {
                path: entry.path(),
                message: "unexpected runtime artifact member".into(),
            });
        }
    }
    Ok(())
}

pub fn check_vite_runtime(
    config_path: &Path,
    profile: &ViteProfile,
) -> Result<(), ViteProfileError> {
    load_vite_artifact(config_path, profile).map(|_| ())
}

pub(crate) fn locale_order(
    profile: &ViteProfile,
    selected: &[String],
    default_locale: &str,
) -> Result<(Vec<String>, BTreeMap<String, ViteLocale>), ViteProfileError> {
    let mut canonical = BTreeSet::new();
    for locale in selected {
        let safe = locale.trim() == locale
            && locale.split('-').all(|part| {
                (1..=8).contains(&part.len())
                    && part.bytes().all(|byte| byte.is_ascii_alphanumeric())
            });
        let tag = LanguageTag::parse(locale)
            .ok()
            .filter(|_| safe)
            .ok_or_else(|| ViteProfileError::Config(format!("invalid locale tag {locale:?}")))?;
        if !canonical.insert(tag.normalized().to_owned()) {
            return Err(ViteProfileError::Config(format!(
                "duplicate normalized locale {locale}"
            )));
        }
    }
    if !selected.iter().any(|locale| locale == default_locale) {
        return Err(ViteProfileError::Config(format!(
            "selected locales must include default {default_locale}"
        )));
    }
    let order = if profile.locale_order.is_empty() {
        selected
    } else {
        &profile.locale_order
    };
    if order.len() != selected.len()
        || order.iter().collect::<BTreeSet<_>>() != selected.iter().collect()
    {
        return Err(ViteProfileError::Config(
            "locale_order must contain each selected catalog locale exactly once".into(),
        ));
    }
    for (tag, definition) in &profile.locale {
        if !selected.contains(tag) || definition.name.trim().is_empty() {
            return Err(ViteProfileError::Config(format!(
                "unexpected locale metadata or empty display name for {tag}"
            )));
        }
    }
    let definitions = order
        .iter()
        .map(|tag| {
            let definition = profile
                .locale
                .get(tag)
                .cloned()
                .unwrap_or_else(|| ViteLocale {
                    name: tag.clone(),
                    direction: WritingDirection::Ltr,
                });
            (tag.clone(), definition)
        })
        .collect();
    Ok((order.to_vec(), definitions))
}

pub(crate) fn append_bindings(
    files: &mut Vec<WebArtifactFile>,
    plan: &HybridMessagePlan,
    assets: Option<&RuntimeWebAssets>,
    order: &[String],
    definitions: &BTreeMap<String, ViteLocale>,
) -> Result<(), ViteProfileError> {
    let mut routes = String::new();
    for route in plan.static_messages.iter().chain(&plan.runtime_messages) {
        render_route(&mut routes, route);
    }
    push(
        files,
        "routes.ts",
        format!("export const routes = {{\n{routes}}} as const;\n"),
    )?;
    push(
        files,
        "locales.ts",
        format!(
            "import {{ createLocales }} from './runtime/locales.js';\n\
         import {{ DEFAULT_LOCALE, SUPPORTED_LOCALES }} from './types';\n\
         export type {{ Locale }} from './types';\n\
         export const localeRegistry = {} as const;\n\
         export const {{ locales, defaultLocale, isLocale, negotiateLocale, acceptLanguage, documentAttributes }} =\n\
         \x20 createLocales(SUPPORTED_LOCALES, DEFAULT_LOCALE, localeRegistry);\n",
            json!(definitions)
        ),
    )?;

    let mut literal_loaders = BTreeMap::<&str, Vec<String>>::new();
    for file in files.iter() {
        let Ok(relative) = file.relative_path().strip_prefix("messages") else {
            continue;
        };
        let (Some(locale), Some(namespace)) = (
            relative.parent().and_then(Path::to_str),
            relative.file_stem().and_then(|name| name.to_str()),
        ) else {
            continue;
        };
        if !order.iter().any(|tag| tag == locale) || relative.components().count() != 2 {
            return Err(ViteProfileError::Config(format!(
                "unexpected literal path {}",
                relative.display()
            )));
        }
        let path = format!("./{}", file.relative_path().display());
        let import_json = format!("() => import({}).then(m => m.default)", json!(path));
        let load = if assets.is_none() {
            format!(
                "import.meta.env.SSR ? {import_json} : () => import({}).then(m => fetchLiteralAsset(m.default))",
                json!(format!("{path}?url&no-inline"))
            )
        } else {
            import_json
        };
        literal_loaders
            .entry(locale)
            .or_default()
            .push(format!("[{}]: {load}", json!(namespace)));
    }
    let loaders = literal_loaders
        .into_iter()
        .map(|(locale, imports)| format!("[{}]: {{ {} }}", json!(locale), imports.join(", ")))
        .collect::<Vec<_>>()
        .join(",\n  ");
    push(
        files,
        "literals.ts",
        format!(
            "import {{ createMessages{} }} from './runtime/messages.js';\n\
         import type {{ IdIn, LiteralId }} from './runtime/messages.js';\n\
         import {{ SUPPORTED_LOCALES, MESSAGE_NAMESPACES }} from './types';\n\
         import type {{ Namespace }} from './types';\n\
         import {{ routes }} from './routes';\n\
         export const messages = createMessages(SUPPORTED_LOCALES, MESSAGE_NAMESPACES, routes, {{\n  {loaders}\n}});\n\
         export const {{ loadLiterals }} = messages;\n\
         export type LiteralMessageId = LiteralId<typeof routes>;\n\
         export type LiteralMessageIdIn<N extends Namespace> = LiteralMessageId & IdIn<typeof routes, N>;\n",
            if assets.is_none() {
                ", fetchLiteralAsset"
            } else {
                ""
            },
        ),
    )?;

    if let Some(assets) = assets {
        append_formatter_bindings(files, assets)?;
    } else {
        push(
            files,
            "vite-env.d.ts",
            "interface ImportMetaEnv { readonly SSR: boolean }\n\
            interface ImportMeta { readonly env: ImportMetaEnv }\n\
            declare module '*?url&no-inline' { const url: string; export default url; }\n"
                .into(),
        )?;
    }
    Ok(append_package_bindings(files, assets.is_some())?)
}

fn append_formatter_bindings(
    files: &mut Vec<WebArtifactFile>,
    assets: &RuntimeWebAssets,
) -> Result<(), ViteProfileError> {
    let packs = assets
        .packs
        .iter()
        .map(|pack| {
            pack.parent.as_ref().map_or_else(
                || json!({"locale": pack.locale}),
                |parent| json!({"locale": pack.locale, "parent": parent}),
            )
        })
        .collect::<Vec<_>>();
    for pack in &assets.packs {
        let mut visited = BTreeSet::new();
        let mut current = Some(pack.locale.as_str());
        while let Some(locale) = current {
            if !visited.insert(locale) {
                return Err(ViteProfileError::Config(format!(
                    "cyclic pack chain for {}",
                    pack.locale
                )));
            }
            let part = assets
                .packs
                .iter()
                .find(|part| part.locale == locale)
                .ok_or_else(|| {
                    ViteProfileError::Config(format!(
                        "pack for {} requires selected parent {locale}",
                        pack.locale
                    ))
                })?;
            current = part.parent.as_deref();
        }
    }
    for (entry, query, reader) in [
        ("server.ts", "?url&inline", "inlineBytes"),
        ("browser.ts", "?url&no-inline", "fetchBytes"),
    ] {
        let mut imports = String::new();
        for pack in &assets.packs {
            writeln!(
                imports,
                "  [{}]: () => import({}).then(m => m.default),",
                json!(pack.locale),
                json!(format!("./{}{query}", pack.url))
            )
            .expect("write String");
        }
        push(
            files,
            entry,
            format!(
                "import {{ createRuntimeLoader, {reader} }} from './runtime/assets.js';\n\
             import {{ createPreparation }} from './runtime/prepare.js';\n\
             import {{ messages }} from './literals';\n\
             import metadata from './metadata.json';\n\
             import type {{ Locale, Namespace, MessageArgsById }} from './types';\n\
             import type {{ routes }} from './routes';\n\
             const load = createRuntimeLoader<Locale>({} as const, {{\n{imports}}}, {reader}, async () => {{\n\
             \x20 const [wasm, asset] = await Promise.all([\n\
             \x20   import('./wasm/mf2_i18n_wasm.js'),\n\
             \x20   import('./wasm/mf2_i18n_wasm_bg.wasm{query}'),\n\
             \x20 ]);\n\
             \x20 await wasm.default({{ module_or_path: await {reader}(asset.default) }});\n\
             \x20 return wasm.Mf2Runtime;\n\
             }}, () => import('./manifest.json?raw').then(m => m.default),\n\
             () => import('./id-map.json?raw').then(m => m.default));\n\
             export const prepare = createPreparation<Locale, Namespace, typeof routes, MessageArgsById>(messages, load, metadata);\n",
                json!(packs)
            ),
        )?;
    }
    push(
        files,
        "vite-env.d.ts",
        "declare module '*?url&inline' { const url: string; export default url; }\n\
        declare module '*?url&no-inline' { const url: string; export default url; }\n\
        declare module '*?raw' { const text: string; export default text; }\n"
            .into(),
    )?;
    Ok(())
}

fn append_package_bindings(
    files: &mut Vec<WebArtifactFile>,
    formatter: bool,
) -> Result<(), WebArtifactError> {
    push(
        files,
        "conformance.ts",
        "import { checkCatalog } from './runtime/conformance.js';\n\
        import { SUPPORTED_LOCALES } from './types';\n\
        import { loadLiterals } from './literals';\n\
        import { routes } from './routes';\n\
        export const inventory = { locales: SUPPORTED_LOCALES, routes } as const;\n\
        export const checkCatalogLiterals = () => checkCatalog(inventory, loadLiterals);\n"
            .into(),
    )?;
    let exports = ["locales", "literals", "types", "conformance"]
        .into_iter()
        .chain(["server", "browser"].into_iter().filter(|_| formatter))
        .map(|entry| (format!("./{entry}"), format!("./{entry}.ts")))
        .collect::<BTreeMap<_, _>>();
    push(
        files,
        "package.json",
        format!(
            "{}\n",
            json!({
                "name": "mf2-vite-catalog",
                "private": true,
                "type": "module",
                "exports": exports,
            })
        ),
    )?;
    Ok(())
}

fn render_route(output: &mut String, route: &HybridMessageRoute) {
    writeln!(
        output,
        "  [{}]: {},",
        json!(route.id),
        json!({
            "namespace": route.namespace,
            "path": route.message_path.split('.').collect::<Vec<_>>(),
            "delivery": route.delivery
        })
    )
    .expect("write String");
}

fn push(
    files: &mut Vec<WebArtifactFile>,
    path: &str,
    contents: String,
) -> Result<(), WebArtifactError> {
    files.push(WebArtifactFile::new(path, contents.into_bytes())?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::locale_order;
    use crate::config::ViteProfile;

    #[test]
    fn literal_bindings_keep_routes_without_formatter_exports() {
        let route = |name: &str, delivery| super::HybridMessageRoute {
            id: format!("demo.{name}"),
            namespace: "demo".into(),
            message_path: name.into(),
            delivery,
        };
        use crate::web_metadata::HybridMessageDelivery::{Runtime, StaticJson};
        let plan = super::HybridMessagePlan {
            static_messages: vec![route("label", StaticJson)],
            runtime_messages: vec![route("greeting", Runtime)],
        };
        let mut files =
            vec![super::WebArtifactFile::new("messages/en/demo.json", b"{}".to_vec()).unwrap()];
        super::append_bindings(&mut files, &plan, None, &["en".into()], &Default::default())
            .unwrap();
        let content = |path: &str| {
            let file = files
                .iter()
                .find(|file| file.relative_path() == std::path::Path::new(path))
                .unwrap();
            std::str::from_utf8(file.bytes()).unwrap()
        };
        assert!(content("routes.ts").contains("\"demo.greeting\""));
        assert!(content("literals.ts").contains("demo.json?url&no-inline"));
        assert!(content("vite-env.d.ts").starts_with("interface ImportMetaEnv"));
        let manifest: serde_json::Value = serde_json::from_str(content("package.json")).unwrap();
        assert_eq!(manifest["exports"].as_object().unwrap().len(), 4);
        assert!(manifest["exports"].get("./browser").is_none());
        assert!(manifest["exports"].get("./server").is_none());
    }

    #[test]
    fn validates_and_orders_catalog_locales() {
        let profile: ViteProfile = toml::from_str(
            r#"
runtime_artifact = "runtime"
locale_order = ["ar", "en"]
[locale.ar]
name = "العربية"
direction = "rtl"
"#,
        )
        .unwrap();
        let selected = ["en".to_string(), "ar".to_string()];
        let (order, definitions) = locale_order(&profile, &selected, "en").unwrap();
        assert_eq!(order, ["ar", "en"]);
        assert_eq!(definitions["en"].name, "en");
        assert!(locale_order(&profile, &selected, "fr").is_err());
        assert!(locale_order(&profile, &["en".into(), "EN".into()], "en").is_err());
        assert!(locale_order(&profile, &["en".into(), "fr".into()], "en").is_err());
        assert!(
            toml::from_str::<ViteProfile>(
                r#"
runtime_artifact = "runtime"
[locale.en]
name = "English"
direction = "horizontal"
"#
            )
            .is_err()
        );
    }
}
