//! Reply reminders, asked for from the quick palette. A reminder holds only the
//! note the user typed, never anything read from a chat. It is stored unencrypted
//! in reminders.json until a day after it was shown. Notes and account names are never logged.

use crate::i18n::tr;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const MAX: usize = 50;
const NOTE_MAX: usize = 120;
/// How long a shown reminder stays listed, in seconds.
const KEEP: i64 = 24 * 60 * 60;
/// Held across each load-change-save of reminders.json.
static FILE: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Reminder {
    pub id: u64,
    /// Account id.
    pub account: String,
    pub note: String,
    /// Unix time in seconds.
    pub due: i64,
    /// When it was shown, in Unix seconds. It stays listed for a day: locking
    /// clears the notification, and the system may refuse to show one.
    #[serde(default)]
    pub shown_at: Option<i64>,
    /// Already shown a second time after an unlock.
    #[serde(default)]
    pub repeated: bool,
}

/// Stored in reminders.json.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Store {
    /// Never reused, so a stale list in Settings cannot delete a newer reminder.
    next_id: u64,
    #[serde(deserialize_with = "crate::modes::lenient_list")]
    reminders: Vec<Reminder>,
}

impl Store {
    fn push(&mut self, account: &str, note: &str, due: i64) -> Result<(), String> {
        if self.reminders.len() >= MAX {
            // One already shown makes room.
            let shown = self.reminders.iter().position(|r| r.shown_at.is_some());
            self.reminders.remove(shown.ok_or("full")?);
        }
        self.next_id += 1;
        self.reminders.push(Reminder {
            id: self.next_id,
            account: account.into(),
            note: clean_note(note),
            due,
            ..Default::default()
        });
        Ok(())
    }
}

/// When a reminder chosen at `now` is due; `None` for an unknown choice.
pub fn due_at(when: &str, now: chrono::DateTime<chrono::Local>) -> Option<i64> {
    let seconds = match when {
        "15m" => 15 * 60,
        "1h" => 60 * 60,
        "3h" => 3 * 60 * 60,
        "tomorrow" => {
            let eight = now.date_naive().succ_opt()?.and_hms_opt(8, 0, 0)?;
            let local = eight.and_local_timezone(chrono::Local).earliest()?;
            return Some(local.timestamp());
        }
        _ => return None,
    };
    Some(now.timestamp() + seconds)
}

/// One line, trimmed, at most 120 characters.
pub fn clean_note(note: &str) -> String {
    let line: String = note
        .chars()
        .map(|c| match c {
            '\u{2028}' | '\u{2029}' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let clipped: String = line.trim().chars().take(NOTE_MAX).collect();
    clipped.trim_end().to_string()
}

/// Mark and return the reminders to show now, the oldest first, and drop those
/// shown more than a day ago.
fn take_due(list: &mut Vec<Reminder>, now: i64) -> Vec<Reminder> {
    list.retain(|r| r.shown_at.is_none_or(|at| at + KEEP > now));
    let mut due = Vec::new();
    for r in list
        .iter_mut()
        .filter(|r| r.shown_at.is_none() && r.due <= now)
    {
        r.shown_at = Some(now);
        due.push(r.clone());
    }
    due.sort_by_key(|r| r.due);
    due
}

/// Locking cleared the notifications: let the shown reminders come once more.
fn show_again(list: &mut [Reminder]) -> bool {
    let mut any = false;
    for r in list
        .iter_mut()
        .filter(|r| r.shown_at.is_some() && !r.repeated)
    {
        r.shown_at = None;
        r.repeated = true;
        any = true;
    }
    any
}

fn load(path: &Path) -> Store {
    use crate::jsonfile::Loaded;
    match crate::jsonfile::read::<Store>(path) {
        Loaded::Ok(s) | Loaded::Recovered(s) => s,
        _ => Store::default(),
    }
}

/// A note must leave the disk with its reminder, so no backup copy is kept.
fn save(path: &Path, store: &Store) -> std::io::Result<()> {
    crate::jsonfile::save(path, store)?;
    let _ = std::fs::remove_file(crate::jsonfile::backup_path(path));
    Ok(())
}

/// The due reminders, already marked as shown in the file. Nothing while locked, and
/// nothing when the list cannot be saved, so none is shown twice.
fn collect_due(path: &Path, unlocked: bool, now: i64) -> Vec<Reminder> {
    if !unlocked {
        return Vec::new();
    }
    let mut store = load(path);
    let before = store.reminders.len();
    let due = take_due(&mut store.reminders, now);
    let changed = !due.is_empty() || store.reminders.len() != before;
    if changed && save(path, &store).is_err() {
        crate::dlog::log("reminders: could not save the list");
        return Vec::new();
    }
    due
}

fn file_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    let dir = app.path().app_config_dir()?;
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join("reminders.json"))
}

