//! SSH client sessions for remote hosts (feature 26, design spec §6.2).
//!
//! One [`SshClient`] owns at most one remote session. The flow is explicit so
//! TSX can place the host-key approval in between the handshake and
//! authentication:
//!
//! 1. [`SshClient::connect`] opens TCP + SSH key exchange and pauses at the
//!    server host key, resolving with its algorithm and SHA256 fingerprint.
//! 2. [`SshClient::decide_host_key`] accepts (the handshake completes) or
//!    rejects (the connection closes). Nothing is trusted until TSX decides.
//! 3. [`SshClient::authenticate_key`] / [`SshClient::authenticate_password`]
//!    / [`SshClient::authenticate_agent`] authenticate. Agent authentication
//!    delegates signing to the user's ssh-agent (`SSH_AUTH_SOCK` on Unix,
//!    the OpenSSH named pipe or Pageant on Windows); no key text enters the
//!    app.
//! 4. [`SshClient::open_shell`] opens a PTY + shell channel; output streams
//!    into the same bounded buffer as the local PTY and input is queued to a
//!    writer task so the engine thread never blocks on the network.
//!
//! Network work runs on tokio tasks (via `background` from TSX); the engine
//! thread only touches shared state. Private key text and passwords are
//! consumed in memory, never logged or persisted.

use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use nsh_core::prelude::*;
use russh::ChannelMsg;
use russh::client::{self, Handle};
use russh::keys::agent::AgentIdentity;
use russh::keys::agent::client::{AgentClient, AgentStream};
use russh::keys::{
    HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate, decode_secret_key,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Notify, mpsc, oneshot, Mutex as AsyncMutex};

use crate::stream::Shared;

/// TCP + handshake timeout.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// Upper bound for unread input queued from the engine thread.
const MAX_INPUT_BYTES: usize = 2 * 1024 * 1024;
/// Output chunks between the tokio reader and the blocking buffer thread.
const OUTPUT_QUEUE_CHUNKS: usize = 16;
/// Upper bound for agent connect / identity listing / signing so a hung
/// agent never blocks the connection UI forever.
const AGENT_TIMEOUT: Duration = Duration::from_secs(15);

/// The server host key reported by the handshake before any trust decision.
#[derive(Clone)]
struct HostKeyObservation {
    algorithm: String,
    fingerprint: String,
}

#[derive(Clone)]
enum HandshakeStatus {
    Pending,
    Ready,
    Failed(String),
}

/// Decides the server host key during the handshake. `check_server_key`
/// pauses here until TSX calls [`SshClient::decide_host_key`].
struct HandshakeGate {
    observed: Mutex<Option<HostKeyObservation>>,
    decision_tx: Mutex<Option<oneshot::Sender<bool>>>,
    decision_rx: Mutex<Option<oneshot::Receiver<bool>>>,
    status: Mutex<HandshakeStatus>,
    notify: Notify,
    rejected: AtomicBool,
}

impl HandshakeGate {
    fn new() -> Self {
        let (tx, rx) = oneshot::channel();
        HandshakeGate {
            observed: Mutex::new(None),
            decision_tx: Mutex::new(Some(tx)),
            decision_rx: Mutex::new(Some(rx)),
            status: Mutex::new(HandshakeStatus::Pending),
            notify: Notify::new(),
            rejected: AtomicBool::new(false),
        }
    }

    fn status(&self) -> HandshakeStatus {
        self.status.lock().unwrap().clone()
    }

    fn finish(&self, result: Result<(), String>) {
        *self.status.lock().unwrap() = match result {
            Ok(()) => HandshakeStatus::Ready,
            Err(message) => HandshakeStatus::Failed(message),
        };
        self.notify.notify_waiters();
    }

    async fn wait_ready(&self) -> Result<(), String> {
        loop {
            let notified = self.notify.notified();
            match self.status() {
                HandshakeStatus::Ready => return Ok(()),
                HandshakeStatus::Failed(message) => return Err(message),
                HandshakeStatus::Pending => notified.await,
            }
        }
    }

    async fn wait_settled(&self) {
        loop {
            let notified = self.notify.notified();
            if !matches!(self.status(), HandshakeStatus::Pending) {
                return;
            }
            notified.await;
        }
    }
}

struct ClientHandler {
    gate: Arc<HandshakeGate>,
    forwards: Arc<Mutex<std::collections::HashMap<String, ForwardHandle>>>,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    /// Remote port forward (R): the server opens a channel for an incoming
    /// connection on a forwarded port. We only accept it when the matching
    /// rule is active, then relay the channel to the configured local target
    /// and account the bytes. Any other request is rejected.
    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: russh::Channel<client::Msg>,
        connected_address: &str,
        connected_port: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: client::ChannelOpenHandle,
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        let matched = {
            let forwards = self.forwards.lock().unwrap();
            forwards
                .values()
                .find(|forward| {
                    forward.kind == ForwardKind::Remote
                        && forward.bind_host == connected_address
                        && forward.bind_port as u32 == connected_port
                })
                .map(|forward| {
                    (
                        forward.target.clone(),
                        Arc::clone(&forward.bytes_up),
                        Arc::clone(&forward.bytes_down),
                    )
                })
        };
        let Some((target, bytes_up, bytes_down)) = matched else {
            let _ = reply
                .reject(russh::ChannelOpenFailure::AdministrativelyProhibited)
                .await;
            return Ok(());
        };
        let (host, port) = match split_target(&target) {
            Ok(value) => value,
            Err(_) => {
                let _ = reply
                    .reject(russh::ChannelOpenFailure::ConnectFailed)
                    .await;
                return Ok(());
            }
        };
        match tokio::time::timeout(CONNECT_TIMEOUT, TcpStream::connect((host.as_str(), port))).await
        {
            Ok(Ok(stream)) => {
                let _ = stream.set_nodelay(true);
                reply.accept().await;
                tokio::spawn(relay_forward(channel, stream, bytes_up, bytes_down));
            }
            _ => {
                let _ = reply
                    .reject(russh::ChannelOpenFailure::ConnectFailed)
                    .await;
            }
        }
        Ok(())
    }

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let public = server_public_key.public_key();
        let observation = HostKeyObservation {
            algorithm: public.algorithm().to_string(),
            fingerprint: public.fingerprint(HashAlg::Sha256).to_string(),
        };
        *self.gate.observed.lock().unwrap() = Some(observation);
        self.gate.notify.notify_waiters();
        let receiver = match self.gate.decision_rx.lock().unwrap().take() {
            Some(receiver) => receiver,
            None => return Ok(false),
        };
        match receiver.await {
            Ok(true) => Ok(true),
            Ok(false) | Err(_) => {
                self.gate.rejected.store(true, Ordering::SeqCst);
                Ok(false)
            }
        }
    }
}

/// One event from the tokio reader in stream order.
enum OutputEvent {
    Data(Vec<u8>),
    Exit(i32),
}

/// Commands for the channel writer task. Input runs ahead of window changes
/// and close in arrival order.
enum IoCommand {
    Data(Vec<u8>),
    Resize { cols: u32, rows: u32 },
    Close,
}

struct SessionState {
    handle: Option<Arc<Handle<ClientHandler>>>,
    authenticated: bool,
    shell_open: bool,
}

/// A live port-forwarding rule. Downstream bytes (server -> client) travel on
/// the channel; `bytes_down` counts data received from the remote side and
/// `bytes_up` counts data sent toward the remote side (the convention shown
/// in the tunnel status, e.g. "↑ 120 MB · ↓ 340 MB").
#[derive(Clone)]
struct ForwardHandle {
    kind: ForwardKind,
    /// For Local/Remote: `host:port` bound on the near side. For Dynamic:
    /// `127.0.0.1:port` the SOCKS5 listener listens on.
    bind: String,
    bind_host: String,
    bind_port: u16,
    /// For Local: `host:port` dialed on the remote side. For Remote: local
    /// `host:port` the forwarded channel connects to. Empty for Dynamic.
    target: String,
    bytes_up: Arc<AtomicU64>,
    bytes_down: Arc<AtomicU64>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ForwardKind {
    Local,
    Remote,
    Dynamic,
}

impl ForwardKind {
    fn parse(value: &str) -> Result<Self, String> {
        match value {
            "local" => Ok(ForwardKind::Local),
            "remote" => Ok(ForwardKind::Remote),
            "dynamic" => Ok(ForwardKind::Dynamic),
            _ => Err("forward kind is invalid".to_owned()),
        }
    }

}

struct SshInner {
    shared: Arc<Shared>,
    gate: Mutex<Option<Arc<HandshakeGate>>>,
    state: AsyncMutex<SessionState>,
    io_tx: Mutex<Option<mpsc::UnboundedSender<IoCommand>>>,
    pending_input: AtomicUsize,
    closed: AtomicBool,
    forwards: Arc<Mutex<std::collections::HashMap<String, ForwardHandle>>>,
    forward_tasks: Mutex<std::collections::HashMap<String, tokio::task::AbortHandle>>,
}

fn validate_host(host: &str) -> Result<String, String> {
    let trimmed = host.trim();
    if trimmed.is_empty() || trimmed.len() > 253 {
        return Err("host address is invalid".to_owned());
    }
    if trimmed
        .chars()
        .any(|ch| ch.is_control() || ch.is_whitespace() || ch == '/' || ch == '@')
    {
        return Err("host address is invalid".to_owned());
    }
    Ok(trimmed.to_owned())
}

fn validate_port(port: u32) -> Result<u16, String> {
    u16::try_from(port)
        .map_err(|_| "port out of range".to_owned())
        .and_then(|value| {
            if value == 0 {
                Err("port out of range".to_owned())
            } else {
                Ok(value)
            }
        })
}

fn checked_size(cols: u32, rows: u32) -> Result<(u32, u32), String> {
    if cols == 0 || rows == 0 || cols > 65_535 || rows > 65_535 {
        return Err("cols and rows must be between 1 and 65535".to_owned());
    }
    Ok((cols, rows))
}

fn validate_term(term: String) -> Result<String, String> {
    let trimmed = term.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err("terminal type is invalid".to_owned());
    }
    if trimmed
        .chars()
        .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return Err("terminal type is invalid".to_owned());
    }
    Ok(trimmed.to_owned())
}

