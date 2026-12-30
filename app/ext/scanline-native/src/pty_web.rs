//! Web stub for the native PTY class: keeps the same exported API so the
//! web target compiles and TSX can degrade with a clear error instead of a
//! missing native module. Remote terminals on the web arrive over WebSocket /
//! SSH rather than a local PTY (M4 feature 22/26).

use std::collections::BTreeMap;

use nsh_core::prelude::*;

/// A PTY session owned by the native side.
#[class]
pub struct Pty;

#[class]
impl Pty {
    /// Creates an idle PTY session.
    pub fn new() -> Self {
        Pty
    }

    /// Spawns `program` with `args` and `env` on a new PTY sized `cols` x
    /// `rows`; returns the child process id.
    pub fn spawn(
        &mut self,
        program: String,
        args: Vec<String>,
        env: BTreeMap<String, String>,
        cols: u32,
        rows: u32,
    ) -> Result<u32, String> {
        let _ = (program, args, env, cols, rows);
        Err("PTY is not available on this platform".to_owned())
    }

    /// Waits for the next output chunk; an empty array once the stream ended
    /// or the PTY closed. Call it in a loop from TSX.
    pub async fn next_output(this: Instance<Self>) -> Result<Vec<u8>, String> {
        let _ = this;
        Ok(Vec::new())
    }

    /// Waits for the child to exit; resolves with its exit code, or `null` if
    /// the PTY closed first.
    pub async fn wait_exit(this: Instance<Self>) -> Result<Option<i32>, String> {
        let _ = this;
        Ok(None)
    }

    /// Queues `data` for the PTY input writer thread without blocking.
    pub fn write(&mut self, data: Vec<u8>) -> Result<(), String> {
        let _ = data;
        Err("PTY is not available on this platform".to_owned())
    }

    /// Drains buffered PTY output without waiting (for tests and
    /// diagnostics; the screen uses [`Pty::next_output`]).
    pub fn drain(&mut self) -> Vec<u8> {
        Vec::new()
    }

    /// Resizes the PTY to `cols` x `rows`.
    pub fn resize(&mut self, cols: u32, rows: u32) -> Result<(), String> {
        let _ = (cols, rows);
        Err("PTY is not available on this platform".to_owned())
    }

    /// Stops the child and closes the PTY. Safe to call more than once.
    pub fn close(&mut self) {}

    /// The child process id while a session exists.
    #[getter]
    pub fn pid(&self) -> Option<u32> {
        None
    }

    /// Drops the Windows foreground cache after PTY output, so a positive
    /// prompt hint never survives a command being started/echoed.
    pub fn invalidate_foreground_cache(&self) {}

    /// Whether the spawned shell is the foreground process group of its PTY.
    /// On Unix this asks the kernel (`tcgetpgrp` + termios) so a foreground
    /// child and hidden echo-off prompts are refused; every call is fresh.
    /// On Windows (ConPTY has no such query) it is true only while the shell
    /// has no child process, and in-process hidden prompts remain undetected.
    /// Windows process enumeration is cached briefly for `fresh == false`
    /// (input tracking / UI hints); `fresh == true` (actions) always queries.
    /// Other platforms return false so callers stay conservative.
    pub fn shell_in_foreground(&self, fresh: bool) -> bool {
        let _ = fresh;
        false
    }
}
