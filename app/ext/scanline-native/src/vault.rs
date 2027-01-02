//! Local host/key vault storage and native RSA key generation (feature 26).
//!
//! `<dataDir>/vault/` holds `vault.json` (hosts, encrypted private keys,
//! identities, known hosts) and `vault.key` (the per-machine AES key). Both
//! files use the same private-file semantics as `TrustStore`: 0700 directory,
//! 0600 files, `O_EXCL` temp file + fsync + atomic rename, symlink and
//! foreign-owner refusal. RSA-4096 generation runs here on a blocking thread
//! so the engine thread never stalls for several seconds.

#[cfg(not(target_arch = "wasm32"))]
use std::fs::{self, OpenOptions};
#[cfg(not(target_arch = "wasm32"))]
use std::io::{self, ErrorKind, Read};
#[cfg(not(target_arch = "wasm32"))]
use std::path::{Path, PathBuf};

use nsh_core::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
use crate::fs_private::{atomic_write_in, ensure_private_dir};

#[cfg(not(target_arch = "wasm32"))]
const VAULT_DIR: &str = "vault";
#[cfg(not(target_arch = "wasm32"))]
const MAX_FILE_BYTES: usize = 4 * 1024 * 1024;

/// Native helper for vault files and RSA key generation.
#[class]
pub struct VaultStore;

#[class]
impl VaultStore {
    /// Reads `<dataDir>/vault/<name>` (`vault.json` or `vault.key`) and returns its UTF-8 text, or `null` when the host has no data directory or the file does not exist. Throws when the name or path is unsafe or the file is too large.
    pub fn read(name: String) -> Result<Option<String>, String> {
        #[cfg(target_arch = "wasm32")]
        {
            // Browser builds keep the vault in memory until a persistent web
            // store is wired (the vault key stays per-tab).
            let _ = name;
            Ok(None)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let Some(data_dir) = nsh_core::data_dir() else {
                return Ok(None);
            };
            read_in(&data_dir, &name).map_err(|error| format!("vault read: {error}"))
        }
    }

