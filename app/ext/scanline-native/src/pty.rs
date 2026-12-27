//! PTY sessions for the terminal screen.
//!
//! One [`Pty`] owns at most one child process. Output is read on a dedicated
//! thread into a bounded buffer; the reader stops reading while the buffer is
//! full, so a slow consumer applies backpressure to the child instead of
//! growing memory without bound. Input is queued to a separate writer thread
//! so a full PTY input queue never blocks the engine thread. TSX awaits
//! [`Pty::next_output`] in a loop and [`Pty::wait_exit`] for the exit code;
//! both wait on condition variables off the engine thread (no polling).

use std::collections::{BTreeMap, VecDeque};
use std::io::{Read, Write};
use std::sync::mpsc::{SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Condvar, Mutex};

use nsh_core::prelude::*;
use portable_pty::{
    Child, ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system,
};

/// Upper bound for unread PTY output; the reader waits while it is full.
const MAX_BUFFER: usize = 4 * 1024 * 1024;
/// One read from the PTY master, and the largest chunk handed to TSX at once.
const READ_CHUNK: usize = 64 * 1024;
/// Pending input chunks between the engine thread and the writer thread.
const INPUT_QUEUE: usize = 64;

/// Environment variables inherited by the shell.
///
/// Only display/user-session variables are passed on. Credentials that may
/// live in the host process environment (API keys, agent sockets, proxy
/// tokens) are deliberately not inherited; a terminal profile can add explicit
/// variables later through the host's configuration.
const ENV_ALLOWLIST: &[&str] = &[
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "LANG",
    "TZ",
    "TMPDIR",
    "TERM",
    "COLORTERM",
    "DISPLAY",
    "WAYLAND_DISPLAY",
    "DESKTOP_SESSION",
    "SYSTEMROOT",
    "SYSTEMDRIVE",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "PROGRAMDATA",
    "TEMP",
    "TMP",
    "HOMEDRIVE",
    "HOMEPATH",
    "PROCESSOR_ARCHITECTURE",
    "NUMBER_OF_PROCESSORS",
    "OS",
];

fn is_allowed_env(key: &str) -> bool {
    let upper = key.to_ascii_uppercase();
    ENV_ALLOWLIST.contains(&upper.as_str())
        || upper.starts_with("LC_")
        || upper.starts_with("XDG_")
}

fn inherited_env() -> BTreeMap<String, String> {
    std::env::vars_os()
        .filter_map(|(key, value)| {
            let key = key.into_string().ok()?;
            if !is_allowed_env(&key) {
                return None;
            }
            let value = value.into_string().ok()?;
            Some((key, value))
        })
        .collect()
}

fn checked_size(cols: u32, rows: u32) -> Result<PtySize, String> {
    let cols = u16::try_from(cols).map_err(|_| format!("cols {cols} out of range"))?;
    let rows = u16::try_from(rows).map_err(|_| format!("rows {rows} out of range"))?;
    if cols == 0 || rows == 0 {
        return Err("cols and rows must be at least 1".to_owned());
    }
    Ok(PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    })
}

/// Kills the child's process group at once (Unix); portable-pty starts the
/// child as a session leader, so its pid is also its process-group id.
#[cfg(unix)]
fn kill_group_now(pid: u32) {
    if pid != 0 {
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
        }
    }
}

#[cfg(not(unix))]
fn kill_group_now(_pid: u32) {}

/// Gives the child a short grace period after the graceful kill signal, then
/// kills its whole process group so descendants do not outlive the window.
#[cfg(unix)]
fn kill_after_grace(pid: u32) {
    if pid == 0 {
        return;
    }
    std::thread::spawn(move || {
        for _ in 0..5 {
            std::thread::sleep(std::time::Duration::from_millis(40));
            if unsafe { libc::kill(-(pid as i32), 0) } != 0 {
                return;
            }
        }
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
        }
    });
}

#[cfg(not(unix))]
fn kill_after_grace(_pid: u32) {}

struct BufState {
    data: VecDeque<u8>,
    eof: bool,
    error: Option<String>,
    exit_code: Option<i32>,
    closed: bool,
}

struct Shared {
    state: Mutex<BufState>,
    ready: Condvar,
}

impl Shared {
    fn new() -> Self {
        Shared {
            state: Mutex::new(BufState {
                data: VecDeque::new(),
                eof: false,
                error: None,
                exit_code: None,
                closed: false,
            }),
            ready: Condvar::new(),
        }
    }

    fn is_closed(&self) -> bool {
        self.state.lock().unwrap().closed
    }

