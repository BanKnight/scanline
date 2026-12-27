//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! `App.tsx` imports from `scanline-native`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/scanline-native.d.ts`.

mod pty;

use nsh_core::prelude::*;

use crate::pty::Pty;

/// What the nshm exports to TSX, imported from `scanline-native`.
#[native_module("scanline-native")]
fn native(registry: &mut Registry) {
    registry.class::<Pty>();
}