    /// Writes `content` to `<dataDir>/vault/<name>` atomically with owner-only permissions and returns its path, or `null` when the host has no data directory. Throws when the name, content size or path is unsafe. Runs on a blocking thread so fsync never stalls the engine thread.
    pub async fn write(name: String, content: String) -> Result<Option<String>, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (name, content);
            Ok(None)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let Some(data_dir) = nsh_core::data_dir() else {
                return Ok(None);
            };
            let written = blocking(move || {
                write_in(&data_dir, &name, &content)
                    .map_err(|error| format!("vault write: {error}"))
            })
            .await
            .map_err(|error| format!("vault write task: {error}"))?;
            written.map(|path| Some(path.to_string_lossy().into_owned()))
        }
    }

    /// Scans `~/.ssh` for import preview data and returns JSON:
    /// `{"supported":true,"available":bool,"config":string|null,
    /// "knownHosts":string|null,"keys":[string]}`. Only regular,
    /// non-symlinked files owned by the current user are read; sizes are
    /// bounded. PuTTY/MobaXterm/SecureCRT sessions are scanned separately via
    /// `scan_other_sources` so local file failures stay isolated per source.
    pub async fn scan_ssh() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            Ok("{\"supported\":false,\"available\":false,\"config\":null,\"knownHosts\":null,\"keys\":[]}".into())
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let Some(ssh_dir) = ssh_dir() else {
                return Ok(empty_scan_json());
            };
            blocking(move || scan_ssh_in(&ssh_dir).map_err(|error| format!("ssh scan: {error}")))
                .await
                .map_err(|error| format!("ssh scan task: {error}"))?
        }
    }

    /// Scans other terminal apps' session stores for host-import preview
    /// data: PuTTY (`~/.putty/sessions` or `%APPDATA%/PuTTY/sessions`),
    /// MobaXterm (`~/.mobaxterm/MobaXterm.ini` or the Windows AppData INI)
    /// and SecureCRT (`~/.securecrt` / `%APPDATA%/VanDyke/SecureCRT/Config/Sessions`).
    /// Returns JSON `[{"id":"putty","supported":true,"available":bool,
    /// "config":string|null,"error":string|null}]`. Each file is bounded to
    /// 512 KiB, checked for regular/finite size and never followed through a
    /// symlink; parse errors are reported per source instead of failing the
    /// whole scan.
    pub async fn scan_other_sources() -> Result<String, String> {
        #[cfg(target_arch = "wasm32")]
        {
            Ok("[{\"id\":\"putty\",\"supported\":false,\"available\":false,\"config\":null,\"error\":null},{\"id\":\"mobaxterm\",\"supported\":false,\"available\":false,\"config\":null,\"error\":null},{\"id\":\"securecrt\",\"supported\":false,\"available\":false,\"config\":null,\"error\":null}]".into())
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            blocking(scan_other_sources_sync).await.map_err(|error| format!("other sources task: {error}"))
        }
    }

    /// Reads one private key file from `~/.ssh` by bare file name for an
    /// explicit import selection. Only basenames of regular, non-symlinked
    /// files owned by the current user and not larger than 64 KiB are
    /// accepted; returns `null` when the file is absent.
    pub async fn read_ssh_key(file_name: String) -> Result<Option<String>, String> {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = file_name;
            Ok(None)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let Some(ssh_dir) = ssh_dir() else {
                return Ok(None);
            };
            blocking(move || {
                read_ssh_key_in(&ssh_dir, &file_name)
                    .map_err(|error| format!("ssh key read: {error}"))
            })
            .await
            .map_err(|error| format!("ssh key read task: {error}"))?
        }
    }

    /// Generates a 4096-bit RSA key on a blocking thread and returns
    /// `[publicKey, privateKey, fingerprint]` in OpenSSH format (`ssh-rsa …`
    /// public line, `-----BEGIN OPENSSH PRIVATE KEY-----` text, `SHA256:…`
    /// fingerprint of the public blob). Returns an empty array on wasm32,
    /// where the caller falls back to WebCrypto.
    pub async fn generate_rsa4096() -> Result<Vec<String>, String> {
        #[cfg(target_arch = "wasm32")]
        {
            Ok(Vec::new())
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            blocking(generate_rsa4096_sync)
                .await
                .map_err(|error| format!("vault rsa task: {error}"))?
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
const MAX_SSH_TEXT_BYTES: usize = 256 * 1024;
#[cfg(not(target_arch = "wasm32"))]
const MAX_SSH_KEY_BYTES: usize = 64 * 1024;

#[cfg(not(target_arch = "wasm32"))]
fn empty_scan_json() -> String {
    "{\"supported\":true,\"available\":false,\"config\":null,\"knownHosts\":null,\"keys\":[]}".into()
}

#[cfg(not(target_arch = "wasm32"))]
fn json_string(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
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
    out
}

#[cfg(not(target_arch = "wasm32"))]
const MAX_OTHER_SOURCE_BYTES: usize = 512 * 1024;

#[cfg(not(target_arch = "wasm32"))]
fn other_source_result(id: &str, supported: bool, available: bool, config: Option<&str>, error: Option<&str>) -> String {
    format!(
        "{{\"id\":{},\"supported\":{},\"available\":{},\"config\":{},\"error\":{}}}",
        json_string(id),
        supported,
        available,
        config.map(json_string).unwrap_or_else(|| "null".into()),
        error.map(json_string).unwrap_or_else(|| "null".into())
    )
}

#[cfg(not(target_arch = "wasm32"))]
fn other_source_candidates_at(id: &str, home: &Path, appdata: Option<&Path>) -> Vec<Vec<PathBuf>> {
    let mut out = Vec::new();
    if id == "putty" {
        out.push(vec![home.join(".putty").join("sessions")]);
        if let Some(dir) = appdata {
            out.push(vec![dir.join("PuTTY").join("sessions")]);
        }
    } else if id == "mobaxterm" {
        out.push(vec![
            home.join(".mobaxterm").join("MobaXterm.ini"),
            home.join("Documents").join("MobaXterm").join("MobaXterm.ini"),
        ]);
        if let Some(dir) = appdata {
            out.push(vec![dir.join("MobaXterm").join("MobaXterm.ini")]);
        }
    } else if id == "securecrt" {
        out.push(vec![
            home.join(".securecrt").join("Sessions"),
            home
                .join("Library")
                .join("Application Support")
                .join("VanDyke")
                .join("SecureCRT")
                .join("Config")
                .join("Sessions"),
        ]);
        if let Some(dir) = appdata {
            out.push(vec![dir
                .join("VanDyke")
                .join("SecureCRT")
                .join("Config")
                .join("Sessions")]);
        }
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
fn current_home() -> PathBuf {
    #[cfg(windows)]
    let home = std::env::var_os("USERPROFILE");
    #[cfg(not(windows))]
    let home = std::env::var_os("HOME");
    home.map(PathBuf::from).unwrap_or_default()
}

#[cfg(not(target_arch = "wasm32"))]
fn current_appdata() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("APPDATA").map(PathBuf::from)
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn read_other_sessions_dir(dir: &Path) -> io::Result<(usize, Vec<(String, String)>)> {
    if !check_ssh_dir(dir)? {
        return Ok((0, Vec::new()));
    }
    let mut files = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if !name.ends_with(".ini") && name != "session.ini" {
            continue;
        }
        // PuTTY session names are the file stems; SecureCRT uses .ini names.
        let Some(text) = open_ssh_file(dir, name, MAX_OTHER_SOURCE_BYTES).unwrap_or(None) else {
            continue;
        };
        let label = name.strip_suffix(".ini").unwrap_or(name).to_owned();
        files.push((label, text));
        if files.len() >= 500 {
            break;
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    let count = files.len();
    Ok((count, files))
}

#[cfg(not(target_arch = "wasm32"))]
fn scan_other_sources_sync() -> String {
    scan_other_sources_at(&current_home(), current_appdata().as_deref())
}

#[cfg(not(target_arch = "wasm32"))]
fn scan_other_sources_at(home: &Path, appdata: Option<&Path>) -> String {
    let mut items = Vec::new();
    for id in ["putty", "mobaxterm", "securecrt"] {
        let mut config: Option<String> = None;
        let mut available = false;
        let mut error: Option<String> = None;
        let mut supported = false;
        for candidate in other_source_candidates_at(id, home, appdata) {
            if candidate.is_empty() {
                continue;
            }
            supported = true;
            let first = &candidate[0];
            // A candidate is either a sessions directory (PuTTY/SecureCRT)
            // or a single INI file (MobaXterm).
            let is_dir = fs::symlink_metadata(first)
                .map(|meta| meta.is_dir() && !meta.file_type().is_symlink())
                .unwrap_or(false);
            if is_dir {
                let mut sections = Vec::new();
                let mut had_any = false;
                for path in &candidate {
                    match read_other_sessions_dir(path) {
                        Ok((0, _)) => continue,
                        Ok((_, files)) => {
                            had_any = true;
                            for (label, text) in files {
                                sections.push(format!("[{}]\n{}", label, text.trim_end()));
                            }
                        }
                        Err(err) => {
                            error = Some(format!("{}", err));
                        }
                    }
                }
                if had_any {
                    available = true;
                    config = Some(sections.join("\n"));
                    error = None;
                    break;
                }
            } else {
                for path in &candidate {
                    match open_ssh_file(
                        path.parent().unwrap_or(Path::new(".")),
                        path.file_name().and_then(|name| name.to_str()).unwrap_or(""),
                        MAX_OTHER_SOURCE_BYTES,
                    ) {
                        Ok(Some(text)) => {
                            available = true;
                            config = Some(text);
                            error = None;
                            break;
                        }
                        Ok(None) => {}
                        Err(err) => {
                            error = Some(format!("{}", err));
                        }
                    }
                }
                if available {
                    break;
                }
            }
        }
        items.push(other_source_result(id, supported, available, config.as_deref(), error.as_deref()));
    }
    format!("[{}]", items.join(","))
}

#[cfg(not(target_arch = "wasm32"))]
fn ssh_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let home = std::env::var_os("USERPROFILE")?;
    #[cfg(not(windows))]
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join(".ssh"))
}

#[cfg(not(target_arch = "wasm32"))]
fn check_ssh_dir(dir: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(dir) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err(io::Error::new(
                    ErrorKind::InvalidInput,
                    format!("{} is not a directory", dir.display()),
                ));
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                // SAFETY: geteuid has no preconditions and cannot fail.
                let euid = unsafe { libc::geteuid() };
                if meta.uid() != euid {
                    return Err(io::Error::new(
                        ErrorKind::PermissionDenied,
                        format!("{} is not owned by this user", dir.display()),
                    ));
                }
            }
            Ok(true)
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn open_ssh_file(dir: &Path, name: &str, limit: usize) -> io::Result<Option<String>> {
    let path = dir.join(name);
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW);
    }
    let file = match options.open(&path) {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            format!("{} is not a regular file", path.display()),
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        // SAFETY: geteuid has no preconditions and cannot fail.
        let euid = unsafe { libc::geteuid() };
        if meta.uid() != euid {
            return Err(io::Error::new(
                ErrorKind::PermissionDenied,
                format!("{} is not owned by this user", path.display()),
            ));
        }
    }
    if meta.len() > limit as u64 {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            format!("{} is too large", path.display()),
        ));
    }
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            format!("{} is too large", path.display()),
        ));
    }
    Ok(std::str::from_utf8(&bytes).ok().map(str::to_owned))
}

