//! Bounded output buffer shared by terminal byte streams (local PTY and SSH).
//!
//! Producers push output chunks into a buffer capped at [`MAX_BUFFER`]; once
//! full, a producer waits until TSX drains it (backpressure instead of
//! unbounded memory). Consumers wait on a condition variable off the engine
//! thread: an empty chunk once the stream ended or the session closed.

use std::collections::VecDeque;
use std::sync::{Condvar, Mutex};

/// Upper bound for unread output; the producer waits while it is full.
pub(crate) const MAX_BUFFER: usize = 4 * 1024 * 1024;
/// One read from the source, and the largest chunk handed to TSX at once.
pub(crate) const READ_CHUNK: usize = 64 * 1024;

struct BufState {
    /// Chunks of at most [`READ_CHUNK`] bytes, in output order.
    data: VecDeque<Vec<u8>>,
    buffered: usize,
    eof: bool,
    error: Option<String>,
    exit_code: Option<i32>,
    closed: bool,
}

pub(crate) struct Shared {
    state: Mutex<BufState>,
    pub(crate) ready: Condvar,
}

impl Shared {
    pub(crate) fn new() -> Self {
        Shared {
            state: Mutex::new(BufState {
                data: VecDeque::new(),
                buffered: 0,
                eof: false,
                error: None,
                exit_code: None,
                closed: false,
            }),
            ready: Condvar::new(),
        }
    }

    pub(crate) fn is_closed(&self) -> bool {
        self.state.lock().unwrap().closed
    }

    /// Appends output without exceeding [`MAX_BUFFER`]; waits while the
    /// buffer is full unless closed. Chunks are stored as owned slices so a
    /// read moves into the queue and out to TSX without a byte-by-byte copy.
    pub(crate) fn push(&self, bytes: &[u8]) {
        let mut rest = bytes;
        while !rest.is_empty() {
            let mut state = self.state.lock().unwrap();
            while !state.closed && state.buffered >= MAX_BUFFER {
                state = self.ready.wait(state).unwrap();
            }
            if state.closed {
                return;
            }
            let take = (MAX_BUFFER - state.buffered)
                .min(rest.len())
                .min(READ_CHUNK);
            state.data.push_back(rest[..take].to_vec());
            state.buffered += take;
            rest = &rest[take..];
            drop(state);
            self.ready.notify_all();
        }
    }

    pub(crate) fn mark_eof(&self) {
        self.state.lock().unwrap().eof = true;
        self.ready.notify_all();
    }

    /// Marks the stream ended and ensures `wait_exit` resolves even when the
    /// peer closed without reporting an exit status (`-1` stands in for it).
    pub(crate) fn mark_finished(&self) {
        let mut state = self.state.lock().unwrap();
        state.eof = true;
        if state.exit_code.is_none() {
            state.exit_code = Some(-1);
        }
        drop(state);
        self.ready.notify_all();
    }

    pub(crate) fn mark_error(&self, error: String) {
        let mut state = self.state.lock().unwrap();
        state.error = Some(error);
        state.eof = true;
        drop(state);
        self.ready.notify_all();
    }

    pub(crate) fn mark_exit(&self, code: i32) {
        self.state.lock().unwrap().exit_code = Some(code);
        self.ready.notify_all();
    }

    pub(crate) fn set_closed(&self) {
        self.state.lock().unwrap().closed = true;
        self.ready.notify_all();
    }

    /// Waits for output; an empty chunk once the stream ended or the session
    /// closed. Buffered output is returned before EOF or close is reported.
    /// With a deadline, returns `Ok(None)` if nothing arrives in time (used
    /// by tests and benchmarks).
    pub(crate) fn wait_output_until(
        &self,
        deadline: Option<std::time::Instant>,
    ) -> Result<Option<Vec<u8>>, String> {
        let mut state = self.state.lock().unwrap();
        loop {
            if let Some(chunk) = state.data.pop_front() {
                state.buffered -= chunk.len();
                drop(state);
                // Wake a producer waiting for buffer space.
                self.ready.notify_all();
                return Ok(Some(chunk));
            }
            if let Some(error) = &state.error {
                return Err(error.clone());
            }
            if state.eof || state.closed {
                return Ok(Some(Vec::new()));
            }
            match deadline {
                None => state = self.ready.wait(state).unwrap(),
                Some(deadline) => {
                    let now = std::time::Instant::now();
                    if now >= deadline {
                        return Ok(None);
                    }
                    let (guard, _) = self
                        .ready
                        .wait_timeout(state, deadline - now)
                        .unwrap();
                    state = guard;
                }
            }
        }
    }

    /// Waits for output; an empty chunk once the stream ended or the session
    /// closed.
    pub(crate) fn wait_output(&self) -> Result<Vec<u8>, String> {
        Ok(self.wait_output_until(None)?.unwrap_or_default())
    }

    /// Waits for the child's/session's exit code; `None` if closed first.
    pub(crate) fn wait_exit(&self) -> Option<i32> {
        let mut state = self.state.lock().unwrap();
        loop {
            if let Some(code) = state.exit_code {
                return Some(code);
            }
            if state.closed {
                return None;
            }
            state = self.ready.wait(state).unwrap();
        }
    }

    /// Drains buffered output without waiting.
    pub(crate) fn drain_now(&self) -> Vec<u8> {
        let mut state = self.state.lock().unwrap();
        let mut data = Vec::with_capacity(state.buffered);
        for chunk in state.data.drain(..) {
            data.extend_from_slice(&chunk);
        }
        state.buffered = 0;
        drop(state);
        self.ready.notify_all();
        data
    }
}
