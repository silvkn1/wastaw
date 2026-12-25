//! Scenes: named profiles that mute accounts, blur and lock, picked by hand or
//! by a weekly schedule. This module owns which one is active. Scene names are
//! never logged.

use crate::settings::{self, parse_hhmm};
use chrono::{Datelike, NaiveDate, NaiveDateTime, Timelike};
use serde::{de::DeserializeOwned, Deserialize, Deserializer, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const MODES_MAX: usize = 12;
const REPLIES_MAX: usize = 100;
const NAME_MAX: usize = 40;
const TITLE_MAX: usize = 60;
const TEXT_MAX: usize = 2000;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Mode {
    pub id: String,
    pub name: String,
    /// Account ids that must not notify while the scene is active.
    pub muted: Vec<String>,
    pub blur: bool,
    pub lock: bool,
    pub scheduled: bool,
    /// 1 = Monday to 7 = Sunday.
    pub days: Vec<u8>,
    pub from: String,
    pub to: String,
}

impl Mode {
    /// Whether this scene mutes the account behind a window label.
    pub fn mutes(&self, label: &str) -> bool {
        crate::accounts::id_from_label(label).is_some_and(|id| self.muted.iter().any(|m| m == id))
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Reply {
    pub id: String,
    pub title: String,
    pub text: String,
}

/// Stored in mode-state.json.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    pub active: Option<String>,
    /// The scheduled occurrence in force when `active` was last decided; a
    /// choice made by hand holds until this changes.
    pub occurrence: Option<String>,
}

/// What an account page is told about the scene's blur.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Blur {
    pub key: String,
    pub on: bool,
}

#[derive(Default)]
struct Runtime {
    saved: Saved,
    /// Counts activations in this run, so activating a scene again is visible
    /// to the pages while saving unrelated settings is not.
    activation: u64,
    /// A scene that started before the windows existed; the first tick acts.
    start_pending: bool,
}

impl Runtime {
    /// `None` when nothing changed, else whether a scene started.
    fn advance(&mut self, modes: &[Mode], now: NaiveDateTime) -> Option<bool> {
        self.saved = advance(&self.saved, modes, now)?;
        self.activation += 1;
        // The scene or its occurrence is new, so a scene that is on just started.
        Some(self.saved.active.is_some())
    }

    fn choose(&mut self, id: Option<&str>, modes: &[Mode], now: NaiveDateTime) {
        self.saved = Saved {
            active: id.map(str::to_string),
            occurrence: scheduled(modes, now).map(|(_, key)| key),
        };
        self.activation += 1;
        self.start_pending = false;
    }

    fn mode<'a>(&self, modes: &'a [Mode]) -> Option<&'a Mode> {
        let id = self.saved.active.as_deref()?;
        modes.iter().find(|m| m.id == id)
    }

    fn blur(&self, modes: &[Mode]) -> Blur {
        let mode = self.mode(modes);
        let on = mode.is_some_and(|m| m.blur);
        let id = mode.map_or("none", |m| m.id.as_str());
        Blur {
            key: format!("{id}:{}:{on}", self.activation),
            on,
        }
    }
}

/// Managed app state.
#[derive(Default)]
pub struct Modes(Mutex<Runtime>);

/// A list whose broken entries are dropped instead of failing the whole
/// settings.json (which would reset every setting).
pub fn lenient_list<'de, D, T>(d: D) -> Result<Vec<T>, D::Error>
where
    D: Deserializer<'de>,
    T: DeserializeOwned,
{
    Ok(match serde_json::Value::deserialize(d)? {
        serde_json::Value::Array(items) => items
            .into_iter()
            .filter_map(|v| serde_json::from_value(v).ok())
            .collect(),
        _ => Vec::new(),
    })
}

