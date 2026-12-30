//! Persists trust rules and the audit log under `<dataDir>/trust/`.
//!
//! Both files live in an owner-only directory (0700) and are written
//! owner-only (0600) through an `O_EXCL` temporary file, fsync and atomic
//! rename; symlinked, foreign-owned or oversized paths are refused. This runs
//! in the native module instead of TSX so the app needs no `fs.write`
//! capability.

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
const TRUST_DIR: &str = "trust";
#[cfg(not(target_arch = "wasm32"))]
const MAX_FILE_BYTES: usize = 512 * 1024;
#[cfg(not(target_arch = "wasm32"))]
const MAX_NAME_LEN: usize = 64;

/// Native helper for the trust rules and audit files.
#[class]
pub struct TrustStore;

#[class]
impl TrustStore {
    /// Reads `<dataDir>/trust/<name>` and returns its UTF-8 text, or `null` when the host has no data directory or the file does not exist. Throws when the name or path is unsafe or the file is too large.
    pub fn read(name: String) -> Result<Option<String>, String> {
        #[cfg(target_arch = "wasm32")]
        {
            // Browser builds keep trust rules in memory until a persistent
            // web store is wired (OPFS has no synchronous read).
            let _ = name;
            Ok(None)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let Some(data_dir) = nsh_core::data_dir() else {
                return Ok(None);
            };
            read_in(&data_dir, &name).map_err(|error| format!("trust store read: {error}"))
        }
    }

    /// Writes `content` to `<dataDir>/trust/<name>` atomically with owner-only permissions and returns its path, or `null` when the host has no data directory. Throws when the name, content size or path is unsafe. Runs on a blocking thread so fsync never stalls the engine thread.
    pub async fn write(name: String, content: String) -> Result<Option<String>, String> {
        #[cfg(target_arch = "wasm32")]
        {
            // Browser builds keep trust rules in memory (see `read`).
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
                    .map_err(|error| format!("trust store write: {error}"))
            })
            .await
            .map_err(|error| format!("trust store write task: {error}"))?;
            written.map(|path| Some(path.to_string_lossy().into_owned()))
        }
    }
}

/// Only `<stem>.json` with an ASCII alphanumeric/`-`/`_` stem is allowed, so
/// a caller can never escape the trust directory or pick a hidden file.
#[cfg(not(target_arch = "wasm32"))]
fn validate_name(name: &str) -> io::Result<()> {
    let Some(stem) = name.strip_suffix(".json") else {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            format!("invalid trust store name: {name}"),
        ));
    };
    if stem.is_empty()
        || name.len() > MAX_NAME_LEN
        || !stem
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            format!("invalid trust store name: {name}"),
        ));
    }
    Ok(())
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

/// Reads a trust file without creating any directory; a missing directory or
/// file is `Ok(None)`, and non-UTF-8 content is treated as absent so the
/// caller falls back to defaults and the next write replaces it.
#[cfg(not(target_arch = "wasm32"))]
fn read_in(data_dir: &Path, name: &str) -> io::Result<Option<String>> {
    validate_name(name)?;
    if !check_existing_dir(data_dir)? {
        return Ok(None);
    }
    let dir = data_dir.join(TRUST_DIR);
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
            // Tighten through the already-opened fd.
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
            "trust store content is too large",
        ));
    }
    ensure_private_dir(data_dir)?;
    let dir = data_dir.join(TRUST_DIR);
    ensure_private_dir(&dir)?;
    let path = dir.join(name);
    atomic_write_in(&dir, &path, content.as_bytes(), "trust")?;
    Ok(path)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn temp_root(name: &str) -> PathBuf {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "scanline-trust-test-{name}-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_and_reads_atomically_with_private_permissions() {
        let root = temp_root("roundtrip");
        let path = write_in(&root, "rules.json", "{\"version\":1}").unwrap();
        assert_eq!(path, root.join(TRUST_DIR).join("rules.json"));
        assert_eq!(read_in(&root, "rules.json").unwrap().as_deref(), Some("{\"version\":1}"));
        write_in(&root, "rules.json", "{\"version\":1,\"rules\":[]}").unwrap();
        assert_eq!(
            read_in(&root, "rules.json").unwrap().as_deref(),
            Some("{\"version\":1,\"rules\":[]}")
        );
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
    fn missing_files_and_directories_read_as_none() {
        let root = temp_root("missing");
        assert_eq!(read_in(&root, "rules.json").unwrap(), None);
        let missing = root.join("nope");
        assert_eq!(read_in(&missing, "rules.json").unwrap(), None);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_traversal_and_invalid_names() {
        let root = temp_root("names");
        for name in [
            "../rules.json",
            "sub/rules.json",
            "rules.txt",
            ".json",
            "Rules.json ",
            "",
            "a.b.json",
            "hidden",
        ] {
            assert!(write_in(&root, name, "{}").is_err(), "{name:?} should be rejected");
            assert!(read_in(&root, name).is_err(), "{name:?} should be rejected");
        }
        let long = format!("{}.json", "a".repeat(80));
        assert!(write_in(&root, &long, "{}").is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_oversized_content() {
        let root = temp_root("large");
        let huge = "x".repeat(MAX_FILE_BYTES + 1);
        assert!(write_in(&root, "audit.json", &huge).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_directory_and_file() {
        use std::os::unix::fs::symlink;

        let root = temp_root("symlink");
        let elsewhere = root.join("elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        symlink(&elsewhere, root.join(TRUST_DIR)).unwrap();
        assert!(write_in(&root, "rules.json", "{}").is_err());
        assert!(!elsewhere.join("rules.json").exists());
        assert!(read_in(&root, "rules.json").is_err());

        let root2 = temp_root("symlink-file");
        let dir = root2.join(TRUST_DIR);
        fs::create_dir_all(&dir).unwrap();
        let outside = root2.join("outside.json");
        fs::write(&outside, "secret").unwrap();
        symlink(&outside, dir.join("rules.json")).unwrap();
        assert!(read_in(&root2, "rules.json").is_err());
        write_in(&root2, "rules.json", "{}").unwrap();
        assert_eq!(fs::read_to_string(&outside).unwrap(), "secret");
        assert_eq!(read_in(&root2, "rules.json").unwrap().as_deref(), Some("{}"));
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&root2);
    }

    #[test]
    fn non_utf8_content_reads_as_none() {
        let root = temp_root("non-utf8");
        let dir = root.join(TRUST_DIR);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("rules.json"), [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(read_in(&root, "rules.json").unwrap(), None);
        write_in(&root, "rules.json", "{}").unwrap();
        assert_eq!(read_in(&root, "rules.json").unwrap().as_deref(), Some("{}"));
        let _ = fs::remove_dir_all(&root);
    }
}
