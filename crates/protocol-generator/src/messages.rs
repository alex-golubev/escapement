use syn::{Error, Fields, Item, ItemEnum, Result, Variant};

use crate::attributes::check_attributes;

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
         import {{ Schema }} from \"effect\"\n\n\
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
    let names = item
        .variants
        .iter()
        .map(variant_name)
        .collect::<Result<Vec<_>>>()?;
    let schema = lines(names.iter().map(|name| format!("  {name}: {{}}")));
    let encoders = lines(
        names
            .iter()
            .enumerate()
            .map(|(index, name)| format!("  {name}: () => [{index}]")),
    );
    Ok(format!(
        "\nexport const {name} = Schema.TaggedUnion({{\n{schema}\n}})\n\
         export type {name} = typeof {name}.Type\n\n\
         export const encode{name}: (value: {name}) => ReadonlyArray<number> = {name}.match({{\n{encoders}\n}})\n"
    ))
}

fn variant_name(variant: &Variant) -> Result<String> {
    check_attributes(&variant.attrs, &["doc"])?;
    match (&variant.fields, &variant.discriminant) {
        (Fields::Unit, None) => Ok(variant.ident.to_string()),
        _ => Err(Error::new_spanned(
            variant,
            "fields and discriminants are not supported",
        )),
    }
}

fn lines(lines: impl IntoIterator<Item = String>) -> String {
    lines.into_iter().collect::<Vec<_>>().join(",\n")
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
    fn rejects_what_it_cannot_translate() {
        assert_eq!(error("struct A { b: u32 }"), "only enums are supported");
        assert_eq!(error("type A = u32;"), "only enums are supported");
        assert_eq!(error("enum A<T> { B }"), "generics are not supported");
        assert_eq!(
            error("enum A { B(u32) }"),
            "fields and discriminants are not supported"
        );
        assert_eq!(
            error("enum A { B { c: u32 } }"),
            "fields and discriminants are not supported"
        );
        assert_eq!(
            error("enum A { B = 5 }"),
            "fields and discriminants are not supported"
        );
        assert_eq!(
            error("#[serde(untagged)] enum A { B }"),
            "this attribute is not supported"
        );
        assert_eq!(
            error("enum A { #[serde(skip)] B }"),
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
