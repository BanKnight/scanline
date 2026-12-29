//! Private file helpers shared by native helpers that persist under the app
//! data directory: owner-only directories (0700), `O_EXCL` temporary files
//! (0600), fsync + atomic rename, and refusal of symlinked or foreign-owned
//! paths.

use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// Creates `path` with 0700 permissions or verifies an existing directory is
/// a real directory owned by this user (tightening its mode when needed).
pub fn ensure_private_dir(path: &Path) -> io::Result<()> {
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
                use std::os::unix::fs::{MetadataExt, PermissionsExt};
                // SAFETY: geteuid has no preconditions and cannot fail.
                let euid = unsafe { libc::geteuid() };
                if meta.uid() != euid {
                    return Err(io::Error::new(
                        ErrorKind::PermissionDenied,
                        format!("{} is not owned by this user", path.display()),
                    ));
                }
                if meta.mode() & 0o777 != 0o700 {
                    fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
                }
            }
            Ok(())
        }
        Err(error) if error.kind() == ErrorKind::NotFound => {
            let mut builder = DirBuilder::new();
            #[cfg(unix)]
            {
                use std::os::unix::fs::DirBuilderExt;
                builder.mode(0o700);
            }
            builder.create(path).map_err(|error| {
                io::Error::new(error.kind(), format!("create {}: {error}", path.display()))
            })
        }
        Err(error) => Err(error),
    }
}

/// Creates a fresh owner-only temporary file in `dir` whose name starts with
/// `.` and carries `prefix` for diagnostics.
pub fn create_temp(dir: &Path, prefix: &str) -> io::Result<(PathBuf, fs::File)> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    for _ in 0..32 {
        let count = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = dir.join(format!(
            ".{prefix}.{}.{}.{}.tmp",
            std::process::id(),
            nanos,
            count
        ));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&path) {
            Ok(file) => return Ok((path, file)),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        ErrorKind::AlreadyExists,
        "could not create a unique temporary file",
    ))
}

/// Whether the existing file at `path` already holds exactly `bytes` with
/// safe permissions. Opens without following a symlink; any unreadable,
/// non-regular or foreign-owned path returns `false` so the atomic rewrite
/// replaces it instead of trusting it.
pub fn existing_matches(path: &Path, bytes: &[u8]) -> io::Result<bool> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW);
    }
    let mut file = match options.open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        Err(_) => return Ok(false),
    };
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Ok(false);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        // SAFETY: geteuid has no preconditions and cannot fail.
        let euid = unsafe { libc::geteuid() };
        if meta.uid() != euid {
            return Ok(false);
        }
        if meta.mode() & 0o077 != 0 {
            // Tighten through the already-opened fd, not a second path lookup
            // (avoids a path-swap TOCTOU between stat and chmod).
            file.set_permissions(fs::Permissions::from_mode(0o600))?;
        }
    }
    if meta.len() != bytes.len() as u64 {
        return Ok(false);
    }
    // Compare raw bytes so a non-UTF-8 file counts as a mismatch and is
    // atomically rewritten instead of failing every write.
    let mut existing = Vec::new();
    file.read_to_end(&mut existing)?;
    Ok(existing == bytes)
}

/// Writes `bytes` to `path` inside the already-private `dir` atomically,
/// skipping the temp file and rename when the existing file already matches.
pub fn atomic_write_in(
    dir: &Path,
    path: &Path,
    bytes: &[u8],
    prefix: &str,
) -> io::Result<()> {
    if existing_matches(path, bytes)? {
        return Ok(());
    }
    let (temp, mut file) = create_temp(dir, prefix)?;
    let written = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    if let Err(error) = written {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    if let Err(error) = fs::rename(&temp, path) {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    Ok(())
}
