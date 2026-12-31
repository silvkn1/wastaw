//! Preview of a downloaded file, in a window of our own.
//!
//! One file at a time, served through [`SCHEME`] to the webview labelled
//! [`LABEL`] and to nothing else. Images and text are wrapped in a page without
//! scripts; a PDF is shown by the webview's own viewer. No capability names the
//! window, so it cannot call any command.

use crate::i18n::tr;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use tauri::http::{header, HeaderValue, Request, Response, StatusCode};
use tauri::{
    AppHandle, Manager, UriSchemeContext, UriSchemeResponder, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

pub const LABEL: &str = "preview";
pub const SCHEME: &str = "wastaw-preview";
/// WebView2 serves a custom scheme as `http://<scheme>.localhost`.
const BASE: &str = if cfg!(windows) {
    "http://wastaw-preview.localhost/"
} else {
    "wastaw-preview://localhost/"
};
const MAX_FILE: u64 = 50 * 1024 * 1024;
const TEXT_SHOWN: usize = 1024 * 1024;
/// Read to tell what a file is.
const SNIFF: u64 = 8 * 1024;
const TEXT_EXTENSIONS: &[&str] = &["txt", "md", "csv", "log", "json", "xml"];
const HTML: &str = "text/html; charset=utf-8";
const PDF: &str = "application/pdf";
const CSP: &str = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'";
const STYLE: &str = ":root{color-scheme:light dark}\
html,body{margin:0;height:100%}\
body{background:#f0f2f5;color:#111b21;font:14px/1.5 system-ui,sans-serif}\
.image{display:flex;align-items:center;justify-content:center}\
img{max-width:100%;max-height:100%;object-fit:contain}\
pre{margin:0;padding:16px;white-space:pre-wrap;overflow-wrap:anywhere;\
font:13px/1.5 ui-monospace,Consolas,monospace}\
.note{margin:0;padding:12px 16px;opacity:.75}\
@media (prefers-color-scheme:dark){body{background:#161717;color:#e9edef}}";

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Image(&'static str),
    Pdf,
    Text,
}

#[derive(Default)]
pub struct Preview(Mutex<Option<Current>>);

#[derive(Clone)]
struct Current {
    token: u64,
    path: PathBuf,
    kind: Kind,
}

impl Preview {
    fn current(&self) -> MutexGuard<'_, Option<Current>> {
        crate::lock::guard(&self.0)
    }

    fn token(&self) -> Option<u64> {
        self.current().as_ref().map(|c| c.token)
    }
}

/// What the file at `path` can be previewed as, if anything. Images and PDFs
/// are known by their content; text by its extension, as long as it is not
/// binary.
pub fn kind_of(path: &Path) -> Option<Kind> {
    // Not on Linux: there a private window does not get our scheme (wry gives it
    // a context of its own), and WebKitGTK has no PDF viewer to rely on.
    if cfg!(target_os = "linux") {
        return None;
    }
    sniff(path)
}

fn sniff(path: &Path) -> Option<Kind> {
    let meta = std::fs::metadata(path).ok().filter(|m| m.is_file())?;
    let head = read_start(path, SNIFF)?;
    let fits = meta.len() <= MAX_FILE;
    let image = |mime| fits.then_some(Kind::Image(mime));
    match crate::downloads::sniff_extension(&head) {
        Some("jpg") => image("image/jpeg"),
        Some("png") => image("image/png"),
        Some("gif") => image("image/gif"),
        Some("webp") => image("image/webp"),
        Some("pdf") => fits.then_some(Kind::Pdf),
        _ => {
            let ext = path.extension()?.to_str()?.to_ascii_lowercase();
            (TEXT_EXTENSIONS.contains(&ext.as_str()) && !is_binary(&head)).then_some(Kind::Text)
        }
    }
}

/// A NUL byte, outside UTF-16 (which its byte order mark announces).
fn is_binary(head: &[u8]) -> bool {
    !head.starts_with(&[0xFF, 0xFE]) && !head.starts_with(&[0xFE, 0xFF]) && head.contains(&0)
}

/// At most `limit` bytes from the start of a regular file.
fn read_start(path: &Path, limit: u64) -> Option<Vec<u8>> {
    if !std::fs::metadata(path).ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(limit)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(bytes)
}

