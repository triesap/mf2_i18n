#![forbid(unsafe_code)]

#[cfg(feature = "build")]
pub use mf2_i18n_build::{
    BuildIoError, CargoNativeModuleBuildOptions, CompileError, Diagnostic, DiagnosticReport,
    DiagnosticSeverity, DocusaurusWebBuildError, DocusaurusWebBuildOptions,
    DocusaurusWebBuildOutput, GeneratedKeyError, GeneratedMessageKey, HybridMessageDelivery,
    HybridMessagePlan, HybridMessageRoute, HybridWebAssets, HybridWebBuildError,
    HybridWebBuildOptions, HybridWebBuildOutput, LeptosConfig, LeptosTargetBuildError,
    LeptosTargetBuildOptions, LeptosTargetBuildOutput, LeptosTargetConfig, MessageArg,
    MessageMetadata, MessageMetadataError, NativeConfig, NativeModuleBuildError,
    NativeModuleBuildOptions, NativeModuleBuildOutput, NativeTargetConfig, PROJECT_CONFIG_VERSION,
    PlainJsonWebBuildError, PlainJsonWebBuildOptions, PlainJsonWebBuildOutput, PlatformBundle,
    PlatformBundleError, PlatformBundleManifest, PlatformPack, ProjectCatalog, ProjectCatalogError,
    ProjectCatalogLoad, ProjectCatalogLoadOptions, ProjectCatalogMessage, ProjectConfig,
    ProjectConfigError, ProjectError, ProjectLayout, ProjectRuntimeBuildOptions,
    ProjectRuntimeBuildOutput, ProjectTargetConfig, RuntimeWebAssets, RuntimeWebBuildError,
    RuntimeWebBuildOptions, RuntimeWebBuildOutput, RuntimeWebPackAsset, SourceConfig, SourceLayout,
    WEB_ARTIFACT_MANIFEST_FILE, WEB_ARTIFACT_MANIFEST_SCHEMA, WebArtifactError, WebArtifactFile,
    WebArtifactManifest, WebArtifactManifestFile, WebArtifactManifestInput,
    WebArtifactWriteOptions, WebArtifactWriteOutput, WebConfig, WebFramework, WebJsonExportError,
    WebJsonExportOptions, WebJsonExportOutput, WebJsonMessageFile, WebJsonMode,
    WebJsonModeParseError, WebJsonUnsupportedKind, WebMessageArg, WebMessageMetadata,
    WebMessageMetadataError, WebPreset, WebStalePolicy, WebTargetConfig, WebTargetConfigError,
    WebTargetMode, build_docusaurus_web_target, build_generated_message_keys,
    build_hybrid_web_target, build_leptos_target, build_literal_vite_target, build_native_module,
    build_native_module_for_cargo, build_plain_json_web_target, build_project_runtime_artifacts,
    build_runtime_web_target, classify_hybrid_messages, collect_message_metadata,
    collect_web_message_metadata, export_web_json, infer_message_args, infer_web_message_args,
    load_platform_bundle_manifest, load_project_catalogs, load_project_catalogs_with_options,
    load_project_config, load_project_config_or_default, message_key_variant,
    render_web_typescript_metadata_types, resolve_config_relative_path, rust_value_identifier,
    variant_function_suffix, write_platform_bundle_manifest, write_web_artifacts,
};
pub use mf2_i18n_core::{
    ArgType, Args, CoreError, CoreResult, DateTimeValue, FormatBackend, FormatterId,
    FormatterOption, FormatterOptionValue, I18nMessageKey, LanguageTag, MessageId,
    NegotiationResult, NegotiationTrace, PackKind, PluralCategory, RichTextMessage, RichTextPart,
    Value, negotiate_lookup, negotiate_lookup_with_trace,
};
#[cfg(feature = "embedded")]
pub use mf2_i18n_embedded::{EmbeddedPack, EmbeddedRuntime};
#[cfg(feature = "native")]
pub use mf2_i18n_native::{
    NativeError, NativeLocalizer, NativeResult, NativeRuntime, define_i18n_module,
};
#[cfg(feature = "runtime")]
pub use mf2_i18n_runtime::{
    BatchFormatError, BatchFormatter, BatchRequest, BatchValue, IdMap, Manifest, ManifestSigning,
    PackEntry, Runtime, RuntimeError, RuntimeParts, RuntimeResult, load_id_map, load_manifest,
    parse_sha256, parse_sha256_literal, verify_manifest_signature,
};
#[cfg(feature = "std_backend")]
pub use mf2_i18n_std::{StdFormatBackend, StdFormatError, StdFormatResolution};

#[cfg(feature = "build")]
pub mod build {
    pub use mf2_i18n_build::*;
}

#[cfg(feature = "embedded")]
pub mod embedded {
    pub use mf2_i18n_embedded::*;
}

#[cfg(feature = "leptos")]
pub mod leptos {
    pub use mf2_i18n_leptos::*;
}

#[cfg(feature = "native")]
pub mod native {
    pub use mf2_i18n_native::*;
}

#[cfg(feature = "runtime")]
pub mod runtime {
    pub use mf2_i18n_runtime::*;
}

#[cfg(feature = "std_backend")]
pub mod std_backend {
    pub use mf2_i18n_std::*;
}
