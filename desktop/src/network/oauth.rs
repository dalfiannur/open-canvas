//! Receives a sign-in redirect on a loopback port: the app listens for the single request that
//! carries the authorization code, then closes the port. OpenAI registers one redirect for the
//! Codex client, `http://localhost:1455/auth/callback`; `OpenRouter` accepts any localhost port.

use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use url::Url;

/// Codes expire after ten minutes; a sign-in left open longer has to start again.
const WAIT_LIMIT: Duration = Duration::from_secs(10 * 60);
const POLL_INTERVAL: Duration = Duration::from_millis(100);
/// A previous sign-in releases the port within one poll after it is cancelled.
const REBIND_LIMIT: Duration = Duration::from_millis(500);
const READ_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_REQUEST_BYTES: usize = 16 * 1024;

/// What the browser tab shows after the redirect, in the app's language.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallbackPages {
    signed_in: String,
    cancelled: String,
    stale: String,
}

/// Whose redirect a listener takes; it fixes the port and path.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LoopbackProvider {
    ChatGPT,
    OpenRouter,
}

impl LoopbackProvider {
    /// Port 0 lets the system pick a free one.
    fn port(self) -> u16 {
        match self {
            Self::ChatGPT => 1455,
            Self::OpenRouter => 0,
        }
    }

    fn path(self) -> &'static str {
        match self {
            Self::ChatGPT => "/auth/callback",
            Self::OpenRouter => "/oauth/openrouter",
        }
    }
}

struct Pending {
    listener: TcpListener,
    path: &'static str,
    state: String,
    pages: CallbackPages,
    cancelled: Arc<AtomicBool>,
}

/// One slot per provider, so signing in to one leaves the other's attempt waiting.
#[derive(Default)]
pub struct OAuthLoopbacks {
    chatgpt: Loopback,
    openrouter: Loopback,
}

impl OAuthLoopbacks {
    fn slot(&self, provider: LoopbackProvider) -> &Loopback {
        match provider {
            LoopbackProvider::ChatGPT => &self.chatgpt,
            LoopbackProvider::OpenRouter => &self.openrouter,
        }
    }
}

/// The listener between `oauth_listen` and `oauth_wait`, and the flag that cancels whichever
/// wait is running.
#[derive(Default)]
struct Loopback {
    pending: Mutex<Option<Pending>>,
    /// The attempt listening or waiting, by its state, and the flag that cancels it.
    current: Mutex<Option<(String, Arc<AtomicBool>)>>,
}

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum LoopbackOutcome {
    Code { code: String },
    Denied,
    Expired,
    Cancelled,
}

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum LoopbackError {
    /// Another program, usually `codex login`, holds port 1455.
    PortInUse,
    NotListening,
    Failed,
}

#[derive(Debug, PartialEq, Eq)]
enum CallbackRequest {
    Code(String),
    Denied,
    Mismatch,
    Other,
}