/// The scheme's handler. A large file is not read on the UI thread.
pub fn serve(
    context: UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let label = context.webview_label().to_string();
    let app = context.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Preview>();
        responder.respond(respond(&label, request.uri().path(), &state));
    });
}

/// `/<token>/` is the page, `/<token>/file` the file. The scheme exists in
/// every webview, so the label check is what keeps WhatsApp's page out.
fn respond(label: &str, uri_path: &str, state: &Preview) -> Response<Vec<u8>> {
    if label != LABEL {
        return reply(StatusCode::FORBIDDEN, HTML, Vec::new());
    }
    // Copied out: reading must not hold the lock that `close` needs.
    let current = state.current().clone();
    let asked = uri_path.strip_prefix('/').and_then(|p| p.split_once('/'));
    let found = current
        .zip(asked)
        .filter(|(c, (token, _))| *token == c.token.to_string());
    let answer = match found {
        Some((c, (_, ""))) if c.kind != Kind::Pdf => page(&c),
        Some((c, (_, "file"))) => file(&c),
        _ => return reply(StatusCode::NOT_FOUND, HTML, Vec::new()),
    };
    answer.unwrap_or_else(unavailable)
}

/// `None` when the file is gone or has grown past the limit.
fn page(current: &Current) -> Option<Response<Vec<u8>>> {
    let name = file_name(&current.path);
    let html = match current.kind {
        Kind::Text => {
            let mut bytes = read_start(&current.path, TEXT_SHOWN as u64 + 1)?;
            let truncated = bytes.len() > TEXT_SHOWN;
            bytes.truncate(TEXT_SHOWN);
            text_page(&name, &bytes, truncated)
        }
        _ => {
            std::fs::metadata(&current.path)
                .ok()
                .filter(|m| m.is_file() && m.len() <= MAX_FILE)?;
            document(
                &name,
                &format!(
                    "<body class=\"image\"><img src=\"file\" alt=\"{}\">",
                    escape(&name)
                ),
            )
        }
    };
    Some(reply(StatusCode::OK, HTML, html.into_bytes()))
}

fn file(current: &Current) -> Option<Response<Vec<u8>>> {
    let (mime, bytes) = match current.kind {
        Kind::Text => (
            "text/plain; charset=utf-8",
            read_start(&current.path, TEXT_SHOWN as u64)?,
        ),
        Kind::Image(mime) => (mime, read_start(&current.path, MAX_FILE + 1)?),
        Kind::Pdf => (PDF, read_start(&current.path, MAX_FILE + 1)?),
    };
    (bytes.len() as u64 <= MAX_FILE).then(|| reply(StatusCode::OK, mime, bytes))
}

fn unavailable() -> Response<Vec<u8>> {
    let message = tr("Não foi possível mostrar este arquivo. Ele pode ter sido movido, apagado ou ficado grande demais.");
    let html = document(
        "Wastaw",
        &format!(
            "<body><p class=\"note\" dir=\"auto\">{}</p>",
            escape(&message)
        ),
    );
    reply(StatusCode::OK, HTML, html.into_bytes())
}

