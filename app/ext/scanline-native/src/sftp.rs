//! Hand-written SFTP v3 client (draft-ietf-secsh-filexfer-02) running over one
//! SSH `sftp` subsystem channel. Kept small and strict: bounded frame sizes,
//! one in-flight request at a time, sanitized status errors and paths that
//! reject control characters or `..` traversal. The SSH transport owns the
//! channel; this module only speaks the file-transfer wire protocol.

pub const MAX_PACKET: usize = 128 * 1024;
pub const MAX_READ: u32 = 64 * 1024;
pub const MAX_WRITE_CHUNK: usize = 16 * 1024;
pub const MAX_DIR_ENTRIES: usize = 5000;
pub const MAX_PATH_BYTES: usize = 4096;
/// Longest accepted remote entry name (bytes); longer entries are dropped.
pub const MAX_NAME_BYTES: usize = 255;
/// Longest kept `ls -l`-style display line (bytes).
pub const MAX_LONG_NAME_BYTES: usize = 1024;
/// Open remote file handles allowed per SFTP session.
pub const MAX_HANDLES: usize = 64;

const VERSION: u32 = 3;

const FXP_INIT: u8 = 1;
const FXP_VERSION: u8 = 2;
const FXP_OPEN: u8 = 3;
const FXP_CLOSE: u8 = 4;
const FXP_READ: u8 = 5;
const FXP_WRITE: u8 = 6;
const FXP_LSTAT: u8 = 7;
const FXP_OPENDIR: u8 = 11;
const FXP_READDIR: u8 = 12;
const FXP_REMOVE: u8 = 13;
const FXP_MKDIR: u8 = 14;
const FXP_RMDIR: u8 = 15;
const FXP_REALPATH: u8 = 16;
const FXP_STAT: u8 = 17;
const FXP_RENAME: u8 = 18;

const FXP_STATUS: u8 = 101;
const FXP_HANDLE: u8 = 102;
const FXP_DATA: u8 = 103;
const FXP_NAME: u8 = 104;
const FXP_ATTRS: u8 = 105;

const STATUS_OK: u32 = 0;
const STATUS_EOF: u32 = 1;
const STATUS_NO_SUCH_FILE: u32 = 2;
const STATUS_PERMISSION_DENIED: u32 = 3;
const STATUS_UNSUPPORTED: u32 = 8;

const ATTR_SIZE: u32 = 0x0001;
const ATTR_UIDGID: u32 = 0x0002;
const ATTR_PERM: u32 = 0x0004;
const ATTR_ACMODTIME: u32 = 0x0008;
const ATTR_EXTENDED: u32 = 0x8000_0000;

const PFLAG_READ: u32 = 0x0000_0001;
const PFLAG_WRITE: u32 = 0x0000_0002;
const PFLAG_CREAT: u32 = 0x0000_0008;
const PFLAG_TRUNC: u32 = 0x0000_0010;

/// One SFTP directory entry as returned to TSX.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SftpEntry {
    pub name: String,
    pub long_name: String,
    pub size: u64,
    pub permissions: u32,
    pub uid: u32,
    pub gid: u32,
    pub mtime: u32,
    pub atime: u32,
}

/// Minimal SFTP v3 client. Requests are serialized by the caller: each request
/// matches responses by id, and any stale response for another id is skipped.
pub struct SftpClient {
    next_id: u32,
}

impl SftpClient {
    pub fn new() -> Self {
        SftpClient { next_id: 0 }
    }

    fn id(&mut self) -> u32 {
        self.next_id = self.next_id.wrapping_add(1);
        if self.next_id == 0 {
            self.next_id = 1;
        }
        self.next_id
    }

    /// Builds the FXP_INIT packet (without the outer length prefix).
    pub fn init_packet() -> Vec<u8> {
        let mut out = Vec::with_capacity(5);
        out.push(FXP_INIT);
        put_u32(&mut out, VERSION);
        out
    }

