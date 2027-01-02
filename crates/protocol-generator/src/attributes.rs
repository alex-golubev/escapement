use syn::{Attribute, Error, Result};

/// Other attributes, such as `serde` or `cfg`, can change what the code means.
pub fn check_attributes(attributes: &[Attribute], allowed: &[&str]) -> Result<()> {
    let unknown = attributes
        .iter()
        .find(|attribute| !allowed.iter().any(|name| attribute.path().is_ident(name)));
    match unknown {
        Some(attribute) => Err(Error::new_spanned(
            attribute,
            "this attribute is not supported",
        )),
        None => Ok(()),
    }
}
