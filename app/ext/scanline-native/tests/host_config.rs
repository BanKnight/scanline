//! Host configuration contract for NSH extension loading (ADR 0002 §3/§4).
//!
//! The packaged launcher computes `<support_dir>/<app dir>/updates` for both
//! `updates::extensions_to_run` and runtime `Extensions.install`, while
//! `${dataDir}` resolves from `EngineConfig::data_dir`. Without `"dataDir"`
//! in `nsh.json`, the default data directory is `<support_dir>/<app dir>`,
//! keeping runtime-installed extensions discoverable at the next launch.
//! These checks fail early when a config edit breaks extension trust,
//! path alignment or the relative `${dataDir}` file grants.

use std::fs;
use std::path::PathBuf;

use serde_json::Value;

fn nsh_json() -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../nsh.json");
    let text = fs::read_to_string(&path).expect("read app/nsh.json");
    serde_json::from_str(&text).expect("parse app/nsh.json")
}

fn is_api_version(text: &str) -> bool {
    let Some((major, minor)) = text.split_once('.') else {
        return false;
    };
    !major.is_empty()
        && !minor.is_empty()
        && major.bytes().all(|b| b.is_ascii_digit())
        && minor.bytes().all(|b| b.is_ascii_digit())
}

fn is_ed25519_root(text: &str) -> bool {
    text.len() == 44
        && text.ends_with('=')
        && text[..43]
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/')
}

fn is_absolute_path(path: &str) -> bool {
    path.starts_with('/')
        || (path.len() >= 3
            && path.as_bytes()[0].is_ascii_alphabetic()
            && path.as_bytes()[1] == b':'
            && matches!(path.as_bytes()[2], b'/' | b'\\'))
}

fn escapes_root(path: &str) -> bool {
    path.split(['/', '\\']).any(|part| part == "..")
}

#[test]
fn host_config_keeps_extension_trust_and_data_dir_alignment() {
    let config = nsh_json();

    assert!(
        config
            .get("id")
            .and_then(Value::as_str)
            .is_some_and(|id| !id.is_empty()),
        "app id must be a non-empty string"
    );
    // Default data_dir keeps data_dir/updates == updates_dir(support_dir, app_id).
    // A custom dataDir needs host-side path handling before it is safe here.
    assert!(
        config.get("dataDir").is_none(),
        "custom dataDir would move runtime extension installs away from updates_dir"
    );

    let extensions = config
        .get("extensions")
        .and_then(Value::as_object)
        .expect("nsh.json must declare extensions");
    assert!(
        extensions
            .get("api")
            .and_then(Value::as_str)
            .is_some_and(is_api_version),
        "extensions.api must be MAJOR.MINOR"
    );
    let roots = extensions
        .get("roots")
        .and_then(Value::as_array)
        .expect("extensions.roots must be an array");
    assert!(!roots.is_empty(), "extensions.roots must not be empty");
    for root in roots {
        let root = root.as_str().expect("extension root must be a string");
        assert!(
            is_ed25519_root(root),
            "extension root must be a base64 Ed25519 public key: {root}"
        );
    }

    let fs = config
        .get("capabilities")
        .and_then(|caps| caps.get("fs"))
        .and_then(Value::as_object)
        .expect("capabilities.fs must be an object");
    for access in ["read", "write"] {
        let paths = fs
            .get(access)
            .and_then(Value::as_array)
            .expect("capabilities.fs read/write must be arrays");
        for path in paths {
            let path = path.as_str().expect("fs grant must be a string");
            assert!(!path.is_empty(), "fs grant must not be empty");
            assert!(
                !is_absolute_path(path),
                "fs grant must not be absolute (ignored on Windows): {path}"
            );
            assert!(
                !escapes_root(path),
                "fs grant must not escape its root: {path}"
            );
            assert!(
                path == "${dataDir}" || path.starts_with("${dataDir}/"),
                "fs grant must stay under ${{dataDir}}: {path}"
            );
        }
    }
}
