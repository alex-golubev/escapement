//! Messages to the engine. Run `pnpm generate` after changing this file.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Message {
    Play,
    Stop,
}