fn update(
    app: &AppHandle,
    change: impl FnOnce(&mut Store) -> Result<(), String>,
) -> Result<(), String> {
    let path = file_path(app).map_err(|e| e.to_string())?;
    let _guard = crate::lock::guard(&FILE);
    let mut store = load(&path);
    change(&mut store)?;
    save(&path, &store).map_err(|e| e.to_string())
}

/// Add a reminder for an account; `Err("full")` once there are 50.
pub fn add(app: &AppHandle, account: &str, note: &str, when: &str) -> Result<(), String> {
    let due = due_at(when, chrono::Local::now()).ok_or("invalid time")?;
    update(app, |store| store.push(account, note, due))
}

/// Every pending reminder, the soonest first.
pub fn list(app: &AppHandle) -> Vec<Reminder> {
    let Ok(path) = file_path(app) else {
        return Vec::new();
    };
    let _guard = crate::lock::guard(&FILE);
    let mut list = load(&path).reminders;
    list.sort_by_key(|r| r.due);
    list
}

pub fn delete(app: &AppHandle, id: u64) -> Result<(), String> {
    update(app, |store| {
        store.reminders.retain(|r| r.id != id);
        Ok(())
    })
}

pub fn remove_account(app: &AppHandle, account: &str) -> Result<(), String> {
    update(app, |store| {
        store.reminders.retain(|r| r.account != account);
        Ok(())
    })
}

/// The next tick shows what the lock had cleared.
pub fn on_unlock(app: &AppHandle) {
    let Ok(path) = file_path(app) else {
        return;
    };
    let _guard = crate::lock::guard(&FILE);
    let mut store = load(&path);
    if show_again(&mut store.reminders) && save(&path, &store).is_err() {
        crate::dlog::log("reminders: could not save the list");
    }
}

