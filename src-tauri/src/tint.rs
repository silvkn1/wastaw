//! Settings → Appearance → Colour theme and Style. The theme is one of six
//! names, `green` by default; the style is normal or glass. Both travel the same
//! way, so they are handled together.
//!
//! Green overrides nothing. The others recolour whatRust's own pages
//! (`data-tint`, see settings-ui/tints.css) and WhatsApp Web
//! (resources/tint.js). Glass is `data-glass` on our pages
//! (settings-ui/glass.css) and resources/glass.js on WhatsApp's.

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

/// Set `data-tint` and `data-glass` on an open local page.
pub fn dataset_script(tint: &str, glass: bool) -> String {
    format!(
        "document.documentElement.dataset.tint=\"{}\";{}",
        sanitize(tint),
        if glass {
            "document.documentElement.dataset.glass=\"on\";"
        } else {
            "delete document.documentElement.dataset.glass;"
        }
    )
}

/// The same for a local page being created, so it never flashes green: the
/// document element may not exist when the script runs.
pub fn init_script(tint: &str, glass: bool) -> String {
    format!(
        "(function(t,g){{function set(){{var e=document.documentElement;if(e){{e.dataset.tint=t;if(g)e.dataset.glass=\"on\"}}return !!e}}\
         if(!set())new MutationObserver(function(_,o){{if(set())o.disconnect()}}).observe(document,{{childList:true}})}})(\"{}\",{glass});",
        sanitize(tint)
    )
}

/// Tell a WhatsApp page, where tint.js and glass.js are loaded.
pub fn page_script(tint: &str, glass: bool) -> String {
    format!(
        "window.__wastawTint&&window.__wastawTint(\"{}\");window.__wastawGlass&&window.__wastawGlass({glass});",
        sanitize(tint)
    )
}

/// The colour theme and whether the glass style is on.
static APPLIED: Mutex<Option<(String, bool)>> = Mutex::new(None);

/// The settings in effect (`green`, no glass, until `seed` runs at startup).
pub fn current() -> (String, bool) {
    crate::lock::guard(&APPLIED)
        .clone()
        .unwrap_or_else(|| (GREEN.into(), false))
}

/// Record the settings; `None` when they are the ones already in effect.
fn store(tint: &str, glass: bool) -> Option<(String, bool)> {
    let next = (sanitize(tint), glass);
    let mut applied = crate::lock::guard(&APPLIED);
    let same = match applied.as_ref() {
        Some(now) => *now == next,
        None => next.0 == GREEN && !next.1,
    };
    if same {
        return None;
    }
    *applied = Some(next.clone());
    Some(next)
}

/// The saved settings, before the first window is built.
pub fn seed(tint: &str, glass: bool) {
    store(tint, glass);
}

/// Apply (changed) settings to every open page.
pub fn apply(app: &AppHandle, tint: &str, glass: bool) {
    let Some((tint, glass)) = store(tint, glass) else {
        return;
    };
    crate::sessions::refresh_theme(app);
    for (label, view) in app.webviews() {
        if label == "lock" {
            let _ = view.eval(dataset_script(&tint, glass));
        } else if label.starts_with("wa-") || label.starts_with("callpopup-") {
            // `broadcast` below only reaches pages with in-page controls.
            let _ = view.eval(page_script(&tint, glass));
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
            assert!(script("pink", false).contains("\"pink\""));
            let bad = script("\";alert(1)//", false);
            assert!(bad.contains("\"green\"") && !bad.contains("alert"));
        }
    }

    #[test]
    fn scripts_carry_the_glass_style_too() {
        assert_eq!(
            dataset_script("blue", true),
            "document.documentElement.dataset.tint=\"blue\";document.documentElement.dataset.glass=\"on\";"
        );
        assert_eq!(
            dataset_script("blue", false),
            "document.documentElement.dataset.tint=\"blue\";delete document.documentElement.dataset.glass;"
        );
        assert_eq!(
            page_script("blue", true),
            "window.__wastawTint&&window.__wastawTint(\"blue\");window.__wastawGlass&&window.__wastawGlass(true);"
        );
        assert!(page_script("blue", false).ends_with("window.__wastawGlass(false);"));
        assert!(init_script("blue", true).ends_with("(\"blue\",true);"));
        assert!(init_script("blue", false).ends_with("(\"blue\",false);"));
    }
}
