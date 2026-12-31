#[cfg(not(windows))]
use crate::accounts::ActiveAccount;
use crate::accounts::{self, UnreadMap};
use crate::applock::{self, AppLockConfig};
use crate::i18n::{tr, trf};
use crate::lock;
use crate::settings::Settings;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use tauri::Manager;

/// Account-management commands must NOT be reachable from a remote WhatsApp page.
/// Account windows carry the `wa-<id>` label; the trusted local `settings` window
/// does not. Tauri injects the calling `window`; the remote page cannot forge its
/// label. WhatsApp pages keep `notify`/`set_unread` (they need them) but are denied
/// every account-management command.
fn is_remote(window: &tauri::Webview) -> bool {
    is_remote_label(window.label()) || !crate::integration::trusted_local(window)
}

/// Pure predicate behind `is_remote`, broken out so it can be unit-tested without a
/// live `tauri::Webview`.
fn is_remote_label(label: &str) -> bool {
    label.starts_with("wa-")
}

/// `icon` is the sender's picture as a small base64 PNG (bridge.js), when
/// WhatsApp gave one and it could be loaded.
#[tauri::command(async)]
pub fn notify(
    window: tauri::Webview,
    app: tauri::AppHandle,
    title: String,
    body: String,
    icon: Option<String>,
    epoch: Option<u64>,
    id: Option<String>,
) {
    if crate::integration::remote(&window).is_err() {
        return;
    }
    // issue #3 diagnostics: confirm the command is actually reached from the
    // injected bridge. No message content is logged (PII).
    crate::dlog::log("commands::notify invoked");
    // The page's own handle for the notification (`n1`, `n2`...): nothing else.
    let id = id.filter(|i| {
        i.len() <= 16
            && i.strip_prefix('n')
                .is_some_and(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()))
    });
    crate::notify::from_page(
        &app,
        window.label(),
        &title,
        &body,
        icon.as_deref(),
        epoch,
        id.as_deref(),
    );
}

/// The sender's picture for a notification WebView2 raised itself (Windows
/// native path). bridge.js converts WhatsApp's `blob:`/`https:` icon to a small
/// PNG, which Rust cannot fetch, and sends it here; it is paired with the held
/// `NotificationReceived` toast by (webview, title, body). `icon: None` means
/// the page could not get one. Same origin rule as `notify`.
#[tauri::command(async)]
pub fn notification_icon(
    window: tauri::Webview,
    app: tauri::AppHandle,
    title: String,
    body: String,
    icon: Option<String>,
) {
    if crate::integration::remote(&window).is_err() {
        return;
    }
    let icon = icon.filter(|i| i.len() <= crate::native_icon::MAX_ICON_B64);
    #[cfg(windows)]
    crate::notify::native_icon_arrived(&app, window.label(), &title, &body, icon);
    #[cfg(not(windows))]
    let _ = (app, title, body, icon);
}

/// Diagnostic breadcrumb from the injected page script (bridge.js) into the same
/// file log as the Rust side, so a drag-drop failure can be traced end-to-end on a
/// build with no console. Allowed from the WhatsApp page; it only appends a short,
/// length-capped string we author in bridge.js — no page-controlled PII.
#[tauri::command]
pub fn dlog(msg: String) {
    let msg: String = msg.chars().take(300).collect();
    crate::dlog::log(&format!("js: {msg}"));
}

/// "Open" on the download toast (issue #21). The page names a download only by
/// the id we gave it; a program or installer is shown in its folder instead of
/// run (see downloads.rs).
#[tauri::command]
pub fn open_download(app: tauri::AppHandle, id: u64) -> Result<(), String> {
    lock::require_unlocked(&app)?;
    let path = app
        .state::<crate::downloads::Downloads>()
        .path(id)
        .ok_or_else(|| tr("Download não encontrado").into_owned())?;
    if crate::downloads::is_risky(&path) {
        crate::dlog::log("download: open refused for a program, revealing instead");
        crate::opener::reveal_file(&app, path);
    } else {
        crate::opener::open_file(&app, path);
    }
    Ok(())
}

/// "Preview" on the download toast: the file is shown in a window of our own
/// that the page cannot read (preview.rs). Only for the WhatsApp page.
#[tauri::command(async)]
pub fn preview_download(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: u64,
) -> Result<(), String> {
    crate::integration::remote(&window)?;
    lock::require_unlocked(&app)?;
    let path = app
        .state::<crate::downloads::Downloads>()
        .path(id)
        .ok_or_else(|| tr("Download não encontrado").into_owned())?;
    crate::preview::open(&app, path)
}

/// "Show in folder" on the download toast.
#[tauri::command]
pub fn reveal_download(app: tauri::AppHandle, id: u64) -> Result<(), String> {
    lock::require_unlocked(&app)?;
    let path = app
        .state::<crate::downloads::Downloads>()
        .path(id)
        .ok_or_else(|| tr("Download não encontrado").into_owned())?;
    crate::opener::reveal_file(&app, path);
    Ok(())
}

#[tauri::command(async)]
pub fn set_unread(
    window: tauri::Webview,
    app: tauri::AppHandle,
    title: String,
    settled: Option<bool>,
) {
    if crate::integration::remote(&window).is_err() {
        return;
    }
    let count = crate::unread::parse_unread(&title);
    // A menu-bar panel carries its account's own `wa-<id>` label, so the
    // count is attributed to that account.
    let Some(id) = accounts::id_from_label(window.label()) else {
        return;
    };

    // Update the per-account count and compute the aggregate, then drop all
    // UnreadMap guards BEFORE calling tray::rebuild_menu (which re-locks the map)
    // to avoid a deadlock.
    let (previous, total) = {
        let state = app.state::<UnreadMap>();
        let mut map = crate::lock::guard(&state);
        let previous = map.insert(id.to_string(), count);
        (previous, accounts::aggregate_unread(&map))
    };

    crate::tray::update_badge(&app, total);
    crate::tray::rebuild_menu(&app);
    if previous != Some(count) {
        let ui = app.clone();
        let _ = app.run_on_main_thread(move || crate::sessions::refresh_titles(&ui));
    }
    crate::integration::broadcast(&app);

    // A new unread chat while the window is in the background: make sure the
    // user hears about it even when WhatsApp raises its own notification where
    // whatRust can't see it (issue #3). Covered by a real notification, this
    // stays silent; see notify::unread_increased.
    let focused = account_in_front(&app, &window);
    if !cfg!(windows)
        && crate::notify::fallback_due(previous, count, focused, settled.unwrap_or(false))
    {
        crate::notify::unread_increased(&app, window.label(), count);
    }
}

/// Whether the account shown in `window` is the one the user is looking at:
/// its window is visible and focused, and in single-window mode it is also the
/// selected account. A dismissed menu-bar panel is a hidden window, so
/// `is_visible()` already rules it out.
pub(crate) fn account_in_front(app: &tauri::AppHandle, window: &tauri::Webview) -> bool {
    if crate::sessions::enabled() {
        crate::sessions::account_focused(app, window.label())
    } else {
        window.window().is_focused().unwrap_or(false)
            && window.window().is_visible().unwrap_or(false)
    }
}

#[derive(Debug, serde::Serialize)]
pub struct SettingsView {
    /// Flattened, so the UI reads the settings fields directly off the response.
    #[serde(flatten)]
    pub settings: Settings,
    /// The OS this build targets ("macos" | "linux" | "windows").
    /// The settings UI shows the platform-only rows only on macOS.
    pub platform: &'static str,
    /// Whether menu-bar-only mode works on this machine (macOS 14+; see
    /// `menubar::supported`). The UI disables the switch elsewhere rather
    /// than letting the user opt into a mode that would drop the session.
    pub menubar_supported: bool,
    /// The tiling window manager this Linux session runs (Hyprland, Sway,
    /// ...), shown next to the title-bar setting; `None` elsewhere.
    pub tiling_wm: Option<String>,
    /// Linux: this run renders in software (Settings → Rendering, or an old GPU).
    pub software_rendering: bool,
    /// Linux: the GPU is too old for WebKit's GPU compositor, so `auto` already
    /// renders in software.
    pub legacy_gpu: bool,
    /// The proxy URL the running webviews were created with (`""` = none). When
    /// it differs from the saved settings, a restart is pending.
    pub proxy_in_use: String,
    /// Whether the webview engine can proxy (false on macOS < 14).
    pub proxy_supported: bool,
    /// A stored setting that is only read at startup differs from this run's.
    pub restart_needed: bool,
    /// Running on battery (always false where the power source is not read).
    pub on_battery: bool,
    /// Whether this run actually hosts all accounts in one window (the saved
    /// `single_window` only applies after a restart).
    pub single_window_active: bool,
    /// Whether the single-window option is offered (not on Windows, where it is
    /// always on; not on macOS < 14, which stays single-account).
    pub single_window_supported: bool,
    /// Whether additional accounts can be added: macOS < 14 cannot give them an
    /// isolated WKWebsiteDataStore, so the Accounts add row is disabled there.
    pub accounts_supported: bool,
}

