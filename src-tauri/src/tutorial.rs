//! The first-run tutorial (settings-ui/tutorial.js). It opens by itself for new
//! users only, until it is closed once. The marker is a file of its own, so
//! neither a save of the settings nor a restored backup can bring it back.

use std::path::Path;
use tauri::{AppHandle, Manager, Webview};

const MARKER: &str = "tutorial-pending";
/// Files a run of the app leaves in its config folder.
const TRACES: [&str; 4] = [
    "settings.json",
    "accounts.json",
    "app-lock.json",
    // Written by the window-state plugin on exit, also for someone who never
    // changed a setting.
    ".window-state.json",
];

/// Mark the tutorial as pending when nothing shows an earlier run. Call at
/// startup, before anything is saved and before any webview exists (WebView2
/// creates `EBWebView`).
pub fn note_first_run(config: &Path, local_data: &Path) -> std::io::Result<()> {
    if TRACES.iter().any(|file| config.join(file).exists()) || local_data.join("EBWebView").exists()
    {
        return Ok(());
    }
    std::fs::create_dir_all(config)?;
    std::fs::write(config.join(MARKER), b"")
}

pub fn pending(config: &Path) -> bool {
    config.join(MARKER).exists()
}

pub fn done(config: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(config.join(MARKER)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Only the settings page, and not while locked.
fn config_dir(window: &Webview, app: &AppHandle) -> Result<std::path::PathBuf, String> {
    if window.label() != "settings" || !crate::integration::trusted_local(window) {
        return Err("forbidden".into());
    }
    crate::lock::require_unlocked(app)?;
    app.path().app_config_dir().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn tutorial_pending(window: Webview, app: AppHandle) -> Result<bool, String> {
    Ok(pending(&config_dir(&window, &app)?))
}

/// `close`: the tutorial had opened Settings by itself. With separate windows
/// there is no chat panel to go back to, so that window closes.
#[tauri::command]
pub fn tutorial_done(window: Webview, app: AppHandle, close: bool) -> Result<(), String> {
    done(&config_dir(&window, &app)?).map_err(|e| e.to_string())?;
    if close && !crate::sessions::enabled() {
        window.window().close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn scratch(name: &str) -> (PathBuf, PathBuf) {
        let base =
            std::env::temp_dir().join(format!("wastaw-tutorial-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        (base.join("config"), base.join("local"))
    }

    fn put(path: PathBuf) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"{}").unwrap();
    }

    #[test]
    fn a_first_run_leaves_the_tutorial_pending_until_it_is_done() {
        let (config, local) = scratch("first");
        assert!(!pending(&config));
        note_first_run(&config, &local).unwrap();
        assert!(pending(&config));
        // Closed without finishing, then started again: still pending, although
        // the first run has left its files by now.
        put(config.join("settings.json"));
        note_first_run(&config, &local).unwrap();
        assert!(pending(&config));
        done(&config).unwrap();
        assert!(!pending(&config));
        note_first_run(&config, &local).unwrap();
        assert!(!pending(&config));
        done(&config).unwrap();
    }

    #[test]
    fn someone_who_ran_the_app_before_is_left_alone() {
        for (n, trace) in [
            "config/settings.json",
            "config/accounts.json",
            "config/app-lock.json",
            "config/.window-state.json",
            "local/EBWebView/Local State",
        ]
        .into_iter()
        .enumerate()
        {
            let (config, local) = scratch(&format!("old-{n}"));
            put(config.parent().unwrap().join(trace));
            note_first_run(&config, &local).unwrap();
            assert!(!pending(&config), "{trace}");
        }
    }
}
