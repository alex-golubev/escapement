//! Functions that the audio thread calls. Run `pnpm generate` after changing this file.

#![expect(
    unsafe_code,
    reason = "exporting a function requires the unsafe `no_mangle` attribute"
)]

use std::cell::RefCell;

use crate::{Engine, PROTOCOL_VERSION, SampleRate, protocol::Message};

/// Large enough for any message.
const INPUT_LEN: usize = 1024;
/// Web Audio renders blocks of this many frames.
const OUTPUT_LEN: usize = 128;

thread_local! {
    static ENGINE: RefCell<Option<Engine>> = const { RefCell::new(None) };
    static INPUT: RefCell<[u8; INPUT_LEN]> = const { RefCell::new([0; INPUT_LEN]) };
    static OUTPUT: RefCell<[f32; OUTPUT_LEN]> = const { RefCell::new([0.0; OUTPUT_LEN]) };
}

fn decode(bytes: &[u8]) -> Option<Message> {
    match postcard::take_from_bytes(bytes) {
        Ok((message, [])) => Some(message),
        _ => None,
    }
}

#[unsafe(no_mangle)]
extern "C" fn protocol_version() -> i32 {
    PROTOCOL_VERSION
}

#[unsafe(no_mangle)]
extern "C" fn input_ptr() -> *const u8 {
    INPUT.with(|input| input.as_ptr().cast())
}

#[unsafe(no_mangle)]
extern "C" fn input_len() -> usize {
    INPUT_LEN
}

#[unsafe(no_mangle)]
extern "C" fn output_ptr() -> *const f32 {
    OUTPUT.with(|output| output.as_ptr().cast())
}

#[unsafe(no_mangle)]
extern "C" fn output_len() -> usize {
    OUTPUT_LEN
}

/// Returns false if the sample rate is not supported.
#[unsafe(no_mangle)]
extern "C" fn create(sample_rate: f32) -> bool {
    let engine = SampleRate::new(sample_rate).map(Engine::new);
    let created = engine.is_some();
    ENGINE.set(engine);
    created
}

/// Handles the message in the input buffer. Returns false if it is not valid.
#[unsafe(no_mangle)]
extern "C" fn receive(len: usize) -> bool {
    let message = INPUT.with_borrow(|input| input.get(..len).and_then(decode));
    ENGINE.with_borrow_mut(|engine| {
        message
            .zip(engine.as_mut())
            .map(|(message, engine)| engine.handle(message))
            .is_some()
    })
}

/// Fills the output buffer.
#[unsafe(no_mangle)]
extern "C" fn render() {
    ENGINE.with_borrow_mut(|engine| {
        if let Some(engine) = engine {
            OUTPUT.with_borrow_mut(|output| engine.render(output));
        }
    });
}

/// Decodes the message in the input buffer and encodes it back, so that tests can compare
/// both sides of the protocol. Returns the new length, or 0 if the message is not valid.
#[unsafe(no_mangle)]
extern "C" fn echo(len: usize) -> usize {
    INPUT.with_borrow_mut(|input| {
        let message = input.get(..len).and_then(decode);
        message
            .and_then(|message| postcard::to_slice(&message, input).ok())
            .map_or(0, |bytes| bytes.len())
    })
}
