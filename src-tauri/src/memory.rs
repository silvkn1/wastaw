//! Issue #101: lower WebView2's memory while the window is hidden to the tray.
//!
//! WebView2 has an official hint for this, `ICoreWebView2_19::MemoryUsageTargetLevel`.
//! `LOW` makes the browser process trim its working set, but - unlike suspending
//! the page (`TrySuspend`) or unloading the account ("Sleep unused accounts") -
//! scripts and timers keep running, so WhatsApp Web still receives messages and
//! notifications. The level goes back to `NORMAL` when the window is shown.
//!
//! Windows only (one main window holds every account's webview); a no-op
//! elsewhere. There is no event for "the window was hidden" that covers every
//! way the app hides it (close button, tray click, lock, shortcut), so a small
//! poller watches the main window's visibility and reacts to changes only.

#[cfg(any(windows, test))]
use std::collections::HashMap;
#[cfg(any(windows, test))]
use std::time::{Duration, Instant};

/// What to do after observing the main window's visibility.
#[cfg(any(windows, test))]
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Level {
    Normal,
    Low,
}

/// How long a page may take to load before a hidden window trims it anyway.
#[cfg(any(windows, test))]
const LOAD_LIMIT: Duration = Duration::from_secs(120);

#[cfg(any(windows, test))]
struct View {
    first_seen: Instant,
    /// Webviews start at NORMAL.
    level: Level,
}

/// Tracks the level of each account webview; yields only what must change.
///
/// A page that is still loading keeps NORMAL: trimming WhatsApp while it reads
/// its database makes a start in the tray much slower. Views are tracked one by
/// one because accounts are built, put to sleep and rebuilt while hidden.
#[cfg(any(windows, test))]
#[derive(Default)]
pub struct Tracker {
    views: HashMap<String, View>,
}

#[cfg(any(windows, test))]
impl Tracker {
    /// `views`: each account webview's label and whether its page finished loading.
    pub fn observe(
        &mut self,
        visible: bool,
        views: &[(String, bool)],
        now: Instant,
    ) -> Vec<(String, Level)> {
        self.views
            .retain(|label, _| views.iter().any(|(live, _)| live == label));
        let mut changes = Vec::new();
        for (label, ready) in views {
            let view = self.views.entry(label.clone()).or_insert(View {
                first_seen: now,
                level: Level::Normal,
            });
            let settled = *ready || now.duration_since(view.first_seen) >= LOAD_LIMIT;
            let wanted = match (visible, settled) {
                (true, _) => Level::Normal,
                (false, true) => Level::Low,
                (false, false) => view.level,
            };
            if view.level != wanted {
                view.level = wanted;
                changes.push((label.clone(), wanted));
            }
        }
        changes
    }
}

#[cfg(windows)]
pub fn start(app: &tauri::AppHandle) {
    use tauri::Manager;
    let app = app.clone();
    std::thread::spawn(move || {
        let mut tracker = Tracker::default();
        loop {
            std::thread::sleep(Duration::from_millis(1500));
            let Some(main) = app.get_window("main") else {
                continue;
            };
            let visible =
                main.is_visible().unwrap_or(true) && !main.is_minimized().unwrap_or(false);
            let mut views: Vec<(String, bool)> = app
                .webviews()
                .into_keys()
                .filter(|label| label.starts_with("wa-"))
                .map(|label| (label, false))
                .collect();
            {
                let state = app.state::<crate::integration::Integration>();
                let adapters = crate::lock::guard(&state.0);
                for (label, ready) in &mut views {
                    *ready = adapters.get(label).is_some_and(|a| a.ready);
                }
            }
            let changes = tracker.observe(visible, &views, Instant::now());
            for (label, level) in &changes {
                apply(&app, label, *level);
            }
            if let Some((_, level)) = changes.first() {
                crate::dlog::log(&format!(
                    "memory: target {level:?} on {} webview(s)",
                    changes.len()
                ));
            }
        }
    });
}

#[cfg(not(windows))]
pub fn start(_app: &tauri::AppHandle) {}

/// Set the level of one account webview.
#[cfg(windows)]
fn apply(app: &tauri::AppHandle, label: &str, level: Level) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    let target = match level {
        Level::Low => COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        Level::Normal => COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    let Some(view) = app.get_webview(label) else {
        return;
    };
    let _ = view.with_webview(move |platform| {
        // SAFETY: with_webview runs on the UI thread that owns the controller.
        unsafe {
            if let Ok(core) = platform.controller().CoreWebView2() {
                if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                    let _ = core19.SetMemoryUsageTargetLevel(target);
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn views(list: &[(&str, bool)]) -> Vec<(String, bool)> {
        list.iter().map(|(l, r)| (l.to_string(), *r)).collect()
    }

    #[test]
    fn only_changes_are_applied() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        let one = views(&[("wa-a", true)]);
        assert_eq!(t.observe(true, &one, now), []);
        assert_eq!(t.observe(false, &one, now), [("wa-a".into(), Level::Low)]);
        assert_eq!(t.observe(false, &one, now), []);
        assert_eq!(t.observe(true, &one, now), [("wa-a".into(), Level::Normal)]);
    }

    #[test]
    fn a_start_in_the_tray_is_trimmed_once_loaded() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        assert_eq!(t.observe(false, &views(&[("wa-a", false)]), now), []);
        let loaded = views(&[("wa-a", true)]);
        assert_eq!(
            t.observe(false, &loaded, now),
            [("wa-a".into(), Level::Low)]
        );
    }

    #[test]
    fn a_page_that_never_loads_is_trimmed_in_the_end() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        let stuck = views(&[("wa-a", false)]);
        assert_eq!(t.observe(false, &stuck, now), []);
        assert_eq!(
            t.observe(false, &stuck, now + LOAD_LIMIT),
            [("wa-a".into(), Level::Low)]
        );
    }

    #[test]
    fn a_reload_in_the_tray_does_not_go_back_to_normal() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        t.observe(false, &views(&[("wa-a", true)]), now);
        assert_eq!(t.observe(false, &views(&[("wa-a", false)]), now), []);
    }

    #[test]
    fn an_account_built_while_hidden_is_trimmed_too() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        t.observe(false, &views(&[("wa-a", true)]), now);
        let both = views(&[("wa-a", true), ("wa-b", true)]);
        assert_eq!(t.observe(false, &both, now), [("wa-b".into(), Level::Low)]);
        // Put to sleep and rebuilt: a new webview, at NORMAL again.
        t.observe(false, &views(&[("wa-a", true)]), now);
        assert_eq!(t.observe(false, &both, now), [("wa-b".into(), Level::Low)]);
    }
}
