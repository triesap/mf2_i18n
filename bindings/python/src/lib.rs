#![forbid(unsafe_code)]

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use mf2_i18n::{
    Args, LanguageTag, Runtime, RuntimeError, RuntimeParts, StdFormatBackend, Value, load_manifest,
};
use pyo3::create_exception;
use pyo3::exceptions::{PyLookupError, PyValueError};
use pyo3::prelude::*;
use pyo3::types::{PyBool, PyFloat, PyInt, PyMapping, PyString};

create_exception!(_native, InvalidBundleError, PyValueError);
create_exception!(_native, UnsupportedLocaleError, PyValueError);
create_exception!(_native, InvalidArgumentError, PyValueError);
create_exception!(_native, MissingMessageError, PyLookupError);

fn invalid_bundle() -> PyErr {
    InvalidBundleError::new_err("Invalid or incomplete MF2 bundle")
}

fn bundle_file(root: &Path, relative: &str) -> PyResult<PathBuf> {
    let path = root
        .join(relative)
        .canonicalize()
        .map_err(|_| invalid_bundle())?;
    if !path.starts_with(root) || !path.is_file() {
        return Err(invalid_bundle());
    }
    Ok(path)
}

fn load_bundle(directory: &Path) -> PyResult<Runtime> {
    let root = directory.canonicalize().map_err(|_| invalid_bundle())?;
    let manifest =
        load_manifest(&bundle_file(&root, "manifest.json")?).map_err(|_| invalid_bundle())?;
    let id_map = fs::read(bundle_file(&root, "id-map.json")?).map_err(|_| invalid_bundle())?;
    let mut packs = BTreeMap::new();
    for (locale, entry) in &manifest.mf2_packs {
        LanguageTag::parse(locale).map_err(|_| invalid_bundle())?;
        let relative = format!("packs/{locale}.mf2pack");
        if entry.url != relative {
            return Err(invalid_bundle());
        }
        let path = bundle_file(&root, &relative)?;
        if fs::metadata(&path).map_err(|_| invalid_bundle())?.len() != entry.size {
            return Err(invalid_bundle());
        }
        packs.insert(
            locale.clone(),
            fs::read(path).map_err(|_| invalid_bundle())?,
        );
    }
    Runtime::from_parts(RuntimeParts::new(manifest, id_map, packs)).map_err(|_| invalid_bundle())
}

fn invalid_argument() -> PyErr {
    InvalidArgumentError::new_err("Expected MF2 arguments with string keys and scalar values")
}

fn value(input: &Bound<'_, PyAny>) -> PyResult<Value> {
    if let Ok(boolean) = input.cast_exact::<PyBool>() {
        return Ok(Value::Bool(boolean.is_true()));
    }
    if let Ok(string) = input.cast_exact::<PyString>() {
        return string
            .to_str()
            .map(|text| Value::Str(text.to_owned()))
            .map_err(|_| invalid_argument());
    }
    if input.cast_exact::<PyInt>().is_ok() || input.cast_exact::<PyFloat>().is_ok() {
        let number = input.extract::<f64>().map_err(|_| invalid_argument())?;
        if number.is_finite() && input.eq(number).map_err(|_| invalid_argument())? {
            return Ok(Value::Num(number));
        }
    }
    Err(invalid_argument())
}

fn arguments(input: &Bound<'_, PyMapping>) -> PyResult<Args> {
    let mut args = Args::new();
    for item in input.items().map_err(|_| invalid_argument())?.iter() {
        let (name, input) = item
            .extract::<(String, Bound<'_, PyAny>)>()
            .map_err(|_| invalid_argument())?;
        args.insert(name, value(&input)?);
    }
    Ok(args)
}

#[pyclass(module = "mf2_i18n._native", frozen)]
struct Catalog {
    runtime: Runtime,
}

#[pymethods]
impl Catalog {
    #[staticmethod]
    fn load(py: Python<'_>, bundle_dir: PathBuf) -> PyResult<Self> {
        let runtime = py.detach(|| load_bundle(&bundle_dir))?;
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
        let unsupported =
            || UnsupportedLocaleError::new_err("Locale is not supported by the MF2 bundle");
        let locale = LanguageTag::parse(locale).map_err(|_| unsupported())?;
        let locale = locale.normalized();
        if !self.supported_locales().contains(&locale) {
            return Err(unsupported());
        }
        let backend = StdFormatBackend::new(locale).map_err(|_| unsupported())?;
        let requests = requests
            .extract::<Vec<(String, Bound<'_, PyMapping>)>>()
            .map_err(|_| invalid_argument())?;
        let texts = requests
            .into_iter()
            .map(|(key, input)| {
                let args = arguments(&input)?;
                self.runtime
                    .format_with_backend(locale, &key, &args, &backend)
                    .map_err(|err| match err {
                        RuntimeError::MissingMessage(_) => {
                            MissingMessageError::new_err("MF2 message key is missing")
                        }
                        _ => InvalidArgumentError::new_err(
                            "Failed to format an MF2 message with the supplied arguments",
                        ),
                    })
            })
            .collect::<PyResult<Vec<_>>>()?;
        Ok((locale.to_owned(), texts))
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