/// Escapes a value for our tiny JSON objects (algorithm/fingerprint are
/// restricted to printable non-quote ASCII by the caller).
fn json_string(value: &str) -> Result<String, String> {
    if value
        .chars()
        .any(|ch| ch.is_control() || ch == '"' || ch == '\\')
    {
        return Err("server host key has an unexpected value".to_owned());
    }
    Ok(format!("\"{value}\""))
}

/// Escapes an arbitrary agent key label into a JSON string value.
fn json_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

impl HostKeyObservation {
    fn to_json(&self) -> Result<String, String> {
        Ok(format!(
            "{{\"algorithm\":{},\"fingerprint\":{}}}",
            json_string(&self.algorithm)?,
            json_string(&self.fingerprint)?
        ))
    }
}

/// Splits a validated `host:port` target into a host string and port number.
fn split_target(target: &str) -> Result<(String, u16), String> {
    let (host, port) = target
        .rsplit_once(':')
        .ok_or_else(|| "forward target must be host:port".to_owned())?;
    let host = validate_host(host)?;
    let port = validate_port(
        port.parse::<u32>()
            .map_err(|_| "forward target port is invalid".to_owned())?,
    )?;
    Ok((host, port))
}

/// Relays one SSH forwarding channel to a local TCP stream, counting bytes in
/// both directions until either side closes. Dropped when the listener or
/// channel ends.
async fn relay_forward(
    channel: russh::Channel<client::Msg>,
    stream: TcpStream,
    bytes_up: Arc<AtomicU64>,
    bytes_down: Arc<AtomicU64>,
) {
    let (mut read_half, write_half) = channel.split();
    let (mut local_read, mut local_write) = stream.into_split();
    let up = Arc::clone(&bytes_up);
    let down = Arc::clone(&bytes_down);

    let upload = async move {
        let mut buf = vec![0u8; 16 * 1024];
        loop {
            let read = match local_read.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            if write_half.data_bytes(buf[..read].to_vec()).await.is_err() {
                break;
            }
            up.fetch_add(read as u64, Ordering::Relaxed);
        }
        let _ = write_half.eof().await;
        let _ = write_half.close().await;
    };

    let download = async move {
        loop {
            match read_half.wait().await {
                Some(ChannelMsg::Data { data }) => {
                    if local_write.write_all(&data).await.is_err() {
                        break;
                    }
                    down.fetch_add(data.len() as u64, Ordering::Relaxed);
                }
                Some(ChannelMsg::ExtendedData { data, .. }) => {
                    if local_write.write_all(&data).await.is_err() {
                        break;
                    }
                    down.fetch_add(data.len() as u64, Ordering::Relaxed);
                }
                Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break,
                Some(_) => {}
            }
        }
        let _ = local_write.shutdown().await;
    };

    // Whichever direction ends first tears the relay down. When the local
    // side finishes (0) the channel close lets the remote side drain, so it
    // is given a short grace period; a remote close (1) ends the local write.
    let (done_tx, mut done_rx) = mpsc::channel::<u8>(2);
    let upload_tx = done_tx.clone();
    let upload_task = tokio::spawn(async move {
        upload.await;
        let _ = upload_tx.send(0).await;
    });
    let mut download_task = tokio::spawn(async move {
        download.await;
        let _ = done_tx.send(1).await;
    });
    match done_rx.recv().await {
        Some(0) => {
            let _ = tokio::time::timeout(Duration::from_secs(5), &mut download_task).await;
            download_task.abort();
        }
        _ => {
            upload_task.abort();
        }
    }
}

/// Pipes one accepted local TCP connection through an SSH direct-tcpip channel
/// (used by both Local and Dynamic/SOCKS5 forwards).
async fn relay_direct_tcpip(
    mut stream: TcpStream,
    handle: Arc<Handle<ClientHandler>>,
    target_host: String,
    target_port: u16,
    bytes_up: Arc<AtomicU64>,
    bytes_down: Arc<AtomicU64>,
    socks5: bool,
) {
    match handle
        .channel_open_direct_tcpip(target_host, target_port as u32, "127.0.0.1", 0)
        .await
    {
        Ok(channel) => {
            if socks5 {
                // CONNECT succeeded: reply with an unused bound address.
                let reply = [5u8, 0, 0, 1, 0, 0, 0, 0, 0, 0];
                if stream.write_all(&reply).await.is_err() {
                    return;
                }
            }
            relay_forward(channel, stream, bytes_up, bytes_down).await;
        }
        Err(_) => {
            if socks5 {
                let reply = [5u8, 1, 0, 1, 0, 0, 0, 0, 0, 0];
                let _ = stream.write_all(&reply).await;
            }
        }
    }
}

/// Validates a forwarding rule id (`[A-Za-z0-9_-]`, 1..=64 chars).
fn validate_forward_id(id: &str) -> Result<String, String> {
    if id.is_empty() || id.len() > 64 {
        return Err("forward id is invalid".to_owned());
    }
    if !id
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("forward id is invalid".to_owned());
    }
    Ok(id.to_owned())
}

/// Validates a listen address for a forwarding rule; an empty value means
/// loopback only.
fn validate_bind_host(host: &str) -> Result<String, String> {
    let trimmed = host.trim();
    if trimmed.is_empty() {
        return Ok("127.0.0.1".to_owned());
    }
    validate_host(trimmed)
}

/// Minimal SOCKS5 (RFC 1928) no-auth handshake + CONNECT for dynamic forwards.
/// Only connect requests are supported; anything else is rejected.
async fn socks5_handshake(stream: &mut TcpStream) -> Result<(String, u16), String> {
    let mut greeting = [0u8; 2];
    stream
        .read_exact(&mut greeting)
        .await
        .map_err(|_| "socks5: greeting read failed".to_owned())?;
    if greeting[0] != 5 {
        return Err("socks5: unsupported version".to_owned());
    }
    let methods_len = greeting[1] as usize;
    let mut methods = vec![0u8; methods_len];
    if methods_len > 0 {
        stream
            .read_exact(&mut methods)
            .await
            .map_err(|_| "socks5: methods read failed".to_owned())?;
    }
    // No authentication offered.
    stream
        .write_all(&[5, 0])
        .await
        .map_err(|_| "socks5: method reply failed".to_owned())?;
    let mut request = [0u8; 4];
    stream
        .read_exact(&mut request)
        .await
        .map_err(|_| "socks5: request read failed".to_owned())?;
    if request[0] != 5 || request[1] != 1 {
        let _ = stream.write_all(&[5, 7, 0, 1, 0, 0, 0, 0, 0, 0]).await;
        return Err("socks5: only CONNECT is supported".to_owned());
    }
    let host = match request[3] {
        1 => {
            let mut octets = [0u8; 4];
            stream
                .read_exact(&mut octets)
                .await
                .map_err(|_| "socks5: ipv4 read failed".to_owned())?;
            std::net::Ipv4Addr::from(octets).to_string()
        }
        3 => {
            let mut len = [0u8; 1];
            stream
                .read_exact(&mut len)
                .await
                .map_err(|_| "socks5: domain length read failed".to_owned())?;
            let mut name = vec![0u8; len[0] as usize];
            stream
                .read_exact(&mut name)
                .await
                .map_err(|_| "socks5: domain read failed".to_owned())?;
            validate_host(
                &String::from_utf8(name).map_err(|_| "socks5: domain is not utf-8".to_owned())?,
            )?
        }
        4 => {
            let mut octets = [0u8; 16];
            stream
                .read_exact(&mut octets)
                .await
                .map_err(|_| "socks5: ipv6 read failed".to_owned())?;
            std::net::Ipv6Addr::from(octets).to_string()
        }
        _ => {
            let _ = stream.write_all(&[5, 8, 0, 1, 0, 0, 0, 0, 0, 0]).await;
            return Err("socks5: unsupported address type".to_owned());
        }
    };
    let mut port_bytes = [0u8; 2];
    stream
        .read_exact(&mut port_bytes)
        .await
        .map_err(|_| "socks5: port read failed".to_owned())?;
    let port = u16::from_be_bytes(port_bytes);
    if port == 0 {
        return Err("socks5: port out of range".to_owned());
    }
    Ok((host, port))
}

impl SshInner {
    fn new() -> Self {
        SshInner {
            shared: Arc::new(Shared::new()),
            gate: Mutex::new(None),
            state: AsyncMutex::new(SessionState {
                handle: None,
                authenticated: false,
                shell_open: false,
            }),
            io_tx: Mutex::new(None),
            pending_input: AtomicUsize::new(0),
            closed: AtomicBool::new(false),
            forwards: Arc::new(Mutex::new(std::collections::HashMap::new())),
            forward_tasks: Mutex::new(std::collections::HashMap::new()),
        }
    }

