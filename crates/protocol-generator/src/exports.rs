use syn::{Error, FnArg, Ident, Item, ItemFn, Pat, Result, ReturnType, Type};

use crate::attributes::check_attributes;

/// Describes the exported functions in TypeScript, as JavaScript sees them.
pub fn exports(source: &str) -> Result<String> {
    let functions = syn::parse_file(source)?
        .items
        .iter()
        .filter_map(|item| match item {
            Item::Fn(item) if is_exported(item) => Some(function(item)),
            _ => None,
        })
        .collect::<Result<String>>()?;
    Ok(format!(
        "// Generated from crates/engine/src/wasm.rs by `pnpm generate`. Do not edit.\n\
         export type EngineExports = {{\n  readonly memory: WebAssembly.Memory\n{functions}}}\n"
    ))
}

fn is_exported(item: &ItemFn) -> bool {
    item.attrs.iter().any(|attribute| {
        attribute.path().is_ident("unsafe")
            && attribute
                .parse_args::<Ident>()
                .is_ok_and(|name| name == "no_mangle")
    })
}

fn function(item: &ItemFn) -> Result<String> {
    check_attributes(&item.attrs, &["doc", "unsafe"])?;
    let name = &item.sig.ident;
    let parameters = item
        .sig
        .inputs
        .iter()
        .map(parameter)
        .collect::<Result<Vec<_>>>()?
        .join(", ");
    let result = match &item.sig.output {
        ReturnType::Default => "void",
        ReturnType::Type(_, ty) if is_type(ty, "u32") => {
            return Err(Error::new_spanned(
                ty,
                "JavaScript receives u32 as signed, return i32",
            ));
        }
        ReturnType::Type(_, ty) => value(ty)?,
    };
    Ok(format!("  readonly {name}: ({parameters}) => {result}\n"))
}

fn parameter(argument: &FnArg) -> Result<String> {
    if let FnArg::Typed(argument) = argument
        && let Pat::Ident(name) = &*argument.pat
    {
        check_attributes(&argument.attrs, &[])?;
        Ok(format!("{}: {}", name.ident, value(&argument.ty)?))
    } else {
        Err(Error::new_spanned(argument, "parameters must be named"))
    }
}

fn value(ty: &Type) -> Result<&'static str> {
    const NUMBERS: [&str; 5] = ["u32", "i32", "usize", "f32", "f64"];
    match ty {
        Type::Ptr(_) => Ok("number"),
        _ if NUMBERS.iter().any(|name| is_type(ty, name)) => Ok("number"),
        _ if is_type(ty, "bool") => Ok("0 | 1"),
        _ => Err(Error::new_spanned(ty, "this type is not supported")),
    }
}

fn is_type(ty: &Type, name: &str) -> bool {
    matches!(ty, Type::Path(path) if path.path.is_ident(name))
}

#[cfg(test)]
mod tests {
    use super::exports;

    fn function(source: &str) -> String {
        let code = exports(&format!("#[unsafe(no_mangle)] {source}")).unwrap();
        code.lines().nth(3).unwrap().trim().to_owned()
    }

    fn error(source: &str) -> String {
        exports(&format!("#[unsafe(no_mangle)] {source}"))
            .unwrap_err()
            .to_string()
    }

    #[test]
    fn translates_signatures() {
        assert_eq!(function("extern \"C\" fn a() {}"), "readonly a: () => void");
        assert_eq!(
            function("extern \"C\" fn a() -> *const f32 {}"),
            "readonly a: () => number"
        );
        assert_eq!(
            function("/// Doc.\nextern \"C\" fn a(b: u32, c_d: f32) -> bool {}"),
            "readonly a: (b: number, c_d: number) => 0 | 1"
        );
    }

    #[test]
    fn skips_what_is_not_exported() {
        let code = exports("fn a(b: &str) {} extern \"C\" fn c() {} const D: u32 = 1;").unwrap();
        assert!(code.ends_with("{\n  readonly memory: WebAssembly.Memory\n}\n"));
    }

    #[test]
    fn rejects_what_it_cannot_translate() {
        assert_eq!(
            error("extern \"C\" fn a(b: u64) {}"),
            "this type is not supported"
        );
        assert_eq!(
            error("extern \"C\" fn a() -> Option<u32> {}"),
            "this type is not supported"
        );
        assert_eq!(
            error("extern \"C\" fn a(_: u32) {}"),
            "parameters must be named"
        );
        assert_eq!(
            error("#[cfg(test)] extern \"C\" fn a() {}"),
            "this attribute is not supported"
        );
        assert_eq!(
            error("extern \"C\" fn a(#[cfg(test)] b: u32) {}"),
            "this attribute is not supported"
        );
        assert_eq!(
            error("extern \"C\" fn a() -> u32 {}"),
            "JavaScript receives u32 as signed, return i32"
        );
    }
}
