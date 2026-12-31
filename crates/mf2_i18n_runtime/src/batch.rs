use std::collections::BTreeMap;

use mf2_i18n_core::{Args, CatalogChain, Value, execute};
use mf2_i18n_std::StdFormatBackend;
use thiserror::Error;

use crate::IdMap;

/// Scalar arguments shared by native batch consumers.
#[derive(Clone, Debug, PartialEq)]
pub enum BatchValue {
    String(String),
    Boolean(bool),
    Number(f64),
}

/// One ordered request. A message key can occur more than once in a batch.
#[derive(Clone, Debug, PartialEq)]
pub struct BatchRequest {
    pub key: String,
    pub arguments: BTreeMap<String, BatchValue>,
}

/// Stable error categories for native bindings. Request indices are zero-based.
#[derive(Debug, Error, PartialEq, Eq)]
#[non_exhaustive]
pub enum BatchFormatError {
    #[error("locale is not supported by the MF2 bundle")]
    UnsupportedLocale,
    #[error("message key is missing at request {index}")]
    MissingMessage { index: usize },
    #[error("invalid argument or formatting input at request {index}")]
    InvalidArgument { index: usize },
}

/// A locale, formatter backend and catalog chain resolved once from a runtime.
pub struct BatchFormatter<'a> {
    pub(crate) locale: &'a str,
    pub(crate) backend: StdFormatBackend,
    pub(crate) chain: CatalogChain<'a>,
    pub(crate) id_map: &'a IdMap,
}

impl BatchFormatter<'_> {
    pub fn locale(&self) -> &str {
        self.locale
    }

    /// Format in input order, returning the first error and no partial output.
    ///
    /// Fallible input lets a language adapter convert each request lazily.
    pub fn format(
        &self,
        requests: impl IntoIterator<Item = Result<BatchRequest, BatchFormatError>>,
    ) -> Result<Vec<String>, BatchFormatError> {
        requests
            .into_iter()
            .enumerate()
            .map(|(index, request)| self.format_request(index, request?))
            .collect()
    }

    fn format_request(
        &self,
        index: usize,
        request: BatchRequest,
    ) -> Result<String, BatchFormatError> {
        let mut args = Args::new();
        for (name, input) in request.arguments {
            let value = match input {
                BatchValue::String(text) => Value::Str(text),
                BatchValue::Boolean(value) => Value::Bool(value),
                BatchValue::Number(value) if value.is_finite() => Value::Num(value),
                BatchValue::Number(_) => return Err(BatchFormatError::InvalidArgument { index }),
            };
            args.insert(name, value);
        }
        let program = self
            .id_map
            .get(&request.key)
            .and_then(|id| self.chain.lookup(id))
            .ok_or(BatchFormatError::MissingMessage { index })?;
        execute(program, &args, &self.backend)
            .map_err(|_| BatchFormatError::InvalidArgument { index })
    }
}
