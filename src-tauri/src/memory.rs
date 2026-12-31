//! Issue #101: lower WebView2's memory while the window is hidden to the tray,
//! and that of an account whose tab has not been the open one for a while.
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

/// How long an account behind another tab stays at NORMAL, so that going back
/// and forth between accounts is not slowed down.
#[cfg(any(windows, test))]
const BEHIND: Duration = Duration::from_secs(120);

#[cfg(any(windows, test))]
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Place {
    Shown,
    /// In a window that is shown, behind another account.
    Behind,
    /// Its window is hidden or minimized.
    Hidden,
}

/// How long a page may take to load before a hidden window trims it anyway.
#[cfg(any(windows, test))]
const LOAD_LIMIT: Duration = Duration::from_secs(120);

#[cfg(any(windows, test))]
struct View {
    first_seen: Instant,
    /// Webviews start at NORMAL.
    level: Level,
    behind_since: Option<Instant>,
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
    /// The account has a new webview, which starts at NORMAL.
    pub fn forget(&mut self, label: &str) {
        self.views.remove(label);
    }

    /// `views`: each account webview's label, where it is, and whether its page
    /// finished loading.
    pub fn observe(
        &mut self,
        views: &[(String, Place, bool)],
        now: Instant,
    ) -> Vec<(String, Level)> {
        self.views
            .retain(|label, _| views.iter().any(|(live, ..)| live == label));
        let mut changes = Vec::new();
        for (label, place, ready) in views {
            let view = self.views.entry(label.clone()).or_insert(View {
                first_seen: now,
                level: Level::Normal,
                behind_since: None,
            });
            let trim = match place {
                Place::Shown => false,
                Place::Hidden => true,
                Place::Behind => {
                    let since = *view.behind_since.get_or_insert(now);
                    view.level == Level::Low || now.duration_since(since) >= BEHIND
                }
            };
            if *place == Place::Shown {
                view.behind_since = None;
            }
            let settled = *ready || now.duration_since(view.first_seen) >= LOAD_LIMIT;
            let wanted = match (trim, settled) {
                (true, true) => Level::Low,
                (true, false) => view.level,
                (false, _) if *place == Place::Behind => view.level,
                (false, _) => Level::Normal,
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
            for label in crate::sessions::take_replaced(&app) {
                tracker.forget(&label);
            }
            let mut views: Vec<(String, Place, bool)> = app
                .webviews()
                .into_iter()
                .filter(|(label, _)| label.starts_with("wa-"))
                .map(|(label, view)| {
                    let window = view.window();
                    let hidden = !window.is_visible().unwrap_or(true)
                        || window.is_minimized().unwrap_or(false);
                    let place = if hidden {
                        Place::Hidden
                    } else if crate::sessions::selected(&app, window.label()).as_deref()
                        == Some(label.as_str())
                    {
                        Place::Shown
                    } else {
                        Place::Behind
                    };
                    crate::sessions::note_on_screen(&app, &label, place == Place::Shown);
                    (label, place, false)
                })
                .collect();
            {
                let state = app.state::<crate::integration::Integration>();
                let adapters = crate::lock::guard(&state.0);
                for (label, _, ready) in &mut views {
                    *ready = adapters.get(label).is_some_and(|a| a.ready);
                }
            }
            let changes = tracker.observe(&views, Instant::now());
            for (label, level) in &changes {
                apply(&app, label, *level);
            }
            for level in [Level::Normal, Level::Low] {
                let count = changes.iter().filter(|(_, l)| *l == level).count();
                if count > 0 {
                    crate::dlog::log(&format!("memory: target {level:?} on {count} webview(s)"));
                }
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

    fn see(
        t: &mut Tracker,
        place: Place,
        list: &[(String, bool)],
        now: Instant,
    ) -> Vec<(String, Level)> {
        let list: Vec<_> = list.iter().map(|(l, r)| (l.clone(), place, *r)).collect();
        t.observe(&list, now)
    }

    #[test]
    fn an_account_behind_another_tab_is_trimmed_after_a_while() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        let one = views(&[("wa-a", true)]);
        see(&mut t, Place::Shown, &one, now);
        assert_eq!(see(&mut t, Place::Behind, &one, now), []);
        // Back in front, so the wait starts again.
        see(&mut t, Place::Shown, &one, now + BEHIND / 2);
        assert_eq!(see(&mut t, Place::Behind, &one, now + BEHIND), []);
        assert_eq!(
            see(&mut t, Place::Behind, &one, now + 2 * BEHIND),
            [("wa-a".into(), Level::Low)]
        );
        assert_eq!(
            see(&mut t, Place::Shown, &one, now + 2 * BEHIND),
            [("wa-a".into(), Level::Normal)]
        );
    }

    #[test]
    fn showing_the_window_leaves_the_other_accounts_trimmed() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        let one = views(&[("wa-a", true)]);
        see(&mut t, Place::Hidden, &one, now);
        assert_eq!(see(&mut t, Place::Behind, &one, now), []);
    }

    #[test]
    fn a_renewed_page_is_trimmed_again() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        see(&mut t, Place::Hidden, &views(&[("wa-a", true)]), now);
        t.forget("wa-a");
        assert_eq!(
            see(&mut t, Place::Hidden, &views(&[("wa-a", false)]), now),
            []
        );
        assert_eq!(
            see(&mut t, Place::Hidden, &views(&[("wa-a", true)]), now),
            [("wa-a".into(), Level::Low)]
        );
    }

    #[test]
    fn only_changes_are_applied() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        let one = views(&[("wa-a", true)]);
        assert_eq!(see(&mut t, Place::Shown, &one, now), []);
        assert_eq!(
            see(&mut t, Place::Hidden, &one, now),
            [("wa-a".into(), Level::Low)]
        );
        assert_eq!(see(&mut t, Place::Hidden, &one, now), []);
        assert_eq!(
            see(&mut t, Place::Shown, &one, now),
            [("wa-a".into(), Level::Normal)]
        );
    }