/// Ids end up in page scripts and state keys, so their alphabet is narrow.
fn valid_id(id: &str) -> bool {
    (1..=32).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn clip(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

fn hhmm(minutes: u32) -> String {
    format!("{:02}:{:02}", minutes / 60, minutes % 60)
}

pub fn sanitize_modes(v: Vec<Mode>) -> Vec<Mode> {
    let mut ids = HashSet::new();
    v.into_iter()
        .filter_map(|mut m| {
            m.name = clip(m.name.trim(), NAME_MAX).trim_end().to_string();
            if m.name.is_empty() || !valid_id(&m.id) || !ids.insert(m.id.clone()) {
                return None;
            }
            let mut seen = HashSet::new();
            m.muted.retain(|id| valid_id(id) && seen.insert(id.clone()));
            m.days.retain(|d| (1..=7).contains(d));
            m.days.sort_unstable();
            m.days.dedup();
            let (from, to) = (parse_hhmm(&m.from), parse_hhmm(&m.to));
            m.scheduled &= from.is_some() && to.is_some();
            m.from = hhmm(from.unwrap_or(0));
            m.to = hhmm(to.unwrap_or(0));
            Some(m)
        })
        .take(MODES_MAX)
        .collect()
}

pub fn sanitize_replies(v: Vec<Reply>) -> Vec<Reply> {
    let mut ids = HashSet::new();
    v.into_iter()
        .filter_map(|mut r| {
            r.title = clip(r.title.trim(), TITLE_MAX).trim_end().to_string();
            r.text = clip(&r.text, TEXT_MAX);
            let keep = valid_id(&r.id) && !r.text.trim().is_empty() && ids.insert(r.id.clone());
            keep.then_some(r)
        })
        .take(REPLIES_MAX)
        .collect()
}

/// The schedule in force at `now`, as `(scene id, occurrence key)`; the first
/// scene in the list wins. A window that crosses midnight belongs to the day it
/// started on.
pub fn scheduled(modes: &[Mode], now: NaiveDateTime) -> Option<(String, String)> {
    let today = now.date();
    let time = now.hour() * 60 + now.minute();
    modes.iter().filter(|m| m.scheduled).find_map(|m| {
        let (from, to) = (parse_hhmm(&m.from)?, parse_hhmm(&m.to)?);
        let on = |day: &NaiveDate| m.days.contains(&(day.weekday().number_from_monday() as u8));
        let start = if from == to {
            None
        } else if from < to {
            Some(today).filter(|d| (from..to).contains(&time) && on(d))
        } else if time >= from {
            Some(today).filter(on)
        } else if time < to {
            today.pred_opt().filter(on)
        } else {
            None
        }?;
        let key = format!("{}@{start}T{}", m.id, hhmm(from));
        Some((m.id.clone(), key))
    })
}

/// What should be active at `now`: a schedule starting or ending decides,
/// otherwise the stored choice stands. `None` = nothing changes.
pub fn advance(saved: &Saved, modes: &[Mode], now: NaiveDateTime) -> Option<Saved> {
    let current = scheduled(modes, now);
    let occurrence = current.as_ref().map(|(_, key)| key.clone());
    let mut next = if occurrence == saved.occurrence {
        saved.clone()
    } else {
        Saved {
            active: current.map(|(id, _)| id),
            occurrence,
        }
    };
    if next
        .active
        .as_ref()
        .is_some_and(|id| !modes.iter().any(|m| &m.id == id))
    {
        next.active = None;
    }
    (next != *saved).then_some(next)
}

fn now() -> NaiveDateTime {
    chrono::Local::now().naive_local()
}

fn state_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    let dir = app.path().app_config_dir()?;
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join("mode-state.json"))
}

fn load_saved(app: &AppHandle) -> Saved {
    use crate::jsonfile::Loaded;
    match state_path(app).map(|p| crate::jsonfile::read::<Saved>(&p)) {
        Ok(Loaded::Ok(s) | Loaded::Recovered(s)) => s,
        _ => Saved::default(),
    }
}

fn save_saved(app: &AppHandle, saved: &Saved) {
    if !state_path(app).is_ok_and(|p| crate::jsonfile::save(&p, saved).is_ok()) {
        crate::dlog::log("modes: could not save the active scene");
    }
}

/// Read the stored choice and apply the schedule before any account page is
/// built, so its first script carries the right blur. The first `tick` does the
/// rest of what a starting scene does.
pub fn restore(app: &AppHandle) {
    let Some(state) = app.try_state::<Modes>() else {
        return;
    };
    let settings = settings::load(app);
    let mut rt = crate::lock::guard(&state.0);
    rt.saved = load_saved(app);
    if let Some(started) = rt.advance(&settings.modes, now()) {
        rt.start_pending = started;
        save_saved(app, &rt.saved);
    }
}

pub fn active(app: &AppHandle) -> Option<Mode> {
    let state = app.try_state::<Modes>()?;
    let settings = settings::load(app);
    let rt = crate::lock::guard(&state.0);
    rt.mode(&settings.modes).cloned()
}

pub fn muted(app: &AppHandle, label: &str) -> bool {
    active(app).is_some_and(|m| m.mutes(label))
}

