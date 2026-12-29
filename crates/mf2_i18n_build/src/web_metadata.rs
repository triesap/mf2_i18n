use serde::{Deserialize, Serialize};

use crate::message_metadata::{
    MessageArg, MessageMetadata, MessageMetadataError, collect_message_metadata, infer_message_args,
};
use crate::model::ArgType;
use crate::parser::{Message, Segment, parse_message};
use crate::project_catalogs::ProjectCatalog;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "dto-bindgen", derive(dto_bindgen::Dto))]
pub struct WebMessageMetadata {
    pub id: String,
    pub namespace: String,
    pub message_path: String,
    pub args: Vec<WebMessageArg>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "dto-bindgen", derive(dto_bindgen::Dto))]
#[serde(rename_all = "kebab-case")]
pub enum HybridMessageDelivery {
    StaticJson,
    Runtime,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "dto-bindgen", derive(dto_bindgen::Dto))]
pub struct HybridMessageRoute {
    pub id: String,
    pub namespace: String,
    pub message_path: String,
    pub delivery: HybridMessageDelivery,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "dto-bindgen", derive(dto_bindgen::Dto))]
pub struct HybridMessagePlan {
    pub static_messages: Vec<HybridMessageRoute>,
    pub runtime_messages: Vec<HybridMessageRoute>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "dto-bindgen", derive(dto_bindgen::Dto))]
pub struct WebMessageArg {
    pub name: String,
    #[serde(rename = "type")]
    pub arg_type: ArgType,
    pub required: bool,
}

pub type WebMessageMetadataError = MessageMetadataError;

impl From<MessageArg> for WebMessageArg {
    fn from(value: MessageArg) -> Self {
        Self {
            name: value.name,
            arg_type: value.arg_type,
            required: value.required,
        }
    }
}

impl From<MessageMetadata> for WebMessageMetadata {
    fn from(value: MessageMetadata) -> Self {
        Self {
            id: value.id,
            namespace: value.namespace,
            message_path: value.message_path,
            args: value.args.into_iter().map(WebMessageArg::from).collect(),
        }
    }
}

pub fn collect_web_message_metadata(
    locale: &str,
    catalog: &ProjectCatalog,
    namespace_filter: Option<&[String]>,
) -> Result<Vec<WebMessageMetadata>, WebMessageMetadataError> {
    collect_message_metadata(locale, catalog, namespace_filter)
        .map(|metadata| metadata.into_iter().map(WebMessageMetadata::from).collect())
}

pub fn infer_web_message_args(message: &Message) -> Vec<WebMessageArg> {
    infer_message_args(message)
        .into_iter()
        .map(WebMessageArg::from)
        .collect()
}

pub fn classify_hybrid_messages(
    locale: &str,
    catalog: &ProjectCatalog,
    namespace_filter: Option<&[String]>,
) -> Result<HybridMessagePlan, WebMessageMetadataError> {
    let mut static_messages = Vec::new();
    let mut runtime_messages = Vec::new();

    for message in catalog.values() {
        if namespace_filter.is_some_and(|values| !values.contains(&message.namespace)) {
            continue;
        }
        let parsed =
            parse_message(&message.value).map_err(|error| MessageMetadataError::Parse {
                locale: locale.to_owned(),
                key: message.qualified_key.clone(),
                message: error.message,
                line: error.span.line,
                column: error.span.column,
            })?;
        let delivery = hybrid_delivery_for_message(&parsed);
        let route = HybridMessageRoute {
            id: message.qualified_key.clone(),
            namespace: message.namespace.clone(),
            message_path: message.message_path.clone(),
            delivery,
        };
        match delivery {
            HybridMessageDelivery::StaticJson => static_messages.push(route),
            HybridMessageDelivery::Runtime => runtime_messages.push(route),
        }
    }

    Ok(HybridMessagePlan {
        static_messages,
        runtime_messages,
    })
}

