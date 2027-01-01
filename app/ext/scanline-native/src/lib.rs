//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! `App.tsx` imports from `scanline-native`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/scanline-native.d.ts`.

#[cfg(not(target_arch = "wasm32"))]
mod fs_private;
#[cfg(not(target_arch = "wasm32"))]
mod pty;
#[cfg(target_arch = "wasm32")]
#[path = "pty_web.rs"]
mod pty;
mod shell;
#[cfg(not(target_arch = "wasm32"))]
mod sftp;
#[cfg(not(target_arch = "wasm32"))]
mod ssh;
#[cfg(target_arch = "wasm32")]
#[path = "ssh_web.rs"]
mod ssh;
#[cfg(not(target_arch = "wasm32"))]
mod stream;
mod trust;
mod vault;

use nsh_core::prelude::*;

use crate::pty::Pty;
use crate::shell::ShellIntegration;
use crate::ssh::SshClient;
use crate::trust::TrustStore;
use crate::vault::VaultStore;

/// What the nshm exports to TSX, imported from `scanline-native`.
#[native_module("scanline-native")]
fn native(registry: &mut Registry) {
    registry.class::<Pty>();
    registry.class::<ShellIntegration>();
    registry.class::<SshClient>();
    registry.class::<TrustStore>();
    registry.class::<VaultStore>();
}