    /// Appends PTY output without exceeding [`MAX_BUFFER`]; waits while the
    /// buffer is full unless closed.
    fn push(&self, bytes: &[u8]) {
        let mut rest = bytes;
        while !rest.is_empty() {
            let mut state = self.state.lock().unwrap();
            while !state.closed && state.data.len() >= MAX_BUFFER {
                state = self.ready.wait(state).unwrap();
            }
            if state.closed {
                return;
            }
            let take = (MAX_BUFFER - state.data.len()).min(rest.len());
            state.data.extend(&rest[..take]);
            rest = &rest[take..];
            drop(state);
            self.ready.notify_all();
        }
    }

    fn mark_eof(&self) {
        self.state.lock().unwrap().eof = true;
        self.ready.notify_all();
    }

    fn mark_error(&self, error: String) {
        let mut state = self.state.lock().unwrap();
        state.error = Some(error);
        state.eof = true;
        drop(state);
        self.ready.notify_all();
    }

    fn mark_exit(&self, code: i32) {
        self.state.lock().unwrap().exit_code = Some(code);
        self.ready.notify_all();
    }

    fn set_closed(&self) {
        self.state.lock().unwrap().closed = true;
        self.ready.notify_all();
    }

    /// Waits for output; an empty chunk once the stream ended or the PTY
    /// closed. Buffered output is returned before EOF or close is reported.
    fn wait_output(&self) -> Result<Vec<u8>, String> {
        let mut state = self.state.lock().unwrap();
        loop {
            if !state.data.is_empty() {
                let take = state.data.len().min(READ_CHUNK);
                let chunk: Vec<u8> = state.data.drain(..take).collect();
                drop(state);
                // Wake a reader waiting for buffer space.
                self.ready.notify_all();
                return Ok(chunk);
            }
            if let Some(error) = &state.error {
                return Err(error.clone());
            }
            if state.eof || state.closed {
                return Ok(Vec::new());
            }
            state = self.ready.wait(state).unwrap();
        }
    }

    /// Waits for the child's exit code; `None` if closed first.
    fn wait_exit(&self) -> Option<i32> {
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
    fn drain_now(&self) -> Vec<u8> {
        let mut state = self.state.lock().unwrap();
        let chunk: Vec<u8> = state.data.drain(..).collect();
        drop(state);
        self.ready.notify_all();
        chunk
    }
}

struct Session {
    master: Box<dyn MasterPty>,
    input: SyncSender<Vec<u8>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    pid: u32,
}

/// Reaps a child after a failed spawn without blocking the caller.
fn abort_spawn(
    mut killer: Box<dyn ChildKiller + Send + Sync>,
    pid: u32,
    mut child: Box<dyn Child + Send + Sync>,
) {
    let _ = killer.kill();
    kill_group_now(pid);
    std::thread::spawn(move || {
        let _ = child.wait();
    });
}

/// A PTY session owned by the native side.
#[class]
pub struct Pty {
    shared: Arc<Shared>,
    session: Option<Session>,
}

impl Drop for Pty {
    fn drop(&mut self) {
        self.close();
    }
}

#[class]
impl Pty {
    /// Creates an idle PTY session.
    pub fn new() -> Self {
        Pty {
            shared: Arc::new(Shared::new()),
            session: None,
        }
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
        if self.session.is_some() {
            return Err("PTY session is already running".to_owned());
        }
        if self.shared.is_closed() {
            return Err("PTY session is closed".to_owned());
        }
        let size = checked_size(cols, rows)?;
        let system = native_pty_system();
        let pair = system
            .openpty(size)
            .map_err(|error| format!("openpty: {error}"))?;
        let mut command = CommandBuilder::new(program);
        command.args(args);
        command.env_clear();
        for (key, value) in inherited_env() {
            command.env(key, value);
        }
        for (key, value) in env {
            if is_allowed_env(&key) {
                command.env(key, value);
            }
        }
        let child = pair
            .slave
            .spawn_command(command)
            .map_err(|error| format!("spawn: {error}"))?;
        let pid = child.process_id().unwrap_or(0);
        // The slave end must close in the parent so EOF reaches the reader
        // when the child exits.
        drop(pair.slave);
        let killer = child.clone_killer();

        let mut reader = match pair.master.try_clone_reader() {
            Ok(reader) => reader,
            Err(error) => {
                abort_spawn(killer, pid, child);
                return Err(format!("reader: {error}"));
            }
        };
        let writer = match pair.master.take_writer() {
            Ok(writer) => writer,
            Err(error) => {
                abort_spawn(killer, pid, child);
                return Err(format!("writer: {error}"));
            }
        };

        let reader_shared = Arc::clone(&self.shared);
        std::thread::spawn(move || {
            let mut chunk = [0_u8; READ_CHUNK];
            loop {
                match reader.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(count) => reader_shared.push(&chunk[..count]),
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(error) => {
                        reader_shared.mark_error(format!("read: {error}"));
                        return;
                    }
                }
            }
            reader_shared.mark_eof();
        });