/// The user's own choice; `None` turns scenes off.
pub fn set(app: &AppHandle, id: Option<&str>) -> Result<(), String> {
    let settings = settings::load(app);
    if id.is_some_and(|id| !settings.modes.iter().any(|m| m.id == id)) {
        return Err("unknown mode".into());
    }
    let state = app.try_state::<Modes>().ok_or("unavailable")?;
    {
        let mut rt = crate::lock::guard(&state.0);
        rt.choose(id, &settings.modes, now());
        save_saved(app, &rt.saved);
    }
    publish(app, &settings);
    lock_if_asked(app);
    Ok(())
}

/// Every 15 seconds and after settings are saved (main thread). Must not call
/// `settings::apply`, which calls this.
pub fn tick(app: &AppHandle) {
    let Some(state) = app.try_state::<Modes>() else {
        return;
    };
    let settings = settings::load(app);
    let (changed, started) = {
        let mut rt = crate::lock::guard(&state.0);
        let advanced = rt.advance(&settings.modes, now());
        if advanced.is_some() {
            save_saved(app, &rt.saved);
        }
        let pending = std::mem::take(&mut rt.start_pending);
        (
            advanced.is_some() || pending,
            (advanced == Some(true) || pending) && rt.saved.active.is_some(),
        )
    };
    if changed {
        publish(app, &settings);
    } else {
        push_blur(app);
    }
    if started {
        lock_if_asked(app);
    }
}

pub fn blur_state(app: &AppHandle) -> Blur {
    let settings = settings::load(app);
    match app.try_state::<Modes>() {
        Some(state) => crate::lock::guard(&state.0).blur(&settings.modes),
        None => Runtime::default().blur(&[]),
    }
}

fn publish(app: &AppHandle, settings: &settings::Settings) {
    crate::window::apply_notification_sound(app, settings);
    push_blur(app);
    crate::integration::broadcast(app);
    crate::dlog::log("modes: active scene changed");
}

pub fn blur_script(app: &AppHandle) -> String {
    let blur = blur_state(app);
    format!(
        "window.__whatrustPrivacy&&window.__whatrustPrivacy.force&&window.__whatrustPrivacy.force({},{});",
        serde_json::json!(blur.key),
        blur.on
    )
}

/// Hand every account page the scene's blur. privacy.js ignores a key it has
/// already seen, so repeating it cannot undo a blur the user turned off. Pages
/// outside Windows and single-window mode receive no other state.
fn push_blur(app: &AppHandle) {
    let script = blur_script(app);
    for (label, view) in app.webviews() {
        if crate::accounts::id_from_label(&label).is_some() {
            let _ = view.eval(script.as_str());
        }
    }
}