    fn mark_closed(&self) {
        self.closed.store(true, Ordering::SeqCst);
        self.shared.set_closed();
    }

    async fn do_connect(self: &Arc<Self>, host: String, port: u32) -> Result<String, String> {
        if self.closed.load(Ordering::SeqCst) {
            return Err("SSH client is closed".to_owned());
        }
        if self.gate.lock().unwrap().is_some() || self.state.lock().await.handle.is_some() {
            return Err("SSH client is already connected".to_owned());
        }
        let host = validate_host(&host)?;
        let port = validate_port(port)?;
        let gate = Arc::new(HandshakeGate::new());
        *self.gate.lock().unwrap() = Some(Arc::clone(&gate));

        let stream = match tokio::time::timeout(
            CONNECT_TIMEOUT,
            TcpStream::connect((host.as_str(), port)),
        )
        .await
        {
            Ok(Ok(stream)) => stream,
            Ok(Err(error)) => {
                let message = format!("connect: {error}");
                gate.finish(Err(message.clone()));
                return Err(message);
            }
            Err(_) => {
                let message = "connect: timed out".to_owned();
                gate.finish(Err(message.clone()));
                return Err(message);
            }
        };
        let _ = stream.set_nodelay(true);

        let mut config = client::Config::default();
        config.keepalive_interval = Some(Duration::from_secs(30));
        config.keepalive_max = 3;
        config.nodelay = true;
        let config = Arc::new(config);
        let handler = ClientHandler {
            gate: Arc::clone(&gate),
            forwards: Arc::clone(&self.forwards),
        };
        let connect_inner = Arc::clone(self);
        let connect_gate = Arc::clone(&gate);
        tokio::spawn(async move {
            match client::connect_stream(config, stream, handler).await {
                Ok(handle) => {
                    connect_inner.state.lock().await.handle = Some(Arc::new(handle));
                    connect_gate.finish(Ok(()));
                }
                Err(error) => {
                    let message = if connect_gate.rejected.load(Ordering::SeqCst) {
                        "host key rejected".to_owned()
                    } else {
                        format!("connect: {error}")
                    };
                    connect_gate.finish(Err(message));
                }
            }
        });

        // Resolve once the server's key is known, or the handshake failed
        // before presenting one (TCP error, protocol mismatch).
        loop {
            let notified = gate.notify.notified();
            if let Some(observation) = gate.observed.lock().unwrap().clone() {
                return observation.to_json();
            }
            if let HandshakeStatus::Failed(message) = gate.status() {
                self.mark_closed();
                return Err(message);
            }
            if matches!(gate.status(), HandshakeStatus::Ready) {
                self.mark_closed();
                return Err("host key was not presented".to_owned());
            }
            notified.await;
        }
    }

    async fn do_decide_host_key(&self, accept: bool) -> Result<bool, String> {
        let gate = self
            .gate
            .lock()
            .unwrap()
            .clone()
            .ok_or("SSH is not connecting")?;
        let sender = gate
            .decision_tx
            .lock()
            .unwrap()
            .take()
            .ok_or("host key decision already made")?;
        if sender.send(accept).is_err() {
            return Err("SSH connection already closed".to_owned());
        }
        if !accept {
            let _ = tokio::time::timeout(Duration::from_secs(2), gate.wait_settled()).await;
            self.mark_closed();
            return Ok(false);
        }
        match tokio::time::timeout(CONNECT_TIMEOUT, gate.wait_ready()).await {
            Ok(Ok(())) => Ok(true),
            Ok(Err(message)) => {
                self.mark_closed();
                Err(message)
            }
            Err(_) => {
                self.mark_closed();
                Err("connect: timed out".to_owned())
            }
        }
    }

    async fn do_authenticate_key(&self, user: String, secret: String) -> Result<(), String> {
        let key = decode_secret_key(&secret, None)
            .map_err(|error| format!("ssh key: {error}"))?;
        let mut state = self.state.lock().await;
        let handle = state.handle.as_mut().ok_or("SSH is not connected")?;
        let handle = Arc::get_mut(handle).ok_or("SSH session is busy")?;
        let hash = handle
            .best_supported_rsa_hash()
            .await
            .map_err(|error| format!("ssh auth: {error}"))?
            .flatten();
        let result = handle
            .authenticate_publickey(
                user,
                PrivateKeyWithHashAlg::new(Arc::new(key), hash),
            )
            .await
            .map_err(|error| format!("ssh auth: {error}"))?;
        if result.success() {
            state.authenticated = true;
            Ok(())
        } else {
            Err("ssh auth: public key rejected".to_owned())
        }
    }

    async fn do_authenticate_password(&self, user: String, password: String) -> Result<(), String> {
        let mut state = self.state.lock().await;
        let handle = state.handle.as_mut().ok_or("SSH is not connected")?;
        let handle = Arc::get_mut(handle).ok_or("SSH session is busy")?;
        let result = handle
            .authenticate_password(user, password)
            .await
            .map_err(|error| format!("ssh auth: {error}"))?;
        if result.success() {
            state.authenticated = true;
            Ok(())
        } else {
            Err("ssh auth: password rejected".to_owned())
        }
    }

    /// Authenticates by asking the local ssh-agent to sign with each of its
    /// identities in turn. The agent keeps the private keys; only public-key
    /// blobs and signatures cross the socket.
    async fn connect_agent<S>(
        future: impl std::future::Future<Output = Result<AgentClient<S>, russh::keys::Error>>,
    ) -> Result<AgentClient<S>, String>
    where
        S: AgentStream + Send + Unpin,
    {
        tokio::time::timeout(AGENT_TIMEOUT, future)
            .await
            .map_err(|_| "ssh agent: unavailable: timed out".to_owned())?
            .map_err(|error| format!("ssh agent: unavailable: {error}"))
    }

    #[cfg(unix)]
    async fn do_authenticate_agent(&self, user: String) -> Result<(), String> {
        let mut agent = Self::connect_agent(AgentClient::connect_env()).await?;
        self.authenticate_agent_timeout(user, &mut agent).await
    }

    #[cfg(windows)]
    async fn do_authenticate_agent(&self, user: String) -> Result<(), String> {
        match Self::connect_agent(AgentClient::connect_named_pipe(
            r"\\.\pipe\openssh-ssh-agent",
        ))
        .await
        {
            Ok(mut agent) => self.authenticate_agent_timeout(user, &mut agent).await,
            Err(pipe_error) => {
                let mut agent = Self::connect_agent(AgentClient::connect_pageant())
                    .await
                    .map_err(|error| format!("{error} (named pipe: {pipe_error})"))?;
                self.authenticate_agent_timeout(user, &mut agent).await
            }
        }
    }

    #[cfg(not(any(unix, windows)))]
    async fn do_authenticate_agent(&self, _user: String) -> Result<(), String> {
        Err("ssh agent: unavailable: no SSH agent on this platform".to_owned())
    }

    /// Agent authentication against an explicit Unix socket so tests can use
    /// a throwaway `ssh-agent` without touching the process environment.
    #[cfg(all(unix, test))]
    async fn do_authenticate_agent_at(
        &self,
        user: String,
        socket: String,
    ) -> Result<(), String> {
        let mut agent = Self::connect_agent(AgentClient::connect_uds(socket)).await?;
        self.authenticate_agent_timeout(user, &mut agent).await
    }

    async fn authenticate_agent_timeout<S>(
        &self,
        user: String,
        agent: &mut AgentClient<S>,
    ) -> Result<(), String>
    where
        S: AgentStream + Send + Unpin,
    {
        tokio::time::timeout(AGENT_TIMEOUT, self.do_authenticate_agent_with(user, agent))
            .await
            .map_err(|_| "ssh agent: timed out".to_owned())?
    }

    /// Lists the identities the local ssh-agent offers as JSON
    /// `[{"label":"…","algorithm":"…","fingerprint":"SHA256:…"}]`.
    /// Only public metadata is returned; private keys stay in the agent.
    #[cfg(unix)]
    async fn do_list_agent_keys(&self) -> Result<String, String> {
        tokio::time::timeout(AGENT_TIMEOUT, async {
            let mut agent = AgentClient::connect_env()
                .await
                .map_err(|error| format!("ssh agent: unavailable: {error}"))?;
            self.list_agent_keys_with(&mut agent).await
        })
        .await
        .map_err(|_| "ssh agent: timed out".to_owned())?
    }

    #[cfg(windows)]
    async fn do_list_agent_keys(&self) -> Result<String, String> {
        tokio::time::timeout(AGENT_TIMEOUT, async {
            match AgentClient::connect_named_pipe(r"\\.\pipe\openssh-ssh-agent").await {
                Ok(mut agent) => self.list_agent_keys_with(&mut agent).await,
                Err(pipe_error) => {
                    let mut agent = AgentClient::connect_pageant().await.map_err(|error| {
                        format!("ssh agent: unavailable: {error} (named pipe: {pipe_error})")
                    })?;
                    self.list_agent_keys_with(&mut agent).await
                }
            }
        })
        .await
        .map_err(|_| "ssh agent: timed out".to_owned())?
    }

    #[cfg(not(any(unix, windows)))]
    async fn do_list_agent_keys(&self) -> Result<String, String> {
        Err("ssh agent: unavailable: no SSH agent on this platform".to_owned())
    }