#[tauri::command]
pub fn get_settings(window: tauri::Webview, app: tauri::AppHandle) -> Result<SettingsView, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let settings = crate::settings::load(&app);
    let single_window_supported =
        !cfg!(windows) && crate::window::ensure_isolation_supported().is_ok();
    let restart_needed = crate::settings::startup().is_some_and(|start| {
        crate::settings::restart_needed(
            start,
            &settings,
            &crate::proxy::in_use(),
            cfg!(target_os = "linux"),
            single_window_supported.then(crate::sessions::enabled),
            cfg!(target_os = "macos") && crate::menubar::supported(),
        )
    });
    Ok(SettingsView {
        settings,
        restart_needed,
        platform: std::env::consts::OS,
        menubar_supported: crate::menubar::supported(),
        tiling_wm: crate::decorations::tiling_wm(),
        #[cfg(target_os = "linux")]
        software_rendering: crate::gpu::software_rendering_active(),
        #[cfg(not(target_os = "linux"))]
        software_rendering: false,
        #[cfg(target_os = "linux")]
        legacy_gpu: crate::gpu::legacy_gpu_detected(),
        #[cfg(not(target_os = "linux"))]
        legacy_gpu: false,
        proxy_in_use: crate::proxy::in_use(),
        proxy_supported: crate::proxy::engine_supported(),
        on_battery: crate::lite::on_battery(),
        single_window_active: crate::sessions::enabled(),
        single_window_supported,
        accounts_supported: crate::window::ensure_isolation_supported().is_ok(),
    })
}

#[tauri::command]
pub fn set_settings(
    window: tauri::Webview,
    app: tauri::AppHandle,
    settings: Settings,
) -> Result<Option<String>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let mut settings = settings.sanitized();
    let stored = crate::settings::load(&app);
    // A newly chosen download folder must work now. An unchanged one is not
    // re-checked: if it has since gone away, downloads fall back to Downloads
    // (see downloads::configured_dir) and other settings must still save.
    if settings.download_dir != stored.download_dir {
        if let Some(dir) = &settings.download_dir {
            crate::downloads::validate_dir(std::path::Path::new(dir))?;
        }
    }
    if settings.notification_sound_file != stored.notification_sound_file {
        if let Some(file) = &settings.notification_sound_file {
            if !crate::sound::usable(std::path::Path::new(file)) {
                return Err(tr("Esse arquivo de som não pode ser usado.").into());
            }
        }
    }
    // The icon is only switched through choose_app_icon / reset_app_icon, and
    // the pause only from the tray.
    settings.custom_icon = stored.custom_icon;
    settings.notify_paused_until = stored.notify_paused_until;
    // main.js tells a refused proxy from other failures by this prefix.
    crate::proxy::validate(&mut settings).map_err(|e| format!("proxy: {e}"))?;
    crate::settings::save(&app, &settings).map_err(|e| e.to_string())?;
    Ok(crate::settings::apply(&app, &settings))
}

/// A whatRust settings backup: preferences (with scenes and saved replies) and
/// the account list (names, order and colours). Never logins, chats or the
/// app-lock password.
#[derive(Serialize, serde::Deserialize)]
struct Backup {
    app: String,
    format: u32,
    #[serde(default = "legacy_backup_schema_version")]
    schema_version: u32,
    #[serde(default)]
    app_version: String,
    settings: Settings,
    accounts: Vec<BackupAccount>,
    #[serde(default)]
    startup_account: Option<String>,
}
#[derive(Serialize, serde::Deserialize)]
struct BackupAccount {
    id: String,
    name: String,
    order: u32,
    #[serde(default, deserialize_with = "accounts::lenient_color")]
    color: Option<String>,
    #[serde(default)]
    keep_awake: bool,
}
fn backup_accounts(f: &accounts::AccountsFile) -> Vec<BackupAccount> {
    f.accounts
        .iter()
        .map(|a| BackupAccount {
            id: a.id.clone(),
            name: a.name.clone(),
            order: a.order,
            color: a.color.clone(),
            keep_awake: a.keep_awake,
        })
        .collect()
}

const BACKUP_APP: &str = "Wastaw";
/// Room for every saved reply at full length, even in characters JSON escapes.
const BACKUP_MAX_BYTES: u64 = 4 << 20;
const ACCOUNT_NAME_MAX: usize = 64;
/// Current backup schema. Backups from before the field existed are schema 1;
/// a backup newer than this could carry keys this build cannot understand.
const BACKUP_SCHEMA_VERSION: u32 = 4;
/// The first schema that carries scenes and saved replies.
const BACKUP_SCHEMA_SCENES: u32 = 3;
/// The first schema that carries the capture and sensitive-data switches.
const BACKUP_SCHEMA_PRIVACY: u32 = 4;

fn legacy_backup_schema_version() -> u32 {
    1
}

/// Result of a successful restore, so the settings UI can show what changed.
#[derive(Debug, Serialize)]
pub struct ImportOutcome {
    /// Accounts created by the backup (they need a QR login after a restart).
    pub added: usize,
    /// Settings that were skipped or reset because this version/OS cannot
    /// honour them. Empty when the backup applied as-is.
    pub warnings: Vec<String>,
}

/// Reset options that only work on the OS/version that wrote the backup.
fn sanitize_backup_settings(mut settings: Settings, warnings: &mut Vec<String>) -> Settings {
    #[cfg(not(target_os = "macos"))]
    {
        let mac_only = settings.menubar_only || settings.hide_dock_icon || !settings.menu_bar_icon;
        if mac_only {
            settings.menubar_only = false;
            settings.hide_dock_icon = false;
            settings.menu_bar_icon = true;
            warnings.push(tr("Opções exclusivas do macOS foram ignoradas neste sistema.").into());
        }
    }
    #[cfg(target_os = "macos")]
    if settings.menubar_only && !crate::menubar::supported() {
        settings.menubar_only = false;
        warnings.push(
            tr("O modo somente barra de menus exige macOS 14 ou superior e foi desativado.").into(),
        );
    }
    if settings.single_window && crate::window::ensure_isolation_supported().is_err() {
        settings.single_window = false;
        warnings
            .push(tr("O modo de janela única exige macOS 14 ou superior e foi desativado.").into());
    }
    if settings.proxy_mode != crate::proxy::MODE_OFF && !crate::proxy::engine_supported() {
        settings.proxy_mode = crate::proxy::MODE_OFF.into();
        warnings.push(
            tr("O proxy exige macOS 14 (Sonoma) ou superior e foi desativado no backup restaurado.")
                .into(),
        );
    }
    settings
}