fn reply(status: StatusCode, mime: &'static str, body: Vec<u8>) -> Response<Vec<u8>> {
    let mut response = Response::new(body);
    *response.status_mut() = status;
    let headers = response.headers_mut();
    let mut set = |name, value| headers.insert(name, HeaderValue::from_static(value));
    set(header::CONTENT_TYPE, mime);
    set(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    set(header::CACHE_CONTROL, "no-store");
    // A policy on the PDF itself can break the engine's viewer.
    if mime != PDF {
        set(header::CONTENT_SECURITY_POLICY, CSP);
    }
    response
}

/// A page without scripts. `title` is plain text, `body` is HTML.
fn document(title: &str, body: &str) -> String {
    format!(
        "<!doctype html><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
         <title>{}</title><style>{STYLE}</style>{body}",
        escape(title)
    )
}

fn text_page(name: &str, bytes: &[u8], truncated: bool) -> String {
    let note = if truncated {
        format!(
            "<p class=\"note\" dir=\"auto\">{}</p>",
            escape(&tr("Só o primeiro 1 MB do arquivo é mostrado."))
        )
    } else {
        String::new()
    };
    // HTML drops a newline right after `<pre>`: give it one of ours to drop.
    let text = escape(&decode(bytes, truncated));
    document(
        name,
        &format!("<body>{note}<pre dir=\"auto\">\n{text}</pre>"),
    )
}

/// What Windows-1252 has at 0x80-0x9F, where Latin-1 has control characters.
const CP1252: [char; 32] = [
    '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}',
    '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ',
];

/// UTF-8, UTF-16 with a byte order mark, else Windows-1252. A `truncated` text may
/// end inside a character, which is dropped.
fn decode(bytes: &[u8], truncated: bool) -> String {
    let utf16 = |rest: &[u8], unit: fn([u8; 2]) -> u16| {
        let mut units: Vec<u16> = rest.as_chunks::<2>().0.iter().map(|&c| unit(c)).collect();
        if truncated && units.last().is_some_and(|u| (0xD800..0xDC00).contains(u)) {
            units.pop();
        }
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xFF, 0xFE, rest @ ..] => utf16(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, u16::from_be_bytes),
        _ => {
            let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
            match std::str::from_utf8(bytes) {
                Ok(text) => text.to_string(),
                Err(e) if truncated && e.error_len().is_none() => {
                    String::from_utf8_lossy(&bytes[..e.valid_up_to()]).into_owned()
                }
                Err(_) => bytes
                    .iter()
                    .map(|&b| match b {
                        0x80..=0x9F => CP1252[usize::from(b - 0x80)],
                        _ => char::from(b),
                    })
                    .collect(),
            }
        }
    }
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Show `path` in the preview window, making the window if there is none.
pub fn open(app: &AppHandle, path: PathBuf) -> Result<(), String> {
    crate::lock::require_unlocked(app)?;
    let kind = kind_of(&path)
        .ok_or_else(|| tr("Não é possível pré-visualizar este arquivo.").into_owned())?;
    // Like Settings: building a window on the UI thread or in a WebView2
    // callback deadlocks.
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        static CREATE: Mutex<()> = Mutex::new(());
        let _guard = crate::lock::guard(&CREATE);
        if let Err(e) = show(&app, path, kind) {
            crate::dlog::log(&format!("preview: window failed: {e}"));
        }
    });
    Ok(())
}

fn show(app: &AppHandle, path: PathBuf, kind: Kind) -> tauri::Result<()> {
    static TOKEN: AtomicU64 = AtomicU64::new(0);
    if !crate::lock::is_unlocked(app) {
        return Ok(());
    }
    let token = TOKEN.fetch_add(1, Ordering::Relaxed) + 1;
    let title = format!("{} — Wastaw", file_name(&path));
    let state = app.state::<Preview>();
    *state.current() = Some(Current { token, path, kind });
    // The engine's viewer takes a PDF as it is; the rest has a page of ours.
    let leaf = if kind == Kind::Pdf { "file" } else { "" };
    let url = format!("{BASE}{token}/{leaf}")
        .parse::<tauri::Url>()
        .map_err(|e| tauri::Error::Anyhow(e.into()))?;
    let window = match app.get_webview_window(LABEL) {
        Some(window) => {
            window.navigate(url)?;
            window.set_title(&title)?;
            window
        }
        None => build(app, url, &title)?,
    };
    // A lock can land while the window is being made; it must not stay behind.
    if !crate::lock::is_unlocked(app) || state.token() != Some(token) {
        close(app);
        return Ok(());
    }
    window.show()?;
    window.unminimize()?;
    window.set_focus()
}

fn build(app: &AppHandle, url: tauri::Url, title: &str) -> tauri::Result<WebviewWindow> {
    let navigating = app.clone();
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::CustomProtocol(url))
        .title(title)
        .inner_size(900.0, 700.0)
        .min_inner_size(360.0, 300.0)
        .decorations(crate::decorations::show(app))
        .content_protected(crate::window::capture_protected(
            LABEL,
            crate::settings::load(app).block_capture,
        ))
        .incognito(true)
        .visible(false)
        .on_navigation(move |url| navigation_allowed(url, navigating.state::<Preview>().token()))
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_download(|_, _| false);
    // A browser process of its own, gone when the window closes: the files come
    // from other people and stay out of the process that holds an account.
    #[cfg(windows)]
    let builder = builder.data_directory(app.path().app_data_dir()?.join("management"));
    let window = builder.build()?;
    crate::appicon::set_taskbar_icon(&window.as_ref().window(), &crate::appicon::current(app));
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::CloseRequested { .. }) {
            *handle.state::<Preview>().current() = None;
        }
    });
    Ok(window)
}