    #[cfg(all(unix, test))]
    async fn do_list_agent_keys_at(&self, socket: String) -> Result<String, String> {
        tokio::time::timeout(AGENT_TIMEOUT, async {
            let mut agent = AgentClient::connect_uds(socket)
                .await
                .map_err(|error| format!("ssh agent: unavailable: {error}"))?;
            self.list_agent_keys_with(&mut agent).await
        })
        .await
        .map_err(|_| "ssh agent: timed out".to_owned())?
    }

    async fn list_agent_keys_with<S>(
        &self,
        agent: &mut AgentClient<S>,
    ) -> Result<String, String>
    where
        S: AgentStream + Send + Unpin,
    {
        let identities = agent
            .request_identities()
            .await
            .map_err(|error| format!("ssh agent: {error}"))?;
        let mut items = Vec::with_capacity(identities.len());
        for identity in identities {
            let key = identity.public_key();
            let algorithm = key.algorithm().to_string();
            let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();
            let comment = identity.comment().trim();
            let label: String = if comment.is_empty() {
                algorithm.clone()
            } else {
                comment.chars().take(80).collect()
            };
            items.push(format!(
                "{{\"label\":{},\"algorithm\":{},\"fingerprint\":{}}}",
                json_escape(&label),
                json_escape(&algorithm),
                json_escape(&fingerprint)
            ));
        }
        Ok(format!("[{}]", items.join(",")))
    }

    async fn do_authenticate_agent_with<S>(
        &self,
        user: String,
        agent: &mut AgentClient<S>,
    ) -> Result<(), String>
    where
        S: AgentStream + Send + Unpin,
    {
        let identities = agent
            .request_identities()
            .await
            .map_err(|error| format!("ssh agent: {error}"))?;
        if identities.is_empty() {
            return Err("ssh agent: no identities".to_owned());
        }
        let mut state = self.state.lock().await;
        let handle = state.handle.as_mut().ok_or("SSH is not connected")?;
        let handle = Arc::get_mut(handle).ok_or("SSH session is busy")?;
        let hash = handle
            .best_supported_rsa_hash()
            .await
            .map_err(|error| format!("ssh auth: {error}"))?
            .flatten();
        let mut accepted = false;
        let mut sign_error: Option<String> = None;
        for identity in identities {
            let result = match identity {
                AgentIdentity::PublicKey { key, .. } => {
                    let hash = if matches!(key.algorithm(), russh::keys::Algorithm::Rsa { .. }) {
                        hash
                    } else {
                        None
                    };
                    handle
                        .authenticate_publickey_with(user.clone(), key, hash, agent)
                        .await
                }
                AgentIdentity::Certificate { certificate, .. } => {
                    let hash = if matches!(
                        certificate.algorithm(),
                        russh::keys::Algorithm::Rsa { .. }
                    ) {
                        hash
                    } else {
                        None
                    };
                    handle
                        .authenticate_certificate_with(user.clone(), certificate, hash, agent)
                        .await
                }
            };
            match result {
                Ok(outcome) if outcome.success() => {
                    accepted = true;
                    break;
                }
                Ok(_) => {}
                Err(error) => {
                    // One unusable identity (locked smartcard, declined
                    // confirmation) must not block later identities.
                    sign_error = Some(format!("ssh agent: {error}"));
                }
            }
        }
        if accepted {
            state.authenticated = true;
            Ok(())
        } else if let Some(error) = sign_error {
            Err(error)
        } else {
            Err("ssh auth: agent key rejected".to_owned())
        }
    }

    /// Starts one port-forwarding rule. `kind` is `local` (bind locally, dial
    /// `target` through the SSH server), `remote` (ask the server to listen on
    /// `bind` and relay back to `target` locally), or `dynamic` (local SOCKS5
    /// proxy; the server picks the destination per connection). Requires an
    /// authenticated session. Resolves with JSON `{"id","bind","port"}`.
    async fn do_start_forward(
        self: &Arc<Self>,
        id: String,
        kind: String,
        bind_host: String,
        bind_port: u32,
        target_host: String,
        target_port: u32,
    ) -> Result<String, String> {
        if self.closed.load(Ordering::SeqCst) {
            return Err("SSH session is closed".to_owned());
        }
        let id = validate_forward_id(&id)?;
        let kind = ForwardKind::parse(&kind)?;
        let bind_host = validate_bind_host(&bind_host)?;
        let handle = {
            let state = self.state.lock().await;
            if !state.authenticated {
                return Err("SSH is not authenticated".to_owned());
            }
            state.handle.as_ref().ok_or("SSH is not connected")?.clone()
        };
        if self.forwards.lock().unwrap().contains_key(&id) {
            return Err("forward id is already active".to_owned());
        }
        let bytes_up = Arc::new(AtomicU64::new(0));
        let bytes_down = Arc::new(AtomicU64::new(0));
        match kind {
            ForwardKind::Local | ForwardKind::Dynamic => {
                let port = u16::try_from(bind_port).map_err(|_| "port out of range".to_owned())?;
                let listener = TcpListener::bind((bind_host.as_str(), port))
                    .await
                    .map_err(|error| format!("forward bind: {error}"))?;
                let actual_port = listener
                    .local_addr()
                    .map_err(|error| format!("forward bind: {error}"))?
                    .port();
                let bind = format!("{bind_host}:{actual_port}");
                let target = match kind {
                    ForwardKind::Local => {
                        if target_host.trim().is_empty() {
                            return Err("forward target is invalid".to_owned());
                        }
                        let (host, port) =
                            split_target(&format!("{}:{}", target_host.trim(), target_port))?;
                        format!("{host}:{port}")
                    }
                    _ => String::new(),
                };
                let entry = ForwardHandle {
                    kind,
                    bind: bind.clone(),
                    bind_host: bind_host.clone(),
                    bind_port: actual_port,
                    target: target.clone(),
                    bytes_up: Arc::clone(&bytes_up),
                    bytes_down: Arc::clone(&bytes_down),
                };
                self.forwards.lock().unwrap().insert(id.clone(), entry);
                let forward_handle = Arc::clone(&handle);
                let task = tokio::spawn(async move {
                    let mut connections = tokio::task::JoinSet::new();
                    loop {
                        let (mut stream, _) = match listener.accept().await {
                            Ok(pair) => pair,
                            Err(_) => break,
                        };
                        let _ = stream.set_nodelay(true);
                        while connections.try_join_next().is_some() {}
                        let handle = Arc::clone(&forward_handle);
                        let up = Arc::clone(&bytes_up);
                        let down = Arc::clone(&bytes_down);
                        let target = target.clone();
                        connections.spawn(async move {
                            match kind {
                                ForwardKind::Local => {
                                    let Ok((host, port)) = split_target(&target) else {
                                        return;
                                    };
                                    relay_direct_tcpip(stream, handle, host, port, up, down, false)
                                        .await;
                                }
                                ForwardKind::Dynamic => {
                                    if let Ok((host, port)) = socks5_handshake(&mut stream).await {
                                        relay_direct_tcpip(
                                            stream, handle, host, port, up, down, true,
                                        )
                                        .await;
                                    }
                                }
                                ForwardKind::Remote => {}
                            }
                        });
                    }
                    // Listener ended: abort any active relays for this rule.
                    connections.abort_all();
                });
                let abort = task.abort_handle();
                self.forward_tasks.lock().unwrap().insert(id.clone(), abort);
                Ok(format!(
                    "{{\"id\":{},\"bind\":{},\"port\":{}}}",
                    json_escape(&id),
                    json_escape(&bind),
                    actual_port
                ))
            }
            ForwardKind::Remote => {
                // `0` lets the server assign the port.
                let port = u16::try_from(bind_port).map_err(|_| "port out of range".to_owned())?;
                if target_host.trim().is_empty() {
                    return Err("forward target is invalid".to_owned());
                }
                let (target_host, target_port) =
                    split_target(&format!("{}:{}", target_host.trim(), target_port))?;
                let target = format!("{target_host}:{target_port}");
                // Register before asking the server: it may open a forwarded
                // channel as soon as it accepts the request.
                let entry = ForwardHandle {
                    kind,
                    bind: format!("{bind_host}:{port}"),
                    bind_host: bind_host.clone(),
                    bind_port: port,
                    target: target.clone(),
                    bytes_up: Arc::clone(&bytes_up),
                    bytes_down: Arc::clone(&bytes_down),
                };
                self.forwards.lock().unwrap().insert(id.clone(), entry);
                let assigned = match handle.tcpip_forward(bind_host.clone(), port as u32).await {
                    Ok(value) => value,
                    Err(error) => {
                        self.forwards.lock().unwrap().remove(&id);
                        return Err(format!("ssh forward: {error}"));
                    }
                };
                let actual_port = if port == 0 {
                    if assigned == 0 || assigned > 65_535 {
                        self.forwards.lock().unwrap().remove(&id);
                        return Err("ssh forward: server did not assign a port".to_owned());
                    }
                    assigned as u16
                } else if assigned == 0 {
                    port
                } else {
                    assigned as u16
                };
                let bind = format!("{bind_host}:{actual_port}");
                if let Some(entry) = self.forwards.lock().unwrap().get_mut(&id) {
                    entry.bind = bind.clone();
                    entry.bind_port = actual_port;
                }
                Ok(format!(
                    "{{\"id\":{},\"bind\":{},\"port\":{}}}",
                    json_escape(&id),
                    json_escape(&bind),
                    actual_port
                ))
            }
        }
    }