/// Save settings + account list to a JSON file the user picks. `false` = cancelled.
#[tauri::command]
pub async fn export_backup(window: tauri::Webview, app: tauri::AppHandle) -> Result<bool, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let f = accounts::load(&app);
    let backup = Backup {
        app: BACKUP_APP.into(),
        format: 1,
        schema_version: BACKUP_SCHEMA_VERSION,
        app_version: env!("CARGO_PKG_VERSION").into(),
        settings: crate::settings::load(&app),
        accounts: backup_accounts(&f),
        startup_account: f.startup_account.clone(),
    };
    use tauri_plugin_dialog::DialogExt;
    let Some(path) = app
        .dialog()
        .file()
        .set_title(tr("Salvar backup do Wastaw"))
        .add_filter("JSON", &["json"])
        .set_file_name("wastaw-backup.json")
        .set_parent(&window.window())
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    let json = serde_json::to_vec_pretty(&backup).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Apply a backup to `stored` settings and `f`: returns the settings to save,
/// how many accounts were added and any settings that had to be skipped.
/// Existing accounts (same id) are renamed and reordered; others are added with
/// a fresh profile (they need a QR login).
fn merge_backup(
    backup: Backup,
    stored: &Settings,
    f: &mut accounts::AccountsFile,
) -> Result<(Settings, usize, Vec<String>), String> {
    if backup.app != BACKUP_APP || backup.format != 1 {
        return Err(tr("Este arquivo não é um backup do Wastaw.").into());
    }
    if backup.schema_version > BACKUP_SCHEMA_VERSION {
        return Err(tr(
            "Este backup foi criado por uma versão mais nova do Wastaw. Atualize o aplicativo e tente novamente.",
        )
        .into());
    }
    let mut warnings = Vec::new();
    if backup.schema_version < BACKUP_SCHEMA_VERSION {
        warnings.push(
            tr("O backup foi criado por uma versão anterior do Wastaw; configurações ausentes receberam os padrões atuais.")
                .into(),
        );
    }
    let mut settings = sanitize_backup_settings(backup.settings, &mut warnings).sanitized();
    // Machine-specific: keep this computer's icon, download folder and pause.
    settings.custom_icon = stored.custom_icon;
    settings.notify_paused_until = stored.notify_paused_until;
    settings.download_dir = stored.download_dir.clone();
    settings.notification_sound_file = stored.notification_sound_file.clone();
    let mut list = backup.accounts;
    list.sort_by_key(|a| a.order);
    // Multiple accounts need macOS 14+ (data_store_identifier). On an older Mac
    // keep the restored preferences but skip accounts this machine cannot add.
    let can_add_accounts = crate::window::ensure_isolation_supported().is_ok();
    let mut skipped_accounts = false;
    let mut order: Vec<String> = Vec::new();
    let mut added = 0;
    // Only accounts that were here before count as "the same account": an id
    // just handed to an added one must not be matched again.
    let existing: HashSet<String> = f.accounts.iter().map(|a| a.id.clone()).collect();
    // Id in the backup to id on this computer.
    let mut ids: HashMap<String, String> = HashMap::new();
    for a in list {
        let name: String = a.name.trim().chars().take(ACCOUNT_NAME_MAX).collect();
        if name.is_empty() {
            continue;
        }
        let id = if existing.contains(&a.id) {
            accounts::rename(f, &a.id, &name)?;
            a.id.clone()
        } else if can_add_accounts {
            added += 1;
            accounts::add(f, &name).id
        } else {
            if !skipped_accounts {
                skipped_accounts = true;
                warnings.push(
                    tr("Contas novas foram ignoradas: várias contas exigem macOS 14 ou superior.")
                        .into(),
                );
            }
            continue;
        };
        if let Some(color) = a.color.as_deref().and_then(accounts::parse_color) {
            accounts::set_color(f, &id, Some(&color))?;
        }
        if a.keep_awake {
            accounts::set_keep_awake(f, &id, true)?;
        }
        ids.insert(a.id, id.clone());
        if !order.contains(&id) {
            order.push(id);
        }
    }
    // Accounts only on this computer keep their place after the restored ones.
    for a in &f.accounts {
        if !order.contains(&a.id) {
            order.push(a.id.clone());
        }
    }
    accounts::reorder(f, &order)?;
    // Scenes name accounts by id: follow them to the ids they have here.
    for mode in &mut settings.modes {
        mode.muted = mode
            .muted
            .iter()
            .filter_map(|id| ids.get(id).cloned())
            .collect();
    }
    // An older backup says nothing about scenes and replies: keep the ones here
    // instead of reading "absent" as "none".
    if backup.schema_version < BACKUP_SCHEMA_SCENES {
        settings.modes = stored.modes.clone();
        settings.replies = stored.replies.clone();
    }
    // Nor may it switch a protection off without saying so.
    if backup.schema_version < BACKUP_SCHEMA_PRIVACY {
        settings.block_capture = stored.block_capture;
        settings.warn_sensitive = stored.warn_sensitive;
    }
    if let Some(id) = backup.startup_account.and_then(|id| ids.remove(&id)) {
        accounts::set_startup_account(f, &id)?;
    }
    Ok((settings, added, warnings))
}

/// Restore a backup file the user picks. Returns `None` if cancelled, else what
/// was applied so the UI can report skipped settings and added accounts.
#[tauri::command]
pub async fn import_backup(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Option<ImportOutcome>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    use tauri_plugin_dialog::DialogExt;
    let Some(path) = app
        .dialog()
        .file()
        .set_title(tr("Restaurar backup do Wastaw"))
        .add_filter("JSON", &["json"])
        .set_parent(&window.window())
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    let not_backup = || tr("Este arquivo não é um backup do Wastaw.").into_owned();
    if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > BACKUP_MAX_BYTES {
        return Err(not_backup());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let backup: Backup = serde_json::from_slice(&bytes).map_err(|_| not_backup())?;
    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(&app);
    let (mut settings, added, warnings) =
        merge_backup(backup, &crate::settings::load(&app), &mut f)?;
    if added > 0 {
        crate::window::ensure_isolation_supported()?;
    }
    crate::proxy::validate(&mut settings)?;
    accounts::save(&app, &f).map_err(|e| e.to_string())?;
    crate::settings::save(&app, &settings).map_err(|e| e.to_string())?;
    // Window, menu and shortcut changes belong on the UI thread (set_settings
    // runs there as a sync command); this command is async for the dialog.
    let ui = app.clone();
    app.run_on_main_thread(move || {
        crate::settings::apply(&ui, &settings);
        crate::tray::rebuild_menu(&ui);
    })
    .map_err(|e| e.to_string())?;
    Ok(Some(ImportOutcome { added, warnings }))
}

/// Relaunch the app (the proxy applies when webviews are created). Local
/// settings window only, and not while locked.
#[tauri::command]
pub fn restart_app(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    // Use request_restart() instead of restart(): synchronous commands run on
    // the main thread, where restart() skips RunEvent::ExitRequested / Exit and
    // spawns the new process while single-instance's Windows mutex is still held.
    app.request_restart();
    Ok(())
}

/// Everything Settings → Updates shows. Local settings window only, and not while locked.
#[tauri::command]
pub fn get_update_status(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<serde_json::Value, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    Ok(crate::update_service::status_json(&app))
}

/// "Check now": answers at once, the result arrives as a status event.
#[tauri::command]
pub fn check_for_updates(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::update_service::check_now(&app);
    Ok(())
}

/// "Download and install" / "Restart and install".
#[tauri::command]
pub fn install_update(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::update_service::install_now(&app);
    Ok(())
}

/// "Restart now" after an update replaced the app in place.
#[tauri::command]
pub fn restart_to_update(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::update_service::restart(&app)
}

/// Open the release page of the newest version in the browser (the address
/// is never taken from the page).
#[tauri::command]
pub fn open_release_page(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    if let Some(url) = crate::update_service::release_page_url(&app) {
        crate::opener::open_url(&app, url);
    }
    Ok(())
}

/// Issues shown by Settings → Problems. `refresh` bypasses the in-memory cache;
/// otherwise the first call for a tab fetches and later calls reuse the result.
/// A read-only GitHub request, never a background poll.
#[tauri::command]
pub fn get_issues(
    window: tauri::Webview,
    app: tauri::AppHandle,
    state: String,
    refresh: bool,
) -> Result<Vec<crate::issues::Issue>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::issues::list(&app, &state, refresh)
}

/// Open an issue from the list. The address is built here from the number, so
/// the page can never make the app open an arbitrary site.
#[tauri::command]
pub fn open_issue(
    window: tauri::Webview,
    app: tauri::AppHandle,
    number: u64,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let url = crate::issues::issue_url(number)?;
    crate::opener::open_url(&app, url);
    Ok(())
}

/// Open GitHub's new-issue form with the title, body and labels prefilled. The
/// user confirms there; whatRust never handles a GitHub token.
#[tauri::command]
pub fn open_new_issue(
    window: tauri::Webview,
    app: tauri::AppHandle,
    title: String,
    body: String,
    labels: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let url = crate::issues::new_issue_url(&title, &body, &labels)?;
    crate::opener::open_url(&app, url);
    Ok(())
}

/// Ask for a download folder with the system's folder picker. Returns the
/// chosen path (already checked as writable), or `None` if cancelled. The UI
/// saves it with the other settings. In the Flatpak the picker is the
/// xdg-desktop-portal one, so the folder is exported into the sandbox.
#[tauri::command]
pub async fn pick_download_dir(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Option<String>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    pick_folder(&window, &app)
}