/// Reads the request target of a redirect: a code for this attempt, a refusal, or noise.
fn callback_request(target: &str, path: &str, state: &str) -> CallbackRequest {
    let Ok(url) = Url::parse(&format!("http://localhost{target}")) else {
        return CallbackRequest::Other;
    };
    if url.path() != path {
        return CallbackRequest::Other;
    }
    let param = |name: &str| {
        url.query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    if param("state").as_deref() != Some(state) {
        return CallbackRequest::Mismatch;
    }
    match param("code") {
        Some(code) if !code.is_empty() => CallbackRequest::Code(code),
        _ => CallbackRequest::Denied,
    }
}

/// Headers a browser sends with the redirect; more than this reads as noise.
const MAX_REQUEST_HEADERS: usize = 64;

/// The target of a GET request such as `GET /auth/callback?code=… HTTP/1.1`.
fn request_target(head: &str) -> Option<&str> {
    let mut headers = [httparse::EMPTY_HEADER; MAX_REQUEST_HEADERS];
    let mut request = httparse::Request::new(&mut headers);
    // A request cut off before its blank line can still fill in the method and path.
    if !request.parse(head.as_bytes()).ok()?.is_complete() {
        return None;
    }
    request.method.filter(|method| *method == "GET")?;
    request.path
}

fn read_head(stream: &mut TcpStream) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(READ_TIMEOUT)).ok()?;
    let mut head = Vec::new();
    let mut buffer = [0; 1024];
    while !head.windows(4).any(|window| window == b"\r\n\r\n") {
        let read = stream.read(&mut buffer).ok()?;
        if read == 0 || head.len() + read > MAX_REQUEST_BYTES {
            break;
        }
        head.extend_from_slice(&buffer[..read]);
    }
    String::from_utf8(head).ok()
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn respond(stream: &mut TcpStream, status: &str, message: &str) {
    let message = escape_html(message);
    let body = format!(
        "<!doctype html><meta charset=\"utf-8\"><title>Open Canvas</title>\
         <p style=\"font:16px system-ui;margin:48px auto;max-width:480px\">{message}</p>"
    );
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
}

fn bind(port: u16) -> Result<TcpListener, LoopbackError> {
    let started = Instant::now();
    loop {
        match TcpListener::bind((Ipv4Addr::LOCALHOST, port)) {
            Ok(listener) => return Ok(listener),
            Err(error) if error.kind() == ErrorKind::AddrInUse => {
                if started.elapsed() >= REBIND_LIMIT {
                    return Err(LoopbackError::PortInUse);
                }
                std::thread::sleep(POLL_INTERVAL);
            }
            Err(_) => return Err(LoopbackError::Failed),
        }
    }
}

fn wait(pending: Pending) -> Result<LoopbackOutcome, LoopbackError> {
    let Pending {
        listener,
        path,
        state,
        pages,
        cancelled,
    } = pending;
    listener
        .set_nonblocking(true)
        .map_err(|_| LoopbackError::Failed)?;
    let started = Instant::now();
    loop {
        if cancelled.load(Ordering::SeqCst) {
            return Ok(LoopbackOutcome::Cancelled);
        }
        if started.elapsed() >= WAIT_LIMIT {
            return Ok(LoopbackOutcome::Expired);
        }
        let mut stream = match listener.accept() {
            Ok((stream, _)) => stream,
            Err(error) if error.kind() == ErrorKind::WouldBlock => {
                std::thread::sleep(POLL_INTERVAL);
                continue;
            }
            Err(_) => return Err(LoopbackError::Failed),
        };
        let request = read_head(&mut stream)
            .as_deref()
            .and_then(request_target)
            .map(|target| callback_request(target, path, &state))
            .unwrap_or(CallbackRequest::Other);
        match request {
            CallbackRequest::Code(code) => {
                respond(&mut stream, "200 OK", &pages.signed_in);
                return Ok(LoopbackOutcome::Code { code });
            }
            CallbackRequest::Denied => {
                respond(&mut stream, "200 OK", &pages.cancelled);
                return Ok(LoopbackOutcome::Denied);
            }
            CallbackRequest::Mismatch => respond(&mut stream, "400 Bad Request", &pages.stale),
            CallbackRequest::Other => respond(&mut stream, "404 Not Found", ""),
        }
    }
}

/// Takes the port before the browser opens, so a busy port is reported instead of a redirect
/// that never arrives, and returns the redirect URL. A sign-in still waiting is cancelled.
#[tauri::command]
pub async fn oauth_listen(
    loopbacks: tauri::State<'_, OAuthLoopbacks>,
    provider: LoopbackProvider,
    state: String,
    pages: CallbackPages,
) -> Result<String, LoopbackError> {
    loopbacks
        .slot(provider)
        .listen(provider, state, pages)
        .await
}

