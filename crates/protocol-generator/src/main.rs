//! Writes the TypeScript side of the engine protocol.

mod attributes;
mod exports;
mod messages;
mod types;

use std::{error::Error, fs};

use escapement_engine::PROTOCOL_VERSION;
use exports::exports;
use messages::messages;

const TARGET: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../packages/audio/src");

/// Returns the path and the content of each generated file.
fn generate() -> Result<[(String, String); 2], String> {
    let messages = messages(
        include_str!("../../engine/src/protocol.rs"),
        PROTOCOL_VERSION,
    )
    .map_err(|error| describe("protocol.rs", &error))?;
    let exports = exports(include_str!("../../engine/src/wasm.rs"))
        .map_err(|error| describe("wasm.rs", &error))?;
    Ok([
        (format!("{TARGET}/protocol.ts"), messages),
        (format!("{TARGET}/engineExports.ts"), exports),
    ])
}

fn describe(file: &str, error: &syn::Error) -> String {
    let start = error.span().start();
    format!(
        "crates/engine/src/{file}:{}:{}: {error}",
        start.line,
        start.column + 1
    )
}

fn main() -> Result<(), Box<dyn Error>> {
    for (path, code) in generate()? {
        fs::write(path, code)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{fs, generate};

    #[test]
    fn generated_files_are_up_to_date() {
        for (path, code) in generate().unwrap() {
            assert_eq!(
                fs::read_to_string(path).unwrap(),
                code,
                "run `pnpm generate`"
            );
        }
    }
}