/// The system's folder picker, opened at Downloads; the choice must be writable.
fn pick_folder(window: &tauri::Webview, app: &tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app.dialog().file().set_title(tr("Pasta de downloads"));
    if let Some(dir) = app.path().download_dir().ok().filter(|d| d.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    let Some(picked) = dialog.set_parent(&window.window()).blocking_pick_folder() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    crate::downloads::validate_dir(&path)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

fn save_account_download_dir(
    app: &tauri::AppHandle,
    id: &str,
    dir: Option<String>,
) -> Result<(), String> {
    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(app);
    accounts::set_download_dir(&mut f, id, dir)?;
    accounts::save(app, &f).map_err(|e| e.to_string())
}

/// Ask for one account's own download folder and save it; `None` if cancelled.
#[tauri::command]
pub async fn pick_account_download_dir(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
) -> Result<Option<String>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let Some(dir) = pick_folder(&window, &app)? else {
        return Ok(None);
    };
    save_account_download_dir(&app, &id, Some(dir.clone()))?;
    Ok(Some(dir))
}

#[tauri::command]
pub fn clear_account_download_dir(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    save_account_download_dir(&app, &id, None)
}

/// A reply reminder for the calling account. The page can add one but never read
/// the list.
#[tauri::command(async)]
pub fn add_reminder(
    window: tauri::Webview,
    app: tauri::AppHandle,
    note: String,
    when: String,
) -> Result<(), String> {
    crate::integration::remote(&window)?;
    lock::require_unlocked(&app)?;
    let id = accounts::id_from_label(window.label()).ok_or("forbidden")?;
    crate::reminders::add(&app, id, &note, &when)
}

/// A reminder as Settings lists it: the account by name.
#[derive(Serialize)]
pub struct ReminderView {
    id: u64,
    account: String,
    note: String,
    due: i64,
    shown: bool,
}

fn reminder_views(
    list: Vec<crate::reminders::Reminder>,
    f: &accounts::AccountsFile,
) -> Vec<ReminderView> {
    list.into_iter()
        .map(|r| ReminderView {
            id: r.id,
            account: f
                .accounts
                .iter()
                .find(|a| a.id == r.account)
                .map_or(r.account, |a| a.name.clone()),
            note: r.note,
            due: r.due,
            shown: r.shown_at.is_some(),
        })
        .collect()
}

#[tauri::command(async)]
pub fn list_reminders(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Vec<ReminderView>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    Ok(reminder_views(
        crate::reminders::list(&app),
        &accounts::load(&app),
    ))
}

#[tauri::command(async)]
pub fn delete_reminder(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: u64,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::reminders::delete(&app, id)
}

/// Ask for a notification sound file (Windows). Returns the chosen path, or
/// `None` if cancelled, and plays it once so the choice can be heard. The UI
/// saves it with the other settings.
#[tauri::command]
pub async fn pick_notification_sound(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Option<String>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app
        .dialog()
        .file()
        .set_title(tr("Som do aviso"))
        .add_filter(tr("Áudio"), crate::sound::EXTENSIONS);
    let stored = crate::settings::load(&app);
    if let Some(dir) = stored
        .notification_sound_file
        .as_deref()
        .and_then(|f| std::path::Path::new(f).parent())
        .filter(|d| d.is_dir())
    {
        dialog = dialog.set_directory(dir);
    }
    let Some(picked) = dialog.set_parent(&window.window()).blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    if !crate::sound::usable(&path) {
        return Err(tr("Esse arquivo de som não pode ser usado.").into());
    }
    let path = path.to_string_lossy().into_owned();
    crate::sound::play(&path, stored.notification_volume);
    Ok(Some(path))
}

/// Pick a PNG, validate it, keep a copy and use it as the app icon.
/// `false` means the picker was cancelled.
#[tauri::command]
pub async fn choose_app_icon(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<bool, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    use tauri_plugin_dialog::DialogExt;
    let Some(picked) = app
        .dialog()
        .file()
        .set_title(tr("Ícone do aplicativo"))
        .add_filter("PNG", &["png"])
        .set_parent(&window.window())
        .blocking_pick_file()
    else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    // Refuse before reading a huge file into memory.
    let len = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if len > crate::appicon::MAX_BYTES as u64 {
        return Err(tr("A imagem tem mais de 5 MB.").into_owned());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    crate::appicon::set_custom(&app, &bytes)?;
    let mut s = crate::settings::load(&app);
    s.custom_icon = true;
    crate::settings::save(&app, &s).map_err(|e| e.to_string())?;
    crate::appicon::apply(&app, true, true);
    Ok(true)
}

/// Store a profile photo for an account. The settings page sends a small square
/// PNG it made from the user's PNG/JPEG; it is validated again here.
#[tauri::command]
pub fn set_account_photo(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
    png: Vec<u8>,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let _guard = accounts::lock_mutations();
    if !accounts::load(&app).accounts.iter().any(|a| a.id == id) {
        return Err("unknown account".into());
    }
    crate::accountphoto::set(&app, &id, &png)?;
    crate::appicon::apply_account(&app, &id);
    Ok(())
}

#[tauri::command]
pub fn remove_account_photo(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::accountphoto::clear(&app, &id);
    crate::appicon::apply_account(&app, &id);
    Ok(())
}

/// Open `https://github.com/<login>` in the browser (About page credits). The
/// address is built here from a validated login, never taken from the page.
#[tauri::command]
pub fn open_contributor(
    window: tauri::Webview,
    app: tauri::AppHandle,
    login: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let valid = !login.is_empty()
        && login.len() <= 39
        && login.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !valid {
        return Err("invalid login".into());
    }
    let url =
        tauri::Url::parse(&format!("https://github.com/{login}")).map_err(|e| e.to_string())?;
    crate::opener::open_url(&app, url);
    Ok(())
}

/// Go back to the built-in icon and delete the stored copy.
#[tauri::command]
pub fn reset_app_icon(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let mut s = crate::settings::load(&app);
    s.custom_icon = false;
    crate::settings::save(&app, &s).map_err(|e| e.to_string())?;
    crate::appicon::apply(&app, false, true);
    crate::appicon::clear_custom(&app);
    Ok(())
}

// Commands that build a window are `async`. Tauri runs a synchronous command
// inside WebView2's IPC callback, and creating another WebView2 there deadlocks
// on Windows (wry#583); an async command runs on the async runtime instead.
// Keep every window-creating command async.
#[tauri::command]
pub async fn open_settings(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::window::open_settings_window(&app);
    Ok(())
}

// ---------------------------------------------------------------------------
// Account-management commands (local-only).
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct AccountView {
    pub id: String,
    pub name: String,
    pub order: u32,
    pub unread: u32,
    pub open: bool,
    pub is_default: bool,
    pub detached: bool,
    /// Profile photo as a `data:` URL, when the user picked one.
    pub photo: Option<String>,
    /// Whether this account may raise OS notifications and play alert tones.
    pub notifications: bool,
    /// Never put to sleep.
    pub keep_awake: bool,
    /// Put to sleep: no messages until it is opened.
    pub asleep: bool,
    pub color: Option<String>,
    /// The account's own download folder; only the settings window sees it.
    pub download_dir: Option<String>,
}

#[derive(Serialize)]
pub struct PaletteAccount {
    id: String,
    name: String,
    unread: u32,
    color: Option<String>,
    current: bool,
}

#[derive(Serialize)]
pub struct PaletteMode {
    id: String,
    name: String,
}

/// Everything the quick palette lists.
#[derive(Serialize)]
pub struct PaletteState {
    accounts: Vec<PaletteAccount>,
    modes: Vec<PaletteMode>,
    active_mode: Option<String>,
    replies: Vec<crate::modes::Reply>,
}

fn palette(
    accounts: Vec<AccountView>,
    current: Option<&str>,
    settings: Settings,
    active_mode: Option<String>,
) -> PaletteState {
    PaletteState {
        accounts: accounts
            .into_iter()
            .map(|a| PaletteAccount {
                current: current == Some(a.id.as_str()),
                id: a.id,
                name: a.name,
                unread: a.unread,
                color: a.color,
            })
            .collect(),
        modes: settings
            .modes
            .into_iter()
            .map(|m| PaletteMode {
                id: m.id,
                name: m.name,
            })
            .collect(),
        active_mode,
        replies: settings.replies,
    }
}

fn account_views(app: &tauri::AppHandle) -> Vec<AccountView> {
    let f = accounts::load(app);
    let map = app.state::<UnreadMap>();
    let map = crate::lock::guard(&map);
    let mut views: Vec<AccountView> = f
        .accounts
        .iter()
        .map(|a| AccountView {
            id: a.id.clone(),
            name: a.name.clone(),
            order: a.order,
            unread: crate::unread::visible(map.get(&a.id).copied().unwrap_or(0)),
            open: app.get_webview(&accounts::window_label(&a.id)).is_some(),
            detached: cfg!(windows)
                && app
                    .get_webview(&accounts::window_label(&a.id))
                    .is_some_and(|v| v.window().label().starts_with("detached-")),
            is_default: accounts::startup_account(&f).is_some_and(|startup| startup.id == a.id),
            photo: crate::accountphoto::data_url(app, &a.id),
            notifications: a.notifications,
            keep_awake: a.keep_awake,
            asleep: crate::sessions::asleep(app, &a.id),
            color: a.color.clone(),
            download_dir: a.download_dir.clone(),
        })
        .collect();
    views.sort_by_key(|v| v.order);
    views
}

/// Small account list for the WhatsApp-window switcher. Remote windows may only
/// read display data and request focusing one configured account.
#[derive(Debug, Clone, Serialize)]
pub struct SwitcherAccount {
    pub id: String,
    pub name: String,
    pub unread: u32,
}

#[tauri::command]
pub fn switcher_accounts(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Vec<SwitcherAccount>, String> {
    crate::integration::remote(&window)?;
    lock::require_unlocked(&app)?;
    Ok(account_views(&app)
        .into_iter()
        .map(|account| SwitcherAccount {
            id: account.id,
            name: account.name,
            unread: account.unread,
        })
        .collect())
}

/// The quick palette's lists. Saved replies reach the WhatsApp page only here,
/// when the palette is opened, and never while locked.
#[tauri::command(async)]
pub fn palette_state(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<PaletteState, String> {
    crate::integration::remote(&window)?;
    lock::require_unlocked(&app)?;
    Ok(palette(
        account_views(&app),
        accounts::id_from_label(window.label()),
        crate::settings::load(&app),
        crate::modes::active(&app).map(|m| m.id),
    ))
}

/// Switch scenes from the quick palette or Settings; `None` turns them off.
/// Async: a locking scene builds the lock window.
#[tauri::command]
pub async fn set_mode(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: Option<String>,
) -> Result<(), String> {
    if is_remote_label(window.label()) {
        crate::integration::remote(&window)?;
    } else if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    crate::modes::set(&app, id.as_deref())
}

#[tauri::command]
pub fn active_mode(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Option<String>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    Ok(crate::modes::active(&app).map(|m| m.id))
}

/// The account's own colour; `None` goes back to the automatic one.
#[tauri::command]
pub async fn set_account_color(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
    color: Option<String>,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    change_account_color(&app, &id, color.as_deref())
}

/// Shared by Settings and the tab menu; the caller has checked the lock.
pub(crate) fn change_account_color(
    app: &tauri::AppHandle,
    id: &str,
    color: Option<&str>,
) -> Result<(), String> {
    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(app);
    accounts::set_color(&mut f, id, color)?;
    accounts::save(app, &f).map_err(|e| e.to_string())?;
    let ui = app.clone();
    let _ = app.run_on_main_thread(move || crate::sessions::refresh_titles(&ui));
    crate::integration::broadcast(app);
    Ok(())
}

/// Zoom shortcuts from the WhatsApp page (Ctrl/Cmd +/-/0, Ctrl+wheel): step the
/// shared display zoom, persist it and apply it to every account webview. The
/// page only names the action; the new level is computed from the saved value,
/// so a burst of requests cannot drift or leave the range.
#[tauri::command]
pub fn zoom_step(
    window: tauri::Webview,
    app: tauri::AppHandle,
    action: String,
) -> Result<f64, String> {
    crate::integration::remote(&window)?;
    lock::require_unlocked(&app)?;
    let action = crate::settings::ZoomAction::parse(&action).ok_or("bad action")?;
    static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _g = lock::guard(&SERIAL);
    let mut s = crate::settings::load(&app);
    let zoom = crate::settings::step_zoom(s.zoom, action);
    if zoom != s.zoom {
        s.zoom = zoom;
        crate::settings::save(&app, &s).map_err(|e| e.to_string())?;
    }
    crate::window::apply_zoom_all(&app, zoom);
    Ok(zoom)
}

#[tauri::command]
pub async fn switch_account(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    crate::integration::remote(&window)?;
    lock::require_unlocked(&app)?;
    let _guard = accounts::lock_mutations();
    let f = accounts::load(&app);
    let Some(acct) = f.accounts.iter().find(|a| a.id == id) else {
        return Err(tr("Conta não encontrada").into());
    };
    if app.get_webview(&accounts::window_label(&acct.id)).is_none() {
        crate::window::open_account_window(&app, acct, false).map_err(|e| e.to_string())?;
    }
    crate::window::show_account(&app, &accounts::window_label(&acct.id));
    #[cfg(not(windows))]
    if let Some(active) = app.try_state::<ActiveAccount>() {
        *crate::lock::guard(&active) = accounts::window_label(&acct.id);
    }
    Ok(())
}

#[tauri::command]
pub fn list_accounts(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<Vec<AccountView>, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    Ok(account_views(&app))
}

#[tauri::command]
pub fn set_default_account(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(&app);
    accounts::set_startup_account(&mut f, &id)?;
    accounts::save(&app, &f).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_account(
    window: tauri::Webview,
    app: tauri::AppHandle,
    name: String,
) -> Result<AccountView, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    // macOS < 14 cannot isolate additional accounts (no data_store_identifier).
    crate::window::ensure_isolation_supported()?;

    let name = name.trim();
    if name.is_empty() {
        return Err("Informe um nome para a conta.".into());
    }

    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(&app);
    let acct = accounts::add(&mut f, name);
    accounts::save(&app, &f).map_err(|e| e.to_string())?;

    // In menu-bar-only mode the window is created hidden and presented as a
    // panel right after, so no full-size window flashes.
    let start_hidden = crate::menubar::enabled(&app);
    if let Err(e) = crate::window::open_account_window(&app, &acct, start_hidden) {
        // Don't leave an account behind that never got a window. The sequence
        // number stays consumed, so a retry gets a fresh profile id.
        f.accounts.retain(|a| a.id != acct.id);
        accounts::save(&app, &f).map_err(|rollback| {
            trf(
                "{0}; e não foi possível restaurar a conta: {1}",
                &[&e, &rollback],
            )
        })?;
        return Err(e.to_string());
    }
    crate::tray::rebuild_menu(&app);
    crate::integration::broadcast(&app);
    // Opens the new account as a panel: also how the user reaches its QR login.
    #[cfg(target_os = "macos")]
    if start_hidden {
        crate::window::show_account(&app, &accounts::window_label(&acct.id));
    }

    let is_default = accounts::startup_account(&f).is_some_and(|startup| startup.id == acct.id);
    Ok(AccountView {
        id: acct.id,
        name: acct.name,
        order: acct.order,
        unread: 0,
        open: true,
        is_default,
        detached: false,
        photo: None,
        notifications: true,
        keep_awake: false,
        asleep: false,
        color: None,
        download_dir: None,
    })
}

#[tauri::command]
pub async fn remove_account(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;

    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(&app);
    let removed = accounts::remove(&mut f, &id)?;
    accounts::save(&app, &f).map_err(|e| e.to_string())?;
    // First: closing the window below can fail, and the notes must go anyway.
    if crate::reminders::remove_account(&app, &removed.id).is_err() {
        crate::dlog::log("reminders: could not remove a deleted account's reminders");
    }

    // Close the window if open.
    if let Some(_w) = app.get_webview(&accounts::window_label(&removed.id)) {
        let _ = _w.clear_all_browsing_data();
        #[cfg(windows)]
        crate::sessions::remove_view(&app, &removed.id).map_err(|e| e.to_string())?;
        #[cfg(not(windows))]
        {
            if crate::sessions::enabled() {
                crate::sessions::remove_view(&app, &removed.id).map_err(|e| e.to_string())?;
            } else {
                let _ = _w.close();
            }
        }
    }
    // Drop the per-account unread count.
    {
        let state = app.state::<UnreadMap>();
        let mut map = crate::lock::guard(&state);
        map.remove(&removed.id);
    }
    accounts::delete_profile(&app, &removed.id);
    crate::accountphoto::clear(&app, &removed.id);

    // If the removed account was the active one, point at a surviving account
    // so toggle/show don't target a window that no longer exists. (On Windows
    // the active view is tracked by sessions.rs instead.)
    #[cfg(not(windows))]
    if let (false, Some(active)) = (crate::sessions::enabled(), app.try_state::<ActiveAccount>()) {
        let mut label = active.lock().unwrap_or_else(|e| e.into_inner());
        if *label == accounts::window_label(&removed.id) {
            if let Some(next) = accounts::startup_account(&f) {
                *label = accounts::window_label(&next.id);
            }
        }
    }

    // Recompute the aggregate badge and the menu.
    let total = {
        let state = app.state::<UnreadMap>();
        let map = crate::lock::guard(&state);
        accounts::aggregate_unread(&map)
    };
    crate::tray::update_badge(&app, total);
    crate::tray::rebuild_menu(&app);
    crate::integration::broadcast(&app);
    Ok(())
}

/// Per-account notifications switch (issues #118, #103). Off: no OS
/// notification and no WhatsApp alert tone from that account. Its unread count
/// still shows.
#[tauri::command]
pub async fn set_account_notifications(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
    on: bool,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    change_account_notifications(&app, &id, on)
}

/// Shared by Settings and the tab menu; the caller has checked the lock.
pub(crate) fn change_account_notifications(
    app: &tauri::AppHandle,
    id: &str,
    on: bool,
) -> Result<(), String> {
    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(app);
    accounts::set_notifications(&mut f, id, on)?;
    accounts::save(app, &f).map_err(|e| e.to_string())?;
    crate::window::apply_notification_sound(app, &crate::settings::load(app));
    crate::integration::broadcast(app);
    Ok(())
}

/// Exempt an account from "Sleep unused accounts".
#[tauri::command]
pub async fn set_account_keep_awake(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
    on: bool,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(&app);
    accounts::set_keep_awake(&mut f, &id, on)?;
    accounts::save(&app, &f).map_err(|e| e.to_string())?;
    let account = f.accounts.into_iter().find(|a| a.id == id);
    if let Some(account) = account.filter(|a| a.keep_awake) {
        let ui = app.clone();
        let _ = app.run_on_main_thread(move || crate::sessions::wake(&ui, &account));
    }
    Ok(())
}

#[tauri::command]
pub async fn rename_account(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
    name: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let name = name.trim();
    if name.is_empty() {
        return Err("Informe um nome para a conta.".into());
    }

    let _guard = accounts::lock_mutations();
    let mut f = accounts::load(&app);
    accounts::rename(&mut f, &id, name)?;
    accounts::save(&app, &f).map_err(|e| e.to_string())?;

    if let Some(w) = app.get_webview(&accounts::window_label(&id)) {
        #[cfg(windows)]
        let visible_account =
            crate::sessions::selected(&app, w.window().label()).as_deref() == Some(w.label());
        #[cfg(not(windows))]
        let visible_account = !crate::sessions::enabled()
            || crate::sessions::selected(&app, w.window().label()).as_deref() == Some(w.label());
        if visible_account {
            crate::sessions::refresh_title(&app, &w.window(), w.label());
        }
    }
    crate::tray::rebuild_menu(&app);
    crate::integration::broadcast(&app);
    Ok(())
}

#[tauri::command]
pub async fn open_account(
    window: tauri::Webview,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let _guard = accounts::lock_mutations();
    let f = accounts::load(&app);
    let Some(acct) = f.accounts.iter().find(|a| a.id == id) else {
        return Err(trf("Conta não encontrada: {0}", &[&id]));
    };
    // Open the window if it was closed, then show + focus it.
    // Hidden first in menu-bar-only mode: show_account presents it as a
    // panel, and no full-size window flashes in between.
    let start_hidden = crate::menubar::enabled(&app);
    if app.get_webview(&accounts::window_label(&acct.id)).is_none() {
        crate::window::open_account_window(&app, acct, start_hidden).map_err(|e| e.to_string())?;
    }
    crate::window::show_account(&app, &accounts::window_label(&acct.id));
    // Track as the active account.
    #[cfg(not(windows))]
    if let Some(active) = app.try_state::<ActiveAccount>() {
        *crate::lock::guard(&active) = accounts::window_label(&acct.id);
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// App-lock commands.
// ---------------------------------------------------------------------------

/// Argon2 is deliberately slow; keep it off the thread that pumps UI events.
async fn hash_off_thread(password: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || applock::hash_password(&password))
        .await
        .map_err(|e| e.to_string())?
}

async fn verify_off_thread(password: String, phc: String) -> bool {
    tauri::async_runtime::spawn_blocking(move || applock::verify_password(&password, &phc))
        .await
        .unwrap_or(false)
}

#[derive(Debug, Clone, Serialize)]
pub struct LockStatus {
    pub enabled: bool,
    pub biometric_available: bool,
    pub biometric_enabled: bool,
    pub biometric_label: String,
    pub lock_on_launch: bool,
    pub lock_on_hide: bool,
    pub idle_secs: u32,
}

/// Read-only status for BOTH the settings window and the lock screen. Never returns
/// the password hash. Allowed from any non-remote window, even while locked.
#[tauri::command(async)]
pub fn get_lock_status(
    window: tauri::Webview,
    app: tauri::AppHandle,
) -> Result<LockStatus, String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    let c = applock::load(&app);
    let available = matches!(
        crate::biometric::availability(),
        crate::biometric::Availability::Available
    );
    Ok(LockStatus {
        enabled: c.is_active(),
        biometric_available: available,
        biometric_enabled: c.biometric_enabled && available,
        biometric_label: crate::biometric::label().to_string(),
        lock_on_launch: c.lock_on_launch,
        lock_on_hide: c.lock_on_hide,
        idle_secs: c.idle_secs,
    })
}

/// Enable the lock by setting the first password. Errors if already enabled (use
/// `change_app_lock_password`). Runs only from an unlocked, local window.
#[tauri::command]
pub async fn set_app_lock_password(
    window: tauri::Webview,
    app: tauri::AppHandle,
    new: String,
    confirm: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let mut c = applock::load(&app);
    if c.is_active() {
        return Err(tr("O bloqueio já está ativado.").into());
    }
    lock::validate_new_password(&new, &confirm)?;
    c.password_phc = Some(hash_off_thread(new).await?);
    c.enabled = true;
    applock::save(&app, &c).map_err(|e| e.to_string())?;
    crate::tray::rebuild_menu(&app);
    crate::integration::broadcast(&app);
    Ok(())
}

#[tauri::command]
pub async fn change_app_lock_password(
    window: tauri::Webview,
    app: tauri::AppHandle,
    current: String,
    new: String,
    confirm: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let mut c = applock::load(&app);
    let phc = c
        .password_phc
        .clone()
        .ok_or_else(|| tr("O bloqueio não está ativado.").into_owned())?;
    if !verify_off_thread(current, phc).await {
        return Err(tr("A senha atual está incorreta.").into());
    }
    lock::validate_new_password(&new, &confirm)?;
    c.password_phc = Some(hash_off_thread(new).await?);
    applock::save(&app, &c).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn disable_app_lock(
    window: tauri::Webview,
    app: tauri::AppHandle,
    current: String,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let mut c = applock::load(&app);
    let phc = c
        .password_phc
        .clone()
        .ok_or_else(|| tr("O bloqueio não está ativado.").into_owned())?;
    if !verify_off_thread(current, phc).await {
        return Err(tr("A senha atual está incorreta.").into());
    }
    c = AppLockConfig::default(); // fully reset: disabled, no hash, no biometric, default triggers
    applock::save(&app, &c).map_err(|e| e.to_string())?;
    crate::tray::rebuild_menu(&app);
    crate::integration::broadcast(&app);
    Ok(())
}

#[tauri::command]
pub fn set_app_lock_options(
    window: tauri::Webview,
    app: tauri::AppHandle,
    lock_on_launch: bool,
    lock_on_hide: bool,
    idle_secs: u32,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let mut c = applock::load(&app);
    c.lock_on_launch = lock_on_launch;
    c.lock_on_hide = lock_on_hide;
    c.idle_secs = idle_secs;
    applock::save(&app, &c).map_err(|e| e.to_string())
}

/// Enable/disable biometric. Enabling requires the lock to be set, the platform to
/// report Available, and one successful test authentication.
#[tauri::command(async)]
pub fn set_biometric_enabled(
    window: tauri::Webview,
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    lock::require_unlocked(&app)?;
    let mut c = applock::load(&app);
    if enabled {
        if !c.is_active() {
            return Err(tr("Defina uma senha de bloqueio primeiro.").into());
        }
        if !matches!(
            crate::biometric::availability(),
            crate::biometric::Availability::Available
        ) {
            return Err(
                tr("A autenticação biométrica não está disponível neste dispositivo.").into(),
            );
        }
        if !crate::biometric::authenticate(
            &app,
            tr("Ativar desbloqueio por biometria no Wastaw").as_ref(),
        )? {
            return Err(tr("Não foi possível confirmar a biometria.").into());
        }
    }
    c.biometric_enabled = enabled;
    applock::save(&app, &c).map_err(|e| e.to_string())
}

/// Manual "Lock now" from the settings window. Async: it builds the lock window.
#[tauri::command]
pub async fn lock_app(window: tauri::Webview, app: tauri::AppHandle) -> Result<(), String> {
    if is_remote(&window) {
        return Err("forbidden".into());
    }
    if !applock::load(&app).is_active() {
        return Err(tr("O bloqueio não está ativado.").into());
    }
    lock::lock_now(&app);
    Ok(())
}

/// Unlock with the password. Lock-window only; works while locked (no require_unlocked).
/// Wrong guesses are rate-limited, and the Argon2 check runs off the UI thread.
#[tauri::command]
pub async fn unlock_password(
    window: tauri::Webview,
    app: tauri::AppHandle,
    password: String,
) -> Result<bool, String> {
    if !lock::is_lock_window(&window) {
        return Err("forbidden".into());
    }
    let c = applock::load(&app);
    let Some(phc) = c.password_phc else {
        // No lock configured: treat as already unlocked.
        lock::unlock(&app);
        return Ok(true);
    };
    {
        let t = lock::guard(&lock::THROTTLE);
        if let Some(Err(secs)) = t.as_ref().map(|t| t.check(std::time::Instant::now())) {
            return Err(format!("throttled:{secs}"));
        }
    }
    let ok = verify_off_thread(password, phc).await;
    {
        let mut t = lock::guard(&lock::THROTTLE);
        let t = t.get_or_insert_with(Default::default);
        if ok {
            t.record_success();
        } else {
            t.record_failure(std::time::Instant::now());
        }
    }
    if ok {
        lock::unlock(&app);
    }
    Ok(ok)
}

/// Unlock with biometric. Lock-window only; works while locked.
#[tauri::command(async)]
pub fn unlock_biometric(window: tauri::Webview, app: tauri::AppHandle) -> Result<bool, String> {
    if !lock::is_lock_window(&window) {
        return Err("forbidden".into());
    }
    if !applock::load(&app).biometric_enabled {
        return Err(tr("O desbloqueio por biometria não está ativado.").into());
    }
    if crate::biometric::authenticate(&app, tr("Desbloquear o Wastaw").as_ref())? {
        lock::unlock(&app);
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Forgot-password reset: wipe ALL account sessions + the app-lock config, then
/// relaunch fresh (logged out, lock disabled). Lock-window only.
#[tauri::command]
pub fn reset_app_lock(
    window: tauri::Webview,
    app: tauri::AppHandle,
    confirmed: bool,
) -> Result<(), String> {
    if !lock::is_lock_window(&window) {
        return Err("forbidden".into());
    }
    if !confirmed {
        return Err(tr("A redefinição precisa ser confirmada.").into());
    }
    crate::applock::request_reset(&app)?;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    /// Sync commands run on the main thread, where `AppHandle::restart()` skips
    /// `RunEvent::Exit` and starts the new process while this one still holds the
    /// single-instance lock and the hotkeys (tauri 2.12 `app.rs`). Commands must use
    /// `request_restart()`, which exits through the event loop first.
    #[test]
    fn commands_restart_through_the_event_loop() {
        let src = include_str!("commands.rs").replace("\r\n", "\n");
        let prod = src.split("#[cfg(test)]").next().unwrap();
        assert!(
            !prod.contains(".restart()"),
            "use request_restart() in commands"
        );
        assert!(prod.matches("request_restart()").count() >= 2);
    }

    use super::is_remote_label;
    use super::{merge_backup, Backup, BackupAccount, BACKUP_APP, BACKUP_SCHEMA_VERSION};
    use crate::accounts;
    use crate::settings::Settings;

    #[test]
    fn backup_merge_renames_adds_and_keeps_local_paths() {
        let mut f = accounts::AccountsFile::default();
        let stored = Settings {
            download_dir: Some("D:/here".into()),
            ..Settings::default()
        };
        let backup = Backup {
            app: BACKUP_APP.into(),
            format: 1,
            schema_version: BACKUP_SCHEMA_VERSION,
            app_version: env!("CARGO_PKG_VERSION").into(),
            settings: Settings {
                zoom: 0.9,
                download_dir: Some("/elsewhere".into()),
                ..Settings::default()
            },
            accounts: vec![
                BackupAccount {
                    id: "acct-9".into(),
                    name: "Work".into(),
                    order: 0,
                    color: None,
                    keep_awake: true,
                },
                BackupAccount {
                    id: "default".into(),
                    name: "  Home  ".into(),
                    order: 1,
                    color: None,
                    keep_awake: false,
                },
                BackupAccount {
                    id: "x".into(),
                    name: "   ".into(),
                    order: 2,
                    color: None,
                    keep_awake: false,
                },
            ],
            startup_account: Some("default".into()),
        };
        let (s, added, warnings) = merge_backup(backup, &stored, &mut f).unwrap();
        assert_eq!(added, 1);
        assert_eq!(s.zoom, 0.9);
        let kept: Vec<_> = f.accounts.iter().filter(|a| a.keep_awake).collect();
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].name, "Work");
        assert_eq!(s.download_dir.as_deref(), Some("D:/here"));
        assert!(warnings.is_empty());
        let mut list = f.accounts.clone();
        list.sort_by_key(|a| a.order);
        let names: Vec<_> = list.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["Work", "Home"]);
        assert_eq!(f.startup_account.as_deref(), Some("default"));
    }

    #[test]
    fn backup_from_another_app_is_refused() {
        let mut f = accounts::AccountsFile::default();
        let backup = Backup {
            app: "other".into(),
            format: 1,
            schema_version: BACKUP_SCHEMA_VERSION,
            app_version: env!("CARGO_PKG_VERSION").into(),
            settings: Settings::default(),
            accounts: vec![],
            startup_account: None,
        };
        assert!(merge_backup(backup, &Settings::default(), &mut f).is_err());
    }

    #[test]
    fn backup_from_a_newer_schema_is_refused() {
        let mut f = accounts::AccountsFile::default();
        let backup = Backup {
            app: BACKUP_APP.into(),
            format: 1,
            schema_version: BACKUP_SCHEMA_VERSION + 1,
            app_version: "9.9.9".into(),
            settings: Settings::default(),
            accounts: vec![],
            startup_account: None,
        };
        assert!(merge_backup(backup, &Settings::default(), &mut f).is_err());
    }

    #[test]
    fn older_backup_warns_that_defaults_were_used() {
        let mut f = accounts::AccountsFile::default();
        let backup = Backup {
            app: BACKUP_APP.into(),
            format: 1,
            schema_version: 1,
            app_version: "0.5.0".into(),
            settings: Settings::default(),
            accounts: vec![],
            startup_account: None,
        };
        let (_, added, warnings) = merge_backup(backup, &Settings::default(), &mut f).unwrap();
        assert_eq!(added, 0);
        assert_eq!(warnings.len(), 1);
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn macos_only_options_are_reset_on_other_systems() {
        let mut f = accounts::AccountsFile::default();
        let backup = Backup {
            app: BACKUP_APP.into(),
            format: 1,
            schema_version: BACKUP_SCHEMA_VERSION,
            app_version: env!("CARGO_PKG_VERSION").into(),
            settings: Settings {
                menubar_only: true,
                hide_dock_icon: true,
                menu_bar_icon: false,
                ..Settings::default()
            },
            accounts: vec![],
            startup_account: None,
        };
        let (s, _, warnings) = merge_backup(backup, &Settings::default(), &mut f).unwrap();
        assert!(!s.menubar_only);
        assert!(!s.hide_dock_icon);
        assert!(s.menu_bar_icon);
        assert_eq!(warnings.len(), 1);
    }

    fn account(id: &str, order: u32, color: Option<&str>) -> BackupAccount {
        BackupAccount {
            id: id.into(),
            name: format!("name {id}"),
            order,
            color: color.map(str::to_string),
            keep_awake: false,
        }
    }

    fn backup_of(settings: Settings, accounts: Vec<BackupAccount>) -> Backup {
        Backup {
            app: BACKUP_APP.into(),
            format: 1,
            schema_version: BACKUP_SCHEMA_VERSION,
            app_version: env!("CARGO_PKG_VERSION").into(),
            settings,
            accounts,
            startup_account: None,
        }
    }

    #[test]
    fn account_colours_are_backed_up_and_restored() {
        let mut here = accounts::AccountsFile::default();
        accounts::set_color(&mut here, "default", Some("#123456")).unwrap();
        let saved = super::backup_accounts(&here);
        assert_eq!(saved[0].color.as_deref(), Some("#123456"));

        let mut f = accounts::AccountsFile::default();
        let backup = backup_of(
            Settings::default(),
            vec![
                account("default", 0, Some("#FF0000")),
                account("acct-5", 1, Some("#00ff00")),
            ],
        );
        merge_backup(backup, &Settings::default(), &mut f).unwrap();
        let colors: Vec<_> = f.accounts.iter().map(|a| a.color.as_deref()).collect();
        assert_eq!(colors, [Some("#ff0000"), Some("#00ff00")]);
        // A backup without colours keeps the ones chosen here.
        let old: BackupAccount =
            serde_json::from_str(r#"{"id":"default","name":"W","order":0}"#).unwrap();
        merge_backup(
            backup_of(Settings::default(), vec![old]),
            &Settings::default(),
            &mut f,
        )
        .unwrap();
        assert_eq!(f.accounts[0].color.as_deref(), Some("#ff0000"));
    }

    #[test]
    fn reminders_are_listed_with_the_account_name() {
        let reminder = crate::reminders::Reminder {
            id: 4,
            account: "default".into(),
            note: "n".into(),
            due: 9,
            shown_at: Some(9),
            repeated: false,
        };
        let views = super::reminder_views(vec![reminder], &accounts::AccountsFile::default());
        assert_eq!(
            serde_json::to_value(views).unwrap(),
            serde_json::json!([{"id": 4, "account": "WhatsApp", "note": "n", "due": 9, "shown": true}])
        );
    }

    #[test]
    fn account_download_folders_stay_on_this_computer() {
        let mut here = accounts::AccountsFile::default();
        accounts::set_download_dir(&mut here, "default", Some("D:/work".into())).unwrap();
        let saved = serde_json::to_string(&super::backup_accounts(&here)).unwrap();
        assert!(!saved.contains("D:/work"), "{saved}");
        let backup = backup_of(Settings::default(), vec![account("default", 0, None)]);
        merge_backup(backup, &Settings::default(), &mut here).unwrap();
        assert_eq!(here.accounts[0].download_dir.as_deref(), Some("D:/work"));
    }

    #[test]
    fn muted_accounts_follow_their_new_ids() {
        let settings = Settings {
            modes: vec![crate::modes::Mode {
                id: "m".into(),
                name: "M".into(),
                muted: vec!["acct-2".into(), "acct-99".into()],
                ..Default::default()
            }],
            ..Settings::default()
        };
        // Reordered on the other computer: acct-2 is listed before acct-1.
        let backup = backup_of(
            settings,
            vec![
                account("default", 0, None),
                account("acct-2", 1, None),
                account("acct-1", 2, None),
            ],
        );
        let mut f = accounts::AccountsFile::default();
        let (s, added, _) = merge_backup(backup, &Settings::default(), &mut f).unwrap();
        assert_eq!(added, 2);
        assert_eq!(f.accounts.len(), 3);
        let id_of = |name: &str| {
            f.accounts
                .iter()
                .find(|a| a.name == name)
                .unwrap()
                .id
                .clone()
        };
        assert_ne!(id_of("name acct-2"), id_of("name acct-1"));
        assert_eq!(s.modes[0].muted, [id_of("name acct-2")]);
    }

    #[test]
    fn a_backup_from_before_scenes_keeps_the_ones_here() {
        let here = Settings {
            modes: vec![crate::modes::Mode {
                id: "m".into(),
                name: "M".into(),
                muted: vec!["default".into()],
                ..Default::default()
            }],
            replies: vec![crate::modes::Reply {
                id: "r".into(),
                title: "R".into(),
                text: "text".into(),
            }],
            ..Settings::default()
        };
        let mut f = accounts::AccountsFile::default();
        let mut old = backup_of(Settings::default(), vec![account("acct-7", 0, None)]);
        old.schema_version = 2;
        let (s, _, warnings) = merge_backup(old, &here, &mut f).unwrap();
        assert_eq!((&s.modes, &s.replies), (&here.modes, &here.replies));
        assert_eq!(warnings.len(), 1);
        // One made with scenes decides, even when it has none.
        let new = backup_of(Settings::default(), vec![account("default", 0, None)]);
        let (s, _, _) = merge_backup(new, &here, &mut f).unwrap();
        assert!(s.modes.is_empty() && s.replies.is_empty());
    }

    #[test]
    fn a_backup_from_before_the_privacy_switches_leaves_them_alone() {
        let here = Settings {
            block_capture: true,
            warn_sensitive: true,
            ..Settings::default()
        };
        let restore = |schema: u32| {
            let mut backup = backup_of(Settings::default(), vec![account("default", 0, None)]);
            backup.schema_version = schema;
            let mut f = accounts::AccountsFile::default();
            let (s, _, _) = merge_backup(backup, &here, &mut f).unwrap();
            (s.block_capture, s.warn_sensitive)
        };
        assert_eq!(restore(3), (true, true));
        assert_eq!(restore(BACKUP_SCHEMA_VERSION), (false, false));
    }

    #[test]
    fn a_backup_carries_the_colour_theme() {
        let chosen = Settings {
            tint: "purple".into(),
            ..Settings::default()
        };
        let backup = backup_of(chosen, vec![account("default", 0, None)]);
        let json = serde_json::to_string(&backup).unwrap();
        let mut f = accounts::AccountsFile::default();
        let (s, _, _) = merge_backup(
            serde_json::from_str(&json).unwrap(),
            &Settings::default(),
            &mut f,
        )
        .unwrap();
        assert_eq!(s.tint, "purple");
    }

    #[test]
    fn a_backup_carries_the_glass_style() {
        let chosen = Settings {
            glass: true,
            ..Settings::default()
        };
        let backup = backup_of(chosen, vec![account("default", 0, None)]);
        let json = serde_json::to_string(&backup).unwrap();
        let mut f = accounts::AccountsFile::default();
        let (s, _, _) = merge_backup(
            serde_json::from_str(&json).unwrap(),
            &Settings::default(),
            &mut f,
        )
        .unwrap();
        assert!(s.glass);
    }

    #[test]
    fn the_startup_account_follows_its_new_id() {
        let mut backup = backup_of(
            Settings::default(),
            vec![
                account("default", 0, None),
                account("acct-2", 1, None),
                account("acct-1", 2, None),
            ],
        );
        backup.startup_account = Some("acct-1".into());
        let mut f = accounts::AccountsFile::default();
        merge_backup(backup, &Settings::default(), &mut f).unwrap();
        assert_eq!(accounts::startup_account(&f).unwrap().name, "name acct-1");
    }

    #[test]
    fn the_largest_scenes_and_replies_fit_in_a_backup() {
        // Control characters take six bytes each in JSON.
        let settings = Settings {
            modes: (0..12)
                .map(|i| crate::modes::Mode {
                    id: format!("m{i}"),
                    name: "\u{1}".repeat(40),
                    ..Default::default()
                })
                .collect(),
            replies: (0..100)
                .map(|i| crate::modes::Reply {
                    id: format!("r{i}"),
                    title: "\u{1}".repeat(60),
                    text: "\u{1}".repeat(2000),
                })
                .collect(),
            ..Settings::default()
        }
        .sanitized();
        let backup = backup_of(settings, vec![account("default", 0, None)]);
        let json = serde_json::to_vec_pretty(&backup).unwrap();
        assert!(
            json.len() as u64 <= super::BACKUP_MAX_BYTES,
            "{} bytes",
            json.len()
        );
        let back: Backup = serde_json::from_slice(&json).unwrap();
        let mut f = accounts::AccountsFile::default();
        let (s, _, _) = merge_backup(back, &Settings::default(), &mut f).unwrap();
        assert_eq!((s.modes.len(), s.replies.len()), (12, 100));
    }

    #[test]
    fn scene_and_palette_commands_are_granted_to_the_right_windows() {
        // ipc_acl_tests.rs proves this through Tauri's ACL, but only runs on Linux.
        let granted = |capability: &str, command: &str| {
            let value: serde_json::Value = serde_json::from_str(capability).unwrap();
            let permission = format!("allow-{}", command.replace('_', "-"));
            value["permissions"]
                .as_array()
                .unwrap()
                .iter()
                .any(|p| p.as_str() == Some(permission.as_str()))
        };
        let page = include_str!("../capabilities/main-remote.json");
        let settings = include_str!("../capabilities/settings.json");
        for (command, from_page, from_settings) in [
            ("palette_state", true, false),
            ("preview_download", true, false),
            ("set_mode", true, true),
            ("active_mode", false, true),
            ("set_account_color", false, true),
            ("set_account_keep_awake", false, true),
            ("add_reminder", true, false),
            ("list_reminders", false, true),
            ("delete_reminder", false, true),
            ("pick_account_download_dir", false, true),
            ("clear_account_download_dir", false, true),
        ] {
            assert_eq!(granted(page, command), from_page, "page {command}");
            assert_eq!(
                granted(settings, command),
                from_settings,
                "settings {command}"
            );
            assert!(include_str!("../build.rs").contains(&format!("\"{command}\"")));
        }
    }

    /// The preview window shows files from other people: no capability may give
    /// it a command.
    #[test]
    fn no_capability_reaches_the_preview_window() {
        // The `*` wildcard only; the assertion below rejects the other globs.
        fn matches(pattern: &str, label: &str) -> bool {
            match pattern.split_once('*') {
                None => pattern == label,
                Some((head, tail)) => label
                    .strip_prefix(head)
                    .is_some_and(|rest| (0..=rest.len()).any(|at| matches(tail, &rest[at..]))),
            }
        }
        assert!(matches("*", "preview") && matches("pre*w", "preview"));
        assert!(!matches("wa-*", "preview"));
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities");
        let mut seen = 0;
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let text = std::fs::read_to_string(&path).unwrap();
            let value: serde_json::Value = serde_json::from_str(&text).unwrap();
            for key in ["windows", "webviews"] {
                for pattern in value[key].as_array().into_iter().flatten() {
                    let pattern = pattern.as_str().unwrap();
                    assert!(!pattern.contains(['?', '[', '{']), "{pattern}");
                    assert!(
                        !matches(pattern, crate::preview::LABEL),
                        "{path:?} reaches the preview window"
                    );
                }
            }
            seen += 1;
        }
        assert!(seen >= 4);
        assert!(!include_str!("../tauri.conf.json").contains("\"capabilities\""));
    }

    #[test]
    fn the_palette_gets_what_the_contract_promises() {
        let view = |id: &str, color: Option<&str>| super::AccountView {
            id: id.into(),
            name: id.to_uppercase(),
            order: 0,
            unread: 2,
            open: true,
            is_default: false,
            detached: false,
            photo: Some("data:secret".into()),
            notifications: true,
            keep_awake: false,
            asleep: false,
            color: color.map(str::to_string),
            download_dir: Some("D:/secret".into()),
        };
        let settings = Settings {
            modes: vec![crate::modes::Mode {
                id: "m".into(),
                name: "Kerja".into(),
                muted: vec!["b".into()],
                ..Default::default()
            }],
            replies: vec![crate::modes::Reply {
                id: "r".into(),
                title: "Halo".into(),
                text: "Selamat pagi".into(),
            }],
            ..Settings::default()
        };
        let state = super::palette(
            vec![view("a", Some("#ffffff")), view("b", None)],
            Some("b"),
            settings,
            Some("m".into()),
        );
        assert_eq!(
            serde_json::to_value(state).unwrap(),
            serde_json::json!({
                "accounts": [
                    {"id": "a", "name": "A", "unread": 2, "color": "#ffffff", "current": false},
                    {"id": "b", "name": "B", "unread": 2, "color": null, "current": true},
                ],
                "modes": [{"id": "m", "name": "Kerja"}],
                "active_mode": "m",
                "replies": [{"id": "r", "title": "Halo", "text": "Selamat pagi"}],
            })
        );
    }

    #[test]
    fn is_remote_wa_prefix_is_true() {
        assert!(is_remote_label("wa-default"));
    }

    #[test]
    fn is_remote_wa_acct_is_true() {
        assert!(is_remote_label("wa-acct-2"));
    }

    #[test]
    fn is_remote_settings_is_false() {
        assert!(!is_remote_label("settings"));
    }
}
