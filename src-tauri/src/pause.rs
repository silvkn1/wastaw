//! "Pause notifications" from the tray: kept in the settings as the time it
//! ends, and treated like quiet hours (see `settings::quiet_now`).

use chrono::{DateTime, Duration, TimeZone};

/// The longest pause the menu offers is 32 hours; a time further off than this
/// comes from an edited file or a clock set back, and is ignored.
const LONGEST: i64 = 48 * 3600;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pause {
    HalfHour,
    Hour,
    Tomorrow,
}

/// The menu choice after `pause:`; `Some(None)` resumes.
pub fn parse(choice: &str) -> Option<Option<Pause>> {
    match choice {
        "30m" => Some(Some(Pause::HalfHour)),
        "1h" => Some(Some(Pause::Hour)),
        "tomorrow" => Some(Some(Pause::Tomorrow)),
        "resume" => Some(None),
        _ => None,
    }
}

/// When a pause chosen at `now` ends, in Unix seconds. "Tomorrow" is 08:00
/// local time on the next calendar day.
pub fn end<Tz: TimeZone>(now: DateTime<Tz>, pause: Pause) -> i64 {
    let after = |minutes| now.timestamp() + Duration::minutes(minutes).num_seconds();
    match pause {
        Pause::HalfHour => after(30),
        Pause::Hour => after(60),
        // A day without an 08:00 (a clock change) falls back to 24 hours.
        Pause::Tomorrow => now
            .date_naive()
            .succ_opt()
            .and_then(|day| day.and_hms_opt(8, 0, 0))
            .and_then(|time| time.and_local_timezone(now.timezone()).earliest())
            .map_or_else(|| after(24 * 60), |end| end.timestamp()),
    }
}

pub fn paused(until: i64, now: i64) -> bool {
    until > now && until.saturating_sub(now) <= LONGEST
}

/// Unix seconds.
pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// Does a menu that shows a pause ending at `shown` (0: none) need redrawing?
pub fn menu_stale(shown: i64, now: i64) -> bool {
    shown != 0 && !paused(shown, now)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{FixedOffset, NaiveDate};

    fn at(day: u32, h: u32, m: u32) -> DateTime<FixedOffset> {
        let tz = FixedOffset::east_opt(7 * 3600).unwrap();
        let local = NaiveDate::from_ymd_opt(2026, 12, day)
            .unwrap()
            .and_hms_opt(h, m, 0)
            .unwrap();
        tz.from_local_datetime(&local).unwrap()
    }

    #[test]
    fn a_pause_ends_after_its_length_also_past_midnight() {
        assert_eq!(
            end(at(29, 23, 45), Pause::HalfHour),
            at(30, 0, 15).timestamp()
        );
        assert_eq!(end(at(29, 23, 45), Pause::Hour), at(30, 0, 45).timestamp());
    }

    #[test]
    fn until_tomorrow_is_eight_on_the_next_day() {
        for now in [at(29, 0, 0), at(29, 7, 59), at(29, 23, 59)] {
            assert_eq!(end(now, Pause::Tomorrow), at(30, 8, 0).timestamp());
        }
    }

    #[test]
    fn paused_only_before_the_end_and_never_for_an_absurd_time() {
        assert!(paused(1_000, 999));
        assert!(!paused(1_000, 1_000));
        assert!(!paused(0, 999));
        assert!(
            !paused(999 + 49 * 3600, 999),
            "a hand-edited file or a clock set back"
        );
        assert!(!paused(i64::MAX, -1));
    }

    #[test]
    fn the_menu_is_redrawn_once_the_pause_it_shows_is_over() {
        assert!(!menu_stale(0, 999));
        assert!(!menu_stale(1_000, 999));
        assert!(menu_stale(1_000, 1_000));
    }

    #[test]
    fn menu_choices() {
        assert_eq!(parse("30m"), Some(Some(Pause::HalfHour)));
        assert_eq!(parse("1h"), Some(Some(Pause::Hour)));
        assert_eq!(parse("tomorrow"), Some(Some(Pause::Tomorrow)));
        assert_eq!(parse("resume"), Some(None));
        assert_eq!(parse("2h"), None);
    }
}
