//! Writes the bash OSC 133 integration rc under the app data directory.
//!
//! The file is sourced by every shell we start, so it is written as code:
//! the directory is owner-only (0700), the file is created owner-only (0600)
//! with `O_EXCL` under a private temporary name and renamed into place, and
//! symlinked or foreign-owned paths are refused. This runs in the native
//! module instead of TSX so the app needs no `fs.write` capability.

#[cfg(not(target_arch = "wasm32"))]
use std::io;
#[cfg(not(target_arch = "wasm32"))]
use std::path::{Path, PathBuf};

use nsh_core::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
use crate::fs_private::{atomic_write_in, ensure_private_dir};

#[cfg(not(target_arch = "wasm32"))]
const SHELL_INTEGRATION_DIR: &str = "shell-integration";
#[cfg(not(target_arch = "wasm32"))]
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
        #[cfg(target_arch = "wasm32")]
        {
            // The web target has no shell startup files to write.
            let _ = script;
            Ok(None)
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let Some(data_dir) = nsh_core::data_dir() else {
                return Ok(None);
            };
            let path = write_bash_rc_in(&data_dir, &script)
                .map_err(|error| format!("shell integration rc: {error}"))?;
            Ok(Some(path.to_string_lossy().into_owned()))
        }
    }
}

/// Writes the rc file under `data_dir`'s private `shell-integration` directory,
/// replacing an existing file atomically. Exposed for unit tests.
#[cfg(not(target_arch = "wasm32"))]
pub fn write_bash_rc_in(data_dir: &Path, script: &str) -> io::Result<PathBuf> {
    ensure_private_dir(data_dir)?;
    let dir = data_dir.join(SHELL_INTEGRATION_DIR);
    ensure_private_dir(&dir)?;
    let path = dir.join(BASH_RC_NAME);
    // Every session starts a shell; when the rc is already up to date, skip
    // creating, fsyncing and renaming a temporary file.
    atomic_write_in(&dir, &path, script.as_bytes(), "bash.rc")?;
    Ok(path)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use std::fs;
    use std::io::ErrorKind;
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