    #[test]
    fn a_start_in_the_tray_is_trimmed_once_loaded() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        assert_eq!(
            see(&mut t, Place::Hidden, &views(&[("wa-a", false)]), now),
            []
        );
        let loaded = views(&[("wa-a", true)]);
        assert_eq!(
            see(&mut t, Place::Hidden, &loaded, now),
            [("wa-a".into(), Level::Low)]
        );
    }

    #[test]
    fn a_page_that_never_loads_is_trimmed_in_the_end() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        let stuck = views(&[("wa-a", false)]);
        assert_eq!(see(&mut t, Place::Hidden, &stuck, now), []);
        assert_eq!(
            see(&mut t, Place::Hidden, &stuck, now + LOAD_LIMIT),
            [("wa-a".into(), Level::Low)]
        );
    }

    #[test]
    fn a_reload_in_the_tray_does_not_go_back_to_normal() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        see(&mut t, Place::Hidden, &views(&[("wa-a", true)]), now);
        assert_eq!(
            see(&mut t, Place::Hidden, &views(&[("wa-a", false)]), now),
            []
        );
    }

    #[test]
    fn an_account_built_while_hidden_is_trimmed_too() {
        let (mut t, now) = (Tracker::default(), Instant::now());
        see(&mut t, Place::Hidden, &views(&[("wa-a", true)]), now);
        let both = views(&[("wa-a", true), ("wa-b", true)]);
        assert_eq!(
            see(&mut t, Place::Hidden, &both, now),
            [("wa-b".into(), Level::Low)]
        );
        // Put to sleep and rebuilt: a new webview, at NORMAL again.
        see(&mut t, Place::Hidden, &views(&[("wa-a", true)]), now);
        assert_eq!(
            see(&mut t, Place::Hidden, &both, now),
            [("wa-b".into(), Level::Low)]
        );
    }
}