/// Show what is due; called from the 15 second timer on the main thread. Scenes,
/// quiet hours and the notification switches do not hold these back: the user
/// asked for them.
pub fn tick(app: &AppHandle) {
    let Ok(path) = file_path(app) else {
        return;
    };
    let due = {
        let _guard = crate::lock::guard(&FILE);
        let now = chrono::Local::now().timestamp();
        collect_due(&path, crate::lock::is_unlocked(app), now)
    };
    if due.is_empty() {
        return;
    }
    let accounts = crate::accounts::load(app).accounts;
    for reminder in due {
        let Some(account) = accounts.iter().find(|a| a.id == reminder.account) else {
            continue;
        };
        let title = format!("{} — {}", tr("Lembrete"), account.name);
        let body = if reminder.note.is_empty() {
            tr("Responder à conversa").into_owned()
        } else {
            reminder.note
        };
        let label = crate::accounts::window_label(&account.id);
        crate::notify::show_for_account(app, &label, &title, &body);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn local(day: u32, hour: u32, minute: u32) -> chrono::DateTime<chrono::Local> {
        chrono::Local
            .with_ymd_and_hms(2026, 12, day, hour, minute, 0)
            .unwrap()
    }

    fn reminder(id: u64, due: i64) -> Reminder {
        Reminder {
            id,
            account: "default".into(),
            note: format!("note {id}"),
            due,
            ..Default::default()
        }
    }

    #[test]
    fn the_short_choices_add_exact_seconds() {
        let now = local(25, 14, 7);
        for (when, seconds) in [("15m", 900), ("1h", 3600), ("3h", 10_800)] {
            assert_eq!(due_at(when, now), Some(now.timestamp() + seconds), "{when}");
        }
        for when in ["", "2h", "15M", "tomorrow "] {
            assert_eq!(due_at(when, now), None, "{when:?}");
        }
    }

    #[test]
    fn tomorrow_is_eight_o_clock_on_the_next_calendar_day() {
        let eight = |day| Some(local(day, 8, 0).timestamp());
        assert_eq!(due_at("tomorrow", local(25, 14, 7)), eight(26));
        assert_eq!(due_at("tomorrow", local(25, 0, 30)), eight(26));
        assert_eq!(due_at("tomorrow", local(25, 23, 59)), eight(26));
    }

    #[test]
    fn a_note_is_one_trimmed_line_of_at_most_120_characters() {
        assert_eq!(clean_note("  a\r\nb\tc\u{0}d\u{2028}e  "), "a  b c d e");
        assert_eq!(clean_note(&"é".repeat(121)), "é".repeat(120));
        assert_eq!(clean_note(""), "");
        assert_eq!(clean_note(" \n "), "");
    }

    #[test]
    fn due_reminders_are_shown_once_and_kept_for_a_day() {
        let mut list = vec![reminder(1, 200), reminder(2, 100), reminder(3, 101)];
        let due = take_due(&mut list, 101);
        assert_eq!(due.iter().map(|r| r.id).collect::<Vec<_>>(), [2, 3]);
        assert!(take_due(&mut list, 101).is_empty());
        assert_eq!(list.len(), 3);
        assert!(take_due(&mut list, 101 + KEEP - 1).len() == 1);
        take_due(&mut list, 101 + KEEP);
        assert_eq!(list.iter().map(|r| r.id).collect::<Vec<_>>(), [1]);
    }

    #[test]
    fn a_reminder_cleared_by_the_lock_comes_back_once() {
        let mut list = vec![reminder(1, 100), reminder(2, 9_000)];
        assert_eq!(take_due(&mut list, 100).len(), 1);
        assert!(show_again(&mut list));
        assert_eq!(take_due(&mut list, 400).len(), 1);
        assert!(!show_again(&mut list), "only once");
        assert!(take_due(&mut list, 500).is_empty());
        assert_eq!(list.len(), 2, "still listed in Settings");
    }

    #[test]
    fn a_shown_reminder_makes_room_for_a_new_one() {
        let mut store = Store {
            next_id: 50,
            reminders: (1..=50).map(|id| reminder(id, 100)).collect(),
        };
        store.reminders[3].shown_at = Some(100);
        store.push("default", "x", 200).unwrap();
        assert_eq!(store.reminders.len(), 50);
        assert!(store.reminders.iter().all(|r| r.id != 4));
        assert!(store.push("default", "x", 200).is_err());
    }

    #[test]
    fn the_fifty_first_reminder_is_refused_and_ids_are_not_reused() {
        let mut store = Store::default();
        for _ in 0..50 {
            store.push("default", "x", 1).unwrap();
        }
        assert_eq!(store.push("default", "x", 1), Err("full".to_string()));
        assert_eq!(store.reminders.len(), 50);
        let last = store.reminders.pop().unwrap().id;
        store.push("acct-1", " a\nb ", 7).unwrap();
        let added = store.reminders.last().unwrap();
        assert!(added.id > last);
        assert_eq!(
            (added.account.as_str(), added.note.as_str(), added.due),
            ("acct-1", "a b", 7)
        );
    }

    fn scratch(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("wastaw-reminders-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("reminders.json")
    }

    /// The computer was off when it fell due: shown once at the next start, kept
    /// while locked, and a day later its note leaves the disk.
    #[test]
    fn a_missed_reminder_is_shown_once_after_unlocking() {
        let path = scratch("missed");
        let store = Store {
            next_id: 3,
            reminders: vec![reminder(1, 100), reminder(2, 9_000)],
        };
        save(&path, &store).unwrap();
        save(&path, &store).unwrap();
        assert!(collect_due(&path, false, 500).is_empty());
        assert_eq!(load(&path).reminders.len(), 2);
        assert_eq!(collect_due(&path, true, 500)[0].id, 1);
        assert!(collect_due(&path, true, 500).is_empty());
        assert_eq!(load(&path).reminders.len(), 2);
        assert_eq!(collect_due(&path, true, 500 + KEEP)[0].id, 2);
        assert_eq!(load(&path).reminders.len(), 1);
        for file in std::fs::read_dir(path.parent().unwrap()).unwrap() {
            let text = std::fs::read_to_string(file.unwrap().path()).unwrap();
            assert!(!text.contains("note 1"), "{text}");
        }
        std::fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_broken_entry_does_not_lose_the_others() {
        let store: Store = serde_json::from_str(
            r#"{"next_id":2,"reminders":[{"id":1,"account":"default","note":"n","due":5},{"id":"x"},7]}"#,
        )
        .unwrap();
        assert_eq!(store.reminders.len(), 1);
    }
}
