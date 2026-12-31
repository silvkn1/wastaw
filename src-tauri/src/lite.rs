//! Settings → Appearance → Lite mode: `off` (default), `battery` or `on`.
//!
//! While it applies, the glass style and the chat animations are off. The saved
//! choices for those stay as they are and come back when it ends. `battery`
//! needs to know the power source, which is only read on Windows.

use crate::settings::Settings;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager};

pub const OFF: &str = "off";
pub const BATTERY: &str = "battery";
pub const ON: &str = "on";

static ON_BATTERY: AtomicBool = AtomicBool::new(false);
/// What the open WhatsApp pages were told about their animation.
static APPLIED: AtomicBool = AtomicBool::new(false);

/// Normalise a saved value: anything unknown means `off`.
pub fn sanitize(value: &str) -> String {
    match value {
        BATTERY | ON => value.to_string(),
        _ => OFF.to_string(),
    }
}

fn applies(mode: &str, on_battery: bool) -> bool {
    mode == ON || (mode == BATTERY && on_battery)
}

pub fn on_battery() -> bool {
    ON_BATTERY.load(Ordering::SeqCst)
}

pub fn active(s: &Settings) -> bool {
    applies(&s.lite_mode, on_battery())
}

/// The glass style in effect.
pub fn glass(s: &Settings) -> bool {
    s.glass && !active(s)
}

/// Tell a WhatsApp page, where the animation scripts may be loaded.
pub fn page_script(active: bool) -> String {
    format!("for(const a of [window.__whatrustSendAnimation,window.__wastawIncoming])a&&a.pause({active});")
}

/// The state at startup, before the first window is built.
pub fn seed(s: &Settings) {
    #[cfg(windows)]
    ON_BATTERY.store(read_battery(), Ordering::SeqCst);
    APPLIED.store(active(s), Ordering::SeqCst);
    crate::tint::seed(&s.tint, glass(s));
}

/// Apply the settings, or a new power source, to every open page.
pub fn apply(app: &AppHandle, s: &Settings) {
    crate::tint::apply(app, &s.tint, glass(s));
    let active = active(s);
    if APPLIED.swap(active, Ordering::SeqCst) == active {
        return;
    }
    for (label, view) in app.webviews() {
        if label.starts_with("wa-") {
            let _ = view.eval(page_script(active));
        }
    }
}

/// Without a battery Windows reports mains power, and an unknown source counts
/// as that too.
#[cfg(windows)]
fn read_battery() -> bool {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: the pointer is to a valid, writable structure.
    unsafe { GetSystemPowerStatus(&mut status) }.is_ok() && status.ACLineStatus == 0
}

/// Notice a plugged or unplugged charger.
#[cfg(windows)]
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(10));
        let now = read_battery();
        if ON_BATTERY.swap(now, Ordering::SeqCst) == now {
            continue;
        }
        let ui = app.clone();
        let _ = app.run_on_main_thread(move || apply(&ui, &crate::settings::load(&ui)));
    });
}

#[cfg(not(windows))]
pub fn start(_app: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battery_mode_follows_the_power_source() {
        assert!(!applies(OFF, true));
        assert!(!applies(BATTERY, false));
        assert!(applies(BATTERY, true));
        assert!(applies(ON, false));
    }

    #[test]
    fn unknown_values_and_old_files_mean_off() {
        assert_eq!(sanitize("on"), ON);
        assert_eq!(sanitize("battery"), BATTERY);
        assert_eq!(sanitize("On"), OFF);
        let old: Settings = serde_json::from_str(r#"{"glass":true}"#).unwrap();
        assert_eq!(old.lite_mode, OFF);
        let bad: Settings = serde_json::from_str(r#"{"lite_mode":"x"}"#).unwrap();
        assert_eq!(bad.sanitized().lite_mode, OFF);
    }

    #[test]
    fn the_saved_glass_style_is_kept_while_lite_mode_hides_it() {
        let mut s = Settings {
            glass: true,
            ..Default::default()
        };
        assert!(glass(&s));
        s.lite_mode = ON.into();
        assert!(!glass(&s));
        assert!(s.sanitized().glass);
    }
}