/// Forget the file and take the window away (the app is locking).
pub fn close(app: &AppHandle) {
    if let Some(state) = app.try_state::<Preview>() {
        *state.current() = None;
    }
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

/// Only the file on show. `chrome-extension:` is WebView2's own PDF viewer
/// (no other extension is loaded).
fn navigation_allowed(url: &tauri::Url, token: Option<u64>) -> bool {
    url.as_str() == "about:blank"
        || (cfg!(windows) && url.scheme() == "chrome-extension")
        || token.is_some_and(|t| url.as_str().starts_with(&format!("{BASE}{t}/")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    struct Dir(PathBuf);

    impl Dir {
        fn new(test: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("wastaw-preview-{test}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
            let path = self.0.join(name);
            std::fs::write(&path, bytes).unwrap();
            path
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn grow(path: &Path, len: u64) {
        std::fs::OpenOptions::new()
            .write(true)
            .open(path)
            .unwrap()
            .set_len(len)
            .unwrap();
    }

    fn showing(path: PathBuf, kind: Kind) -> Preview {
        Preview(Mutex::new(Some(Current {
            token: 7,
            path,
            kind,
        })))
    }

    fn header<'a>(response: &'a Response<Vec<u8>>, name: &str) -> Option<&'a str> {
        response.headers().get(name).and_then(|v| v.to_str().ok())
    }

    fn body(response: &Response<Vec<u8>>) -> String {
        String::from_utf8_lossy(response.body()).into_owned()
    }

    #[test]
    fn images_and_pdfs_are_known_by_their_content() {
        let dir = Dir::new("content");
        for (name, bytes, kind) in [
            ("a.bin", &b"\xFF\xD8\xFFrest"[..], Kind::Image("image/jpeg")),
            ("b.txt", PNG, Kind::Image("image/png")),
            ("c", &b"GIF89arest"[..], Kind::Image("image/gif")),
            (
                "d.jpg",
                &b"RIFF\0\0\0\0WEBPrest"[..],
                Kind::Image("image/webp"),
            ),
            ("e.dat", &b"%PDF-1.7\n"[..], Kind::Pdf),
        ] {
            assert_eq!(sniff(&dir.file(name, bytes)), Some(kind), "{name}");
        }
    }

    #[test]
    fn linux_has_no_preview() {
        let dir = Dir::new("linux");
        for (name, bytes) in [
            ("a.pdf", &b"%PDF-1.7\n"[..]),
            ("b.png", PNG),
            ("c.txt", b"hi"),
        ] {
            let path = dir.file(name, bytes);
            assert_eq!(kind_of(&path).is_some(), !cfg!(target_os = "linux"));
        }
    }

    #[test]
    fn text_is_known_by_extension_and_must_not_be_binary() {
        let dir = Dir::new("text");
        for name in ["a.txt", "b.MD", "c.csv", "d.log", "e.json", "f.xml"] {
            let path = dir.file(name, b"hello <b>");
            assert_eq!(sniff(&path), Some(Kind::Text), "{name}");
        }
        assert_eq!(sniff(&dir.file("empty.txt", b"")), Some(Kind::Text));
        // UTF-16 is full of NUL bytes and still text.
        let wide = dir.file("wide.txt", b"\xFF\xFEh\0i\0");
        assert_eq!(sniff(&wide), Some(Kind::Text));
        let binary = dir.file("binary.txt", b"ab\0cd");
        assert_eq!(sniff(&binary), None);
    }

    #[test]
    fn nothing_else_has_a_preview() {
        let dir = Dir::new("other");
        for (name, bytes) in [
            ("a.html", &b"<html>"[..]),
            ("b.svg", &b"<svg/>"[..]),
            ("c.exe", &b"MZ\x90\0"[..]),
            ("d.docx", &b"PK\x03\x04"[..]),
            ("e.pdf", &b"not a pdf"[..]),
            ("f.png", &b""[..]),
            ("g", &b"plain"[..]),
        ] {
            assert_eq!(sniff(&dir.file(name, bytes)), None, "{name}");
        }
        std::fs::create_dir(dir.0.join("folder.txt")).unwrap();
        assert_eq!(sniff(&dir.0.join("folder.txt")), None);
        assert_eq!(sniff(&dir.0.join("gone.txt")), None);
    }

    #[test]
    fn large_images_and_pdfs_are_refused_but_large_text_is_not() {
        let dir = Dir::new("large");
        for (name, bytes) in [("a.png", PNG), ("b.pdf", &b"%PDF-1.7\n"[..])] {
            let path = dir.file(name, bytes);
            grow(&path, MAX_FILE);
            assert!(sniff(&path).is_some(), "{name} at the limit");
            grow(&path, MAX_FILE + 1);
            assert_eq!(sniff(&path), None, "{name} over the limit");
        }
        let text = dir.file("c.txt", &[b'a'; 9000]);
        grow(&text, MAX_FILE + 1);
        assert_eq!(sniff(&text), Some(Kind::Text));
    }

    #[test]
    fn only_the_preview_webview_is_answered() {
        let dir = Dir::new("label");
        let state = showing(dir.file("a.txt", b"secret"), Kind::Text);
        for label in ["wa-default", "settings", "main", "preview2", ""] {
            for path in ["/7/", "/7/file"] {
                let response = respond(label, path, &state);
                assert_eq!(response.status(), 403, "{label} {path}");
                assert!(response.body().is_empty(), "{label} {path}");
            }
        }
    }

    #[test]
    fn a_wrong_address_is_not_found() {
        let dir = Dir::new("address");
        let state = showing(dir.file("a.txt", b"secret"), Kind::Text);
        for path in ["/", "/7", "/8/", "/8/file", "/07/", "/7/other", "/7/file/x"] {
            let response = respond(LABEL, path, &state);
            assert_eq!(response.status(), 404, "{path}");
            assert!(!body(&response).contains("secret"), "{path}");
        }
        assert_eq!(respond(LABEL, "/7/", &Preview::default()).status(), 404);
    }

    #[test]
    fn the_page_and_the_file_are_served_with_the_type_of_the_content() {
        let dir = Dir::new("serve");
        // The name says text; the content, and so the kind, says PNG.
        let state = showing(dir.file("a.txt", PNG), Kind::Image("image/png"));
        let page = respond(LABEL, "/7/", &state);
        assert_eq!(page.status(), 200);
        assert_eq!(
            header(&page, "content-type"),
            Some("text/html; charset=utf-8")
        );
        assert!(body(&page).contains("<img src=\"file\""));
        assert!(!body(&page).contains("<script"));
        let file = respond(LABEL, "/7/file", &state);
        assert_eq!(header(&file, "content-type"), Some("image/png"));
        assert_eq!(file.body(), PNG);
    }

    #[test]
    fn every_answer_is_locked_down() {
        let dir = Dir::new("headers");
        let text = showing(dir.file("a.txt", b"hi"), Kind::Text);
        let pdf = showing(dir.file("b.pdf", b"%PDF-1.7\n"), Kind::Pdf);
        for (response, csp) in [
            (respond(LABEL, "/7/", &text), true),
            (respond(LABEL, "/7/file", &text), true),
            (respond(LABEL, "/8/", &text), true),
            (respond("wa-default", "/7/", &text), true),
            // A policy on the PDF itself can break the engine's viewer.
            (respond(LABEL, "/7/file", &pdf), false),
        ] {
            assert_eq!(header(&response, "x-content-type-options"), Some("nosniff"));
            assert_eq!(header(&response, "cache-control"), Some("no-store"));
            assert_eq!(header(&response, "access-control-allow-origin"), None);
            assert_eq!(
                header(&response, "content-security-policy"),
                csp.then_some("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")
            );
        }
        assert_eq!(
            header(&respond(LABEL, "/7/file", &pdf), "content-type"),
            Some("application/pdf")
        );
    }

    #[test]
    fn a_file_gone_or_grown_is_said_not_crashed_on() {
        let dir = Dir::new("gone");
        for (name, bytes, kind, path) in [
            ("a.png", PNG, Kind::Image("image/png"), "/7/"),
            ("b.png", PNG, Kind::Image("image/png"), "/7/file"),
            ("c.pdf", &b"%PDF-1.7\n"[..], Kind::Pdf, "/7/file"),
            ("d.txt", &b"hi"[..], Kind::Text, "/7/"),
        ] {
            let file = dir.file(name, bytes);
            let state = showing(file.clone(), kind);
            if kind != Kind::Text {
                grow(&file, MAX_FILE + 1);
                let response = respond(LABEL, path, &state);
                assert!(body(&response).contains("class=\"note\""), "{name} grown");
                assert!(response.body().len() < 4096, "{name} grown");
            }
            std::fs::remove_file(&file).unwrap();
            let response = respond(LABEL, path, &state);
            assert_eq!(
                header(&response, "content-type"),
                Some("text/html; charset=utf-8"),
                "{name} gone"
            );
            assert!(body(&response).contains("class=\"note\""), "{name} gone");
            assert!(!body(&response).contains("<img"), "{name} gone");
        }
    }

    #[test]
    fn only_the_first_megabyte_of_text_is_shown() {
        let dir = Dir::new("cut");
        let mut bytes = vec![b'a'; TEXT_SHOWN];
        let state = showing(dir.file("whole.txt", &bytes), Kind::Text);
        let page = body(&respond(LABEL, "/7/", &state));
        assert!(!page.contains("class=\"note\""));
        bytes.extend_from_slice(b"TAIL");
        let state = showing(dir.file("long.txt", &bytes), Kind::Text);
        let page = body(&respond(LABEL, "/7/", &state));
        assert!(page.contains("class=\"note\""));
        assert!(!page.contains("TAIL"));
    }

    #[test]
    fn markup_in_the_name_or_the_text_is_shown_as_text() {
        let page = text_page("<i>\"n'&.txt", b"<b>a & \"b\" 'c'</b><script>", false);
        assert!(page.contains("&lt;i&gt;&quot;n&#39;&amp;.txt"));
        assert!(page.contains("&lt;b&gt;a &amp; &quot;b&quot; &#39;c&#39;&lt;/b&gt;&lt;script&gt;"));
        for tag in ["<b>", "<i>", "<script"] {
            assert!(!page.contains(tag), "{tag}");
        }
        assert!(page.contains("<pre"));
        assert!(page.contains("pre-wrap"));
        assert!(page.contains("prefers-color-scheme"));
    }

    #[test]
    fn text_is_decoded_from_the_usual_encodings() {
        let shown = |bytes: &[u8], truncated| text_page("a.txt", bytes, truncated);
        assert!(shown("héllo €".as_bytes(), false).contains("héllo €"));
        let bom = shown(b"\xef\xbb\xbfhi", false);
        assert!(bom.contains("hi") && !bom.contains('\u{feff}'));
        assert!(shown(b"\xFF\xFEh\0\xe9\0", false).contains("hé"));
        assert!(shown(b"\xFE\xFF\0h\0\xe9", false).contains("hé"));
        // Windows-1252 when it is not UTF-8, as Excel and Notepad write it.
        assert!(shown(b"caf\xe9 ok", false).contains("café ok"));
        assert!(shown(b"\x80 5 \x96 \x93a\x94 \x9f", false).contains("€ 5 – “a” Ÿ"));
        // A cut in the middle of a character drops it; the rest stays UTF-8.
        let cut = shown(b"h\xc3\xa9\xe2\x82", true);
        assert!(cut.contains("hé</pre>"), "{cut}");
        let cut = shown(b"\xFF\xFEh\0\x3d\xd8", true);
        assert!(cut.contains("h</pre>"), "{cut}");
    }

    #[test]
    fn the_window_only_navigates_to_the_file_on_show() {
        let url = |s: &str| s.parse::<tauri::Url>().unwrap();
        for own in ["7/", "7/file"] {
            assert!(navigation_allowed(&url(&format!("{BASE}{own}")), Some(7)));
            assert!(!navigation_allowed(&url(&format!("{BASE}{own}")), Some(8)));
            assert!(!navigation_allowed(&url(&format!("{BASE}{own}")), None));
        }
        for other in [
            "https://web.whatsapp.com/",
            "http://localhost/7/",
            "https://wastaw-preview.localhost.example/7/",
            "http://tauri.localhost/index.html",
            "file:///C:/Windows/win.ini",
            "data:text/html,hi",
        ] {
            assert!(!navigation_allowed(&url(other), Some(7)), "{other}");
        }
    }
}
