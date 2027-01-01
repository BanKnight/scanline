//! Web stub for the native SSH client class: keeps the same exported API so
//! the web target compiles and TSX can degrade with a clear error. Remote
//! sessions on the web need a WebSocket/SSH bridge that is not wired yet.

use nsh_core::prelude::*;

/// A remote SSH session owned by the native side.
#[class]
pub struct SshClient;

#[class]
impl SshClient {
    /// Creates an idle SSH client.
    pub fn new() -> Self {
        SshClient
    }

    /// Opens TCP + SSH key exchange to `host:port` and resolves with the
    /// server host key as JSON `{"algorithm":"...","fingerprint":"SHA256:..."}`.
    pub async fn connect(this: Instance<Self>, host: String, port: u32) -> Result<String, String> {
        let _ = (this, host, port);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Accepts or rejects the server host key presented by [`SshClient::connect`].
    pub async fn decide_host_key(this: Instance<Self>, accept: bool) -> Result<bool, String> {
        let _ = (this, accept);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Authenticates with an OpenSSH private key.
    pub async fn authenticate_key(
        this: Instance<Self>,
        user: String,
        secret: String,
    ) -> Result<(), String> {
        let _ = (this, user, secret);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Authenticates with a password.
    pub async fn authenticate_password(
        this: Instance<Self>,
        user: String,
        password: String,
    ) -> Result<(), String> {
        let _ = (this, user, password);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Lists the local SSH agent identities (unavailable on the web).
    pub async fn list_agent_keys(this: Instance<Self>) -> Result<String, String> {
        let _ = this;
        Err("SSH is not available on this platform".to_owned())
    }

    /// Authenticates through the local SSH agent (unavailable on the web).
    pub async fn authenticate_agent(this: Instance<Self>, user: String) -> Result<(), String> {
        let _ = (this, user);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Starts one port-forwarding rule (unavailable on the web).
    pub async fn start_forward(
        this: Instance<Self>,
        id: String,
        kind: String,
        bind_host: String,
        bind_port: u32,
        target_host: String,
        target_port: u32,
    ) -> Result<String, String> {
        let _ = (this, id, kind, bind_host, bind_port, target_host, target_port);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Stops one forwarding rule by id (unavailable on the web).
    pub async fn stop_forward(this: Instance<Self>, id: String) -> Result<(), String> {
        let _ = (this, id);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Lists active forwarding rules (unavailable on the web).
    pub fn forward_stats(this: Instance<Self>) -> Result<String, String> {
        let _ = this;
        Ok("[]".to_owned())
    }

    /// Opens a session channel with a PTY sized `cols` x `rows` and a login shell.
    pub async fn open_shell(
        this: Instance<Self>,
        cols: u32,
        rows: u32,
        term: String,
    ) -> Result<(), String> {
        let _ = (this, cols, rows, term);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Waits for the next output chunk; an empty array once the stream ended.
    pub async fn next_output(this: Instance<Self>) -> Result<Vec<u8>, String> {
        let _ = this;
        Ok(Vec::new())
    }

    /// Waits for the remote shell to exit; resolves with its exit status, or
    /// `null` if the session closed first.
    pub async fn wait_exit(this: Instance<Self>) -> Result<Option<i32>, String> {
        let _ = this;
        Ok(None)
    }

    /// Queues `data` for the SSH channel writer without blocking.
    pub fn write(&mut self, data: Vec<u8>) -> Result<(), String> {
        let _ = data;
        Err("SSH is not available on this platform".to_owned())
    }

    /// Resizes the remote PTY to `cols` x `rows`.
    pub fn resize(&mut self, cols: u32, rows: u32) -> Result<(), String> {
        let _ = (cols, rows);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Opens the SFTP subsystem (unavailable on the web).
    pub async fn sftp_open(this: Instance<Self>, path: String) -> Result<String, String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Resolves a remote path (unavailable on the web).
    pub async fn sftp_realpath(this: Instance<Self>, path: String) -> Result<String, String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Lists a remote directory (unavailable on the web).
    pub async fn sftp_read_dir(this: Instance<Self>, path: String) -> Result<String, String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Stats a remote path (unavailable on the web).
    pub async fn sftp_stat(
        this: Instance<Self>,
        path: String,
        follow: bool,
    ) -> Result<String, String> {
        let _ = (this, path, follow);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Creates a remote directory (unavailable on the web).
    pub async fn sftp_mkdir(this: Instance<Self>, path: String) -> Result<(), String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Removes a remote directory (unavailable on the web).
    pub async fn sftp_rmdir(this: Instance<Self>, path: String) -> Result<(), String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Removes a remote file (unavailable on the web).
    pub async fn sftp_remove(this: Instance<Self>, path: String) -> Result<(), String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Renames a remote path (unavailable on the web).
    pub async fn sftp_rename(
        this: Instance<Self>,
        from: String,
        to: String,
    ) -> Result<(), String> {
        let _ = (this, from, to);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Opens a remote file for reading (unavailable on the web).
    pub async fn sftp_open_read(this: Instance<Self>, path: String) -> Result<String, String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Reads a remote chunk (unavailable on the web).
    pub async fn sftp_read_chunk(
        this: Instance<Self>,
        handle: String,
        offset: u64,
        len: u32,
    ) -> Result<Vec<u8>, String> {
        let _ = (this, handle, offset, len);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Opens a remote file for writing (unavailable on the web).
    pub async fn sftp_open_write(this: Instance<Self>, path: String) -> Result<String, String> {
        let _ = (this, path);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Writes a remote chunk (unavailable on the web).
    pub async fn sftp_write_chunk(
        this: Instance<Self>,
        handle: String,
        offset: u64,
        data: Vec<u8>,
    ) -> Result<(), String> {
        let _ = (this, handle, offset, data);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Closes an open remote handle (unavailable on the web).
    pub async fn sftp_close_handle(this: Instance<Self>, handle: String) -> Result<(), String> {
        let _ = (this, handle);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Starts a large download (unavailable on the web).
    pub async fn sftp_download_begin(
        this: Instance<Self>,
        remote_path: String,
        local_dir: String,
        local_name: String,
    ) -> Result<String, String> {
        let _ = (this, remote_path, local_dir, local_name);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Downloads one chunk (unavailable on the web).
    pub async fn sftp_download_step(this: Instance<Self>, handle: String) -> Result<u32, String> {
        let _ = (this, handle);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Finishes a download (unavailable on the web).
    pub async fn sftp_download_finish(
        this: Instance<Self>,
        handle: String,
        replace: bool,
    ) -> Result<(), String> {
        let _ = (this, handle, replace);
        Err("SSH is not available on this platform".to_owned())
    }

    /// Closes the SSH session. Safe to call more than once.
    pub fn close(&mut self) {}
}