#[cfg(not(target_arch = "wasm32"))]
fn valid_ssh_key_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && !name.starts_with('.')
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains('\0')
        && !name.contains("..")
        && name.bytes().all(|byte| byte.is_ascii_graphic())
}

#[cfg(not(target_arch = "wasm32"))]
fn scan_ssh_in(dir: &Path) -> io::Result<String> {
    if !check_ssh_dir(dir)? {
        return Ok(empty_scan_json());
    }
    let config = open_ssh_file(dir, "config", MAX_SSH_TEXT_BYTES).unwrap_or(None);
    let known_hosts = open_ssh_file(dir, "known_hosts", MAX_SSH_TEXT_BYTES).unwrap_or(None);
    let mut keys = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if !valid_ssh_key_name(name) || name == "config" || name.starts_with("known_hosts") {
                continue;
            }
            let Ok(text) = open_ssh_file(dir, name, MAX_SSH_KEY_BYTES) else {
                continue;
            };
            let Some(text) = text else { continue };
            if text.trim_start().starts_with("-----BEGIN ") {
                keys.push(name.to_owned());
            }
        }
    }
    keys.sort();
    Ok(format!(
        "{{\"supported\":true,\"available\":true,\"config\":{},\"knownHosts\":{},\"keys\":[{}]}}",
        config
            .as_deref()
            .map(json_string)
            .unwrap_or_else(|| "null".into()),
        known_hosts
            .as_deref()
            .map(json_string)
            .unwrap_or_else(|| "null".into()),
        keys.iter()
            .map(|name| json_string(name))
            .collect::<Vec<_>>()
            .join(",")
    ))
}