    /// Builds an OPENDIR request; returns `(request id, packet)`.
    pub fn opendir(&mut self, path: &str) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(32 + path.len());
        out.push(FXP_OPENDIR);
        put_u32(&mut out, id);
        put_str(&mut out, path)?;
        Ok((id, out))
    }

    /// Builds a READDIR request for an open directory handle.
    pub fn readdir(&mut self, handle: &[u8]) -> (u32, Vec<u8>) {
        let id = self.id();
        let mut out = Vec::with_capacity(12 + handle.len());
        out.push(FXP_READDIR);
        put_u32(&mut out, id);
        put_bytes(&mut out, handle);
        (id, out)
    }

    /// Builds a CLOSE request for an open handle (file or directory).
    pub fn close(&mut self, handle: &[u8]) -> (u32, Vec<u8>) {
        let id = self.id();
        let mut out = Vec::with_capacity(12 + handle.len());
        out.push(FXP_CLOSE);
        put_u32(&mut out, id);
        put_bytes(&mut out, handle);
        (id, out)
    }

    /// Builds a STAT (`follow = true`) or LSTAT request.
    pub fn stat(&mut self, path: &str, follow: bool) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(32 + path.len());
        out.push(if follow { FXP_STAT } else { FXP_LSTAT });
        put_u32(&mut out, id);
        put_str(&mut out, path)?;
        Ok((id, out))
    }

    /// Builds an OPEN request (read-only or write + create + truncate).
    pub fn open(&mut self, path: &str, write: bool) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(32 + path.len());
        out.push(FXP_OPEN);
        put_u32(&mut out, id);
        put_str(&mut out, path)?;
        put_u32(
            &mut out,
            if write {
                PFLAG_WRITE | PFLAG_CREAT | PFLAG_TRUNC
            } else {
                PFLAG_READ
            },
        );
        put_u32(&mut out, 0);
        Ok((id, out))
    }

    /// Builds a READ request at `offset` for up to `len` bytes.
    pub fn read(&mut self, handle: &[u8], offset: u64, len: u32) -> (u32, Vec<u8>) {
        let id = self.id();
        let mut out = Vec::with_capacity(16 + handle.len());
        out.push(FXP_READ);
        put_u32(&mut out, id);
        put_bytes(&mut out, handle);
        put_u64(&mut out, offset);
        put_u32(&mut out, len);
        (id, out)
    }

    /// Builds a WRITE request at `offset`.
    pub fn write(&mut self, handle: &[u8], offset: u64, data: &[u8]) -> (u32, Vec<u8>) {
        let id = self.id();
        let mut out = Vec::with_capacity(16 + handle.len() + data.len());
        out.push(FXP_WRITE);
        put_u32(&mut out, id);
        put_bytes(&mut out, handle);
        put_u64(&mut out, offset);
        put_bytes(&mut out, data);
        (id, out)
    }

    /// Builds a MKDIR request with empty attributes (server default mode).
    pub fn mkdir(&mut self, path: &str) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(32 + path.len());
        out.push(FXP_MKDIR);
        put_u32(&mut out, id);
        put_str(&mut out, path)?;
        put_u32(&mut out, 0);
        Ok((id, out))
    }

    /// Builds an RMDIR request.
    pub fn rmdir(&mut self, path: &str) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(32 + path.len());
        out.push(FXP_RMDIR);
        put_u32(&mut out, id);
        put_str(&mut out, path)?;
        Ok((id, out))
    }

    /// Builds a REMOVE request.
    pub fn remove(&mut self, path: &str) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(32 + path.len());
        out.push(FXP_REMOVE);
        put_u32(&mut out, id);
        put_str(&mut out, path)?;
        Ok((id, out))
    }

    /// Builds a RENAME request.
    pub fn rename(&mut self, from: &str, to: &str) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(64 + from.len() + to.len());
        out.push(FXP_RENAME);
        put_u32(&mut out, id);
        put_str(&mut out, from)?;
        put_str(&mut out, to)?;
        Ok((id, out))
    }

    /// Builds a REALPATH request.
    pub fn realpath(&mut self, path: &str) -> Result<(u32, Vec<u8>), String> {
        let id = self.id();
        let mut out = Vec::with_capacity(32 + path.len());
        out.push(FXP_REALPATH);
        put_u32(&mut out, id);
        put_str(&mut out, path)?;
        Ok((id, out))
    }
}

/// Wraps one SFTP packet (`u32 len | u8 type | u32 id | payload`) with its
/// 4-byte length prefix; rejects oversize frames.
pub fn frame(packet: &[u8]) -> Result<Vec<u8>, String> {
    if packet.is_empty() || packet.len() > MAX_PACKET {
        return Err("sftp: too-large".to_owned());
    }
    let mut out = Vec::with_capacity(4 + packet.len());
    put_u32(&mut out, packet.len() as u32);
    out.extend_from_slice(packet);
    Ok(out)
}

