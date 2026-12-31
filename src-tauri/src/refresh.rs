//! WhatsApp Web keeps growing the longer it is open. An account that has been
//! off screen for an hour and has grown a lot since it loaded gets a new page
//! while the window is hidden, never in the middle of something (resources/idle.js) or of a download.
//!
//! The webview is rebuilt, as for an account that slept: a plain reload keeps
//! the same process, and could stop at a "leave this page?" question nobody sees.
//!
//! Windows only: elsewhere the engine does not say how large a page is.

#[cfg(any(windows, test))]
use std::collections::HashMap;
#[cfg(any(windows, test))]
use std::time::Duration;

/// How long an account must have been off screen.
#[cfg(any(windows, test))]
const AWAY: Duration = Duration::from_secs(60 * 60);
/// How much its page must have grown since it was first measured.
#[cfg(any(windows, test))]
const GROWTH: u64 = 300 * 1024 * 1024;

/// Private bytes of each page at the first measurement after it loaded.
#[cfg(any(windows, test))]
#[derive(Default)]
struct Pages(HashMap<String, u64>);

#[cfg(any(windows, test))]
impl Pages {
    fn keep_only(&mut self, labels: &[String]) {
        self.0.retain(|label, _| labels.contains(label));
    }

    /// One look at a loaded page: whether it should be renewed.
    fn observe(&mut self, label: &str, away: Duration, bytes: u64) -> bool {
        let base = *self.0.entry(label.to_string()).or_insert(bytes);
        away >= AWAY && bytes >= base.saturating_add(GROWTH)
    }

    /// The page is new: measure it again.
    fn renewed(&mut self, label: &str) {
        self.0.remove(label);
    }
}

#[cfg(windows)]
pub fn start(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut pages = Pages::default();
        loop {
            std::thread::sleep(Duration::from_secs(300));
            look(&app, &mut pages);
        }
    });
}

#[cfg(not(windows))]
pub fn start(_app: &tauri::AppHandle) {}

/// Not on the main thread: it waits for answers from it.
#[cfg(windows)]
fn look(app: &tauri::AppHandle, pages: &mut Pages) {
    use tauri::Manager;
    let labels = crate::sessions::loaded_accounts(app);
    pages.keep_only(&labels);
    for label in labels {
        let Some((bytes, audible)) = measure(app, &label) else {
            continue;
        };
        let away = crate::sessions::off_screen_for(app, &label);
        let due = pages.observe(&label, away, bytes);
        // A call, a voice message or a video is heard.
        if !due || audible || app.state::<crate::downloads::Downloads>().running() {
            continue;
        }
        let before = unread(app, &label);
        if page_is_idle(app, &label) && renew(app, &label) {
            pages.renewed(&label);
            settle(app, &label, before);
            crate::dlog::log(&format!(
                "memory: page renewed at {} MB",
                bytes / 1024 / 1024
            ));
        }
    }
}

#[cfg(windows)]
fn unread(app: &tauri::AppHandle, label: &str) -> u32 {
    use tauri::Manager;
    let unread = app.state::<crate::accounts::UnreadMap>();
    let unread = crate::lock::guard(&unread);
    let id = crate::accounts::id_from_label(label);
    id.and_then(|id| unread.get(id)).copied().unwrap_or(0)
}

/// Wait for the new page. One that could not be built is tried again, and what
/// arrived in between, which WhatsApp may take for old, still gets a notice.
#[cfg(windows)]
fn settle(app: &tauri::AppHandle, label: &str, before: u32) {
    let id = crate::accounts::id_from_label(label).unwrap_or_default();
    for _ in 0..12 {
        std::thread::sleep(Duration::from_secs(5));
        if crate::sessions::asleep(app, id) {
            let account = crate::accounts::load(app).accounts;
            if let Some(account) = account.into_iter().find(|a| a.id == id) {
                let ui = app.clone();
                let _ = app.run_on_main_thread(move || crate::sessions::wake(&ui, &account));
            }
        } else if crate::sessions::loaded_accounts(app)
            .iter()
            .any(|l| l == label)
        {
            // The count follows the list a little later.
            std::thread::sleep(Duration::from_secs(5));
            let now = unread(app, label);
            if now > before {
                crate::notify::unread_increased(app, label, now);
            }
            return;
        }
    }
}

