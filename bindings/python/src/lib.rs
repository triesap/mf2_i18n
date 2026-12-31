#![forbid(unsafe_code)]

use std::collections::BTreeMap;
use std::path::PathBuf;

use mf2_i18n::{BatchFormatError, BatchRequest, BatchValue, LanguageTag, Runtime};
use pyo3::create_exception;
use pyo3::exceptions::{PyLookupError, PyValueError};
use pyo3::prelude::*;
use pyo3::types::{PyBool, PyFloat, PyInt, PyMapping, PyString};

create_exception!(_native, InvalidBundleError, PyValueError);
create_exception!(_native, UnsupportedLocaleError, PyValueError);
create_exception!(_native, InvalidArgumentError, PyValueError);
create_exception!(_native, MissingMessageError, PyLookupError);

fn invalid_argument() -> PyErr {
    InvalidArgumentError::new_err("Expected MF2 arguments with string keys and scalar values")
}

fn value(input: &Bound<'_, PyAny>) -> PyResult<BatchValue> {
    if let Ok(boolean) = input.cast_exact::<PyBool>() {
        return Ok(BatchValue::Boolean(boolean.is_true()));
    }
    if let Ok(string) = input.cast_exact::<PyString>() {
        return string
            .to_str()
            .map(|text| BatchValue::String(text.to_owned()))
            .map_err(|_| invalid_argument());
    }
    if let Ok(float) = input.cast_exact::<PyFloat>() {
        return Ok(BatchValue::Number(float.value()));
    }
    if input.cast_exact::<PyInt>().is_ok() {
        let number = input.extract::<f64>().map_err(|_| invalid_argument())?;
        if input.eq(number).map_err(|_| invalid_argument())? {
            return Ok(BatchValue::Number(number));
        }
    }
    Err(invalid_argument())
}

fn arguments(input: &Bound<'_, PyMapping>) -> PyResult<BTreeMap<String, BatchValue>> {
    input
        .items()
        .map_err(|_| invalid_argument())?
        .iter()
        .map(|item| {
            let (name, input) = item
                .extract::<(String, Bound<'_, PyAny>)>()
                .map_err(|_| invalid_argument())?;
            Ok((name, value(&input)?))
        })
        .collect()
}

fn batch_error(error: BatchFormatError) -> PyErr {
    match error {
        BatchFormatError::UnsupportedLocale => {
            UnsupportedLocaleError::new_err("Locale is not supported by the MF2 bundle")
        }
        BatchFormatError::MissingMessage { .. } => {
            MissingMessageError::new_err("MF2 message key is missing")
        }
        _ => InvalidArgumentError::new_err(
            "Failed to format an MF2 message with the supplied arguments",
        ),
    }
}

#[pyclass(module = "mf2_i18n._native", frozen)]
struct Catalog {
    runtime: Runtime,
}

#[pymethods]
impl Catalog {
    #[staticmethod]
    fn load(py: Python<'_>, bundle_dir: PathBuf) -> PyResult<Self> {
        let runtime = py
            .detach(|| Runtime::load_bundle(&bundle_dir))
            .map_err(|_| InvalidBundleError::new_err("Invalid or incomplete MF2 bundle"))?;
        Ok(Self { runtime })
    }

    #[getter]
    fn default_locale(&self) -> &str {
        self.runtime.default_locale()
    }

    #[getter]
    fn supported_locales(&self) -> Vec<&str> {
        self.runtime
            .supported_locales()
            .iter()
            .map(LanguageTag::normalized)
            .collect()
    }

    fn format_batch(
        &self,
        locale: &str,
        requests: &Bound<'_, PyAny>,
    ) -> PyResult<(String, Vec<String>)> {
        let formatter = self.runtime.prepare_batch(locale).map_err(batch_error)?;
        let requests = requests
            .extract::<Vec<(String, Bound<'_, PyMapping>)>>()
            .map_err(|_| invalid_argument())?;
        let requests = requests
            .into_iter()
            .enumerate()
            .map(|(index, (key, input))| {
                let arguments =
                    arguments(&input).map_err(|_| BatchFormatError::InvalidArgument { index })?;
                Ok(BatchRequest { key, arguments })
            });
        let texts = formatter.format(requests).map_err(batch_error)?;
        Ok((formatter.locale().to_owned(), texts))
    }
}

#[pymodule]
fn _native(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_class::<Catalog>()?;
    module.add(
        "InvalidBundleError",
        module.py().get_type::<InvalidBundleError>(),
    )?;
    module.add(
        "UnsupportedLocaleError",
        module.py().get_type::<UnsupportedLocaleError>(),
    )?;
    module.add(
        "InvalidArgumentError",
        module.py().get_type::<InvalidArgumentError>(),
    )?;
    module.add(
        "MissingMessageError",
        module.py().get_type::<MissingMessageError>(),
    )?;
    Ok(())
}