        let (input, input_rx) = sync_channel::<Vec<u8>>(INPUT_QUEUE);
        std::thread::spawn(move || {
            let mut writer = writer;
            while let Ok(data) = input_rx.recv() {
                if writer.write_all(&data).is_err() || writer.flush().is_err() {
                    break;
                }
            }
        });

        // Reap the child on its own thread so the exit code is available and
        // no zombie is left behind even without an `on_exit` listener.
        let child = Arc::new(Mutex::new(child));
        let exit_shared = Arc::clone(&self.shared);
        std::thread::spawn(move || {
            let code = match child.lock().unwrap().wait() {
                Ok(status) => status.exit_code() as i32,
                Err(_) => -1,
            };
            exit_shared.mark_exit(code);
        });

        self.session = Some(Session {
            master: pair.master,
            input,
            killer,
            pid,
        });
        Ok(pid)
    }

    /// Waits for the next output chunk; an empty array once the stream ended
    /// or the PTY closed. Call it in a loop from TSX.
    pub async fn next_output(this: Instance<Self>) -> Result<Vec<u8>, String> {
        let shared = this.with(|pty| Arc::clone(&pty.shared));
        blocking(move || shared.wait_output())
            .await
            .map_err(|error| format!("output task: {error}"))?
    }

    /// Waits for the child to exit; resolves with its exit code, or `null` if
    /// the PTY closed first.
    pub async fn wait_exit(this: Instance<Self>) -> Result<Option<i32>, String> {
        let shared = this.with(|pty| Arc::clone(&pty.shared));
        let code = blocking(move || shared.wait_exit())
            .await
            .map_err(|error| format!("exit task: {error}"))?;
        Ok(code)
    }

    /// Queues `data` for the PTY input writer thread without blocking.
    pub fn write(&mut self, data: Vec<u8>) -> Result<(), String> {
        let session = self.session.as_ref().ok_or("PTY session is not running")?;
        session.input.try_send(data).map_err(|error| match error {
            TrySendError::Full(_) => "PTY input queue is full".to_owned(),
            TrySendError::Disconnected(_) => "PTY input is closed".to_owned(),
        })
    }

    /// Drains buffered PTY output without waiting (for tests and
    /// diagnostics; the screen uses [`Pty::next_output`]).
    pub fn drain(&mut self) -> Vec<u8> {
        self.shared.drain_now()
    }

    /// Resizes the PTY to `cols` x `rows`.
    pub fn resize(&mut self, cols: u32, rows: u32) -> Result<(), String> {
        let size = checked_size(cols, rows)?;
        let session = self.session.as_ref().ok_or("PTY session is not running")?;
        session
            .master
            .resize(size)
            .map_err(|error| format!("resize: {error}"))
    }

    /// Stops the child and closes the PTY. Safe to call more than once.
    pub fn close(&mut self) {
        self.shared.set_closed();
        if let Some(mut session) = self.session.take() {
            let _ = session.killer.kill();
            kill_after_grace(session.pid);
            drop(session.input);
            drop(session.master);
        }
        // Wake any remaining waiters (set_closed already woke them; the
        // second notify covers waiters that raced with the session drop).
        self.shared.ready.notify_all();
    }

    /// The child process id while a session exists.
    #[getter]
    pub fn pid(&self) -> Option<u32> {
        self.session.as_ref().map(|session| session.pid)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    #[test]
    fn buffered_output_is_returned_before_eof() {
        let shared = Shared::new();
        shared.push(b"hello");
        shared.mark_eof();
        assert_eq!(shared.wait_output(), Ok(b"hello".to_vec()));
        assert_eq!(shared.wait_output(), Ok(Vec::new()));
    }

    #[test]
    fn push_blocks_until_the_reader_drains() {
        let shared = Arc::new(Shared::new());
        shared.push(&vec![b'a'; MAX_BUFFER]);
        let (tx, rx) = mpsc::channel();
        let writer_shared = Arc::clone(&shared);
        let writer = std::thread::spawn(move || {
            writer_shared.push(b"tail");
            let _ = tx.send(());
        });

        assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());
        let first = shared.wait_output().expect("buffered output");
        assert_eq!(first.len(), READ_CHUNK);
        assert!(first.iter().all(|&byte| byte == b'a'));
        rx.recv_timeout(Duration::from_secs(2))
            .expect("the writer resumes after a drain");
        writer.join().unwrap();
        let rest = shared.drain_now();
        assert_eq!(rest.len(), MAX_BUFFER - READ_CHUNK + 4);
        assert!(rest[..rest.len() - 4].iter().all(|&byte| byte == b'a'));
        assert_eq!(&rest[rest.len() - 4..], b"tail");
    }