/// "Lock" locks once, as the scene starts, and only when the app lock is set up.
/// An app already locked is left alone: no prompt out of nowhere.
fn lock_if_asked(app: &AppHandle) {
    if active(app).is_some_and(|m| m.lock)
        && crate::applock::load(app).is_active()
        && crate::lock::is_unlocked(app)
    {
        crate::lock::lock_now(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::Settings;

    /// December 2026: the 21st is a Monday.
    fn at(day: u32, hour: u32, minute: u32) -> NaiveDateTime {
        chrono::NaiveDate::from_ymd_opt(2026, 12, day)
            .unwrap()
            .and_hms_opt(hour, minute, 0)
            .unwrap()
    }
    const MON: u32 = 21;
    const WED: u32 = 23;
    const THU: u32 = 24;
    const FRI: u32 = 25;
    const SAT: u32 = 26;

    fn mode(id: &str, days: &[u8], from: &str, to: &str) -> Mode {
        Mode {
            id: id.into(),
            name: id.to_uppercase(),
            scheduled: true,
            days: days.to_vec(),
            from: from.into(),
            to: to.into(),
            ..Mode::default()
        }
    }

    fn manual(id: &str) -> Mode {
        Mode {
            id: id.into(),
            name: id.into(),
            ..Mode::default()
        }
    }

    fn saved(active: Option<&str>, occurrence: Option<&str>) -> Saved {
        Saved {
            active: active.map(str::to_string),
            occurrence: occurrence.map(str::to_string),
        }
    }

    fn pair(id: &str, key: &str) -> Option<(String, String)> {
        Some((id.to_string(), key.to_string()))
    }

    fn work() -> Mode {
        mode("work", &[1, 2, 3, 4, 5], "08:00", "17:00")
    }

    #[test]
    fn a_daytime_schedule_covers_its_days_and_hours() {
        let m = [work()];
        assert_eq!(
            scheduled(&m, at(WED, 8, 0)),
            pair("work", "work@2026-12-23T08:00")
        );
        assert_eq!(
            scheduled(&m, at(WED, 16, 59)),
            pair("work", "work@2026-12-23T08:00")
        );
        assert_eq!(scheduled(&m, at(WED, 7, 59)), None);
        assert_eq!(scheduled(&m, at(WED, 17, 0)), None);
        assert_eq!(scheduled(&m, at(SAT, 10, 0)), None);
    }

    #[test]
    fn a_schedule_across_midnight_belongs_to_the_day_it_started() {
        let m = [mode("night", &[5], "22:00", "06:00")];
        let friday = pair("night", "night@2026-12-25T22:00");
        assert_eq!(scheduled(&m, at(FRI, 23, 0)), friday);
        assert_eq!(scheduled(&m, at(SAT, 1, 0)), friday);
        assert_eq!(scheduled(&m, at(SAT, 6, 0)), None);
        assert_eq!(scheduled(&m, at(SAT, 23, 0)), None);
        assert_eq!(scheduled(&m, at(FRI, 1, 0)), None);
        // Sunday night into Monday morning.
        let m = [mode("night", &[7], "22:00", "06:00")];
        assert_eq!(
            scheduled(&m, at(MON, 1, 0)),
            pair("night", "night@2026-12-20T22:00")
        );
    }

    #[test]
    fn an_empty_window_or_an_unscheduled_scene_never_starts() {
        let all = [1, 2, 3, 4, 5, 6, 7];
        assert_eq!(
            scheduled(&[mode("a", &all, "09:00", "09:00")], at(WED, 9, 0)),
            None
        );
        let mut off = mode("a", &all, "08:00", "17:00");
        off.scheduled = false;
        assert_eq!(scheduled(&[off], at(WED, 9, 0)), None);
    }

    #[test]
    fn overlapping_schedules_use_the_first_in_the_list() {
        let a = mode("a", &[3], "08:00", "12:00");
        let b = mode("b", &[3], "10:00", "17:00");
        let id = |list: &[Mode], now| scheduled(list, now).map(|(id, _)| id);
        assert_eq!(
            id(&[a.clone(), b.clone()], at(WED, 11, 0)),
            Some("a".into())
        );
        assert_eq!(
            id(&[b.clone(), a.clone()], at(WED, 11, 0)),
            Some("b".into())
        );
        assert_eq!(id(&[a, b], at(WED, 12, 0)), Some("b".into()));
    }

    #[test]
    fn a_manual_choice_holds_for_the_rest_of_the_occurrence() {
        let m = [work(), manual("focus")];
        let s = saved(Some("focus"), Some("work@2026-12-23T08:00"));
        assert_eq!(advance(&s, &m, at(WED, 12, 0)), None);
        // Switched off by hand: stays off.
        let off = saved(None, Some("work@2026-12-23T08:00"));
        assert_eq!(advance(&off, &m, at(WED, 12, 0)), None);
    }

    #[test]
    fn the_end_of_a_schedule_clears_the_scene() {
        let s = saved(Some("work"), Some("work@2026-12-23T08:00"));
        assert_eq!(
            advance(&s, &[work()], at(WED, 17, 0)),
            Some(saved(None, None))
        );
    }

    #[test]
    fn the_next_occurrence_beats_an_old_manual_choice() {
        let m = [work(), manual("focus")];
        let s = saved(Some("focus"), Some("work@2026-12-23T08:00"));
        assert_eq!(
            advance(&s, &m, at(THU, 9, 0)),
            Some(saved(Some("work"), Some("work@2026-12-24T08:00")))
        );
    }

    #[test]
    fn a_manual_choice_outside_any_schedule_stays() {
        let m = [manual("focus")];
        assert_eq!(
            advance(&saved(Some("focus"), None), &m, at(THU, 9, 0)),
            None
        );
    }

    #[test]
    fn a_deleted_scene_is_cleared() {
        assert_eq!(
            advance(&saved(Some("gone"), None), &[work()], at(SAT, 9, 0)),
            Some(saved(None, None))
        );
    }

    #[test]
    fn the_blur_key_changes_only_when_a_scene_is_activated() {
        let mut focus = manual("focus");
        focus.blur = true;
        let mut list = vec![focus, manual("other")];
        let mut rt = Runtime::default();
        assert!(!rt.blur(&list).on);
        rt.choose(Some("focus"), &list, at(SAT, 9, 0));
        let first = rt.blur(&list);
        assert!(first.on);
        assert!(first.key.starts_with("focus:"), "{}", first.key);
        // Saving other settings: a tick with nothing new.
        list[1].name = "renamed".into();
        assert_eq!(rt.advance(&list, at(SAT, 9, 1)), None);
        assert_eq!(rt.blur(&list), first);
        rt.choose(Some("focus"), &list, at(SAT, 9, 2));
        assert_ne!(rt.blur(&list).key, first.key);
        rt.choose(None, &list, at(SAT, 9, 3));
        assert!(!rt.blur(&list).on);
        assert!(rt.blur(&list).key.starts_with("none:"));
    }

    #[test]
    fn a_schedule_reports_that_a_scene_started_exactly_once() {
        let m = [work()];
        let mut rt = Runtime::default();
        assert_eq!(rt.advance(&m, at(WED, 8, 0)), Some(true));
        assert_eq!(rt.advance(&m, at(WED, 8, 1)), None);
        assert_eq!(rt.advance(&m, at(WED, 17, 0)), Some(false));
        assert_eq!(rt.advance(&m, at(THU, 8, 0)), Some(true));
    }

    #[test]
    fn scenes_are_sanitized() {
        let ok = |id: &str| Mode {
            id: id.into(),
            name: "  Kerja  ".into(),
            ..Mode::default()
        };
        let out = sanitize_modes(vec![
            Mode {
                name: "n".repeat(50),
                days: vec![0, 5, 5, 8, 1],
                muted: vec!["default".into(), "default".into(), "No Way".into()],
                ..ok("a-1")
            },
            Mode {
                name: "   ".into(),
                ..ok("blank")
            },
            ok("Bad_Id"),
            ok(&"x".repeat(33)),
            ok("a-1"),
            Mode {
                scheduled: true,
                from: "25:00".into(),
                to: "7:05".into(),
                ..ok("b")
            },
            Mode {
                scheduled: true,
                from: "7:05".into(),
                to: "09:00".into(),
                ..ok("c")
            },
        ]);
        let ids: Vec<_> = out.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, ["a-1", "b", "c"]);
        assert_eq!(out[0].name, "n".repeat(40));
        assert_eq!(out[0].days, [1, 5]);
        assert_eq!(out[0].muted, ["default"]);
        assert_eq!(out[1].name, "Kerja");
        assert!(!out[1].scheduled, "a broken hour switches the schedule off");
        assert_eq!(
            (out[1].from.as_str(), out[1].to.as_str()),
            ("00:00", "07:05")
        );
        assert!(out[2].scheduled);
        assert_eq!(out[2].from, "07:05");
        let many = (0..20).map(|i| ok(&format!("m{i}"))).collect();
        assert_eq!(sanitize_modes(many).len(), 12);
    }

    #[test]
    fn replies_are_sanitized() {
        let reply = |id: &str, title: &str, text: &str| Reply {
            id: id.into(),
            title: title.into(),
            text: text.into(),
        };
        let out = sanitize_replies(vec![
            reply("a", &"é".repeat(80), &"ü".repeat(2500)),
            reply("b", "empty", "  \n "),
            reply("Bad", "t", "x"),
            reply("a", "duplicate", "x"),
            reply("c", "  Halo  ", "  baris 1\nbaris 2  "),
        ]);
        let ids: Vec<_> = out.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["a", "c"]);
        assert_eq!(out[0].title.chars().count(), 60);
        assert_eq!(out[0].text.chars().count(), 2000);
        assert_eq!(out[1].title, "Halo");
        assert_eq!(out[1].text, "  baris 1\nbaris 2  ", "text kept as typed");
        let many = (0..150)
            .map(|i| reply(&format!("r{i}"), "t", "x"))
            .collect();
        assert_eq!(sanitize_replies(many).len(), 100);
    }

    #[test]
    fn a_broken_scene_or_reply_does_not_lose_the_settings_file() {
        let s: Settings = serde_json::from_str(
            r#"{"autostart":true,"modes":[{"id":"a","name":"A"},{"id":"b","days":"x"},7],"replies":"nope"}"#,
        )
        .unwrap();
        assert!(s.autostart);
        assert_eq!(s.modes.len(), 1);
        assert_eq!(s.modes[0].id, "a");
        assert!(s.replies.is_empty());
    }

    #[test]
    fn loading_settings_sanitizes_scenes_and_replies() {
        let s: Settings = serde_json::from_str(
            r#"{"modes":[{"id":"a","name":" "}],"replies":[{"id":"r","title":"t","text":""}]}"#,
        )
        .unwrap();
        let s = s.sanitized();
        assert!(s.modes.is_empty() && s.replies.is_empty());
    }
}
