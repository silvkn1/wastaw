//! The native menu of an account tab (right click or Shift+F10 in the shell).

use crate::i18n::{tr, Lang};
use crate::{accounts, commands, integration};
use std::borrow::Cow;
use std::sync::Mutex;
use tauri::menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Manager, Webview};

/// The last menu shown: its event may arrive after `popup_menu_at` returns.
static SHOWN: Mutex<Option<tauri::menu::Menu<tauri::Wry>>> = Mutex::new(None);
/// The window that owns the open menu (0: none).
#[cfg(windows)]
static OWNER: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

/// Close an open tab menu, from any thread. On Windows it holds the event loop,
/// so the idle lock would wait until it is dismissed.
pub fn close_open() {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CANCELMODE};
        let owner = OWNER.load(std::sync::atomic::Ordering::SeqCst);
        if owner != 0 {
            let owner = HWND(owner as *mut _);
            // SAFETY: posting is allowed from any thread, and fails harmlessly
            // for a window that is gone.
            let posted = unsafe { PostMessageW(Some(owner), WM_CANCELMODE, WPARAM(0), LPARAM(0)) };
            if let Err(e) = posted {
                crate::dlog::log(&format!("tab menu: {e}"));
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Action {
    Color(Option<String>),
    Notifications(bool),
    Detach,
    Attach,
    Move { right: bool },
    Settings,
}

/// What the menu needs to know about its account.
pub struct Tab<'a> {
    pub id: &'a str,
    pub color: Option<&'a str>,
    pub notifications: bool,
    pub index: usize,
    pub count: usize,
    pub detached: bool,
    pub open: bool,
    /// Separate windows exist on Windows only.
    pub windows: bool,
    pub rtl: bool,
}

#[derive(Debug)]
pub struct Entry {
    pub id: String,
    pub label: Cow<'static, str>,
    pub enabled: bool,
    pub checked: bool,
}

pub struct Menu {
    pub colors: Vec<Entry>,
    pub items: Vec<Entry>,
}

/// An event id after `tabmenu:`: `<action>:<account id>`.
pub fn parse(event: &str) -> Option<(Action, &str)> {
    let (action, id) = event.split_once(':')?;
    let action = match action {
        "color-none" => Action::Color(None),
        "mute" => Action::Notifications(false),
        "unmute" => Action::Notifications(true),
        "detach" => Action::Detach,
        "attach" => Action::Attach,
        "left" => Action::Move { right: false },
        "right" => Action::Move { right: true },
        "settings" => Action::Settings,
        _ => {
            let hex = action.strip_prefix("color-")?;
            Action::Color(Some(accounts::parse_color(&format!("#{hex}"))?))
        }
    };
    (!id.is_empty()).then_some((action, id))
}

/// The order after moving `id` one place to the right or left on screen;
/// `None` when it is already at that end.
pub fn moved(ids: &[String], id: &str, right: bool, rtl: bool) -> Option<Vec<String>> {
    let at = ids.iter().position(|i| i == id)?;
    // Right to left, the next account in order is the one to the left.
    let to = if right != rtl {
        at + 1
    } else {
        at.checked_sub(1)?
    };
    (to < ids.len()).then(|| {
        let mut order = ids.to_vec();
        order.swap(at, to);
        order
    })
}

pub fn menu(tab: &Tab) -> Menu {
    let entry = |action: &str, label: Cow<'static, str>, enabled, checked| Entry {
        id: format!("tabmenu:{action}:{}", tab.id),
        label,
        enabled,
        checked,
    };
    // The accents of the colour themes (tint.js).
    let colors = [
        (None, tr("Sem cor")),
        (Some("1daa61"), tr("Verde")),
        (Some("2f8ae5"), tr("Azul")),
        (Some("a06be8"), tr("Roxo")),
        (Some("e05594"), tr("Rosa")),
        (Some("d9731a"), tr("Laranja")),
        (Some("768492"), tr("Cinza")),
    ]
    .into_iter()
    .map(|(hex, label)| {
        let current = tab.color.and_then(|c| c.strip_prefix('#')) == hex;
        let action = format!("color-{}", hex.unwrap_or("none"));
        entry(&action, label, true, current)
    })
    .collect();

    let mut items = vec![if tab.notifications {
        let label = tr("Silenciar notificações desta conta");
        entry("mute", label, true, false)
    } else {
        let label = tr("Reativar notificações desta conta");
        entry("unmute", label, true, false)
    }];
    if tab.windows {
        items.push(if tab.detached {
            entry("attach", tr("Reintegrar à janela"), true, false)
        } else {
            entry("detach", tr("Abrir em janela separada"), tab.open, false)
        });
    }
    let (first, last) = (tab.index == 0, tab.index + 1 >= tab.count);
    let (at_left, at_right) = if tab.rtl {
        (last, first)
    } else {
        (first, last)
    };
    items.push(entry("left", tr("Mover para a esquerda"), !at_left, false));
    items.push(entry("right", tr("Mover para a direita"), !at_right, false));
    items.push(entry("settings", tr("Configurações da conta"), true, false));
    Menu { colors, items }
}