/// Waits for the redirect on the port `oauth_listen` took, then releases it.
#[tauri::command]
pub async fn oauth_wait(
    loopbacks: tauri::State<'_, OAuthLoopbacks>,
    provider: LoopbackProvider,
) -> Result<LoopbackOutcome, LoopbackError> {
    let pending = loopbacks
        .slot(provider)
        .pending
        .lock()
        .map_err(|_| LoopbackError::Failed)?
        .take()
        .ok_or(LoopbackError::NotListening)?;
    tauri::async_runtime::spawn_blocking(move || wait(pending))
        .await
        .map_err(|_| LoopbackError::Failed)?
}

impl Loopback {
    async fn listen(
        &self,
        provider: LoopbackProvider,
        state: String,
        pages: CallbackPages,
    ) -> Result<String, LoopbackError> {
        let cancelled = Arc::new(AtomicBool::new(false));
        if let Some((_, previous)) = self
            .current
            .lock()
            .map_err(|_| LoopbackError::Failed)?
            .replace((state.clone(), cancelled.clone()))
        {
            previous.store(true, Ordering::SeqCst);
        }
        // A listener taken but never waited on still holds the port.
        self.pending
            .lock()
            .map_err(|_| LoopbackError::Failed)?
            .take();
        let port = provider.port();
        let listener = tauri::async_runtime::spawn_blocking(move || bind(port))
            .await
            .map_err(|_| LoopbackError::Failed)??;
        // Cancelled while binding: drop the port rather than hold it for an attempt that is over.
        if cancelled.load(Ordering::SeqCst) {
            return Err(LoopbackError::Failed);
        }
        let port = listener
            .local_addr()
            .map_err(|_| LoopbackError::Failed)?
            .port();
        let path = provider.path();
        *self.pending.lock().map_err(|_| LoopbackError::Failed)? = Some(Pending {
            listener,
            path,
            state,
            pages,
            cancelled,
        });
        Ok(format!("http://localhost:{port}{path}"))
    }

    /// Cancels the attempt with this state. A late cancel from an earlier attempt leaves a newer
    /// one alone.
    fn cancel(&self, state: &str) {
        if let Ok(mut current) = self.current.lock() {
            if current.as_ref().is_some_and(|(owner, _)| owner == state) {
                if let Some((_, flag)) = current.take() {
                    flag.store(true, Ordering::SeqCst);
                }
            }
        }
        if let Ok(mut pending) = self.pending.lock() {
            if pending
                .as_ref()
                .is_some_and(|listening| listening.state == state)
            {
                pending.take();
            }
        }
    }
}