    #[test]
    fn close_wakes_output_and_exit_waiters() {
        let shared = Arc::new(Shared::new());
        let output_shared = Arc::clone(&shared);
        let exit_shared = Arc::clone(&shared);
        let (output_tx, output_rx) = mpsc::channel();
        let (exit_tx, exit_rx) = mpsc::channel();
        let output_waiter = std::thread::spawn(move || {
            let _ = output_tx.send(output_shared.wait_output());
        });
        let exit_waiter = std::thread::spawn(move || {
            let _ = exit_tx.send(exit_shared.wait_exit());
        });

        shared.set_closed();
        assert_eq!(output_rx.recv_timeout(Duration::from_secs(2)).unwrap(), Ok(Vec::new()));
        assert_eq!(exit_rx.recv_timeout(Duration::from_secs(2)).unwrap(), None);
        output_waiter.join().unwrap();
        exit_waiter.join().unwrap();
    }

    #[test]
    fn push_after_close_is_dropped() {
        let shared = Shared::new();
        shared.set_closed();
        shared.push(b"dropped");
        assert!(shared.drain_now().is_empty());
    }

    #[test]
    fn exit_code_is_reported_once_available() {
        let shared = Shared::new();
        shared.mark_exit(3);
        assert_eq!(shared.wait_exit(), Some(3));
    }

    #[test]
    fn env_allowlist_drops_host_secrets() {
        assert!(is_allowed_env("PATH"));
        assert!(is_allowed_env("lc_all"));
        assert!(is_allowed_env("XDG_RUNTIME_DIR"));
        assert!(!is_allowed_env("GITHUB_TOKEN"));
        assert!(!is_allowed_env("SSH_AUTH_SOCK"));
        assert!(!is_allowed_env("SCANLINE_AI_API_KEY"));
    }

    fn percentile(sorted: &[u128], fraction: f64) -> u128 {
        if sorted.is_empty() {
            return 0;
        }
        let rank = ((sorted.len() - 1) as f64 * fraction).round() as usize;
        sorted[rank]
    }

    fn report(name: &str, samples: &mut Vec<u128>) {
        samples.sort_unstable();
        let count = samples.len();
        let sum: u128 = samples.iter().sum();
        let p50 = percentile(samples, 0.50);
        let p95 = percentile(samples, 0.95);
        let p99 = percentile(samples, 0.99);
        let max = samples.last().copied().unwrap_or(0);
        let min = samples.first().copied().unwrap_or(0);
        println!(
            "{name}: n={count} min={:.3}ms p50={:.3}ms p95={:.3}ms p99={:.3}ms max={:.3}ms mean={:.3}ms",
            min as f64 / 1e6,
            p50 as f64 / 1e6,
            p95 as f64 / 1e6,
            p99 as f64 / 1e6,
            max as f64 / 1e6,
            sum as f64 / count as f64 / 1e6,
        );
    }

    /// Bounded variant of `wait_output` for benchmark waits: returns
    /// `Ok(None)` if no output arrives before `timeout`.
    fn wait_output_timeout(
        shared: &Shared,
        timeout: Duration,
    ) -> Result<Option<Vec<u8>>, String> {
        let deadline = Instant::now() + timeout;
        let mut state = shared.state.lock().unwrap();
        loop {
            if !state.data.is_empty() {
                let take = state.data.len().min(READ_CHUNK);
                let chunk: Vec<u8> = state.data.drain(..take).collect();
                drop(state);
                shared.ready.notify_all();
                return Ok(Some(chunk));
            }
            if let Some(error) = &state.error {
                return Err(error.clone());
            }
            if state.eof || state.closed {
                return Ok(Some(Vec::new()));
            }
            let now = Instant::now();
            if now >= deadline {
                return Ok(None);
            }
            let (guard, _) = shared
                .ready
                .wait_timeout(state, deadline - now)
                .unwrap();
            state = guard;
        }
    }