    /// Stops one forwarding rule: aborts a local listener (and its active
    /// relays) or cancels a server-side remote forward.
    async fn do_stop_forward(&self, id: String) -> Result<(), String> {
        let entry = self
            .forwards
            .lock()
            .unwrap()
            .remove(&id)
            .ok_or("forward is not active")?;
        if let Some(abort) = self.forward_tasks.lock().unwrap().remove(&id) {
            abort.abort();
        }
        if entry.kind == ForwardKind::Remote {
            let handle = self.state.lock().await.handle.clone();
            if let Some(handle) = handle {
                let _ = handle
                    .cancel_tcpip_forward(entry.bind_host, entry.bind_port as u32)
                    .await;
            }
        }
        Ok(())
    }

    /// Snapshot of every active forwarding rule as JSON
    /// `[{"id","up","down"}]`; `up` counts bytes toward the SSH side and
    /// `down` bytes from it.
    fn do_forward_stats(&self) -> Result<String, String> {
        let forwards = self.forwards.lock().unwrap();
        let mut out = String::from("[");
        for (index, (id, forward)) in forwards.iter().enumerate() {
            if index > 0 {
                out.push(',');
            }
            out.push_str(&format!(
                "{{\"id\":{},\"up\":{},\"down\":{}}}",
                json_escape(id),
                forward.bytes_up.load(Ordering::Relaxed),
                forward.bytes_down.load(Ordering::Relaxed)
            ));
        }
        out.push(']');
        Ok(out)
    }

    async fn do_open_shell(
        self: &Arc<Self>,
        cols: u32,
        rows: u32,
        term: String,
    ) -> Result<(), String> {
        let (cols, rows) = checked_size(cols, rows)?;
        let term = validate_term(term)?;
        let mut state = self.state.lock().await;
        if state.shell_open {
            return Err("SSH shell is already open".to_owned());
        }
        if !state.authenticated {
            return Err("SSH is not authenticated".to_owned());
        }
        let handle = state
            .handle
            .as_ref()
            .ok_or("SSH is not connected")?
            .clone();
        let channel = handle
            .channel_open_session()
            .await
            .map_err(|error| format!("ssh channel: {error}"))?;
        channel
            .request_pty(true, &term, cols, rows, 0, 0, &[])
            .await
            .map_err(|error| format!("ssh pty: {error}"))?;
        channel
            .request_shell(true)
            .await
            .map_err(|error| format!("ssh shell: {error}"))?;
        let (mut read_half, write_half) = channel.split();
        state.shell_open = true;
        drop(state);

        // Output: tokio reader -> bounded channel -> blocking buffer thread,
        // so a full 4 MiB buffer never blocks a runtime worker thread. Exit
        // status travels on the same queue to keep it ordered after output.
        let (out_tx, mut out_rx) = mpsc::channel::<OutputEvent>(OUTPUT_QUEUE_CHUNKS);
        let reader_shared = Arc::clone(&self.shared);
        std::thread::spawn(move || {
            while let Some(event) = out_rx.blocking_recv() {
                match event {
                    OutputEvent::Data(chunk) => reader_shared.push(&chunk),
                    OutputEvent::Exit(code) => reader_shared.mark_exit(code),
                }
            }
            reader_shared.mark_finished();
        });
        tokio::spawn(async move {
            loop {
                match read_half.wait().await {
                    Some(ChannelMsg::Data { data }) => {
                        if out_tx.send(OutputEvent::Data(data.to_vec())).await.is_err() {
                            break;
                        }
                    }
                    Some(ChannelMsg::ExtendedData { data, .. }) => {
                        if out_tx.send(OutputEvent::Data(data.to_vec())).await.is_err() {
                            break;
                        }
                    }
                    Some(ChannelMsg::ExitStatus { exit_status }) => {
                        if out_tx
                            .send(OutputEvent::Exit(exit_status as i32))
                            .await
                            .is_err()
                        {
                            break;
                        }
                    }
                    Some(ChannelMsg::ExitSignal { .. }) => {}
                    Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) => break,
                    Some(_) => {}
                    None => break,
                }
            }
        });

        let (io_tx, mut io_rx) = mpsc::unbounded_channel::<IoCommand>();
        *self.io_tx.lock().unwrap() = Some(io_tx);
        let io_inner = Arc::clone(self);
        tokio::spawn(async move {
            let write_half = write_half;
            while let Some(command) = io_rx.recv().await {
                match command {
                    IoCommand::Data(data) => {
                        let len = data.len();
                        let result = write_half.data_bytes(data).await;
                        io_inner.pending_input.fetch_sub(len, Ordering::SeqCst);
                        if result.is_err() {
                            break;
                        }
                    }
                    IoCommand::Resize { cols, rows } => {
                        let _ = write_half.window_change(cols, rows, 0, 0).await;
                    }
                    IoCommand::Close => break,
                }
            }
            let _ = write_half.eof().await;
            let _ = write_half.close().await;
            let _ = handle
                .disconnect(russh::Disconnect::ByApplication, "", "en")
                .await;
            io_inner.mark_closed();
        });
        Ok(())
    }

    fn write(&self, data: Vec<u8>) -> Result<(), String> {
        if data.is_empty() {
            return Ok(());
        }
        if self.closed.load(Ordering::SeqCst) {
            return Err("SSH session is closed".to_owned());
        }
        let sender = self
            .io_tx
            .lock()
            .unwrap()
            .clone()
            .ok_or("SSH shell is not running")?;
        let pending = self.pending_input.load(Ordering::SeqCst);
        if pending + data.len() > MAX_INPUT_BYTES {
            return Err("SSH input queue is full".to_owned());
        }
        self.pending_input.fetch_add(data.len(), Ordering::SeqCst);
        sender.send(IoCommand::Data(data)).map_err(|_| {
            "SSH session is closed".to_owned()
        })
    }

    fn resize(&self, cols: u32, rows: u32) -> Result<(), String> {
        let (cols, rows) = checked_size(cols, rows)?;
        if self.closed.load(Ordering::SeqCst) {
            return Err("SSH session is closed".to_owned());
        }
        let sender = self
            .io_tx
            .lock()
            .unwrap()
            .clone()
            .ok_or("SSH shell is not running")?;
        sender
            .send(IoCommand::Resize { cols, rows })
            .map_err(|_| "SSH session is closed".to_owned())
    }

    async fn shutdown(&self) {
        self.forwards.lock().unwrap().clear();
        let handle = self.state.lock().await.handle.take();
        if let Some(handle) = handle {
            let _ = handle
                .disconnect(russh::Disconnect::ByApplication, "", "en")
                .await;
        }
    }

    fn close(self: &Arc<Self>) {
        if self.closed.swap(true, Ordering::SeqCst) {
            self.shared.set_closed();
            return;
        }
        self.shared.set_closed();
        if let Some(gate) = self.gate.lock().unwrap().take() {
            if let Some(sender) = gate.decision_tx.lock().unwrap().take() {
                gate.rejected.store(true, Ordering::SeqCst);
                let _ = sender.send(false);
            }
        }
        if let Some(sender) = self.io_tx.lock().unwrap().take() {
            let _ = sender.send(IoCommand::Close);
        }
        // Stop every forwarding rule; aborting a listener task drops its
        // listener and JoinSet, which aborts active relays too.
        let mut tasks = self.forward_tasks.lock().unwrap();
        for (_, abort) in tasks.drain() {
            abort.abort();
        }
        drop(tasks);
        let inner = Arc::clone(self);
        match tokio::runtime::Handle::try_current() {
            Ok(runtime) => {
                runtime.spawn(async move {
                    inner.shutdown().await;
                });
            }
            Err(_) => {
                std::thread::spawn(move || {
                    if let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
                        .enable_all()
                        .build()
                    {
                        runtime.block_on(inner.shutdown());
                    }
                });
            }
        }
    }
}

/// A remote SSH session owned by the native side.
#[class]
pub struct SshClient {
    inner: Arc<SshInner>,
}

impl Drop for SshClient {
    fn drop(&mut self) {
        self.close();
    }
}

#[class]
impl SshClient {
    /// Creates an idle SSH client.
    pub fn new() -> Self {
        SshClient {
            inner: Arc::new(SshInner::new()),
        }
    }