pub fn render_web_typescript_metadata_types(
    default_locale: &str,
    supported_locales: &[String],
    namespaces: &[String],
    message_metadata: &[WebMessageMetadata],
) -> String {
    let catalog_types = render_web_typescript_catalog_types(
        default_locale,
        supported_locales,
        namespaces,
        message_metadata.iter().map(|message| message.id.as_str()),
    );
    let message_args = if message_metadata.is_empty() {
        "Record<never, never>".to_string()
    } else {
        let entries = message_metadata
            .iter()
            .map(|message| {
                format!(
                    "  {}: {};",
                    json_string(&message.id),
                    render_message_args_type(&message.args)
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        format!("{{\n{entries}\n}}")
    };

    format!(
        "{catalog_types}export type MessageArgsById = {};\nexport type ArgsFor<TMessageId extends MessageId> = MessageArgsById[TMessageId];\nexport type Mf2DateTimeArg = {{ readonly type: \"datetime\"; readonly unixMilliseconds: number; readonly unixSeconds?: never }} | {{ readonly type: \"datetime\"; readonly unixSeconds: number; readonly unixMilliseconds?: never }};\nexport type Mf2CurrencyArg = {{ readonly type: \"currency\"; readonly value: number; readonly code: string }};\nexport type Mf2RuntimeArg = string | number | boolean | Mf2DateTimeArg | Mf2CurrencyArg;\n",
        message_args,
    )
}

pub(crate) fn render_web_typescript_catalog_types<'a>(
    default_locale: &str,
    supported_locales: &[String],
    namespaces: &[String],
    ids: impl Iterator<Item = &'a str>,
) -> String {
    let ids = ids
        .map(|id| format!("  | {}", json_string(id)))
        .collect::<Vec<_>>();
    let message_ids = if ids.is_empty() {
        "never".to_owned()
    } else {
        ids.join("\n")
    };
    format!(
        "export const DEFAULT_LOCALE = {} as const;\nexport const SUPPORTED_LOCALES = [{}] as const;\nexport type Locale = typeof SUPPORTED_LOCALES[number];\nexport const MESSAGE_NAMESPACES = [{}] as const;\nexport type Namespace = typeof MESSAGE_NAMESPACES[number];\nexport type MessageId =\n{};\n",
        json_string(default_locale),
        render_string_array(supported_locales),
        render_string_array(namespaces),
        message_ids,
    )
}

fn hybrid_delivery_for_message(message: &Message) -> HybridMessageDelivery {
    if message
        .segments
        .iter()
        .all(|segment| matches!(segment, Segment::Text { .. }))
    {
        HybridMessageDelivery::StaticJson
    } else {
        HybridMessageDelivery::Runtime
    }
}

fn render_message_args_type(args: &[WebMessageArg]) -> String {
    if args.is_empty() {
        "undefined".to_string()
    } else {
        let entries = args
            .iter()
            .map(|arg| {
                format!(
                    "    readonly {}: {};",
                    json_string(&arg.name),
                    render_arg_type(&arg.arg_type)
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        format!("{{\n{entries}\n  }}")
    }
}

fn render_arg_type(arg_type: &ArgType) -> &'static str {
    match arg_type {
        ArgType::String => "string",
        ArgType::Number => "number",
        ArgType::Bool => "boolean",
        ArgType::DateTime => "Mf2DateTimeArg",
        ArgType::Unit => "never",
        ArgType::Currency => "Mf2CurrencyArg",
        ArgType::Any => "Mf2RuntimeArg",
    }
}

fn render_string_array(values: &[String]) -> String {
    values
        .iter()
        .map(|value| json_string(value))
        .collect::<Vec<_>>()
        .join(", ")
}

fn json_string(value: &str) -> String {
    serde_json::to_string(value).expect("string serialization should not fail")
}

#[cfg(test)]
mod tests {
    use super::{
        HybridMessageDelivery, classify_hybrid_messages, collect_web_message_metadata,
        infer_web_message_args,
    };
    use crate::model::ArgType;
    use crate::parser::parse_message;
    use crate::project_catalogs::{ProjectCatalog, ProjectCatalogMessage};
    use std::collections::BTreeMap;
    use std::path::PathBuf;

    #[test]
    fn infers_arguments_from_variables_formatters_and_selects() {
        let message = parse_message(
            "Hello { $name }. { $count :plural -> [one] {{ $count :number } item} *[other] {{ $count :number } items} } on { $when :datetime }",
        )
        .expect("parse");

        let args = infer_web_message_args(&message);

        assert_eq!(args.len(), 3);
        assert_eq!(args[0].name, "count");
        assert_eq!(args[0].arg_type, ArgType::Number);
        assert_eq!(args[1].name, "name");
        assert_eq!(args[1].arg_type, ArgType::String);
        assert_eq!(args[2].name, "when");
        assert_eq!(args[2].arg_type, ArgType::DateTime);
    }

    #[test]
    fn collects_metadata_from_default_catalog() {
        let mut catalog = ProjectCatalog::new();
        catalog.insert(
            "common.home.title".to_string(),
            ProjectCatalogMessage {
                namespace: "common".to_string(),
                message_path: "home.title".to_string(),
                qualified_key: "common.home.title".to_string(),
                value: "Hi { $name }".to_string(),
                source_path: PathBuf::from("locales/en/common.mf2"),
                line: Some(1),
            },
        );
        catalog.insert(
            "docs.hidden".to_string(),
            ProjectCatalogMessage {
                namespace: "docs".to_string(),
                message_path: "hidden".to_string(),
                qualified_key: "docs.hidden".to_string(),
                value: "Hidden".to_string(),
                source_path: PathBuf::from("locales/en/docs.mf2"),
                line: Some(1),
            },
        );

        let metadata = collect_web_message_metadata("en", &catalog, Some(&["common".to_string()]))
            .expect("metadata");

        assert_eq!(metadata.len(), 1);
        assert_eq!(metadata[0].id, "common.home.title");
        assert_eq!(metadata[0].args[0].name, "name");
    }

    #[test]
    fn conflicting_inferences_become_any() {
        let message = parse_message("{ $value } { $value :number }").expect("parse");
        let args = infer_web_message_args(&message);

        assert_eq!(args.len(), 1);
        assert_eq!(args[0].name, "value");
        assert_eq!(args[0].arg_type, ArgType::Any);
    }

    #[test]
    fn metadata_parse_errors_include_locale_and_key() {
        let mut catalog = BTreeMap::new();
        catalog.insert(
            "common.bad".to_string(),
            ProjectCatalogMessage {
                namespace: "common".to_string(),
                message_path: "bad".to_string(),
                qualified_key: "common.bad".to_string(),
                value: "{ $name ".to_string(),
                source_path: PathBuf::from("locales/en/common.mf2"),
                line: Some(1),
            },
        );

        let err = collect_web_message_metadata("en", &catalog, None).expect_err("parse error");
        assert!(err.to_string().contains("locale en key common.bad"));
    }

    #[test]
    fn renders_typescript_metadata_contract() {
        let metadata = vec![super::WebMessageMetadata {
            id: "common.count".to_string(),
            namespace: "common".to_string(),
            message_path: "count".to_string(),
            args: [
                ("count", ArgType::Number),
                ("instant", ArgType::DateTime),
                ("amount", ArgType::Currency),
                ("unit", ArgType::Unit),
            ]
            .into_iter()
            .map(|(name, arg_type)| super::WebMessageArg {
                name: name.to_string(),
                arg_type,
                required: true,
            })
            .collect(),
        }];

        let types = super::render_web_typescript_metadata_types(
            "en",
            &["en".to_string(), "es".to_string()],
            &["common".to_string()],
            &metadata,
        );

        assert!(types.contains("export type MessageId"));
        assert!(types.contains("\"common.count\""));
        assert!(types.contains("readonly \"count\": number"));
        assert!(types.contains("readonly \"instant\": Mf2DateTimeArg"));
        assert!(types.contains("readonly \"amount\": Mf2CurrencyArg"));
        assert!(types.contains("readonly \"unit\": never"));
    }

    #[test]
    fn classifies_hybrid_static_and_runtime_messages() {
        let mut catalog = ProjectCatalog::new();
        catalog.insert(
            "common.title".to_string(),
            ProjectCatalogMessage {
                namespace: "common".to_string(),
                message_path: "title".to_string(),
                qualified_key: "common.title".to_string(),
                value: "Welcome".to_string(),
                source_path: PathBuf::from("locales/en/common.mf2"),
                line: Some(1),
            },
        );
        catalog.insert(
            "common.count".to_string(),
            ProjectCatalogMessage {
                namespace: "common".to_string(),
                message_path: "count".to_string(),
                qualified_key: "common.count".to_string(),
                value: "{ $count :plural -> [one] {One item} *[other] {{ $count :number } items} }"
                    .to_string(),
                source_path: PathBuf::from("locales/en/common.mf2"),
                line: Some(2),
            },
        );
        catalog.insert(
            "docs.hidden".to_string(),
            ProjectCatalogMessage {
                namespace: "docs".to_string(),
                message_path: "hidden".to_string(),
                qualified_key: "docs.hidden".to_string(),
                value: "Hidden".to_string(),
                source_path: PathBuf::from("locales/en/docs.mf2"),
                line: Some(1),
            },
        );

        let plan =
            classify_hybrid_messages("en", &catalog, Some(&["common".to_string()])).expect("plan");

        assert_eq!(plan.static_messages.len(), 1);
        assert_eq!(plan.static_messages[0].id, "common.title");
        assert_eq!(
            plan.static_messages[0].delivery,
            HybridMessageDelivery::StaticJson
        );
        assert_eq!(plan.runtime_messages.len(), 1);
        assert_eq!(plan.runtime_messages[0].id, "common.count");
        assert_eq!(
            plan.runtime_messages[0].delivery,
            HybridMessageDelivery::Runtime
        );
    }

    #[test]
    fn constant_number_expression_requires_runtime_without_caller_arguments() {
        let mut catalog = ProjectCatalog::new();
        catalog.insert(
            "demo.constant".into(),
            ProjectCatalogMessage {
                namespace: "demo".into(),
                message_path: "constant".into(),
                qualified_key: "demo.constant".into(),
                value: "{ 1 :number }".into(),
                source_path: PathBuf::from("demo.json"),
                line: None,
            },
        );
        let plan = classify_hybrid_messages("en", &catalog, None).expect("plan");
        assert!(plan.static_messages.is_empty());
        assert_eq!(plan.runtime_messages[0].id, "demo.constant");
        let metadata = collect_web_message_metadata("en", &catalog, None).expect("metadata");
        assert!(metadata[0].args.is_empty());
        let program = crate::compiler::compile_message(&parse_message("{ 1 :number }").unwrap())
            .unwrap()
            .program;
        assert_eq!(program.number_pool, [1.0]);
        assert!(matches!(
            program.opcodes[1],
            mf2_i18n_core::Opcode::CallFmt { .. }
        ));
    }
}