    /// Waits until `needle` appears in PTY output, accumulating read chunks.
    fn wait_for(shared: &Shared, needle: &[u8], timeout: Duration) -> Vec<u8> {
        let deadline = Instant::now() + timeout;
        let mut acc = Vec::new();
        while !acc.windows(needle.len()).any(|window| window == needle) {
            let remaining = deadline.saturating_duration_since(Instant::now());
            match wait_output_timeout(shared, remaining) {
                Ok(Some(chunk)) if chunk.is_empty() => panic!("PTY closed before {needle:?}"),
                Ok(Some(chunk)) => acc.extend(chunk),
                Ok(None) => panic!("timed out waiting for {needle:?}"),
                Err(error) => panic!("PTY error: {error}"),
            }
        }
        acc
    }

    /// Measures the production PTY path off the render loop: keystroke echo
    /// (writer thread -> PTY line discipline -> reader thread -> condvar wake)
    /// and shell command roundtrip (no echo, shell executes and prints).
    /// Run in release for representative numbers:
    ///   cargo test --release latency_benchmark -- --ignored --nocapture
    #[ignore = "latency benchmark; run with --release -- --ignored --nocapture"]
    #[test]
    fn latency_benchmark() {
        if cfg!(target_os = "windows") {
            println!("latency_benchmark: skipped on Windows (POSIX shell benchmark)");
            return;
        }
        const WARMUP: usize = 20;
        const SAMPLES: usize = 200;
        let shell = "/bin/sh";
        let mut pty = Pty::new();
        pty.spawn(shell.to_owned(), Vec::new(), BTreeMap::new(), 80, 24)
            .expect("spawn shell");
        // The output marker is composed with an octal escape so it is not
        // matched in the line-discipline echo of the setup command itself.
        pty.write(b"PS1=''; PROMPT_COMMAND=; printf 'BENCH\\137READY\\n'\n".to_vec())
            .expect("queue setup command");
        wait_for(&pty.shared, b"BENCH_READY", Duration::from_secs(5));
        std::thread::sleep(Duration::from_millis(20));
        let _ = pty.drain();
        println!(
            "latency_benchmark: profile={}, shell={shell}",
            if cfg!(debug_assertions) { "debug" } else { "release" }
        );

        // Keystroke echo: line discipline echoes as soon as the byte arrives.
        let mut echo_samples = Vec::with_capacity(SAMPLES);
        for i in 0..(WARMUP + SAMPLES) {
            let ch = b'a' + (i % 26) as u8;
            let start = Instant::now();
            pty.write(vec![ch]).expect("queue echo byte");
            let deadline = Instant::now() + Duration::from_secs(2);
            let mut chunk = Vec::new();
            while !chunk.contains(&ch) {
                let remaining = deadline.saturating_duration_since(Instant::now());
                match wait_output_timeout(&pty.shared, remaining) {
                    Ok(Some(next)) if next.is_empty() => {
                        panic!("PTY closed during echo measurement")
                    }
                    Ok(Some(next)) => chunk.extend(next),
                    Ok(None) => panic!("timed out waiting for echo of {:?}", ch as char),
                    Err(error) => panic!("PTY error: {error}"),
                }
            }
            let elapsed = start.elapsed().as_nanos();
            if i >= WARMUP {
                echo_samples.push(elapsed);
            }
        }
        pty.write(vec![0x03]).expect("cancel echoed line");
        std::thread::sleep(Duration::from_millis(20));
        let _ = pty.drain();
        report("keystroke_echo", &mut echo_samples);

        // Disable echo so only the command's own output can match.
        pty.write(b"stty -echo\n".to_vec()).expect("disable echo");
        std::thread::sleep(Duration::from_millis(30));
        let _ = pty.drain();
        let mut command_samples = Vec::with_capacity(SAMPLES);
        for i in 0..(WARMUP + SAMPLES) {
            let marker = format!("BENCH_CMD_{i}_OK");
            // Built with an octal escape and %d so the marker text is not in
            // the command itself even if line-discipline echo is still on.
            let command = format!("printf 'BENCH\\137CMD_%d_OK\\n' {i}\n");
            let start = Instant::now();
            pty.write(command.into_bytes()).expect("queue command");
            wait_for(&pty.shared, marker.as_bytes(), Duration::from_secs(5));
            let elapsed = start.elapsed().as_nanos();
            if i >= WARMUP {
                command_samples.push(elapsed);
            }
        }
        report("shell_builtin_roundtrip", &mut command_samples);
        pty.close();
    }

    #[test]
    fn size_must_be_positive_and_fit_u16() {
        assert!(checked_size(0, 24).is_err());
        assert!(checked_size(80, 0).is_err());
        assert!(checked_size(65_536, 24).is_err());
        let size = checked_size(80, 24).unwrap();
        assert_eq!((size.cols, size.rows), (80, 24));
    }
}
