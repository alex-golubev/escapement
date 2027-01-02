//! Real-time audio engine.

mod engine;
mod oscillator;
pub mod protocol;
mod protocol_version;
mod ramp;
mod sample_rate;
mod volume;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use engine::Engine;
pub use protocol_version::PROTOCOL_VERSION;
pub use sample_rate::SampleRate;
pub use volume::InvalidVolume;