#[tauri::command]
pub fn oauth_cancel(
    loopbacks: tauri::State<'_, OAuthLoopbacks>,
    provider: LoopbackProvider,
    state: String,
) {
    loopbacks.slot(provider).cancel(&state);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_code_for_this_attempt() {
        assert_eq!(
            callback_request(
                "/auth/callback?code=abc%2B1&state=s1",
                "/auth/callback",
                "s1"
            ),
            CallbackRequest::Code("abc+1".into())
        );
    }

    #[test]
    fn rejects_another_attempts_state() {
        assert_eq!(
            callback_request("/auth/callback?code=abc&state=old", "/auth/callback", "s1"),
            CallbackRequest::Mismatch
        );
        assert_eq!(
            callback_request("/auth/callback?code=abc", "/auth/callback", "s1"),
            CallbackRequest::Mismatch
        );
    }

    #[test]
    fn treats_a_redirect_without_a_code_as_denied() {
        assert_eq!(
            callback_request(
                "/auth/callback?error=access_denied&state=s1",
                "/auth/callback",
                "s1"
            ),
            CallbackRequest::Denied
        );
    }

    #[test]
    fn ignores_other_paths() {
        assert_eq!(
            callback_request("/favicon.ico", "/auth/callback", "s1"),
            CallbackRequest::Other
        );
        assert_eq!(
            callback_request(
                "/auth/callback/extra?code=a&state=s1",
                "/auth/callback",
                "s1"
            ),
            CallbackRequest::Other
        );
    }

    #[test]
    fn a_late_cancel_leaves_a_newer_attempt_alone() {
        let loopback = Loopback::default();
        let newer = Arc::new(AtomicBool::new(false));
        *loopback.current.lock().unwrap() = Some(("s2".into(), newer.clone()));
        *loopback.pending.lock().unwrap() = Some(Pending {
            listener: TcpListener::bind("127.0.0.1:0").unwrap(),
            path: "/auth/callback",
            state: "s2".into(),
            pages: CallbackPages {
                signed_in: String::new(),
                cancelled: String::new(),
                stale: String::new(),
            },
            cancelled: newer.clone(),
        });

        loopback.cancel("s1");
        assert!(!newer.load(Ordering::SeqCst));
        assert!(loopback.pending.lock().unwrap().is_some());

        loopback.cancel("s2");
        assert!(newer.load(Ordering::SeqCst));
        assert!(loopback.pending.lock().unwrap().is_none());
    }

    #[test]
    fn escapes_page_text() {
        assert_eq!(
            escape_html("<b>\"Tom & Jerry\"</b>"),
            "&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;"
        );
    }

    #[test]
    fn reads_only_get_request_targets() {
        assert_eq!(
            request_target("GET /auth/callback?code=a HTTP/1.1\r\nHost: localhost\r\n\r\n"),
            Some("/auth/callback?code=a")
        );
        assert_eq!(request_target("POST /auth/callback HTTP/1.1\r\n\r\n"), None);
        assert_eq!(request_target(""), None);
        assert_eq!(request_target("GET /auth/callback?code=a\r\n\r\n"), None);
        assert_eq!(request_target("GET /auth/callback?code=a&state=s1 "), None);
        assert_eq!(
            request_target("GET /auth/callback?code=a HTTP/1.1\r\nHost: localhost\r\n"),
            None
        );
    }

    fn pages() -> CallbackPages {
        CallbackPages {
            signed_in: "done".into(),
            cancelled: "cancelled".into(),
            stale: "stale".into(),
        }
    }

    #[test]
    fn takes_the_code_from_a_redirect_to_the_url_it_returns() {
        let loopback = Loopback::default();
        let url = tauri::async_runtime::block_on(loopback.listen(
            LoopbackProvider::OpenRouter,
            "s1".into(),
            pages(),
        ))
        .unwrap();
        let url = Url::parse(&url).unwrap();
        assert_eq!(url.host_str(), Some("localhost"));
        assert_eq!(url.path(), "/oauth/openrouter");
        let port = url.port().unwrap();
        assert_ne!(port, 0);

        let pending = loopback.pending.lock().unwrap().take().unwrap();
        let waiting = std::thread::spawn(move || wait(pending));
        let mut browser = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        browser
            .write_all(b"GET /oauth/openrouter?code=abc&state=s1 HTTP/1.1\r\n\r\n")
            .unwrap();
        let mut page = String::new();
        browser.read_to_string(&mut page).unwrap();

        assert!(page.starts_with("HTTP/1.1 200 OK"), "{page}");
        assert!(page.contains("done"));
        assert_eq!(
            waiting.join().unwrap(),
            Ok(LoopbackOutcome::Code { code: "abc".into() })
        );
    }

    #[test]
    fn keeps_each_providers_redirect() {
        assert_eq!(LoopbackProvider::ChatGPT.port(), 1455);
        assert_eq!(LoopbackProvider::ChatGPT.path(), "/auth/callback");
        let loopbacks = OAuthLoopbacks::default();
        assert!(std::ptr::eq(
            loopbacks.slot(LoopbackProvider::ChatGPT),
            loopbacks.slot(LoopbackProvider::ChatGPT)
        ));
        assert!(!std::ptr::eq(
            loopbacks.slot(LoopbackProvider::ChatGPT),
            loopbacks.slot(LoopbackProvider::OpenRouter)
        ));
    }
}