/// Private bytes of the account's page, and whether it is playing sound.
/// Each account has its own browser process; where that is shared with Wastaw's
/// own small pages, the largest renderer is WhatsApp's.
#[cfg(windows)]
pub(crate) fn measure(app: &tauri::AppHandle, label: &str) -> Option<(u64, bool)> {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment8, ICoreWebView2_2, ICoreWebView2_8,
        COREWEBVIEW2_PROCESS_KIND_RENDERER,
    };
    use windows_core::Interface;
    let (tx, rx) = std::sync::mpsc::channel();
    app.get_webview(label)?
        .with_webview(move |platform| {
            // SAFETY: with_webview runs on the UI thread that owns the controller.
            let found = unsafe {
                (|| -> windows_core::Result<(Vec<u32>, bool)> {
                    let core = platform.controller().CoreWebView2()?;
                    let mut audible = Default::default();
                    core.cast::<ICoreWebView2_8>()?
                        .IsDocumentPlayingAudio(&mut audible)?;
                    let environment = core.cast::<ICoreWebView2_2>()?.Environment()?;
                    let list = environment
                        .cast::<ICoreWebView2Environment8>()?
                        .GetProcessInfos()?;
                    let mut count = 0;
                    list.Count(&mut count)?;
                    let mut ids = Vec::new();
                    for i in 0..count {
                        let info = list.GetValueAtIndex(i)?;
                        let (mut kind, mut id) = Default::default();
                        info.Kind(&mut kind)?;
                        info.ProcessId(&mut id)?;
                        if kind == COREWEBVIEW2_PROCESS_KIND_RENDERER {
                            ids.push(id as u32);
                        }
                    }
                    Ok((ids, audible.as_bool()))
                })()
            };
            let _ = tx.send(found.ok());
        })
        .ok()?;
    let (ids, audible) = rx.recv_timeout(Duration::from_secs(10)).ok()??;
    let bytes = ids.into_iter().filter_map(private_bytes).max()?;
    Some((bytes, audible))
}

#[cfg(windows)]
fn private_bytes(id: u32) -> Option<u64> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::ProcessStatus::{
        GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX,
    };
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
    let mut counters = PROCESS_MEMORY_COUNTERS_EX::default();
    // SAFETY: the handle is closed here, and the call writes at most `size` bytes.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).ok()?;
        let read = GetProcessMemoryInfo(
            process,
            std::ptr::from_mut(&mut counters).cast::<PROCESS_MEMORY_COUNTERS>(),
            size,
        );
        let _ = CloseHandle(process);
        read.ok()?;
    }
    Some(counters.PrivateUsage as u64)
}

#[cfg(windows)]
fn page_is_idle(app: &tauri::AppHandle, label: &str) -> bool {
    use tauri::Manager;
    let (tx, rx) = std::sync::mpsc::channel();
    app.get_webview(label).is_some_and(|view| {
        view.eval_with_callback("!!window.__wastawIdle&&window.__wastawIdle()", move |s| {
            let _ = tx.send(s == "true");
        })
        .is_ok()
    }) && rx.recv_timeout(Duration::from_secs(10)).unwrap_or(false)
}

#[cfg(windows)]
fn renew(app: &tauri::AppHandle, label: &str) -> bool {
    let (tx, rx) = std::sync::mpsc::channel();
    let (ui, label) = (app.clone(), label.to_string());
    app.run_on_main_thread(move || {
        let _ = tx.send(crate::sessions::renew(&ui, &label));
    })
    .is_ok()
        && rx.recv_timeout(Duration::from_secs(60)).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MB: u64 = 1024 * 1024;

    #[test]
    fn a_page_that_grew_is_renewed_after_an_hour_off_screen() {
        let mut p = Pages::default();
        assert!(!p.observe("wa-a", AWAY, 500 * MB));
        assert!(!p.observe("wa-a", AWAY / 2, 900 * MB));
        assert!(p.observe("wa-a", AWAY, 900 * MB));
        p.renewed("wa-a");
        assert!(!p.observe("wa-a", AWAY, 900 * MB), "measured anew");
    }

    #[test]
    fn a_page_that_is_simply_large_is_left_alone() {
        let mut p = Pages::default();
        p.observe("wa-a", AWAY, 1500 * MB);
        assert!(!p.observe("wa-a", 5 * AWAY, 1700 * MB));
    }
}
