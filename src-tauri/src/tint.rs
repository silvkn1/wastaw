//! Settings → Appearance → Colour theme: one of six names, `green` by default.
//!
//! Green overrides nothing. The others recolour whatRust's own pages
//! (`data-tint`, see settings-ui/tints.css) and WhatsApp Web
//! (resources/tint.js).

use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub const GREEN: &str = "green";
const OTHERS: [&str; 5] = ["blue", "purple", "pink", "orange", "slate"];

/// Normalise a saved value: anything unknown means `green`.
pub fn sanitize(value: &str) -> String {
    if OTHERS.contains(&value) {
        value.to_string()
    } else {
        GREEN.to_string()
    }
}

/// Set `data-tint` on an open local page.
pub fn dataset_script(tint: &str) -> String {
    format!(
        "document.documentElement.dataset.tint=\"{}\";",
        sanitize(tint)
    )
}

/// The same for a local page being created, so it never flashes green: the
/// document element may not exist when the script runs.
pub fn init_script(tint: &str) -> String {
    format!(
        "(function(t){{function set(){{var e=document.documentElement;if(e)e.dataset.tint=t;return !!e}}\
         if(!set())new MutationObserver(function(_,o){{if(set())o.disconnect()}}).observe(document,{{childList:true}})}})(\"{}\");",
        sanitize(tint)
    )
}

/// Tell a WhatsApp page, where tint.js is loaded.
pub fn page_script(tint: &str) -> String {
    format!(
        "window.__wastawTint&&window.__wastawTint(\"{}\");",
        sanitize(tint)
    )
}

static APPLIED: Mutex<Option<String>> = Mutex::new(None);

/// The setting in effect (`green` until `seed` runs at startup).
pub fn current() -> String {
    crate::lock::guard(&APPLIED)
        .clone()
        .unwrap_or_else(|| GREEN.into())
}

/// Record a setting; `None` when it is the one already in effect.
fn store(setting: &str) -> Option<String> {
    let setting = sanitize(setting);
    let mut applied = crate::lock::guard(&APPLIED);
    if applied.as_deref().unwrap_or(GREEN) == setting {
        return None;
    }
    *applied = Some(setting.clone());
    Some(setting)
}

/// The saved setting, before the first window is built.
pub fn seed(setting: &str) {
    store(setting);
}

/// Apply a (changed) setting to every open page.
pub fn apply(app: &AppHandle, setting: &str) {
    let Some(tint) = store(setting) else {
        return;
    };
    crate::sessions::refresh_theme(app);
    for (label, view) in app.webviews() {
        if label == "lock" {
            let _ = view.eval(dataset_script(&tint));
        } else if label.starts_with("wa-") || label.starts_with("callpopup-") {
            // `broadcast` below only reaches pages with in-page controls.
            let _ = view.eval(page_script(&tint));
        }
    }
    crate::integration::broadcast(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_six_names_pass() {
        for name in ["green", "blue", "purple", "pink", "orange", "slate"] {
            assert_eq!(sanitize(name), name);
        }
        for bad in ["Blue", "", "red;}", "blue ", "constructor"] {
            assert_eq!(sanitize(bad), GREEN, "{bad:?}");
        }
    }

    #[test]
    fn scripts_only_ever_carry_a_known_name() {
        for script in [dataset_script, init_script, page_script] {
            assert!(script("pink").contains("\"pink\""));
            let bad = script("\";alert(1)//");
            assert!(bad.contains("\"green\"") && !bad.contains("alert"));
        }
        assert_eq!(
            dataset_script("blue"),
            "document.documentElement.dataset.tint=\"blue\";"
        );
        assert_eq!(
            page_script("blue"),
            "window.__wastawTint&&window.__wastawTint(\"blue\");"
        );
    }
}