/// A decoded response frame.
#[derive(Debug)]
pub enum Response {
    Version(u32),
    Status { code: u32, message: String },
    Handle { handle: Vec<u8> },
    Data { data: Vec<u8> },
    Name { entries: Vec<SftpEntry>, eof: bool },
    Attrs { attrs: Attrs },
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Attrs {
    pub size: u64,
    pub permissions: Option<u32>,
    pub uid: u32,
    pub gid: u32,
    pub atime: u32,
    pub mtime: u32,
}

/// Decodes one response packet (without the length prefix).
pub fn decode_response(packet: &[u8]) -> Result<Response, String> {
    let mut reader = Reader::new(packet);
    let kind = reader.u8()?;
    if kind == FXP_VERSION {
        return Ok(Response::Version(reader.u32()?));
    }
    let _id = reader.u32()?;
    match kind {
        FXP_STATUS => {
            let code = reader.u32()?;
            let message = reader.string()?.unwrap_or_default();
            let language = reader.string()?.unwrap_or_default();
            let _ = language;
            Ok(Response::Status { code, message })
        }
        FXP_HANDLE => Ok(Response::Handle {
            handle: reader.bytes()?.to_vec(),
        }),
        FXP_DATA => Ok(Response::Data {
            data: reader.bytes()?.to_vec(),
        }),
        FXP_NAME => {
            let count = reader.u32()? as usize;
            if count > MAX_DIR_ENTRIES {
                return Err("sftp: too-many-entries".to_owned());
            }
            let mut entries = Vec::new();
            for _ in 0..count {
                let name = reader.string()?.unwrap_or_default();
                let long_name = reader.string()?.unwrap_or_default();
                let attrs = read_attrs(&mut reader)?;
                // REALPATH replies carry an absolute path in the same NAME
                // entry, so allow up to MAX_PATH_BYTES here; readdir filters
                // per-segment names via expect_names.
                if name.len() > MAX_PATH_BYTES {
                    continue;
                }
                let name = sanitize_inline(&name);
                if name.trim().is_empty() || name == "." || name == ".." {
                    continue;
                }
                entries.push(SftpEntry {
                    name,
                    long_name: truncate_bytes(&sanitize_inline(&long_name), MAX_LONG_NAME_BYTES),
                    size: attrs.size,
                    permissions: attrs.permissions.unwrap_or(0),
                    uid: attrs.uid,
                    gid: attrs.gid,
                    mtime: attrs.mtime,
                    atime: attrs.atime,
                });
            }
            // SFTP v3 SSH_FXP_NAME has no trailing EOF flag: directories end
            // with SSH_FXP_STATUS(EOF) (handled in expect_names); an empty
            // batch also marks EOF for servers that omit the status.
            let eof = count == 0;
            Ok(Response::Name { entries, eof })
        }
        FXP_ATTRS => Ok(Response::Attrs {
            attrs: read_attrs(&mut reader)?,
        }),
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Extracts the negotiated protocol version; rejects versions below 3.
pub fn expect_version(response: Response) -> Result<u32, String> {
    match response {
        Response::Version(version) if version >= 3 => Ok(version),
        Response::Version(_) => Err("sftp: unsupported-version".to_owned()),
        Response::Status { code, message } => Err(status_error(code, &message)),
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Converts a status code into a stable, prefixed error message. TS maps the
/// prefixes (`sftp: not-found`, `sftp: permission-denied`, ...) to localized
/// text; server-supplied detail is sanitized and bounded.
pub fn status_error(code: u32, message: &str) -> String {
    match code {
        STATUS_NO_SUCH_FILE => "sftp: not-found".to_owned(),
        STATUS_PERMISSION_DENIED => "sftp: permission-denied".to_owned(),
        STATUS_UNSUPPORTED => "sftp: unsupported".to_owned(),
        STATUS_OK => "sftp: ok".to_owned(),
        _ => {
            let detail = sanitize_inline(message);
            let detail: String = detail.trim().chars().take(200).collect();
            if detail.is_empty() {
                "sftp: failed".to_owned()
            } else {
                format!("sftp: failed: {detail}")
            }
        }
    }
}

/// Validates an SFTP path: absolute, bounded, no control characters and no
/// `..` traversal segment. Empty path resolves to the user's home via the
/// server (`""` is allowed only for REALPATH).
pub fn validate_remote_path(path: &str, allow_empty: bool) -> Result<String, String> {
    if path.is_empty() {
        if allow_empty {
            return Ok(String::new());
        }
        return Err("sftp: invalid-path".to_owned());
    }
    if path.len() > MAX_PATH_BYTES {
        return Err("sftp: invalid-path".to_owned());
    }
    if path.chars().any(|ch| ch.is_control() || ch == '\0') {
        return Err("sftp: invalid-path".to_owned());
    }
    if !path.starts_with('/') {
        return Err("sftp: invalid-path".to_owned());
    }
    for segment in path.split('/') {
        if segment == ".." || segment == "." {
            return Err("sftp: invalid-path".to_owned());
        }
    }
    Ok(path.to_owned())
}

/// Removes control characters, bidi overrides/isolates and zero-width marks.
pub fn sanitize_inline(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        let code = ch as u32;
        let unsafe_char = code < 0x20
            || (0x7f..=0x9f).contains(&code)
            || code == 0x061c
            || (0x200b..=0x200f).contains(&code)
            || (0x2028..=0x202e).contains(&code)
            || (0x2060..=0x2064).contains(&code)
            || (0x2066..=0x2069).contains(&code)
            || code == 0xfeff;
        if unsafe_char {
            out.push(' ');
        } else {
            out.push(ch);
        }
    }
    out
}

/// Validates a local destination directory: an absolute existing directory
/// path without control characters.
pub fn validate_local_dir(dir: &str) -> Result<String, String> {
    if dir.is_empty() || dir.len() > MAX_PATH_BYTES {
        return Err("sftp: invalid-local-path".to_owned());
    }
    if dir.chars().any(|ch| ch.is_control()) {
        return Err("sftp: invalid-local-path".to_owned());
    }
    let path = std::path::Path::new(dir);
    if !path.is_absolute() {
        return Err("sftp: invalid-local-path".to_owned());
    }
    let meta = std::fs::metadata(path).map_err(|_| "sftp: invalid-local-path".to_owned())?;
    if !meta.is_dir() {
        return Err("sftp: invalid-local-path".to_owned());
    }
    Ok(dir.to_owned())
}

/// Returns true for names Windows would treat as a device or normalize away
/// (reserved device names, a trailing dot or space). Checked on Windows only;
/// POSIX allows such names.
pub fn is_windows_reserved_name(name: &str) -> bool {
    if name.ends_with('.') || name.ends_with(' ') {
        return true;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end_matches(' ')
        .to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "CONIN$"
            | "CONOUT$"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

/// True when `name` is one safe path segment: bounded, never `.`/`..`, no
/// separators, drive colons or control characters.
fn is_safe_segment(name: &str) -> bool {
    if name.is_empty() || name.len() > MAX_NAME_BYTES {
        return false;
    }
    if name == "." || name == ".." {
        return false;
    }
    !name
        .chars()
        .any(|ch| ch.is_control() || ch == '/' || ch == '\\' || ch == ':')
}

/// Validates a local file name: one path segment, no separators or control
/// characters, never `.` or `..`, and (on Windows) no reserved device names.
pub fn validate_local_name(name: &str) -> Result<String, String> {
    if !is_safe_segment(name) {
        return Err("sftp: invalid-name".to_owned());
    }
    if cfg!(windows) && is_windows_reserved_name(name) {
        return Err("sftp: invalid-name".to_owned());
    }
    Ok(name.to_owned())
}

/// Truncates `text` to at most `max` bytes on a char boundary.
fn truncate_bytes(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_owned();
    }
    let mut end = max;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    text[..end].to_owned()
}

/// Normalizes a raw `realpath` reply to a clean absolute path.
pub fn normalize_realpath(raw: &str) -> Result<String, String> {
    let cleaned = sanitize_inline(raw).trim().to_owned();
    if cleaned.is_empty() || !cleaned.starts_with('/') {
        return Err("sftp: invalid-path".to_owned());
    }
    if cleaned.len() > MAX_PATH_BYTES {
        return Err("sftp: invalid-path".to_owned());
    }
    let mut parts: Vec<&str> = Vec::new();
    for segment in cleaned.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            parts.pop();
            continue;
        }
        parts.push(segment);
    }
    if parts.is_empty() {
        Ok("/".to_owned())
    } else {
        Ok(format!("/{}", parts.join("/")))
    }
}

/// Renders the attributes into the JSON object fields used by SshClient.
pub fn attrs_json(attrs: &Attrs) -> String {
    let permissions = attrs.permissions.unwrap_or(0);
    let (is_dir, is_link) = classify(permissions, "");
    format!(
        "{{\"size\":{},\"permissions\":{},\"uid\":{},\"gid\":{},\"mtime\":{},\"atime\":{},\"dir\":{},\"link\":{}}}",
        attrs.size,
        permissions,
        attrs.uid,
        attrs.gid,
        attrs.mtime,
        attrs.atime,
        is_dir,
        is_link
    )
}

/// Ensures a read offset/length request stays inside the client's bounds.
pub fn check_read_request(offset: u64, len: u32) -> Result<(u64, u32), String> {
    if len == 0 || len > MAX_READ {
        return Err("sftp: out-of-range".to_owned());
    }
    let end = offset
        .checked_add(len as u64)
        .ok_or("sftp: out-of-range")?;
    if end > (1u64 << 53) {
        return Err("sftp: out-of-range".to_owned());
    }
    Ok((offset, len))
}

/// Ensures a write offset/length request stays inside the client's bounds.
pub fn check_write_request(offset: u64, len: usize) -> Result<(), String> {
    if len == 0 || len > MAX_WRITE_CHUNK {
        return Err("sftp: out-of-range".to_owned());
    }
    let end = offset
        .checked_add(len as u64)
        .ok_or("sftp: out-of-range")?;
    if end > (1u64 << 53) {
        return Err("sftp: out-of-range".to_owned());
    }
    Ok(())
}

/// Splits a channel byte stream into frames while keeping at most one frame's
/// worth of buffered data (`MAX_PACKET + 4` bytes).
pub struct FrameReader {
    buf: Vec<u8>,
}

impl FrameReader {
    pub fn new() -> Self {
        FrameReader { buf: Vec::new() }
    }

    /// Appends data and returns every complete frame payload (no length
    /// prefix). Rejects frames longer than `MAX_PACKET`.
    pub fn feed(&mut self, chunk: &[u8]) -> Result<Vec<Vec<u8>>, String> {
        self.buf.extend_from_slice(chunk);
        let mut out = Vec::new();
        loop {
            if self.buf.len() < 4 {
                break;
            }
            let len = u32::from_be_bytes([self.buf[0], self.buf[1], self.buf[2], self.buf[3]]) as usize;
            if len == 0 || len > MAX_PACKET {
                return Err("sftp: invalid-frame".to_owned());
            }
            if self.buf.len() < 4 + len {
                break;
            }
            out.push(self.buf[4..4 + len].to_vec());
            self.buf.drain(..4 + len);
        }
        Ok(out)
    }
}

fn put_u32(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_be_bytes());
}

fn put_u64(out: &mut Vec<u8>, value: u64) {
    out.extend_from_slice(&value.to_be_bytes());
}

fn put_bytes(out: &mut Vec<u8>, data: &[u8]) {
    put_u32(out, data.len() as u32);
    out.extend_from_slice(data);
}

fn put_str(out: &mut Vec<u8>, value: &str) -> Result<(), String> {
    let bytes = value.as_bytes();
    if bytes.len() > MAX_PATH_BYTES {
        return Err("sftp: invalid-path".to_owned());
    }
    put_bytes(out, bytes);
    Ok(())
}

fn read_attrs(reader: &mut Reader<'_>) -> Result<Attrs, String> {
    let flags = reader.u32()?;
    let mut attrs = Attrs::default();
    if flags & ATTR_SIZE != 0 {
        attrs.size = reader.u64()?;
    }
    if flags & ATTR_UIDGID != 0 {
        attrs.uid = reader.u32()?;
        attrs.gid = reader.u32()?;
    }
    if flags & ATTR_PERM != 0 {
        attrs.permissions = Some(reader.u32()?);
    }
    if flags & ATTR_ACMODTIME != 0 {
        attrs.atime = reader.u32()?;
        attrs.mtime = reader.u32()?;
    }
    if flags & ATTR_EXTENDED != 0 {
        let count = reader.u32()? as usize;
        if count > 64 {
            return Err("sftp: invalid-frame".to_owned());
        }
        for _ in 0..count {
            let _ = reader.string()?;
            let _ = reader.string()?;
        }
    }
    Ok(attrs)
}

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Reader { data, pos: 0 }
    }