fn build(app: &AppHandle, menu: &Menu) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let mut colors = SubmenuBuilder::new(app, tr("Cor"));
    for c in &menu.colors {
        let item = CheckMenuItemBuilder::with_id(&c.id, &c.label)
            .checked(c.checked)
            .build(app)?;
        colors = colors.item(&item);
    }
    let mut built = MenuBuilder::new(app).item(&colors.build()?).separator();
    for i in &menu.items {
        let item = MenuItemBuilder::with_id(&i.id, &i.label)
            .enabled(i.enabled)
            .build(app)?;
        built = built.item(&item);
    }
    built.build()
}

fn detached(app: &AppHandle, id: &str) -> bool {
    cfg!(windows)
        && app
            .get_webview(&accounts::window_label(id))
            .is_some_and(|v| v.window().label().starts_with("detached-"))
}

/// Show the menu of one tab at `x`, `y` of the shell. Async: a menu holds its
/// thread while open, which must not be the one that delivers the call.
#[tauri::command]
pub async fn account_tab_menu(
    window: Webview,
    app: AppHandle,
    id: String,
    x: f64,
    y: f64,
) -> Result<(), String> {
    if !window.label().starts_with("shell-") || !integration::trusted_local(&window) {
        return Err("forbidden".into());
    }
    crate::lock::require_unlocked(&app)?;
    if ![x, y].iter().all(|v| (0.0..=20_000.0).contains(v)) {
        return Err("invalid position".into());
    }
    let mut list = accounts::load(&app).accounts;
    list.sort_by_key(|a| a.order);
    let Some(index) = list.iter().position(|a| a.id == id) else {
        return Err(tr("Conta não encontrada").into());
    };
    let account = &list[index];
    let built = build(
        &app,
        &menu(&Tab {
            id: &account.id,
            color: account.color.as_deref(),
            notifications: account.notifications,
            index,
            count: list.len(),
            detached: detached(&app, &account.id),
            open: app
                .get_webview(&accounts::window_label(&account.id))
                .is_some(),
            windows: cfg!(windows),
            rtl: crate::i18n::current() == Lang::Ar,
        }),
    )
    .map_err(|e| e.to_string())?;
    *crate::lock::guard(&SHOWN) = Some(built.clone());
    #[cfg(windows)]
    if let Ok(owner) = window.window().hwnd() {
        OWNER.store(owner.0 as isize, std::sync::atomic::Ordering::SeqCst);
    }
    // Returns once the menu is closed.
    let shown = window
        .window()
        .popup_menu_at(&built, tauri::LogicalPosition::new(x, y));
    #[cfg(windows)]
    OWNER.store(0, std::sync::atomic::Ordering::SeqCst);
    shown.map_err(|e| e.to_string())
}

/// A choice from the menu (the tray's listener receives every menu event, and
/// has already refused it while locked). Off the main thread: detaching and
/// opening Settings wait for it.
pub fn on_event(app: &AppHandle, event: &str) {
    let Some((action, id)) = parse(event) else {
        return;
    };
    let (app, id) = (app.clone(), id.to_string());
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(e) = run(&app, action, &id) {
            crate::dlog::log(&format!("tab menu: {e}"));
        }
    });
}