    /// Opens TCP + SSH key exchange to `host:port` and resolves with the
    /// server host key as JSON `{"algorithm":"...","fingerprint":"SHA256:..."}`
    /// once presented; the handshake stays paused until [`SshClient::decide_host_key`].
    pub async fn connect(this: Instance<Self>, host: String, port: u32) -> Result<String, String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_connect(host, port).await })
            .await
            .map_err(|error| format!("ssh connect task: {error}"))?
    }

    /// Accepts (completes the handshake) or rejects (closes the connection)
    /// the server host key presented by [`SshClient::connect`]. Resolves
    /// `true` once the handshake completed, `false` when rejected.
    pub async fn decide_host_key(this: Instance<Self>, accept: bool) -> Result<bool, String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_decide_host_key(accept).await })
            .await
            .map_err(|error| format!("ssh host key task: {error}"))?
    }

    /// Authenticates with an OpenSSH private key (already decrypted).
    pub async fn authenticate_key(
        this: Instance<Self>,
        user: String,
        secret: String,
    ) -> Result<(), String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_authenticate_key(user, secret).await })
            .await
            .map_err(|error| format!("ssh auth task: {error}"))?
    }

    /// Authenticates with a password (used once, never stored or logged).
    pub async fn authenticate_password(
        this: Instance<Self>,
        user: String,
        password: String,
    ) -> Result<(), String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_authenticate_password(user, password).await })
            .await
            .map_err(|error| format!("ssh auth task: {error}"))?
    }

    /// Lists the public identities registered in the local ssh-agent as JSON
    /// (`label`, `algorithm`, `fingerprint`); private keys never leave it.
    pub async fn list_agent_keys(this: Instance<Self>) -> Result<String, String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_list_agent_keys().await })
            .await
            .map_err(|error| format!("ssh agent task: {error}"))?
    }

    /// Authenticates through the local ssh-agent, trying each loaded identity
    /// (including OpenSSH certificates) until the server accepts one.
    pub async fn authenticate_agent(this: Instance<Self>, user: String) -> Result<(), String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_authenticate_agent(user).await })
            .await
            .map_err(|error| format!("ssh auth task: {error}"))?
    }

    /// Starts one port-forwarding rule on an authenticated connection.
    /// `kind` is `local`, `remote`, or `dynamic`; resolves with JSON
    /// `{"id":"...","bind":"host:port","port":N}` (an ephemeral port when 0
    /// was requested).
    pub async fn start_forward(
        this: Instance<Self>,
        id: String,
        kind: String,
        bind_host: String,
        bind_port: u32,
        target_host: String,
        target_port: u32,
    ) -> Result<String, String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move {
            inner
                .do_start_forward(id, kind, bind_host, bind_port, target_host, target_port)
                .await
        })
        .await
        .map_err(|error| format!("ssh forward task: {error}"))?
    }

    /// Stops one forwarding rule by id.
    pub async fn stop_forward(this: Instance<Self>, id: String) -> Result<(), String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_stop_forward(id).await })
            .await
            .map_err(|error| format!("ssh forward task: {error}"))?
    }

    /// Returns active forwarding rules and byte counters as JSON
    /// `[{"id":"...","up":N,"down":N}]`.
    pub fn forward_stats(this: Instance<Self>) -> Result<String, String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        inner.do_forward_stats()
    }

    /// Opens a session channel with a PTY sized `cols` x `rows` and a login
    /// shell. Requires a successful authentication first.
    pub async fn open_shell(
        this: Instance<Self>,
        cols: u32,
        rows: u32,
        term: String,
    ) -> Result<(), String> {
        let inner = this.with(|client| Arc::clone(&client.inner));
        background(async move { inner.do_open_shell(cols, rows, term).await })
            .await
            .map_err(|error| format!("ssh shell task: {error}"))?
    }

    /// Waits for the next output chunk; an empty array once the stream ended
    /// or the session closed. Call it in a loop from TSX.
    pub async fn next_output(this: Instance<Self>) -> Result<Vec<u8>, String> {
        let shared = this.with(|client| Arc::clone(&client.inner.shared));
        blocking(move || shared.wait_output())
            .await
            .map_err(|error| format!("output task: {error}"))?
    }

    /// Waits for the remote shell to exit; resolves with its exit status, or
    /// `null` if the session closed first.
    pub async fn wait_exit(this: Instance<Self>) -> Result<Option<i32>, String> {
        let shared = this.with(|client| Arc::clone(&client.inner.shared));
        let code = blocking(move || shared.wait_exit())
            .await
            .map_err(|error| format!("exit task: {error}"))?;
        Ok(code)
    }

    /// Queues `data` for the SSH channel writer without blocking.
    pub fn write(&mut self, data: Vec<u8>) -> Result<(), String> {
        self.inner.write(data)
    }

    /// Resizes the remote PTY to `cols` x `rows`.
    pub fn resize(&mut self, cols: u32, rows: u32) -> Result<(), String> {
        self.inner.resize(cols, rows)
    }

    /// Closes the SSH session and wakes all waiters. Safe to call more than
    /// once.
    pub fn close(&mut self) {
        self.inner.close();
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use std::net::SocketAddr;
    use russh::server::{
        Auth, ChannelOpenHandle, Msg as ServerMsg, Server as _, Session as ServerSession,
        VerifiedPublicKey,
    };
    use russh::{Channel, ChannelId, Pty};
    use tokio::net::TcpListener;

    /// Lets a test drive the server side of a remote forward: the handler
    /// hands over the session handle when `tcpip_forward` succeeds.
    static FORWARD_HANDLE: std::sync::Mutex<Option<mpsc::UnboundedSender<(u32, russh::server::Handle)>>> =
        std::sync::Mutex::new(None);
    static FORWARD_PORTS: std::sync::Mutex<Vec<(String, u32)>> =
        std::sync::Mutex::new(Vec::new());

    /// Test-only ed25519 keys (generated with ssh-keygen, used nowhere else).
    const HOST_KEY: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACBHzLnoqhrHVT9woLJwRSNsD6jpxqaEsoJGK0CLWSgBqwAAAJidsawgnbGs
IAAAAAtzc2gtZWQyNTUxOQAAACBHzLnoqhrHVT9woLJwRSNsD6jpxqaEsoJGK0CLWSgBqw
AAAEBcGCRv/vEvzgWwGiMidOv55z36b/kpZlHsEVdYWH+9GEfMueiqGsdVP3CgsnBFI2wP
qOnGpoSygkYrQItZKAGrAAAAEnNjYW5saW5lLXRlc3QtaG9zdAECAw==
-----END OPENSSH PRIVATE KEY-----";
    const CLIENT_KEY: &str = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\nQyNTUxOQAAACBTDcOB7qbzCwO97jqYQCuYIGhlhDDCiHzSktI2ixpCkwAAAJh9hDVifYQ1\nYgAAAAtzc2gtZWQyNTUxOQAAACBTDcOB7qbzCwO97jqYQCuYIGhlhDDCiHzSktI2ixpCkw\nAAAEDRVlV4FONsJvZTrsvOZZAO9iFkTO517fk2ov8bP9AjjVMNw4HupvMLA73uOphAK5gg\naGWEMMKIfNKS0jaLGkKTAAAAEnNjYW5saW5lLXRlc3QtdXNlcgECAw==\n-----END OPENSSH PRIVATE KEY-----";

    struct TestServer {
        accept_keys: bool,
    }

    impl russh::server::Server for TestServer {
        type Handler = TestHandler;
        fn new_client(&mut self, _: Option<SocketAddr>) -> TestHandler {
            TestHandler {
                accept_keys: self.accept_keys,
                shell_channel: None,
            }
        }
    }

    struct TestHandler {
        accept_keys: bool,
        shell_channel: Option<ChannelId>,
    }

    impl russh::server::Handler for TestHandler {
        type Error = russh::Error;

        async fn auth_publickey(
            &mut self,
            _user: &str,
            _key: VerifiedPublicKey<'_>,
        ) -> Result<Auth, Self::Error> {
            if self.accept_keys {
                Ok(Auth::Accept)
            } else {
                Ok(Auth::reject())
            }
        }

        async fn auth_password(
            &mut self,
            user: &str,
            password: &str,
        ) -> Result<Auth, Self::Error> {
            if user == "deploy" && password == "s3cret" {
                Ok(Auth::Accept)
            } else {
                Ok(Auth::reject())
            }
        }

        async fn channel_open_session(
            &mut self,
            _channel: Channel<ServerMsg>,
            reply: ChannelOpenHandle,
            _session: &mut ServerSession,
        ) -> Result<(), Self::Error> {
            reply.accept().await;
            Ok(())
        }

        async fn pty_request(
            &mut self,
            channel: ChannelId,
            _term: &str,
            _cols: u32,
            _rows: u32,
            _pix_width: u32,
            _pix_height: u32,
            _modes: &[(Pty, u32)],
            session: &mut ServerSession,
        ) -> Result<(), Self::Error> {
            session.channel_success(channel)?;
            Ok(())
        }

        async fn shell_request(
            &mut self,
            channel: ChannelId,
            session: &mut ServerSession,
        ) -> Result<(), Self::Error> {
            self.shell_channel = Some(channel);
            session.channel_success(channel)?;
            session.data(channel, b"welcome\r\n".to_vec())?;
            Ok(())
        }

        async fn data(
            &mut self,
            channel: ChannelId,
            data: &[u8],
            session: &mut ServerSession,
        ) -> Result<(), Self::Error> {
            // Only the shell channel echoes here; forwarded channels are
            // served by their own relay task.
            if self.shell_channel != Some(channel) {
                return Ok(());
            }
            if data == b"exit\r\n" {
                session.exit_status_request(channel, 7)?;
                session.eof(channel)?;
                session.close(channel)?;
                return Ok(());
            }
            session.data(channel, data.to_vec())?;
            Ok(())
        }

        async fn channel_open_direct_tcpip(
            &mut self,
            channel: Channel<ServerMsg>,
            _host_to_connect: &str,
            _port_to_connect: u32,
            _originator_address: &str,
            _originator_port: u32,
            reply: ChannelOpenHandle,
            _session: &mut ServerSession,
        ) -> Result<(), Self::Error> {
            reply.accept().await;
            // Echo whatever the client sends on a direct-tcpip channel.
            let mut stream = channel.into_stream();
            tokio::spawn(async move {
                let mut buf = [0u8; 4096];
                loop {
                    match stream.read(&mut buf).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            if stream.write_all(&buf[..n]).await.is_err() {
                                break;
                            }
                        }
                    }
                }
            });
            Ok(())
        }

        async fn tcpip_forward(
            &mut self,
            address: &str,
            port: &mut u32,
            session: &mut ServerSession,
        ) -> Result<bool, Self::Error> {
            if *port == 0 {
                *port = 43210;
            }
            FORWARD_PORTS
                .lock()
                .unwrap()
                .push((address.to_owned(), *port));
            if let Some(sender) = FORWARD_HANDLE.lock().unwrap().as_ref() {
                let _ = sender.send((*port, session.handle()));
            }
            Ok(true)
        }

        async fn cancel_tcpip_forward(
            &mut self,
            _address: &str,
            _port: u32,
            _session: &mut ServerSession,
        ) -> Result<bool, Self::Error> {
            Ok(true)
        }
    }

    fn start_server() -> u16 {
        start_server_with(true)
    }

    fn start_rejecting_server() -> u16 {
        start_server_with(false)
    }

    fn start_server_with(accept_keys: bool) -> u16 {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        listener.set_nonblocking(true).unwrap();
        std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            runtime.block_on(async move {
                let socket = TcpListener::from_std(listener).unwrap();
                let mut config = russh::server::Config::default();
                config.keys = vec![decode_secret_key(HOST_KEY, None).unwrap()];
                config.auth_rejection_time = Duration::from_millis(10);
                config.auth_rejection_time_initial = Some(Duration::from_millis(0));
                let mut server = TestServer { accept_keys };
                let _ = server.run_on_socket(Arc::new(config), &socket).await;
            });
        });
        port
    }

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
    }

    fn host_fingerprint() -> String {
        let key = decode_secret_key(HOST_KEY, None).unwrap();
        key.public_key()
            .fingerprint(HashAlg::Sha256)
            .to_string()
    }

    async fn wait_for(shared: &Arc<Shared>, needle: &[u8]) -> Vec<u8> {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        let mut acc = Vec::new();
        loop {
            acc.extend_from_slice(&shared.drain_now());
            if acc.windows(needle.len()).any(|window| window == needle) {
                return acc;
            }
            assert!(
                tokio::time::Instant::now() < deadline,
                "timed out waiting for {:?}; got {:?}",
                String::from_utf8_lossy(needle),
                String::from_utf8_lossy(&acc)
            );
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    #[test]
    fn host_key_decision_gates_the_handshake() {
        let port = start_server();
        let rt = runtime();
        rt.block_on(async {
            let inner = Arc::new(SshInner::new());
            let observed = parse_observation(
                &inner.do_connect("127.0.0.1".into(), port as u32).await.unwrap(),
            );
            assert_eq!(observed.algorithm, "ssh-ed25519");
            assert_eq!(observed.fingerprint, host_fingerprint());
            // Rejecting closes the connection and the handshake task records
            // the failure; nothing is ever authenticated.
            assert_eq!(inner.do_decide_host_key(false).await.unwrap(), false);
            assert!(inner.closed.load(Ordering::SeqCst));
            let status = inner
                .gate
                .lock()
                .unwrap()
                .as_ref()
                .unwrap()
                .status();
            assert!(!matches!(status, HandshakeStatus::Ready));

            let inner = Arc::new(SshInner::new());
            inner.do_connect("127.0.0.1".into(), port as u32).await.unwrap();
            assert_eq!(inner.do_decide_host_key(true).await.unwrap(), true);
            inner.close();
        });
    }

    #[test]
    fn password_auth_shell_io_and_exit_status() {
        let port = start_server();
        let rt = runtime();
        rt.block_on(async {
            let inner = Arc::new(SshInner::new());
            let observation = parse_observation(
                &inner.do_connect("127.0.0.1".into(), port as u32).await.unwrap(),
            );
            assert_eq!(observation.fingerprint, host_fingerprint());
            assert!(inner.do_decide_host_key(true).await.unwrap());
            assert!(inner.do_authenticate_password("deploy".into(), "wrong".into()).await.is_err());
            inner
                .do_authenticate_password("deploy".into(), "s3cret".into())
                .await
                .unwrap();
            inner
                .do_open_shell(80, 24, "xterm-256color".into())
                .await
                .unwrap();
            let shared = Arc::clone(&inner.shared);
            wait_for(&shared, b"welcome\r\n").await;
            inner.write(b"hello\r\n".to_vec()).unwrap();
            wait_for(&shared, b"hello\r\n").await;
            inner.write(b"exit\r\n".to_vec()).unwrap();
            let exit_shared = Arc::clone(&shared);
            let code = tokio::task::spawn_blocking(move || exit_shared.wait_exit())
                .await
                .unwrap();
            assert_eq!(code, Some(7));
            inner.close();
        });
    }

    fn spawn_echo_server() -> u16 {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        listener.set_nonblocking(true).unwrap();
        std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            runtime.block_on(async move {
                let listener = TcpListener::from_std(listener).unwrap();
                loop {
                    let Ok((mut stream, _)) = listener.accept().await else {
                        break;
                    };
                    tokio::spawn(async move {
                        let mut buf = [0u8; 4096];
                        loop {
                            match stream.read(&mut buf).await {
                                Ok(0) | Err(_) => break,
                                Ok(n) => {
                                    if stream.write_all(&buf[..n]).await.is_err() {
                                        break;
                                    }
                                }
                            }
                        }
                    });
                }
            });
        });
        port
    }

    fn parse_forward_stats(json: &str) -> Vec<(String, u64, u64)> {
        // Minimal parser for [{"id":"...","up":N,"down":N}].
        let mut out = Vec::new();
        let mut rest = json;
        while let Some(start) = rest.find("{\"id\":\"") {
            rest = &rest[start + 7..];
            let Some(end) = rest.find('"') else { break };
            let id = rest[..end].to_owned();
            rest = &rest[end..];
            let up_start = rest.find("\"up\":").unwrap() + 5;
            rest = &rest[up_start..];
            let up_end = rest.find(',').unwrap();
            let up: u64 = rest[..up_end].parse().unwrap();
            rest = &rest[up_end..];
            let down_start = rest.find("\"down\":").unwrap() + 7;
            rest = &rest[down_start..];
            let down_end = rest.find('}').unwrap();
            let down: u64 = rest[..down_end].parse().unwrap();
            rest = &rest[down_end..];
            out.push((id, up, down));
        }
        out
    }

    #[test]
    fn local_dynamic_and_remote_forwards_relay_and_account_bytes() {
        let port = start_server();
        let echo_port = spawn_echo_server();
        let rt = runtime();
        rt.block_on(async {
            let inner = Arc::new(SshInner::new());
            inner.do_connect("127.0.0.1".into(), port as u32).await.unwrap();
            assert!(inner.do_decide_host_key(true).await.unwrap());
            inner
                .do_authenticate_password("deploy".into(), "s3cret".into())
                .await
                .unwrap();

            // Local forward: 127.0.0.1:0 -> echo through the SSH server.
            let started = inner
                .do_start_forward(
                    "local-1".into(),
                    "local".into(),
                    "127.0.0.1".into(),
                    0,
                    "127.0.0.1".into(),
                    echo_port as u32,
                )
                .await
                .unwrap();
            let local_port: u16 = started
                .split("\"port\":")
                .nth(1)
                .unwrap()
                .trim_end_matches('}')
                .parse()
                .unwrap();
            let mut conn = TcpStream::connect(("127.0.0.1", local_port)).await.unwrap();
            conn.write_all(b"ping-local").await.unwrap();
            let mut buf = [0u8; 10];
            conn.read_exact(&mut buf).await.unwrap();
            assert_eq!(&buf, b"ping-local");
            // Give the relay a moment to finish accounting.
            tokio::time::sleep(Duration::from_millis(50)).await;
            let stats = parse_forward_stats(&inner.do_forward_stats().unwrap());
            let local = stats.iter().find(|(id, _, _)| id == "local-1").unwrap();
            assert_eq!(local.1, 10);
            assert_eq!(local.2, 10);
            drop(conn);
            inner.do_stop_forward("local-1".into()).await.unwrap();
            assert!(parse_forward_stats(&inner.do_forward_stats().unwrap()).is_empty());

            // Dynamic forward (SOCKS5): CONNECT echo target through the server.
            let started = inner
                .do_start_forward(
                    "socks-1".into(),
                    "dynamic".into(),
                    "127.0.0.1".into(),
                    0,
                    String::new(),
                    0,
                )
                .await
                .unwrap();
            let socks_port: u16 = started
                .split("\"port\":")
                .nth(1)
                .unwrap()
                .trim_end_matches('}')
                .parse()
                .unwrap();
            let mut proxy = TcpStream::connect(("127.0.0.1", socks_port)).await.unwrap();
            proxy.write_all(&[5, 1, 0]).await.unwrap();
            let mut method = [0u8; 2];
            proxy.read_exact(&mut method).await.unwrap();
            assert_eq!(method, [5, 0]);
            proxy
                .write_all(&[5, 1, 0, 1, 127, 0, 0, 1, 0, 80])
                .await
                .unwrap();
            let mut reply_head = [0u8; 4];
            proxy.read_exact(&mut reply_head).await.unwrap();
            assert_eq!(reply_head[0..2], [5, 0]);
            let mut rest = [0u8; 6];
            proxy.read_exact(&mut rest).await.unwrap();
            proxy.write_all(b"ping-socks").await.unwrap();
            let mut echo = [0u8; 10];
            proxy.read_exact(&mut echo).await.unwrap();
            assert_eq!(&echo, b"ping-socks");
            tokio::time::sleep(Duration::from_millis(50)).await;
            let stats = parse_forward_stats(&inner.do_forward_stats().unwrap());
            let socks = stats.iter().find(|(id, _, _)| id == "socks-1").unwrap();
            assert_eq!(socks.1, 10);
            assert_eq!(socks.2, 10);
            drop(proxy);
            inner.do_stop_forward("socks-1".into()).await.unwrap();

            // Remote forward: server assigns a port and opens a channel back to
            // our local echo target.
            let (tx, mut rx) = mpsc::unbounded_channel();
            *FORWARD_HANDLE.lock().unwrap() = Some(tx);
            let started = inner
                .do_start_forward(
                    "remote-1".into(),
                    "remote".into(),
                    "127.0.0.1".into(),
                    0,
                    "127.0.0.1".into(),
                    echo_port as u32,
                )
                .await
                .unwrap();
            assert!(started.contains("43210"), "unexpected: {started}");
            let (assigned_port, server_handle) = rx.recv().await.unwrap();
            assert_eq!(assigned_port, 43210);
            let mut channel = server_handle
                .channel_open_forwarded_tcpip("127.0.0.1", assigned_port, "127.0.0.1", 0)
                .await
                .unwrap();
            channel.data_bytes(b"ping-remote".to_vec()).await.unwrap();
            let mut echo = Vec::new();
            while echo.len() < 11 {
                match channel.wait().await {
                    Some(ChannelMsg::Data { data }) => echo.extend_from_slice(&data),
                    Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break,
                    Some(_) => {}
                }
            }
            assert_eq!(&echo, b"ping-remote");
            tokio::time::sleep(Duration::from_millis(50)).await;
            let stats = parse_forward_stats(&inner.do_forward_stats().unwrap());
            let remote = stats.iter().find(|(id, _, _)| id == "remote-1").unwrap();
            assert_eq!(remote.1, 11);
            assert_eq!(remote.2, 11);
            inner.do_stop_forward("remote-1".into()).await.unwrap();
            *FORWARD_HANDLE.lock().unwrap() = None;
            assert!(inner.do_start_forward(
                "bad id!".into(), "local".into(), "127.0.0.1".into(), 0, "127.0.0.1".into(), 1
            ).await.is_err());
            assert!(inner.do_start_forward(
                "x".into(), "bogus".into(), "127.0.0.1".into(), 0, "127.0.0.1".into(), 1
            ).await.is_err());
            inner.do_stop_forward("remote-1".into()).await.unwrap_err();
            inner.close();
        });
    }

    #[test]
    fn public_key_auth_and_validation() {
        let port = start_server();
        let rt = runtime();
        rt.block_on(async {
            let inner = Arc::new(SshInner::new());
            inner.do_connect("127.0.0.1".into(), port as u32).await.unwrap();
            assert!(inner.do_decide_host_key(true).await.unwrap());
            inner
                .do_authenticate_key("deploy".into(), CLIENT_KEY.into())
                .await
                .unwrap();
            // A malformed key is refused before touching the connection.
            let bad = Arc::new(SshInner::new());
            assert!(bad.do_connect("127.0.0.1".into(), port as u32).await.is_ok());
            assert!(bad.do_decide_host_key(true).await.unwrap());
            assert!(
                bad.do_authenticate_key("deploy".into(), "not a key".into())
                    .await
                    .is_err()
            );
            inner.close();
            bad.close();

            // Host/port/size validation rejects bad input early.
            let invalid = Arc::new(SshInner::new());
            assert!(invalid.do_connect("bad host".into(), 22).await.is_err());
            assert!(invalid.do_connect("127.0.0.1".into(), 0).await.is_err());
            assert!(invalid.do_connect("127.0.0.1".into(), 70_000).await.is_err());
            assert!(checked_size(0, 24).is_err());
            assert!(validate_term("xterm\nfoo".into()).is_err());
        });
    }

    #[cfg(unix)]
    struct TestAgent {
        child: std::process::Child,
        dir: std::path::PathBuf,
        socket: String,
    }

    #[cfg(unix)]
    impl Drop for TestAgent {
        fn drop(&mut self) {
            let _ = self.child.kill();
            let _ = self.child.wait();
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    /// Starts a throwaway `ssh-agent` on its own socket and optionally loads
    /// the test client key into it (never the user's agent or keys).
    #[cfg(unix)]
    fn start_agent(load_key: bool) -> Option<TestAgent> {
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "scanline-ssh-agent-{}-{stamp}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
        let socket = dir.join("agent.sock");
        let socket_string = socket.to_string_lossy().into_owned();
        let child = match Command::new("ssh-agent")
            .args(["-D", "-a", &socket_string])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(child) => child,
            Err(error) => {
                eprintln!("skipping agent test: ssh-agent unavailable: {error}");
                let _ = std::fs::remove_dir_all(&dir);
                return None;
            }
        };
        let agent = TestAgent {
            child,
            dir,
            socket: socket_string,
        };
        for _ in 0..100 {
            if std::path::Path::new(&agent.socket).exists() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(
            std::path::Path::new(&agent.socket).exists(),
            "ssh-agent did not create its socket"
        );
        if load_key {
            let key_path = agent.dir.join("id_ed25519");
            // OpenSSH tools expect the trailing newline the const omits.
            std::fs::write(&key_path, format!("{CLIENT_KEY}\n")).unwrap();
            std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600))
                .unwrap();
            let status = match Command::new("ssh-add")
                .arg(&key_path)
                .env("SSH_AUTH_SOCK", &agent.socket)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
            {
                Ok(status) => status,
                Err(error) => {
                    eprintln!("skipping agent test: ssh-add unavailable: {error}");
                    return None;
                }
            };
            assert!(status.success(), "ssh-add failed");
        }
        Some(agent)
    }

    #[cfg(unix)]
    #[test]
    fn agent_auth_signs_with_loaded_identity() {
        let Some(loaded) = start_agent(true) else {
            return;
        };
        let Some(empty) = start_agent(false) else {
            return;
        };
        let port = start_server();
        let rt = runtime();
        rt.block_on(async {
            let inner = Arc::new(SshInner::new());
            let listed = inner
                .do_list_agent_keys_at(loaded.socket.clone())
                .await
                .unwrap();
            let expected_fp = decode_secret_key(CLIENT_KEY, None)
                .unwrap()
                .public_key()
                .fingerprint(HashAlg::Sha256)
                .to_string();
            assert!(
                listed.contains("\"label\":\"scanline-test-user\""),
                "{listed}"
            );
            assert!(
                listed.contains(&format!("\"fingerprint\":\"{expected_fp}\"")),
                "{listed}"
            );
            assert!(
                inner
                    .do_list_agent_keys_at(empty.socket.clone())
                    .await
                    .unwrap()
                    == "[]"
            );
            let list_missing = inner
                .do_list_agent_keys_at("/nonexistent/scanline-agent.sock".into())
                .await
                .unwrap_err();
            assert!(
                list_missing.starts_with("ssh agent: unavailable:"),
                "{list_missing}"
            );
            inner
                .do_connect("127.0.0.1".into(), port as u32)
                .await
                .unwrap();
            assert!(inner.do_decide_host_key(true).await.unwrap());
            inner
                .do_authenticate_agent_at("deploy".into(), loaded.socket.clone())
                .await
                .unwrap();
            inner.close();

            let blank = Arc::new(SshInner::new());
            blank
                .do_connect("127.0.0.1".into(), port as u32)
                .await
                .unwrap();
            assert!(blank.do_decide_host_key(true).await.unwrap());
            let error = blank
                .do_authenticate_agent_at("deploy".into(), empty.socket.clone())
                .await
                .unwrap_err();
            assert_eq!(error, "ssh agent: no identities");
            blank.close();

            let missing = Arc::new(SshInner::new());
            missing
                .do_connect("127.0.0.1".into(), port as u32)
                .await
                .unwrap();
            assert!(missing.do_decide_host_key(true).await.unwrap());
            let error = missing
                .do_authenticate_agent_at(
                    "deploy".into(),
                    "/nonexistent/scanline-agent.sock".into(),
                )
                .await
                .unwrap_err();
            assert!(error.starts_with("ssh agent: unavailable:"), "{error}");
            missing.close();

            // A server that rejects the agent's key reports the rejected
            // branch instead of inventing success.
            let rejecting = start_rejecting_server();
            let refused = Arc::new(SshInner::new());
            refused
                .do_connect("127.0.0.1".into(), rejecting as u32)
                .await
                .unwrap();
            assert!(refused.do_decide_host_key(true).await.unwrap());
            let error = refused
                .do_authenticate_agent_at("deploy".into(), loaded.socket.clone())
                .await
                .unwrap_err();
            assert_eq!(error, "ssh auth: agent key rejected");
            refused.close();
        });
    }

    struct Observed {
        algorithm: String,
        fingerprint: String,
    }

    fn parse_observation(json: &str) -> Observed {
        let extract = |key: &str| -> String {
            let prefix = format!("\"{key}\":\"");
            let start = json.find(&prefix).unwrap() + prefix.len();
            let rest = &json[start..];
            let end = rest.find('"').unwrap();
            rest[..end].to_owned()
        };
        Observed {
            algorithm: extract("algorithm"),
            fingerprint: extract("fingerprint"),
        }
    }

}
