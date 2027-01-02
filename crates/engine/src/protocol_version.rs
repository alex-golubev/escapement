/// Identifies the messages and the exported functions, so that code built from another version
/// is detected.
pub const PROTOCOL_VERSION: i32 = fnv1a(
    fnv1a(OFFSET_BASIS, include_bytes!("protocol.rs")),
    include_bytes!("wasm.rs"),
)
.cast_signed();

const OFFSET_BASIS: u32 = 0x811c_9dc5;

const fn fnv1a(mut hash: u32, mut bytes: &[u8]) -> u32 {
    while let [byte, rest @ ..] = bytes {
        hash = (hash ^ *byte as u32).wrapping_mul(0x0100_0193);
        bytes = rest;
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::{OFFSET_BASIS, fnv1a};

    #[test]
    fn matches_the_published_test_vectors() {
        assert_eq!(fnv1a(OFFSET_BASIS, b"a"), 0xe40c_292c);
        assert_eq!(fnv1a(OFFSET_BASIS, b"foobar"), 0xbf9c_f968);
        assert_eq!(fnv1a(fnv1a(OFFSET_BASIS, b"foo"), b"bar"), 0xbf9c_f968);
    }
}