fn run(app: &AppHandle, action: Action, id: &str) -> Result<(), String> {
    crate::lock::require_unlocked(app)?;
    if !accounts::load(app).accounts.iter().any(|a| a.id == id) {
        return Err("account not found".into());
    }
    match action {
        Action::Color(color) => commands::change_account_color(app, id, color.as_deref()),
        Action::Notifications(on) => commands::change_account_notifications(app, id, on),
        Action::Detach | Action::Attach => {
            #[cfg(windows)]
            {
                let _guard = accounts::lock_mutations();
                if action == Action::Detach {
                    crate::sessions::detach(app, id)?;
                } else {
                    crate::sessions::attach(app, id)?;
                }
                integration::broadcast(app);
            }
            Ok(())
        }
        Action::Move { right } => {
            let _guard = accounts::lock_mutations();
            let mut list = accounts::load(app).accounts;
            list.sort_by_key(|a| a.order);
            let ids: Vec<String> = list.into_iter().map(|a| a.id).collect();
            match moved(&ids, id, right, crate::i18n::current() == Lang::Ar) {
                Some(order) => integration::save_order(app, &order),
                None => Ok(()),
            }
        }
        Action::Settings => integration::open_panel(app, "main", true),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tab() -> Tab<'static> {
        Tab {
            id: "acct-2",
            color: None,
            notifications: true,
            index: 0,
            count: 3,
            detached: false,
            open: true,
            windows: true,
            rtl: false,
        }
    }

    fn actions(entries: &[Entry]) -> Vec<(Action, bool)> {
        entries
            .iter()
            .map(|e| {
                let (action, id) = parse(e.id.strip_prefix("tabmenu:").unwrap()).unwrap();
                assert_eq!(id, "acct-2");
                (action, e.enabled)
            })
            .collect()
    }

    #[test]
    fn every_item_names_its_action_and_account_and_none_removes_it() {
        assert_eq!(
            actions(&menu(&tab()).items),
            [
                (Action::Notifications(false), true),
                (Action::Detach, true),
                (Action::Move { right: false }, false),
                (Action::Move { right: true }, true),
                (Action::Settings, true),
            ]
        );
    }

    #[test]
    fn the_items_follow_the_account() {
        let items = actions(
            &menu(&Tab {
                notifications: false,
                index: 2,
                detached: true,
                ..tab()
            })
            .items,
        );
        assert_eq!(items[0].0, Action::Notifications(true));
        assert_eq!(items[1].0, Action::Attach);
        assert_eq!(items[2], (Action::Move { right: false }, true));
        assert_eq!(items[3], (Action::Move { right: true }, false));
        let closed = actions(
            &menu(&Tab {
                open: false,
                ..tab()
            })
            .items,
        );
        assert_eq!(closed[1], (Action::Detach, false));
        let other_os = actions(
            &menu(&Tab {
                windows: false,
                ..tab()
            })
            .items,
        );
        assert_eq!(other_os.len(), 4);
        // Right to left, the first tab is the rightmost one.
        let rtl = actions(&menu(&Tab { rtl: true, ..tab() }).items);
        assert_eq!(rtl[2], (Action::Move { right: false }, true));
        assert_eq!(rtl[3], (Action::Move { right: true }, false));
    }

    #[test]
    fn the_colours_are_valid_and_the_current_one_is_marked() {
        let colors = menu(&Tab {
            color: Some("#2f8ae5"),
            ..tab()
        })
        .colors;
        assert_eq!(colors.len(), 7);
        let marked: Vec<_> = colors.iter().filter(|c| c.checked).map(|c| &c.id).collect();
        assert_eq!(marked, ["tabmenu:color-2f8ae5:acct-2"]);
        for (action, _) in actions(&colors) {
            let Action::Color(color) = action else {
                panic!("{action:?}")
            };
            if let Some(color) = color {
                assert_eq!(crate::accounts::parse_color(&color), Some(color));
            }
        }
        assert!(menu(&tab()).colors[0].checked, "no colour comes first");
    }

    #[test]
    fn unknown_ids_are_not_actions() {
        for bad in [
            "",
            "remove:acct-2",
            "color-red:acct-2",
            "color-#12345:acct-2",
            "mute:",
            "mute",
        ] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn moving_follows_the_screen_and_stops_at_the_ends() {
        let ids: Vec<String> = ["a", "b", "c"].map(String::from).to_vec();
        assert_eq!(moved(&ids, "a", true, false).unwrap(), ["b", "a", "c"]);
        assert_eq!(moved(&ids, "c", false, false).unwrap(), ["a", "c", "b"]);
        assert_eq!(moved(&ids, "a", false, true).unwrap(), ["b", "a", "c"]);
        assert_eq!(moved(&ids, "a", false, false), None);
        assert_eq!(moved(&ids, "c", true, false), None);
        assert_eq!(moved(&ids, "x", true, false), None);
    }
}