#[cfg(not(target_arch = "wasm32"))]
fn read_ssh_key_in(dir: &Path, name: &str) -> io::Result<Option<String>> {
    if !valid_ssh_key_name(name)
        || name == "config"
        || name.starts_with("known_hosts")
    {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            format!("invalid ssh key file name: {name}"),
        ));
    }
    if !check_ssh_dir(dir)? {
        return Ok(None);
    }
    open_ssh_file(dir, name, MAX_SSH_KEY_BYTES)
}

#[cfg(not(target_arch = "wasm32"))]
fn validate_name(name: &str) -> io::Result<()> {
    match name {
        "vault.json" | "vault.key" => Ok(()),
        _ => Err(io::Error::new(
            ErrorKind::InvalidInput,
            format!("invalid vault file name: {name}"),
        )),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn check_existing_dir(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err(io::Error::new(
                    ErrorKind::InvalidInput,
                    format!("{} is not a directory", path.display()),
                ));
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                // SAFETY: geteuid has no preconditions and cannot fail.
                let euid = unsafe { libc::geteuid() };
                if meta.uid() != euid {
                    return Err(io::Error::new(
                        ErrorKind::PermissionDenied,
                        format!("{} is not owned by this user", path.display()),
                    ));
                }
            }
            Ok(true)
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn read_in(data_dir: &Path, name: &str) -> io::Result<Option<String>> {
    validate_name(name)?;
    if !check_existing_dir(data_dir)? {
        return Ok(None);
    }
    let dir = data_dir.join(VAULT_DIR);
    if !check_existing_dir(&dir)? {
        return Ok(None);
    }
    let path = dir.join(name);
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW);
    }
    let file = match options.open(&path) {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            format!("{} is not a regular file", path.display()),
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        // SAFETY: geteuid has no preconditions and cannot fail.
        let euid = unsafe { libc::geteuid() };
        if meta.uid() != euid {
            return Err(io::Error::new(
                ErrorKind::PermissionDenied,
                format!("{} is not owned by this user", path.display()),
            ));
        }
        if meta.mode() & 0o077 != 0 {
            file.set_permissions(fs::Permissions::from_mode(0o600))?;
        }
    }
    if meta.len() > MAX_FILE_BYTES as u64 {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            format!("{} is too large", path.display()),
        ));
    }
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > MAX_FILE_BYTES {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            format!("{} is too large", path.display()),
        ));
    }
    Ok(String::from_utf8(bytes).ok())
}