    fn take(&mut self, len: usize) -> Result<&'a [u8], String> {
        let end = self
            .pos
            .checked_add(len)
            .ok_or("sftp: invalid-frame")?;
        if end > self.data.len() {
            return Err("sftp: invalid-frame".to_owned());
        }
        let slice = &self.data[self.pos..end];
        self.pos = end;
        Ok(slice)
    }

    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }

    fn bool(&mut self) -> Result<bool, String> {
        Ok(self.u8()? != 0)
    }

    fn u32(&mut self) -> Result<u32, String> {
        let slice = self.take(4)?;
        Ok(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
    }

    fn u64(&mut self) -> Result<u64, String> {
        let slice = self.take(8)?;
        let mut bytes = [0u8; 8];
        bytes.copy_from_slice(slice);
        Ok(u64::from_be_bytes(bytes))
    }

    fn bytes(&mut self) -> Result<&'a [u8], String> {
        let len = self.u32()? as usize;
        if len > MAX_PACKET {
            return Err("sftp: invalid-frame".to_owned());
        }
        self.take(len)
    }

    fn string(&mut self) -> Result<Option<String>, String> {
        let bytes = self.bytes()?;
        match std::str::from_utf8(bytes) {
            Ok(value) => Ok(Some(value.to_owned())),
            Err(_) => Ok(None),
        }
    }
}

