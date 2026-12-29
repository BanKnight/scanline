//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! `App.tsx` imports from `scanline-native`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/scanline-native.d.ts`.

mod fs_private;
mod pty;
mod shell;
mod trust;

use nsh_core::prelude::*;

use crate::pty::Pty;
use crate::shell::ShellIntegration;
use crate::trust::TrustStore;

/// What the nshm exports to TSX, imported from `scanline-native`.
#[native_module("scanline-native")]
fn native(registry: &mut Registry) {
    registry.class::<Pty>();
    registry.class::<ShellIntegration>();
    registry.class::<TrustStore>();
}