#[cfg(not(target_arch = "wasm32"))]
fn write_in(data_dir: &Path, name: &str, content: &str) -> io::Result<PathBuf> {
    validate_name(name)?;
    if content.len() > MAX_FILE_BYTES {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "vault content is too large",
        ));
    }
    ensure_private_dir(data_dir)?;
    let dir = data_dir.join(VAULT_DIR);
    ensure_private_dir(&dir)?;
    let path = dir.join(name);
    atomic_write_in(&dir, &path, content.as_bytes(), "vault")?;
    Ok(path)
}

#[cfg(not(target_arch = "wasm32"))]
struct OsRng;

#[cfg(not(target_arch = "wasm32"))]
impl rsa::rand_core::TryRng for OsRng {
    type Error = getrandom::Error;

    fn try_next_u32(&mut self) -> Result<u32, Self::Error> {
        getrandom::u32()
    }

    fn try_next_u64(&mut self) -> Result<u64, Self::Error> {
        getrandom::u64()
    }

    fn try_fill_bytes(&mut self, dst: &mut [u8]) -> Result<(), Self::Error> {
        getrandom::fill(dst)
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl rsa::rand_core::TryCryptoRng for OsRng {}

#[cfg(not(target_arch = "wasm32"))]
fn ssh_string(out: &mut Vec<u8>, bytes: &[u8]) {
    out.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
    out.extend_from_slice(bytes);
}

#[cfg(not(target_arch = "wasm32"))]
fn ssh_mpint(out: &mut Vec<u8>, bytes: &[u8]) {
    let start = bytes.iter().position(|byte| *byte != 0).unwrap_or(bytes.len());
    let trimmed = &bytes[start..];
    if trimmed.is_empty() {
        ssh_string(out, &[]);
        return;
    }
    if trimmed[0] & 0x80 != 0 {
        let mut padded = Vec::with_capacity(trimmed.len() + 1);
        padded.push(0);
        padded.extend_from_slice(trimmed);
        ssh_string(out, &padded);
    } else {
        ssh_string(out, trimmed);
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn generate_rsa4096_sync() -> Result<Vec<String>, String> {
    use base64::Engine;
    use rsa::traits::{PrivateKeyParts, PublicKeyParts};
    use rsa::{BoxedUint, PrivateKey};
    use sha2::{Digest, Sha256};

    let key = PrivateKey::new(&mut OsRng, 4096).map_err(|error| format!("rsa generate: {error}"))?;
    let b64 = base64::engine::general_purpose::STANDARD;

    let n = key.n_bytes();
    let e = key.e_bytes();
    let d = key.d().to_be_bytes_trimmed_vartime();
    let mut blob = Vec::new();
    ssh_string(&mut blob, b"ssh-rsa");
    ssh_mpint(&mut blob, &e);
    ssh_mpint(&mut blob, &n);
    let public_key = format!("ssh-rsa {}", b64.encode(&blob));

    let fingerprint = format!("SHA256:{}", b64.encode(Sha256::digest(&blob)).trim_end_matches('='));

    let primes = key.primes();
    if primes.len() != 2 {
        return Err("rsa key does not have two primes".into());
    }
    let p = primes[0].to_be_bytes_trimmed_vartime();
    let q = primes[1].to_be_bytes_trimmed_vartime();
    let qinv = key
        .crt_coefficient()
        .unwrap_or_else(BoxedUint::zero)
        .to_be_bytes_trimmed_vartime();
    let mut check = [0u8; 4];
    getrandom::fill(&mut check).map_err(|error| format!("rsa checkint: {error}"))?;
    let check_int = u32::from_be_bytes(check);
    let mut private = Vec::new();
    private.extend_from_slice(&check_int.to_be_bytes());
    private.extend_from_slice(&check_int.to_be_bytes());
    ssh_string(&mut private, b"ssh-rsa");
    ssh_mpint(&mut private, &n);
    ssh_mpint(&mut private, &e);
    ssh_mpint(&mut private, &d);
    ssh_mpint(&mut private, &qinv);
    ssh_mpint(&mut private, &p);
    ssh_mpint(&mut private, &q);
    ssh_string(&mut private, &[]);
    let mut pad = 1u8;
    while private.len() % 8 != 0 {
        private.push(pad);
        pad = pad.wrapping_add(1);
    }
    let mut encoded = b"openssh-key-v1\0".to_vec();
    ssh_string(&mut encoded, b"none");
    ssh_string(&mut encoded, b"none");
    ssh_string(&mut encoded, b"");
    encoded.extend_from_slice(&1u32.to_be_bytes());
    ssh_string(&mut encoded, &blob);
    ssh_string(&mut encoded, &private);
    let body = b64.encode(&encoded);
    let mut pem = String::from("-----BEGIN OPENSSH PRIVATE KEY-----\n");
    for chunk in body.as_bytes().chunks(70) {
        pem.push_str(std::str::from_utf8(chunk).unwrap_or_default());
        pem.push('\n');
    }
    pem.push_str("-----END OPENSSH PRIVATE KEY-----\n");
    Ok(vec![public_key, pem, fingerprint])
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn temp_root(name: &str) -> PathBuf {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "scanline-vault-test-{name}-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_and_reads_vault_files_privately() {
        let root = temp_root("roundtrip");
        let path = write_in(&root, "vault.json", "{\"version\":1}").unwrap();
        assert_eq!(path, root.join(VAULT_DIR).join("vault.json"));
        assert_eq!(read_in(&root, "vault.json").unwrap().as_deref(), Some("{\"version\":1}"));
        write_in(&root, "vault.key", "key").unwrap();
        assert_eq!(read_in(&root, "vault.key").unwrap().as_deref(), Some("key"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let file = fs::metadata(&path).unwrap();
            assert_eq!(file.permissions().mode() & 0o777, 0o600);
            let dir = fs::metadata(path.parent().unwrap()).unwrap();
            assert_eq!(dir.permissions().mode() & 0o777, 0o700);
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_unknown_names_and_missing_dirs() {
        let root = temp_root("names");
        for name in ["../vault.json", "rules.json", "vault.txt", ".json", "", "sub/vault.key"] {
            assert!(write_in(&root, name, "{}").is_err(), "{name:?} should be rejected");
            assert!(read_in(&root, name).is_err(), "{name:?} should be rejected");
        }
        assert_eq!(read_in(&root.join("missing"), "vault.json").unwrap(), None);
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_directory_and_file() {
        use std::os::unix::fs::symlink;

        let root = temp_root("symlink");
        let elsewhere = root.join("elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        symlink(&elsewhere, root.join(VAULT_DIR)).unwrap();
        assert!(write_in(&root, "vault.json", "{}").is_err());
        assert!(!elsewhere.join("vault.json").exists());
        assert!(read_in(&root, "vault.json").is_err());

        let root2 = temp_root("symlink-file");
        let dir = root2.join(VAULT_DIR);
        fs::create_dir_all(&dir).unwrap();
        let outside = root2.join("outside.json");
        fs::write(&outside, "secret").unwrap();
        symlink(&outside, dir.join("vault.json")).unwrap();
        assert!(read_in(&root2, "vault.json").is_err());
        write_in(&root2, "vault.json", "{}").unwrap();
        assert_eq!(fs::read_to_string(&outside).unwrap(), "secret");
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&root2);
    }

    #[test]
    fn scans_ssh_directory_and_reads_private_key() {
        let root = temp_root("ssh");
        let ssh = root.join(".ssh");
        fs::create_dir_all(&ssh).unwrap();
        fs::write(
            ssh.join("config"),
            "Host web\n  HostName 203.0.113.10\n  User deploy\n",
        )
        .unwrap();
        fs::write(ssh.join("known_hosts"), "203.0.113.10 ssh-ed25519 AAAA\n").unwrap();
        fs::write(
            ssh.join("id_ed25519"),
            "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n",
        )
        .unwrap();
        fs::write(ssh.join("id_ed25519.pub"), "ssh-ed25519 AAAA x").unwrap();
        fs::write(ssh.join("notes.txt"), "not a key").unwrap();
        let scan = scan_ssh_in(&ssh).unwrap();
        assert!(scan.contains("\"available\":true"));
        assert!(scan.contains("\"keys\":[\"id_ed25519\"]"));
        assert!(scan.contains("203.0.113.10"));
        assert!(!scan.contains("id_ed25519.pub"));
        assert_eq!(
            read_ssh_key_in(&ssh, "id_ed25519").unwrap().as_deref(),
            Some("-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n")
        );
        for bad in ["../id_ed25519", "sub/id_ed25519", "config", "known_hosts", ".hidden", ""] {
            assert!(read_ssh_key_in(&ssh, bad).is_err(), "{bad:?} should be rejected");
        }
        assert_eq!(read_ssh_key_in(&ssh, "missing").unwrap(), None);
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_ssh_files() {
        use std::os::unix::fs::symlink;

        let root = temp_root("ssh-symlink");
        let ssh = root.join(".ssh");
        fs::create_dir_all(&ssh).unwrap();
        let outside = root.join("secret");
        fs::write(&outside, "-----BEGIN OPENSSH PRIVATE KEY-----\nsecret").unwrap();
        symlink(&outside, ssh.join("id_link")).unwrap();
        assert!(read_ssh_key_in(&ssh, "id_link").is_err());
        let scan = scan_ssh_in(&ssh).unwrap();
        assert!(!scan.contains("id_link"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn scans_other_terminal_session_sources() {
        let root = temp_root("other-sources");
        let putty = root.join(".putty").join("sessions");
        fs::create_dir_all(&putty).unwrap();
        fs::write(
            putty.join("web-prod.ini"),
            "HostName=203.0.113.20\nPortNumber=2222\nUserName=deploy\nProtocol=ssh\n",
        )
        .unwrap();
        let moba = root.join(".mobaxterm");
        fs::create_dir_all(&moba).unwrap();
        fs::write(
            moba.join("MobaXterm.ini"),
            "[Bookmarks]\nprod-db = #109#0%198.51.100.30%22%ops%-1\n",
        )
        .unwrap();
        let crt = root.join(".securecrt").join("Sessions");
        fs::create_dir_all(&crt).unwrap();
        fs::write(
            crt.join("bastion.ini"),
            "Hostname=192.0.2.55\nPort=2200\nUsername=admin\nProtocol=SSH2\n",
        )
        .unwrap();
        let json = scan_other_sources_at(&root, None);
        assert!(json.contains("\"id\":\"putty\",\"supported\":true,\"available\":true"));
        assert!(json.contains("203.0.113.20"));
        assert!(json.contains("\"id\":\"mobaxterm\",\"supported\":true,\"available\":true"));
        assert!(json.contains("prod-db"));
        assert!(json.contains("\"id\":\"securecrt\",\"supported\":true,\"available\":true"));
        assert!(json.contains("bastion"));
        let empty = scan_other_sources_at(&root.join("missing"), None);
        assert!(empty.contains("\"available\":false"));
        assert!(!empty.contains("\"config\":\""));
        let _ = fs::remove_dir_all(&root);
    }

    type SnapshotEntry = (
        String,
        &'static str,
        u32,
        Option<std::time::SystemTime>,
        Vec<u8>,
    );

    fn entry_mode(meta: &fs::Metadata) -> u32 {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            meta.permissions().mode()
        }
        #[cfg(not(unix))]
        {
            let _ = meta;
            0
        }
    }

    fn snapshot(dir: &Path) -> Vec<SnapshotEntry> {
        fn walk(base: &Path, root: &Path, out: &mut Vec<SnapshotEntry>) {
            let rel = if root == base {
                ".".to_string()
            } else {
                root.strip_prefix(base)
                    .unwrap()
                    .to_string_lossy()
                    .into_owned()
            };
            let meta = fs::symlink_metadata(root).unwrap();
            let (kind, content) = if meta.file_type().is_symlink() {
                (
                    "symlink",
                    fs::read_link(root)
                        .unwrap()
                        .to_string_lossy()
                        .as_bytes()
                        .to_vec(),
                )
            } else if meta.is_dir() {
                ("dir", Vec::new())
            } else if meta.is_file() {
                ("file", fs::read(root).unwrap())
            } else {
                ("other", Vec::new())
            };
            out.push((
                rel,
                kind,
                entry_mode(&meta),
                meta.modified().ok(),
                content,
            ));
            if meta.is_dir() {
                let mut entries: Vec<_> = fs::read_dir(root)
                    .unwrap()
                    .map(|entry| entry.unwrap().path())
                    .collect();
                entries.sort();
                for path in entries {
                    walk(base, &path, out);
                }
            }
        }
        let mut out = Vec::new();
        walk(dir, dir, &mut out);
        out
    }

    #[test]
    fn missing_scan_roots_return_empty_without_creating_directories() {
        let root = temp_root("scan-missing");
        let absent_home = root.join("absent-home");
        let absent_ssh = absent_home.join(".ssh");
        let scan = scan_ssh_in(&absent_ssh).unwrap();
        assert!(scan.contains("\"supported\":true"));
        assert!(scan.contains("\"available\":false"));
        assert_eq!(read_ssh_key_in(&absent_ssh, "id_ed25519").unwrap(), None);
        let absent_appdata = root.join("absent-appdata");
        let other = scan_other_sources_at(&absent_home, Some(&absent_appdata));
        assert!(other.contains("\"available\":false"));
        assert!(!other.contains("\"config\":\""));
        assert!(!absent_home.exists());
        assert!(!absent_ssh.exists());
        assert!(!absent_appdata.exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn ssh_and_other_source_scans_leave_user_files_untouched() {
        let root = temp_root("scan-read-only");
        let ssh = root.join(".ssh");
        fs::create_dir_all(&ssh).unwrap();
        fs::write(
            ssh.join("config"),
            "Host web\n  HostName 203.0.113.10\n  User deploy\n",
        )
        .unwrap();
        fs::write(ssh.join("known_hosts"), "203.0.113.10 ssh-ed25519 AAAA\n").unwrap();
        let key_text = concat!(
            "-----BEGIN ",
            "OPENSSH PRIVATE KEY-----\nabc\n",
            "-----END ",
            "OPENSSH PRIVATE KEY-----\n"
        );
        fs::write(ssh.join("id_ed25519"), key_text).unwrap();
        let putty = root.join(".putty").join("sessions");
        fs::create_dir_all(&putty).unwrap();
        fs::write(
            putty.join("web-prod.ini"),
            "HostName=203.0.113.20\nProtocol=ssh\n",
        )
        .unwrap();
        let moba = root.join(".mobaxterm");
        fs::create_dir_all(&moba).unwrap();
        fs::write(
            moba.join("MobaXterm.ini"),
            "[Bookmarks]\nprod-db = #109#0%198.51.100.30%22%ops%-1\n",
        )
        .unwrap();
        let crt = root.join(".securecrt").join("Sessions");
        fs::create_dir_all(&crt).unwrap();
        fs::write(
            crt.join("bastion.ini"),
            "Hostname=192.0.2.55\nProtocol=SSH2\n",
        )
        .unwrap();

        let before = snapshot(&root);
        let scan = scan_ssh_in(&ssh).unwrap();
        assert!(scan.contains("\"available\":true"));
        assert_eq!(
            read_ssh_key_in(&ssh, "id_ed25519").unwrap().as_deref(),
            Some(key_text)
        );
        let other = scan_other_sources_at(&root, None);
        for needle in [
            "\"id\":\"putty\",\"supported\":true,\"available\":true",
            "203.0.113.20",
            "\"id\":\"mobaxterm\",\"supported\":true,\"available\":true",
            "prod-db",
            "\"id\":\"securecrt\",\"supported\":true,\"available\":true",
            "bastion",
        ] {
            assert!(other.contains(needle), "missing {needle:?} in {other}");
        }
        assert_eq!(snapshot(&root), before);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn generates_openssh_rsa4096() {
        let out = generate_rsa4096_sync().unwrap();
        assert_eq!(out.len(), 3);
        assert!(out[0].starts_with("ssh-rsa "));
        assert!(out[1].starts_with("-----BEGIN OPENSSH PRIVATE KEY-----\n"));
        assert!(out[1].trim_end().ends_with("-----END OPENSSH PRIVATE KEY-----"));
        assert!(out[2].starts_with("SHA256:"));
    }
}