/// Maps a non-OK status into an error; OK returns Ok(()).
pub fn expect_ok(response: Response) -> Result<(), String> {
    match response {
        Response::Status { code, message } => {
            if code == STATUS_OK {
                Ok(())
            } else {
                Err(status_error(code, &message))
            }
        }
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Extracts a handle from a response.
pub fn expect_handle(response: Response) -> Result<Vec<u8>, String> {
    match response {
        Response::Handle { handle, .. } => Ok(handle),
        Response::Status { code, message } => Err(status_error(code, &message)),
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Extracts data bytes from a READ response; EOF becomes `None`.
pub fn expect_data(response: Response) -> Result<Option<Vec<u8>>, String> {
    match response {
        Response::Data { data, .. } => Ok(Some(data)),
        Response::Status { code, message } => {
            if code == STATUS_EOF {
                Ok(None)
            } else {
                Err(status_error(code, &message))
            }
        }
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Extracts the first path from a REALPATH NAME response. Servers put the
/// resolved path in either the filename or the long name; prefer whichever
/// looks like an absolute path.
pub fn expect_realpath(response: Response) -> Result<String, String> {
    match response {
        Response::Name { entries, .. } => {
            let first = entries.first().ok_or("sftp: invalid-path")?;
            let raw = if first.name.starts_with('/') {
                first.name.clone()
            } else if first.long_name.starts_with('/') {
                first.long_name.clone()
            } else {
                first.name.clone()
            };
            normalize_realpath(&raw)
        }
        Response::Status { code, message } => Err(status_error(code, &message)),
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Splits a READDIR NAME response into entries plus EOF flag; entries whose
/// name is not one safe path segment (including `\`, `:`, control characters
/// or over-long names) are dropped.
pub fn expect_names(response: Response) -> Result<(Vec<SftpEntry>, bool), String> {
    match response {
        Response::Name { entries, eof } => {
            let entries = entries
                .into_iter()
                .filter(|entry| is_safe_segment(&entry.name))
                .collect();
            Ok((entries, eof))
        }
        Response::Status { code, message } => {
            if code == STATUS_EOF {
                Ok((Vec::new(), true))
            } else {
                Err(status_error(code, &message))
            }
        }
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Extracts attributes from a STAT/LSTAT response.
pub fn expect_attrs(response: Response) -> Result<Attrs, String> {
    match response {
        Response::Attrs { attrs, .. } => Ok(attrs),
        Response::Status { code, message } => Err(status_error(code, &message)),
        _ => Err("sftp: unexpected-response".to_owned()),
    }
}

/// Classifies a POSIX mode or `ls -l`-style long name into directory/symlink.
fn classify(permissions: u32, long_name: &str) -> (bool, bool) {
    let kind = permissions & 0o170000;
    let is_dir = kind == 0o040000 || (kind == 0 && long_name.starts_with('d'));
    let is_link = kind == 0o120000 || (kind == 0 && long_name.starts_with('l'));
    (is_dir, is_link)
}

/// Renders directory entries as the JSON `entries` array; sanitizes names.
pub fn entries_json(entries: &[SftpEntry]) -> String {
    let mut out = String::from("[");
    for (index, entry) in entries.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        let (is_dir, is_link) = classify(entry.permissions, &entry.long_name);
        out.push_str("{\"name\":");
        push_json_string(&mut out, &entry.name);
        out.push_str(",\"size\":");
        out.push_str(&entry.size.to_string());
        out.push_str(",\"permissions\":");
        out.push_str(&entry.permissions.to_string());
        out.push_str(",\"mtime\":");
        out.push_str(&entry.mtime.to_string());
        out.push_str(",\"dir\":");
        out.push_str(if is_dir { "true" } else { "false" });
        out.push_str(",\"link\":");
        out.push_str(if is_link { "true" } else { "false" });
        out.push('}');
    }
    out.push(']');
    out
}

fn push_json_string(out: &mut String, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str, long_name: &str) -> SftpEntry {
        SftpEntry {
            name: name.to_owned(),
            long_name: long_name.to_owned(),
            size: 0,
            permissions: 0o100644,
            uid: 0,
            gid: 0,
            mtime: 0,
            atime: 0,
        }
    }

    #[test]
    fn expect_names_drops_unsafe_or_overlong_names() {
        let entries = vec![
            entry("ok.txt", "-rw-r--r-- ok.txt"),
            entry("..\\evil.bat", "x"),
            entry("c:evil", "x"),
            entry("bad\u{1}name", "x"),
            entry(&"x".repeat(256), "x"),
            entry(".", "x"),
            entry("..", "x"),
            entry("", "x"),
        ];
        let (kept, eof) = expect_names(Response::Name {
            entries,
            eof: false,
        })
        .unwrap();
        assert!(!eof);
        let names: Vec<&str> = kept.iter().map(|item| item.name.as_str()).collect();
        assert_eq!(names, vec!["ok.txt"]);
    }

    #[test]
    fn decode_name_truncates_long_name_and_expect_names_drops_overlong_entries() {
        let mut packet = Vec::new();
        packet.push(FXP_NAME);
        put_u32(&mut packet, 7);
        put_u32(&mut packet, 2);
        // First entry: longer than a path segment (a REALPATH reply may carry
        // a full path up to MAX_PATH_BYTES; readdir drops it in expect_names).
        put_str(&mut packet, &"n".repeat(MAX_NAME_BYTES + 1)).unwrap();
        put_str(&mut packet, "short").unwrap();
        put_u32(&mut packet, 0);
        // Second entry: kept; long_name truncated to MAX_LONG_NAME_BYTES.
        put_str(&mut packet, "a.txt").unwrap();
        put_str(&mut packet, &"l".repeat(MAX_LONG_NAME_BYTES * 2)).unwrap();
        put_u32(&mut packet, 0);
        // No trailing EOF byte in SFTP v3 NAME responses.
        let response = decode_response(&packet).unwrap();
        match response {
            Response::Name { entries, eof } => {
                assert!(!eof);
                assert_eq!(entries.len(), 2);
                assert_eq!(entries[1].name, "a.txt");
                assert_eq!(entries[1].long_name.len(), MAX_LONG_NAME_BYTES);
                let (kept, eof) =
                    expect_names(Response::Name { entries, eof: false }).unwrap();
                assert!(!eof);
                let names: Vec<&str> = kept.iter().map(|item| item.name.as_str()).collect();
                assert_eq!(names, vec!["a.txt"]);
            }
            other => panic!("unexpected response: {other:?}"),
        }
    }

    #[test]
    fn validate_local_name_rejects_separators_and_windows_device_rules() {
        for bad in ["", ".", "..", "a/b", "..\\evil.bat", "c:evil", "bad\u{1}"] {
            assert_eq!(
                validate_local_name(bad).unwrap_err(),
                "sftp: invalid-name",
                "{bad:?}"
            );
        }
        assert_eq!(validate_local_name("ok.txt").unwrap(), "ok.txt");
        assert!(is_windows_reserved_name("CON"));
        assert!(is_windows_reserved_name("nul"));
        assert!(is_windows_reserved_name("com1.log"));
        assert!(is_windows_reserved_name("LPT9"));
        assert!(is_windows_reserved_name("a."));
        assert!(is_windows_reserved_name("a "));
        assert!(!is_windows_reserved_name("console.txt"));
        assert!(!is_windows_reserved_name("com0"));
        assert!(!is_windows_reserved_name("notes.md"));
    }
}
