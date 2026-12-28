//! Writes the bash OSC 133 integration rc under the app data directory.
//!
//! The file is sourced by every shell we start, so it is written as code:
//! the directory is owner-only (0700), the file is created owner-only (0600)
//! with `O_EXCL` under a private temporary name and renamed into place, and
//! symlinked or foreign-owned paths are refused. This runs in the native
//! module instead of TSX so the app needs no `fs.write` capability.

use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use nsh_core::prelude::*;

const SHELL_INTEGRATION_DIR: &str = "shell-integration";
const BASH_RC_NAME: &str = "bash.rc";

/// Native helper for the shell integration rc file.
#[class]
pub struct ShellIntegration;

#[class]
impl ShellIntegration {
    /// Writes `script` to `<dataDir>/shell-integration/bash.rc` and returns
    /// its path, or `null` when the host has no data directory (headless
    /// tests, web). Throws when the path cannot be written safely.
    pub fn write_bash_rc(script: String) -> Result<Option<String>, String> {
        let Some(data_dir) = nsh_core::data_dir() else {
            return Ok(None);
        };
        let path = write_bash_rc_in(&data_dir, &script)
            .map_err(|error| format!("shell integration rc: {error}"))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    }
}

fn ensure_private_dir(path: &Path) -> io::Result<()> {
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

fn create_temp(dir: &Path) -> io::Result<(PathBuf, fs::File)> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    for _ in 0..32 {
        let count = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = dir.join(format!(
            ".bash.rc.{}.{}.{}.tmp",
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
        "could not create a unique temporary rc file",
    ))
}

/// Whether the existing rc file already contains `script` with safe
/// permissions. Opens without following a symlink; any unreadable or
/// unowned/non-regular path returns `false` so the atomic rewrite replaces it.
fn existing_matches(path: &Path, script: &str) -> io::Result<bool> {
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
    if meta.len() != script.len() as u64 {
        return Ok(false);
    }
    // Compare raw bytes so a non-UTF-8 file counts as a mismatch and is
    // atomically rewritten instead of failing every session.
    let mut existing = Vec::new();
    file.read_to_end(&mut existing)?;
    Ok(existing == script.as_bytes())
}

/// Writes the rc file under `data_dir`'s private `shell-integration` directory,
/// replacing an existing file atomically. Exposed for unit tests.
pub fn write_bash_rc_in(data_dir: &Path, script: &str) -> io::Result<PathBuf> {
    ensure_private_dir(data_dir)?;
    let dir = data_dir.join(SHELL_INTEGRATION_DIR);
    ensure_private_dir(&dir)?;
    let path = dir.join(BASH_RC_NAME);
    // Every session starts a shell; when the rc is already up to date, skip
    // creating, fsyncing and renaming a temporary file.
    if existing_matches(&path, script)? {
        return Ok(path);
    }
    let (temp, mut file) = create_temp(&dir)?;
    let written = file
        .write_all(script.as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    if let Err(error) = written {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    if let Err(error) = fs::rename(&temp, &path) {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn temp_root(name: &str) -> PathBuf {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "scanline-shell-test-{name}-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_the_script_atomically_with_private_permissions() {
        let root = temp_root("write");
        let path = write_bash_rc_in(&root, "echo one\n").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "echo one\n");
        let second = write_bash_rc_in(&root, "echo two\n").unwrap();
        assert_eq!(path, second);
        assert_eq!(fs::read_to_string(&second).unwrap(), "echo two\n");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let file = fs::metadata(&second).unwrap();
            assert_eq!(file.permissions().mode() & 0o777, 0o600);
            let dir = fs::metadata(second.parent().unwrap()).unwrap();
            assert_eq!(dir.permissions().mode() & 0o777, 0o700);
            let data = fs::metadata(&root).unwrap();
            assert_eq!(data.permissions().mode() & 0o777, 0o700);
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_symlinked_integration_directory() {
        use std::os::unix::fs::symlink;

        let root = temp_root("symlink");
        let elsewhere = root.join("elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        symlink(&elsewhere, root.join(SHELL_INTEGRATION_DIR)).unwrap();
        let error = write_bash_rc_in(&root, "echo bad\n").unwrap_err();
        assert_eq!(error.kind(), ErrorKind::InvalidInput);
        assert!(!elsewhere.join(BASH_RC_NAME).exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn tightens_permissive_directory_modes() {
        use std::os::unix::fs::PermissionsExt;

        for mode in [0o777, 0o755] {
            let root = temp_root(&format!("tighten-{mode:o}"));
            let dir = root.join(SHELL_INTEGRATION_DIR);
            fs::create_dir_all(&dir).unwrap();
            fs::set_permissions(&dir, fs::Permissions::from_mode(mode)).unwrap();
            let path = write_bash_rc_in(&root, "echo ok\n").unwrap();
            assert_eq!(fs::read_to_string(&path).unwrap(), "echo ok\n");
            let actual = fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
            assert_eq!(actual, 0o700, "mode {mode:o} was not tightened");
            let _ = fs::remove_dir_all(&root);
        }
    }

    #[cfg(unix)]
    #[test]
    fn skips_rewriting_an_unchanged_rc_and_tightens_its_mode() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};

        let root = temp_root("unchanged");
        let path = write_bash_rc_in(&root, "echo same\n").unwrap();
        let first_inode = fs::metadata(&path).unwrap().ino();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        let again = write_bash_rc_in(&root, "echo same\n").unwrap();
        assert_eq!(path, again);
        let meta = fs::metadata(&again).unwrap();
        assert_eq!(meta.ino(), first_inode);
        assert_eq!(meta.permissions().mode() & 0o777, 0o600);
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn rewrites_a_non_utf8_rc_instead_of_failing() {
        let root = temp_root("non-utf8");
        let dir = root.join(SHELL_INTEGRATION_DIR);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(BASH_RC_NAME);
        fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        let rewritten = write_bash_rc_in(&root, "echo good\n").unwrap();
        assert_eq!(rewritten, path);
        assert_eq!(fs::read_to_string(&rewritten).unwrap(), "echo good\n");
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn replaces_a_symlinked_rc_without_touching_its_target() {
        use std::os::unix::fs::symlink;

        let root = temp_root("rc-symlink");
        let dir = root.join(SHELL_INTEGRATION_DIR);
        fs::create_dir_all(&dir).unwrap();
        let outside = root.join("outside");
        fs::write(&outside, "keep\n").unwrap();
        symlink(&outside, dir.join(BASH_RC_NAME)).unwrap();
        let path = write_bash_rc_in(&root, "echo new\n").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "echo new\n");
        assert_eq!(fs::read_to_string(&outside).unwrap(), "keep\n");
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        let _ = fs::remove_dir_all(&root);
    }
}
