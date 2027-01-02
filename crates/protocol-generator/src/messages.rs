use syn::{Error, Field, Fields, Item, ItemEnum, Result, Variant};

use crate::{attributes::check_attributes, types::is_type};

/// Translates the messages to TypeScript. Anything it can't translate
/// exactly is an error, since a silent mismatch would corrupt messages.
pub fn messages(source: &str, version: i32) -> Result<String> {
    let file = syn::parse_file(source)?;
    let declarations = file
        .items
        .iter()
        .filter(|item| !matches!(item, Item::Use(_)))
        .map(|item| match item {
            Item::Enum(item) => declaration(item),
            _ => Err(Error::new_spanned(item, "only enums are supported")),
        })
        .collect::<Result<String>>()?;
    Ok(format!(
        "// Generated from crates/engine/src/protocol.rs by `pnpm generate`. Do not edit.\n\
         import {{ Schema }} from \"effect\"\n\
         import * as Wire from \"./wire.ts\"\n\n\
         export const protocolVersion = {version}\n{declarations}"
    ))
}

fn declaration(item: &ItemEnum) -> Result<String> {
    check_attributes(&item.attrs, &["doc", "derive"])?;
    if !item.generics.params.is_empty() {
        return Err(Error::new_spanned(
            &item.generics,
            "generics are not supported",
        ));
    }
    // Larger indexes take more than one byte.
    if item.variants.len() > 128 {
        return Err(Error::new_spanned(
            item,
            "more than 128 variants are not supported",
        ));
    }
    let name = &item.ident;
    let (schemas, encoders) = item
        .variants
        .iter()
        .enumerate()
        .map(|(index, variant)| case(index, variant))
        .collect::<Result<(Vec<_>, Vec<_>)>>()?;
    let (schemas, encoders) = (schemas.join(",\n"), encoders.join(",\n"));
    Ok(format!(
        "\nexport const {name} = Schema.TaggedUnion({{\n{schemas}\n}})\n\
         export type {name} = typeof {name}.Type\n\n\
         export const encode{name}: (value: {name}) => ReadonlyArray<number> = {name}.match({{\n{encoders}\n}})\n"
    ))
}

/// Returns the schema and the encoder of a variant.
fn case(index: usize, variant: &Variant) -> Result<(String, String)> {
    check_attributes(&variant.attrs, &["doc"])?;
    let name = &variant.ident;
    let fields = match (&variant.fields, &variant.discriminant) {
        (Fields::Unit | Fields::Named(_), None) => variant
            .fields
            .iter()
            .map(field_name)
            .collect::<Result<Vec<_>>>(),
        _ => Err(Error::new_spanned(
            variant,
            "unnamed fields and discriminants are not supported",
        )),
    }?;
    if fields.is_empty() {
        return Ok((
            format!("  {name}: {{}}"),
            format!("  {name}: () => [{index}]"),
        ));
    }
    let names = fields.join(", ");
    let schemas = fields
        .iter()
        .map(|field| format!("{field}: Wire.F32"))
        .collect::<Vec<_>>()
        .join(", ");
    let bytes = fields
        .iter()
        .map(|field| format!("...Wire.f32({field})"))
        .collect::<Vec<_>>()
        .join(", ");
    Ok((
        format!("  {name}: {{ {schemas} }}"),
        format!("  {name}: ({{ {names} }}) => [{index}, {bytes}]"),
    ))
}

fn field_name(field: &Field) -> Result<String> {
    check_attributes(&field.attrs, &["doc"])?;
    match &field.ident {
        Some(name) if is_type(&field.ty, "f32") => Ok(name.to_string()),
        _ => Err(Error::new_spanned(field, "only f32 fields are supported")),
    }
}

#[cfg(test)]
mod tests {
    use super::messages;

    fn error(source: &str) -> String {
        messages(source, 0).unwrap_err().to_string()
    }

    #[test]
    fn numbers_variants_in_order() {
        let code = messages(
            "use a::B; /// Doc.\n#[derive(Debug)] enum Command { /// Doc.\nFirst, Second }",
            7,
        )
        .unwrap();
        assert!(code.contains("export const protocolVersion = 7\n"));
        assert!(code.contains(
            "export const Command = Schema.TaggedUnion({\n  First: {},\n  Second: {}\n})\n"
        ));
        assert!(code.contains("= Command.match({\n  First: () => [0],\n  Second: () => [1]\n})\n"));
    }

    #[test]
    fn translates_fields_in_order() {
        let code = messages("enum A { B {}, C { /// Doc.\nd: f32, e: f32 } }", 0).unwrap();
        assert!(code.contains("  B: {},\n"));
        assert!(code.contains("  C: { d: Wire.F32, e: Wire.F32 }\n"));
        assert!(code.contains("  C: ({ d, e }) => [1, ...Wire.f32(d), ...Wire.f32(e)]\n"));
    }

    #[test]
    fn rejects_what_it_cannot_translate() {
        assert_eq!(error("struct A { b: u32 }"), "only enums are supported");
        assert_eq!(error("type A = u32;"), "only enums are supported");
        assert_eq!(error("enum A<T> { B }"), "generics are not supported");
        assert_eq!(
            error("enum A { B(f32) }"),
            "unnamed fields and discriminants are not supported"
        );
        assert_eq!(
            error("enum A { B { c: f32, d: u32 } }"),
            "only f32 fields are supported"
        );
        assert_eq!(
            error("enum A { B = 5 }"),
            "unnamed fields and discriminants are not supported"
        );
        assert_eq!(
            error("#[serde(untagged)] enum A { B }"),
            "this attribute is not supported"
        );
        assert_eq!(
            error("enum A { #[serde(skip)] B }"),
            "this attribute is not supported"
        );
        assert_eq!(
            error("enum A { B { #[serde(skip)] c: f32 } }"),
            "this attribute is not supported"
        );
    }

    #[test]
    fn rejects_variants_that_need_a_longer_index() {
        let source = |count: usize| {
            let variants = (0..count)
                .map(|index| format!("V{index}"))
                .collect::<Vec<_>>();
            format!("enum A {{ {} }}", variants.join(", "))
        };
        assert!(messages(&source(128), 0).is_ok());
        assert_eq!(
            error(&source(129)),
            "more than 128 variants are not supported"
        );
    }
}
