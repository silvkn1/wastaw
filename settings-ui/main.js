const invoke = window.__TAURI__.core.invoke;
const LANGS = ["pt-BR", "en", "es", "ar", "id", "tr"];
const TINTS = ["green", "blue", "purple", "pink", "orange", "slate"];
const BOOLS = ["close_to_tray", "start_minimized", "autostart", "notifications", "notification_sound", "suppress_web_notification_sounds", "hotkey_enabled", "blur_hotkey_enabled", "menu_bar_icon", "menubar_only", "hide_dock_icon", "notify_when_focused", "notify_active_chat", "respect_muted", "quiet_hours", "single_window", "auto_update_check", "auto_update_install", "hide_app_banner", "page_overlays", "sidebar_resize", "send_animation", "typing_dots", "receive_animation", "focus_mode", "show_unread_counts", "show_profile_picker", "auto_extract_zips", "notify_when_locked", "block_capture", "warn_sensitive", "account_tabs"];
const ZOOM_DEFAULT = 1;
const SINGLE_WINDOW_SUBTITLE = "As contas ocultas continuam conectadas.";
// The controls a change to which is saved. Accounts, scenes, replies, the lock
// and the activity log have their own commands.
const SETTING_IDS = [...BOOLS, "hotkey", "blur_hotkey", "zoom", "theme", "glass", "lite_mode", "title_bar", "rendering", "language", "notification_volume", "call_volume", "sleep_idle_hours", "quiet_start", "quiet_end", "proxy_mode", "proxy_host", "proxy_port"];

// The glass style of the local pages (glass.css).
let onBattery = false;
function showGlass(on) {
  const lite = document.getElementById("lite_mode").value;
  if (on && lite !== "on" && !(lite === "battery" && onBattery)) document.documentElement.dataset.glass = "on";
  else delete document.documentElement.dataset.glass;
}

function sleepOn() { return !["", "0"].includes(document.getElementById("sleep_idle_hours").value); }
function syncSleepNote() { document.getElementById("keep_awake_note").hidden = !sleepOn(); }

// The menu-bar rows are macOS-only. get_settings reports the OS this build targets
// in `platform`; the rows start hidden and appear here once it is known.
function setMacRows(visible) {
  document.querySelectorAll(".mac-only").forEach((el) => (el.hidden = !visible));
}

// The "Show menu bar icon" subtitle as authored in the markup; kept so it can
// be restored when menu-bar-only is turned back off.
const MENU_ICON_SUBTITLE = "Quando desativado, clique no ícone do Dock para abrir o Wastaw";

// In menu-bar-only mode the tray icon is the app's only entry point and the
// backend keeps it visible, so the switch is locked on.
let menuBarIconChecked = true;

function syncMenuBarIconRow() {
  const only = document.getElementById("menubar_only").checked || document.getElementById("hide_dock_icon").checked;
  const icon = document.getElementById("menu_bar_icon");
  icon.disabled = only;
  icon.checked = only ? true : menuBarIconChecked;
  document.getElementById("menu_bar_icon_subtitle").textContent = only
    ? "O ícone da bandeja é o único ponto de entrada no modo somente barra de menus, por isso permanece visível"
    : MENU_ICON_SUBTITLE;
}

// settings.json holds a zoom factor, not a preset name, and the zoom shortcuts
// (Ctrl +/-/wheel) land on levels the four presets do not offer. Show an exact
// match when there is one; otherwise add a temporary "NN%" option so the control
// reflects the real value instead of pretending it is the nearest preset.
function selectNearestZoom(value) {
  const sel = document.getElementById("zoom");
  for (const o of [...sel.options]) if (o.dataset.custom) o.remove();
  const exact = [...sel.options].find((o) => Math.abs(parseFloat(o.value) - value) < 0.005);
  if (exact) {
    sel.value = exact.value;
    return;
  }
  const opt = document.createElement("option");
  opt.dataset.custom = "1";
  opt.value = String(value);
  opt.textContent = Math.round(value * 100) + "%";
  const after = [...sel.options].find((o) => parseFloat(o.value) > value);
  sel.insertBefore(opt, after || null);
  sel.value = opt.value;
}

// The chosen download folder (null = the system Downloads folder). Kept here
// because no control of the page holds it.
let downloadDir = null;

function showDownloadDir() {
  const sub = document.getElementById("download_dir_subtitle");
  sub.textContent = downloadDir || "Pasta Downloads do sistema";
  sub.title = downloadDir || "";
  document.getElementById("reset_download_dir").disabled = !downloadDir;
}

// The chosen notification sound file (null = Windows' own sound). Windows only.
let notificationSoundFile = null;

function showNotificationSound() {
  const sub = document.getElementById("notification_sound_file_subtitle");
  // The file's name: the whole path is in the tooltip.
  sub.textContent = notificationSoundFile ? notificationSoundFile.split(/[\\/]/).pop() : "Som padrão do Windows";
  sub.title = notificationSoundFile || "";
  document.getElementById("reset_notification_sound").disabled = !notificationSoundFile;
}

const VOLUMES = ["notification_volume", "call_volume"];

function showVolumes() {
  document.getElementById("notification_volume").disabled = !document.getElementById("notification_sound").checked;
  for (const id of VOLUMES) {
    document.getElementById(id + "_value").textContent = document.getElementById(id).value + "%";
  }
}

async function chooseNotificationSound() {
  try {
    const file = await invoke("pick_notification_sound");
    if (!file) return;
    notificationSoundFile = file;
    showNotificationSound();
    await save("notification_sound_file");
  } catch (e) { flash(String(e)); }
}

async function resetNotificationSound() {
  notificationSoundFile = null;
  showNotificationSound();
  await save("notification_sound_file");
}

function showIcon(custom) {
  document.getElementById("icon_subtitle").textContent = custom ? "Personalizado" : "Padrão";
  document.getElementById("reset_icon").disabled = !custom;
}

// Counted, not compared: i18n.js may translate the text in place.
let flashes = 0;
function flash(message, ms = 4000) {
  const note = document.getElementById("note");
  const mine = ++flashes;
  note.textContent = message;
  setTimeout(() => { if (mine === flashes) note.textContent = ""; }, ms);
}

async function chooseDownloadDir() {
  try {
    const dir = await invoke("pick_download_dir");
    if (!dir) return;
    downloadDir = dir;
    showDownloadDir();
    await save("download_dir");
  } catch (e) { flash(String(e)); }
}

async function resetDownloadDir() {
  downloadDir = null;
  showDownloadDir();
  await save("download_dir");
}

async function chooseIcon() {
  try {
    if (await invoke("choose_app_icon")) { showIcon(true); flash("Salvo ✓", 1500); }
  } catch (e) { flash(String(e), 6000); }
}

async function resetIcon() {
  try {
    await invoke("reset_app_icon");
    showIcon(false);
    flash("Salvo ✓", 1500);
  } catch (e) { flash(String(e), 6000); }
}

// A row that depends on switches (data-needs) is hidden while one of them is
// off. Not the `hidden` attribute: that one is for the platform.
function syncDependents() {
  for (const el of document.querySelectorAll("[data-needs]")) {
    const on = el.dataset.needs.split(" ").every((id) => document.getElementById(id).checked);
    if (on) delete el.dataset.off;
    else el.dataset.off = "1";
  }
}

// The theme and style cards show what their hidden <select> holds.
function syncCards() {
  for (const card of document.querySelectorAll("button[data-for]")) {
    card.setAttribute("aria-pressed", String(document.getElementById(card.dataset.for).value === card.dataset.value));
  }
}

function showRestart(s) {
  document.getElementById("restart_bar").hidden = !s.restart_needed;
}

function syncQuietRow() {
  document.getElementById("quiet_times_row").hidden = !document.getElementById("quiet_hours").checked;
}

async function exportBackup() {
  try {
    if (await invoke("export_backup")) flash("Backup salvo ✓", 2500);
  } catch (e) { flash(String(e), 6000); }
}

async function importBackup() {
  try {
    const result = await invoke("import_backup");
    if (result === null || result === undefined) return;
    await queue;
    proxyError = "";
    await load();
    await loadAccounts();
    window.dispatchEvent(new Event("whatrust:restored"));
    const added = result.added || 0;
    if (result.warnings && result.warnings.length) {
      await Dlg.alert(result.warnings.join("\n\n"), { title: t("Backup restaurado ✓") });
    }
    if (added > 0 && await Dlg.confirm(t("Backup restaurado. {0} conta(s) nova(s) abrem após reiniciar e pedem o QR code.", [added]), { title: "Reiniciar agora?", okLabel: "Reiniciar" })) {
      await invoke("restart_app");
    } else {
      flash("Backup restaurado ✓", 2500);
    }
  } catch (e) { flash(String(e), 6000); }
}

// Shows a value of collect() in its control again.
function put(key, value) {
  if (key === "tint") {
    document.querySelector(`input[name="tint"][value="${value}"]`).checked = true;
    document.documentElement.dataset.tint = value;
  } else if (key === "download_dir") {
    downloadDir = value;
    showDownloadDir();
  } else if (key === "notification_sound_file") {
    notificationSoundFile = value;
    showNotificationSound();
  } else {
    const el = document.getElementById(key);
    if (BOOLS.includes(key)) el.checked = value;
    else if (key === "glass") el.value = value ? "on" : "off";
    else if (key === "hotkey" || key === "blur_hotkey") el.value = window.HotkeyFmt.toDisplay(value);
    else el.value = String(value);
    if (key === "glass") showGlass(value);
    if (key === "language") I18n.setLang(value);
    if (key === "menu_bar_icon") menuBarIconChecked = value;
  }
}

// What the page holds that a reload must not lose: edits not yet saved (not
// those of a save that `failed`) and a proxy still being typed or refused.
function edits(failed = {}) {
  const now = collect();
  // Before the first load only what was touched is known to be an edit.
  const edited = (key) => (shown ? key in now && now[key] !== shown[key] && now[key] !== failed[key] : touched.has(key));
  const kept = Object.keys(now).filter((key) => !PROXY.includes(key) && edited(key)).map((key) => [key, now[key]]);
  // The proxy is kept as typed, all of it: it may not be complete.
  const proxy = !shown ? PROXY.filter(edited)
    : proxyIncomplete() || proxyError || PROXY.some(edited) ? PROXY : [];
  return kept.concat(proxy.map((key) => [key, document.getElementById(key).value]));
}

// `skip` is asked once the settings are in: they may no longer be wanted.
// `keep` then names what goes back on the page over them.
async function load({ skip, keep } = {}) {
  const s = await invoke("get_settings");
  if (skip && skip()) return;
  const kept = keep ? keep() : [];
  setMacRows(s.platform === "macos");
  // Extra accounts need WKWebView's isolated data stores (macOS 14+). On older
  // Macs the backend refuses the add, so say why up front and disable the row.
  accountsSupported = s.accounts_supported !== false;
  document.getElementById("macos-note").hidden = accountsSupported;
  document.getElementById("new_account_name").disabled = !accountsSupported;
  document.getElementById("add_account").disabled = !accountsSupported;
  // Title bar (Linux): auto hides it on tiling window managers like Hyprland.
  document.getElementById("theme").value = ["light", "dark"].includes(s.theme) ? s.theme : "system";
  const tint = TINTS.includes(s.tint) ? s.tint : "green";
  const swatch = document.querySelector(`input[name="tint"][value="${tint}"]`);
  if (swatch) swatch.checked = true;
  document.documentElement.dataset.tint = tint;
  document.getElementById("glass").value = s.glass ? "on" : "off";
  onBattery = !!s.on_battery;
  const lite = document.getElementById("lite_mode");
  // The power source is only known on Windows.
  if (s.platform && s.platform !== "windows") lite.querySelector('option[value="battery"]')?.remove();
  lite.value = s.lite_mode || "off";
  if (lite.value === "") lite.value = "off";
  showGlass(!!s.glass);
  document.getElementById("title_bar_row").hidden = s.platform !== "linux";
  document.getElementById("title_bar").value = ["show", "hide"].includes(s.title_bar) ? s.title_bar : "auto";
  document.getElementById("title_bar_subtitle").textContent = s.tiling_wm
    ? t("Detectado: {0}. No modo automático a barra fica oculta.", [s.tiling_wm])
    : "Gerenciadores de janelas lado a lado, como o Hyprland, não usam barra de título.";
  // Rendering (Linux, issue #87): software rendering for GPUs too old for
  // WebKit's GPU compositor. Read at startup, so changes apply after a restart.
  document.getElementById("rendering_row").hidden = s.platform !== "linux";
  document.getElementById("rendering").value = s.rendering === "software" ? "software" : "auto";
  document.getElementById("rendering_subtitle").textContent = s.legacy_gpu
    ? t("Placa de vídeo antiga detectada: o modo automático já renderiza sem GPU.")
    : "Use o modo compatível se a janela ficar em branco em placas de vídeo antigas.";
  if (/Win/.test(navigator.platform || navigator.userAgent)) {
    const startupRow = document.getElementById("start_minimized").closest("label");
    startupRow.querySelector(".row-title").textContent = "Iniciar minimizado com o Windows";
    startupRow.querySelector(".row-subtitle").textContent = "Vale apenas ao entrar no Windows. Ao abrir pelo atalho, a janela sempre aparece.";
  }
  for (const f of BOOLS) {
    const el = document.getElementById(f);
    if (el) el.checked = !!s[f];
  }
  const sleep = document.getElementById("sleep_idle_hours");
  sleep.value = String(s.sleep_idle_hours || 0);
  if (sleep.value === "") sleep.value = "0";
  syncSleepNote();
  document.getElementById("quiet_start").value = s.quiet_start || "22:00";
  document.getElementById("quiet_end").value = s.quiet_end || "08:00";
  syncQuietRow();
  // Menu-bar-only needs WKWebView's inactive-scheduling policy (macOS 14+).
  // Below that the backend ignores the setting, so don't offer the switch.
  const menubarOnly = document.getElementById("menubar_only");
  menubarOnly.disabled = !s.menubar_supported;
  if (s.platform === "macos" && !s.menubar_supported) {
    menubarOnly.checked = false;
    document.getElementById("menubar_only_subtitle").textContent =
      "Requer macOS 14 (Sonoma) ou superior — este Mac não consegue manter um painel oculto conectado";
  }
  // Single-window mode (Linux/macOS): menu-bar-only wins.
  document.getElementById("account_tabs_row").hidden = s.single_window_active === false;
  const swRow = document.getElementById("single_window_row");
  swRow.hidden = !s.single_window_supported;
  const swNote = document.getElementById("single_window_subtitle");
  swNote.textContent = s.single_window && s.menubar_only
    ? "O modo somente barra de menus tem prioridade sobre esta opção."
    : SINGLE_WINDOW_SUBTITLE;
  document.getElementById("hotkey").value = window.HotkeyFmt.toDisplay(s.hotkey || "CmdOrCtrl+Shift+W");
  document.getElementById("blur_hotkey").value = window.HotkeyFmt.toDisplay(s.blur_hotkey || "CmdOrCtrl+Shift+B");
  selectNearestZoom(Number.isFinite(s.zoom) ? s.zoom : ZOOM_DEFAULT);
  const lang = LANGS.includes(s.language) ? s.language : "en";
  document.getElementById("language").value = lang;
  if (I18n.lang() !== lang) I18n.setLang(lang);
  menuBarIconChecked = document.getElementById("menu_bar_icon").checked;
  syncMenuBarIconRow();
  downloadDir = s.download_dir || null;
  showDownloadDir();
  document.getElementById("notification_sound_file_row").hidden = s.platform !== "windows";
  notificationSoundFile = s.notification_sound_file || null;
  showNotificationSound();
  for (const id of VOLUMES) document.getElementById(id).value = s[id] ?? 100;
  showVolumes();
  showIcon(!!s.custom_icon);
  loadProxy(s);
  showRestart(s);
  shown = collect();
  touched.clear();
  for (const [key, value] of kept) put(key, value);
  showGlass(document.getElementById("glass").value === "on");
  syncSleepNote();
  syncProxyRows();
  syncQuietRow();
  syncMenuBarIconRow();
  showVolumes();
  showProxyProblem();
  syncDependents();
  syncCards();
}

// --- Proxy (issue #52) ---
const PROXY = ["proxy_mode", "proxy_host", "proxy_port"];
const PROXY_HINT = "Para salvar o proxy, informe o servidor e uma porta de 1 a 65535.";
let proxySupported = true;
// Why the backend refused the proxy on the page; "" once it is changed.
let proxyError = "";

function syncProxyRows() {
  const off = document.getElementById("proxy_mode").value === "off";
  document.querySelectorAll(".proxy-field").forEach((el) => (el.hidden = off));
}

// Anything but plain digits is 0, which is not a port.
function proxyPort() {
  const port = document.getElementById("proxy_port").value.trim();
  return /^[0-9]{1,5}$/.test(port) ? parseInt(port, 10) : 0;
}

// On, but not yet with a server and a port: not saved until it has both.
function proxyIncomplete() {
  const mode = document.getElementById("proxy_mode").value;
  if (!proxySupported || (mode !== "socks5" && mode !== "http")) return false;
  const port = proxyPort();
  return !document.getElementById("proxy_host").value.trim() || port < 1 || port > 65535;
}

// Next to the fields: why the proxy on the page is not the one saved.
function showProxyProblem() {
  const note = document.getElementById("proxy_incomplete");
  note.hidden = !proxyError && !proxyIncomplete();
  if (!note.hidden) note.textContent = proxyError || PROXY_HINT;
}

function loadProxy(s) {
  proxySupported = s.proxy_supported !== false;
  const mode = document.getElementById("proxy_mode");
  mode.value = s.proxy_mode || "off";
  if (!proxySupported) {
    mode.disabled = true;
    mode.value = "off";
  }
  document.getElementById("proxy_host").value = s.proxy_host || "";
  document.getElementById("proxy_port").value = s.proxy_port ? String(s.proxy_port) : "";
  syncProxyRows();
}

// --- Saving ---
// There is no Save button. Only what differs from `shown` is written, on top of
// what is stored now, so this page never undoes what the tray, a shortcut or
// another window changed meanwhile.
let shown = null;
let queue = Promise.resolve();
let saving = 0;
let saveError = "";
// Controls changed while nothing is loaded yet.
const touched = new Set();

function collect() {
  const byId = (id) => document.getElementById(id);
  const s = {};
  for (const f of BOOLS) {
    const el = byId(f);
    if (el) s[f] = el.checked;
  }
  s.hotkey = window.HotkeyFmt.fromDisplay(byId("hotkey").value.trim()) || "CmdOrCtrl+Shift+W";
  s.blur_hotkey = window.HotkeyFmt.fromDisplay(byId("blur_hotkey").value.trim()) || "CmdOrCtrl+Shift+B";
  s.zoom = parseFloat(byId("zoom").value) || ZOOM_DEFAULT;
  s.theme = byId("theme").value || "system";
  const tint = document.querySelector('input[name="tint"]:checked')?.value;
  if (tint) s.tint = tint;
  const glass = byId("glass").value;
  if (glass) s.glass = glass === "on";
  s.lite_mode = byId("lite_mode").value || "off";
  s.title_bar = byId("title_bar").value || "auto";
  s.rendering = byId("rendering").value || "auto";
  s.language = byId("language").value;
  s.download_dir = downloadDir;
  s.notification_sound_file = notificationSoundFile;
  for (const id of VOLUMES) s[id] = Number(byId(id).value);
  s.sleep_idle_hours = parseInt(byId("sleep_idle_hours").value, 10) || 0;
  // A cleared time is not a new time.
  for (const id of ["quiet_start", "quiet_end"]) if (byId(id).value) s[id] = byId(id).value;
  if (proxySupported && !proxyIncomplete()) {
    s.proxy_mode = byId("proxy_mode").value;
    s.proxy_host = byId("proxy_host").value.trim();
    s.proxy_port = proxyPort();
  }
  return s;
}

async function writeChanges() {
  if (!shown) {
    try {
      await load({ keep: edits });
      saveError = "";
    } catch (e) {
      saveError = String(e);
      flash(saveError, 6000);
      return false;
    }
  }
  const changes = {};
  for (const [key, value] of Object.entries(collect())) {
    if (value !== shown[key] && !(proxyError && PROXY.includes(key))) changes[key] = value;
  }
  if (!Object.keys(changes).length) return true;
  // Only the backend's answer to the write can refuse the proxy.
  let writing = false;
  try {
    const stored = await invoke("get_settings");
    writing = true;
    const warn = await invoke("set_settings", { settings: { ...stored, ...changes } });
    writing = false;
    Object.assign(shown, changes);
    const saved = await invoke("get_settings");
    showRestart(saved);
    // The charger may have been plugged or unplugged since the page was read.
    onBattery = !!saved.on_battery;
    showGlass(document.getElementById("glass").value === "on");
    // The backend may rewrite the host (an IPv6 address gets brackets).
    const host = document.getElementById("proxy_host");
    if ("proxy_host" in changes && host.value.trim() === changes.proxy_host) {
      host.value = shown.proxy_host = saved.proxy_host;
    }
    saveError = "";
    if (warn) flash(t("Salvo com observação: {0}", [warn]), 6000);
    else flash("Salvo ✓", 1500);
    return true;
  } catch (e) {
    // commands.rs marks a refused proxy, so no other failure is taken for one.
    if (writing && String(e).startsWith("proxy: ")) {
      const now = collect();
      if (PROXY.every((key) => !(key in changes) || now[key] === changes[key])) {
        // It stays as typed until it is changed; the rest goes without it.
        proxyError = String(e).slice(7);
        showProxyProblem();
        flash(proxyError, 6000);
      }
      return writeChanges();
    }
    saveError = String(e);
    flash(saveError, 6000);
    await load({ keep: () => edits(changes) }).catch(() => {});
    return false;
  }
}

// One save after another. `keys` are the controls that changed.
function save(...keys) {
  for (const key of keys) touched.add(key);
  saving++;
  queue = queue.then(writeChanges).finally(() => saving--);
  return queue;
}

// Before leaving: wait for the saves. A failure holds the page once; it already
// shows what is stored.
async function settle() {
  await queue;
  const error = saveError;
  saveError = "";
  if (error) flash(error, 6000);
  return !error;
}

// A reload would lose what is being typed. A switch, a slider or a list holds
// nothing half-typed.
function editing() {
  const el = document.activeElement;
  return !!el && ["INPUT", "TEXTAREA"].includes(el.tagName)
    && !["checkbox", "radio", "range"].includes(el.type) && !!el.closest(".prefs");
}

// --- Accounts ---
let accountsBusy = false;
let accountsSupported = true;

async function accountAction(action) {
  if (accountsBusy) return;
  accountsBusy = true;
  document.querySelectorAll('#accounts-list button, .add-row input, .add-row button, #startup_account')
    .forEach(el => { el.disabled = true; });
  const note = document.getElementById('accounts-note');
  note.textContent = 'Aguarde…';
  try {
    await action();
    note.textContent = '';
  } catch (error) {
    note.textContent = String(error);
  } finally {
    accountsBusy = false;
    document.getElementById('new_account_name').disabled = !accountsSupported;
    document.getElementById('add_account').disabled = !accountsSupported;
    document.getElementById('startup_account').disabled = false;
    await loadAccounts();
  }
}

function accountMenu(a, accounts, anchor) {
  const previous=document.getElementById("account-actions");if(previous){if(previous.dataset.open==="true")previous.hidePopover();previous.remove();}
  const menu = document.createElement("div"); menu.id="account-actions";menu.className="account-actions";
  const nativePopover=typeof menu.showPopover==="function";
  if(nativePopover)menu.setAttribute("popover", "auto");
  else {menu.style.position="fixed";menu.style.zIndex="9999";menu.showPopover=()=>{menu.style.display="block";menu.dataset.open="true";};menu.hidePopover=()=>{menu.style.display="none";menu.dataset.open="false";anchor.focus({preventScroll:true});};}menu.setAttribute("role", "menu");menu.setAttribute("aria-label", t("Ações de {0}", [a.name]));
  const actions = [
    ["Abrir conta", () => accountAction(() => invoke("open_account", {id:a.id}))],
    ...( /Win/.test(navigator.platform || navigator.userAgent) ? [[a.detached ? "Reintegrar à janela" : "Abrir em janela separada", () => accountAction(() => invoke(a.detached?"attach_account":"detach_account",{id:a.id}))]] : []),
    ["Usar ao iniciar",()=>accountAction(()=>invoke("set_default_account",{id:a.id}))],
    [a.notifications===false?"Ativar notificações desta conta":"Desativar notificações desta conta",()=>accountAction(()=>invoke("set_account_notifications",{id:a.id,on:a.notifications===false}))],
    ...(sleepOn()||a.keep_awake?[[a.keep_awake?"Permitir a suspensão desta conta":"Manter esta conta sempre conectada",()=>accountAction(()=>invoke("set_account_keep_awake",{id:a.id,on:!a.keep_awake}))]]:[]),
    ...(accountColor(a)?[["Remover cor da conta",()=>accountAction(()=>invoke("set_account_color",{id:a.id,color:null}))]]:[]),
    ["Alterar foto",()=>pickAccountPhoto(a.id)],
    ...(a.photo?[["Remover foto",()=>accountAction(()=>invoke("remove_account_photo",{id:a.id}))]]:[]),
    ["Pasta de downloads…",()=>accountAction(()=>invoke("pick_account_download_dir",{id:a.id}))],
    ...(a.download_dir?[["Usar a pasta padrão",()=>accountAction(()=>invoke("clear_account_download_dir",{id:a.id}))]]:[]),
    ["Renomear",async()=>{const name=await Dlg.prompt("",{title:"Renomear conta",value:a.name,okLabel:"Renomear",requiredMessage:"Informe um nome."});if(name!==null&&name!==a.name)await accountAction(()=>invoke("rename_account",{id:a.id,name}));}],
  ];
  const index=accounts.findIndex(x=>x.id===a.id);
  for(const [delta,label] of [[-1,"Mover para cima"],[1,"Mover para baixo"]]) {
    if(index+delta<0||index+delta>=accounts.length)continue;
    actions.push([label,()=>accountAction(()=>{const ids=accounts.map(x=>x.id);[ids[index],ids[index+delta]]=[ids[index+delta],ids[index]];return invoke("reorder_accounts",{ids});})]);
  }
  if(accounts.length>1)actions.push(["Remover conta",async()=>{if(await Dlg.confirm("A sessão local desta conta será apagada. Para usá-la novamente, você precisará ler o QR code.",{title:t('Remover "{0}"?',[a.name]),okLabel:"Remover",danger:true}))await accountAction(()=>invoke("remove_account",{id:a.id}));}]);
  for(const [label,action] of actions){const button=document.createElement("button");button.type="button";button.textContent=label;button.setAttribute("role","menuitem");if(label==="Remover conta")button.className="danger";button.onclick=()=>{menu.hidePopover();menu.dataset.open="false";action();};menu.appendChild(button);}
  const lifecycle=new AbortController();
  const originalHide=menu.hidePopover.bind(menu);
  function afterClose(){menu.dataset.open="false";anchor.setAttribute("aria-expanded","false");lifecycle.abort();if(anchor.isConnected&&!document.querySelector('.dlg-backdrop,.account-actions[data-open="true"]'))anchor.focus({preventScroll:true});}
  menu.hidePopover=()=>{originalHide();afterClose();};
  function place(){
    const r=anchor.getBoundingClientRect(),m=menu.getBoundingClientRect(),padding=12,gap=6;
    const pane=document.querySelector('.prefs').getBoundingClientRect();
    if(!anchor.isConnected||r.bottom<pane.top||r.top>pane.bottom){menu.hidePopover();return;}
    const below=Math.max(0,innerHeight-padding-r.bottom-gap),above=Math.max(0,r.top-gap-padding),natural=menu.scrollHeight+2;
    const down=below>=natural||below>=above;
    menu.style.maxHeight=Math.max(40,Math.min(innerHeight-24,down?below:above))+"px";
    const height=menu.getBoundingClientRect().height;
    const top=down?r.bottom+gap:r.top-height-gap;
    const edge=document.documentElement.dir==="rtl"?r.left:r.right-m.width;
    menu.style.left=Math.max(padding,Math.min(edge,innerWidth-m.width-padding))+"px";
    menu.style.top=Math.max(padding,Math.min(top,innerHeight-height-padding))+"px";
  }
  menu.addEventListener("toggle",e=>{menu.dataset.open=String(e.newState==="open");anchor.setAttribute("aria-expanded",String(e.newState==="open"));if(e.newState==="closed")afterClose();});
  menu.addEventListener("keydown",e=>{
    if(e.key==="Escape"){e.preventDefault();menu.hidePopover();return;}
    const buttons=[...menu.querySelectorAll("button")],at=buttons.indexOf(document.activeElement);
    if(["ArrowDown","ArrowUp","Home","End"].includes(e.key)){e.preventDefault();const next=e.key==="Home"?0:e.key==="End"?buttons.length-1:(at+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length;buttons[next].focus();}
  });
  window.addEventListener("resize",place,{signal:lifecycle.signal});
  document.addEventListener("scroll",place,{capture:true,signal:lifecycle.signal});
  if(!nativePopover)document.addEventListener("pointerdown",e=>{if(!menu.contains(e.target)&&!anchor.contains(e.target))menu.hidePopover();},{signal:lifecycle.signal});
  document.body.appendChild(menu);menu.showPopover();menu.dataset.open="true";anchor.setAttribute("aria-expanded","true");place();menu.querySelector("button").focus();

}
const PHOTO_MAX_BYTES = 5 * 1024 * 1024, PHOTO_SIZE = 96;

// Pick a PNG/JPEG, crop it to a centred square, scale it to 96x96 and hand the
// PNG bytes to the backend (which validates and stores them per account).
function pickAccountPhoto(id) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg";
  input.onchange = async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const note = document.getElementById("accounts-note");
    if (file.size > PHOTO_MAX_BYTES) { note.textContent = t("A imagem tem mais de 5 MB."); return; }
    await accountAction(async () => {
      let png;
      try {
        const bmp = await createImageBitmap(file);
        const side = Math.min(bmp.width, bmp.height);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = PHOTO_SIZE;
        canvas.getContext("2d").drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
        const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
        png = Array.from(new Uint8Array(await blob.arrayBuffer()));
      } catch (e) {
        throw new Error(t("Não foi possível ler a imagem."));
      }
      await invoke("set_account_photo", { id, png });
    });
  };
  input.click();
}

// An account's colour, or "" unless it is exactly #rrggbb.
function accountColor(a) {
  return /^#[0-9a-f]{6}$/.test(a.color) ? a.color : "";
}

// The colour dot of an account row, which is also its picker. Saved at once.
function colorPicker(a) {
  const input = document.createElement("input");
  input.type = "color";
  input.className = accountColor(a) ? "account-color" : "account-color unset";
  input.value = accountColor(a) || "#808080";
  input.title = t("Cor da conta de {0}", [a.name]);
  input.setAttribute("aria-label", input.title);
  input.addEventListener("input", (e) => e.stopPropagation());
  // Redrawing the list would close the picker and lose the choice.
  input.addEventListener("click", () => { input.dataset.picking = "true"; });
  // The window losing focus also blurs the input, but leaves it active.
  input.addEventListener("blur", () => { if (document.activeElement !== input) delete input.dataset.picking; });
  input.addEventListener("change", () => { delete input.dataset.picking; return accountAction(() => invoke("set_account_color", { id: a.id, color: input.value })); });
  return input;
}

function renderAccounts(accounts) {
  const list=document.getElementById("accounts-list"),startup=document.getElementById("startup_account");
  if(document.getElementById("account-actions")?.dataset.open==="true"||document.activeElement?.dataset?.picking)return;
  list.replaceChildren();startup.replaceChildren();
  for(const a of accounts){
    const option=document.createElement("option");option.value=a.id;option.textContent=a.name;option.selected=a.is_default;startup.appendChild(option);
    const row=document.createElement("div");row.className="account-row";
    const avatar=document.createElement("span");avatar.className="account-avatar";avatar.setAttribute("aria-hidden","true");if(a.photo){const img=document.createElement("img");img.src=a.photo;img.alt="";avatar.classList.add("has-photo");avatar.appendChild(img);}else avatar.textContent=a.name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
    const open=document.createElement("button");open.type="button";open.className="account-open";open.setAttribute("aria-label",t("Abrir {0}",[a.name]));
    const name=document.createElement("span");name.className="acct-name";name.textContent=a.name;
    const info=document.createElement("span");info.className="acct-subtitle";info.textContent=a.detached?"Em janela separada":a.asleep?"Suspensa: abra para receber mensagens":a.keep_awake?"Sempre conectada":a.is_default?"Conta ao iniciar":"WhatsApp";info.id="account-info-"+a.id;open.setAttribute("aria-describedby",info.id);open.append(name,info);open.onclick=()=>accountAction(()=>invoke("open_account",{id:a.id}));
    row.append(avatar,colorPicker(a),open);
    if(a.unread){const badge=document.createElement("span");badge.className="acct-unread";badge.textContent=a.unread;badge.title=t("{0} conversas não lidas",[a.unread]);row.appendChild(badge);}
    if(a.notifications===false){const off=document.createElement("span");off.className="acct-muted";off.textContent="🔕";off.title=t("Notificações desativadas para esta conta");off.setAttribute("role","img");off.setAttribute("aria-label",off.title);row.appendChild(off);}
    const more=document.createElement("button");more.type="button";more.className="account-more secondary";more.textContent="Opções";more.setAttribute("aria-label",t("Opções de {0}",[a.name]));more.setAttribute("aria-haspopup","menu");more.onclick=()=>accountMenu(a,accounts,more);row.appendChild(more);list.appendChild(row);
  }
}

async function loadAccounts() {
  try {
    const accounts = await invoke("list_accounts");
    renderAccounts(accounts);
  } catch (e) {
    document.getElementById('accounts-note').textContent = t('Não foi possível carregar as contas: {0}', [String(e)]);
  }
}

// Code contributors, credited on the About page. Links open in the browser
// through the backend, which builds the github.com address itself.
const CONTRIBUTORS = ["karem505", "matheuscardosoj", "janbridley", "maerlin", "LILQK", "vrieza", "t43riz"];
function renderContributors() {
  const list = document.getElementById("contributors");
  if (!list) return;
  for (const login of CONTRIBUTORS) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "https://github.com/" + login;
    a.textContent = login;
    a.addEventListener("click", (e) => {
      e.preventDefault();
      invoke("open_contributor", { login }).catch(() => {});
    });
    li.appendChild(a);
    list.appendChild(li);
  }
}

async function addAccount() {
  const input = document.getElementById("new_account_name");
  const name = input.value.trim();
  if (!name || accountsBusy) return;
  await accountAction(async () => {
    await invoke("add_account", { name });
    input.value = "";
  });
}

// --- Problems (GitHub issues) ---
// Fetched only when Refresh is clicked (never on opening Settings). Switching tabs
// reuses the in-memory result, so there is no polling and no extra requests.

const issueCache = { open: null, closed: null };
let currentIssueState = "open";
let issueRequest = 0;
// Nothing is fetched until the user clicks Refresh: opening Settings must not
// contact GitHub by itself.
let issuesRequested = false;

function issueDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(I18n.locale(), { dateStyle: "medium" }).format(d);
  } catch (e) {
    return d.toLocaleDateString();
  }
}

function issueMatches(issue, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const labels = (issue.labels || []).map((l) => l.name);
  return [`#${issue.number}`, issue.title, issue.author, ...labels]
    .some((v) => String(v || "").toLowerCase().includes(q));
}

function renderIssues(error) {
  const list = document.getElementById("issues_list");
  const note = document.getElementById("issues_note");
  if (!list || !note) return;
  list.replaceChildren();
  const items = issueCache[currentIssueState];
  if (items === null) {
    note.textContent = issuesRequested
      ? t("Carregando issues…")
      : t("Clique em Atualizar para carregar as issues do GitHub.");
    return;
  }
  const shown = items.filter((issue) =>
    issueMatches(issue, document.getElementById("issues_filter").value));
  note.textContent = error || (shown.length ? "" : t("Nenhuma issue encontrada."));
  for (const issue of shown) {
    const li = document.createElement("li");
    li.className = "issue";
    const link = document.createElement("a");
    link.href = issue.url || `https://github.com/silvkn1/wastaw/issues/${issue.number}`;
    link.textContent = `#${issue.number} ${issue.title}`;
    link.addEventListener("click", (e) => {
      e.preventDefault();
      invoke("open_issue", { number: issue.number }).catch((err) => flash(String(err)));
    });
    li.appendChild(link);

    const meta = document.createElement("span");
    meta.className = "issue-meta";
    const parts = [];
    if (issue.author) parts.push(t("por {0}", [issue.author]));
    const when = issueDate(issue.created_at);
    if (when) parts.push(when);
    parts.push(t("{0} comentários", [issue.comments]));
    meta.textContent = parts.join(" · ");
    li.appendChild(meta);

    if (issue.labels && issue.labels.length) {
      const labels = document.createElement("span");
      labels.className = "issue-labels";
      for (const item of issue.labels) {
        const tag = document.createElement("span");
        tag.className = "issue-label";
        tag.textContent = item.name;
        if (/^[0-9a-f]{6}$/i.test(item.color || "")) {
          tag.style.borderColor = `#${item.color}`;
          tag.style.backgroundColor = `#${item.color}22`;
        }
        labels.appendChild(tag);
      }
      li.appendChild(labels);
    }
    list.appendChild(li);
  }
}

async function loadIssues(refresh) {
  issuesRequested = true;
  const state = currentIssueState;
  const request = ++issueRequest;
  if (refresh) {
    issueCache.open = null;
    issueCache.closed = null;
  } else if (issueCache[state]) {
    renderIssues();
    return;
  }
  issueCache[state] = null;
  renderIssues();
  try {
    const items = await invoke("get_issues", { state, refresh: Boolean(refresh) });
    if (request !== issueRequest) return;
    issueCache[state] = items;
    renderIssues();
  } catch (e) {
    if (request !== issueRequest) return;
    issueCache[state] = [];
    renderIssues(t("Não foi possível carregar as issues: {0}", [String(e)]));
  }
}

function setIssuesTab(state) {
  if (state === currentIssueState) return;
  currentIssueState = state;
  for (const [name, button] of [["open", "issues_tab_open"], ["closed", "issues_tab_closed"]]) {
    document.getElementById(button).setAttribute("aria-selected", String(name === state));
  }
  document.getElementById("issues_filter").value = "";
  if (issuesRequested) loadIssues(false);
  else renderIssues();
}

window.addEventListener("DOMContentLoaded", () => {
  // The macOS rows stay hidden until load() knows the platform.
  document.getElementById("menubar_only").addEventListener("change", syncMenuBarIconRow);
  document.getElementById("hide_dock_icon").addEventListener("change", syncMenuBarIconRow);
  load({ keep: edits }).catch((e) => flash(String(e), 6000));
  loadAccounts();
  loadLock();
  wireLock();
  document.getElementById("relaunch").addEventListener("click", async () => {
    await queue;
    try { await invoke("restart_app"); } catch (e) { flash(String(e), 6000); }
  });
  // Every setting saves through here; a change to one control has already done
  // its own work by the time it bubbles up.
  document.querySelector(".prefs").addEventListener("change", (event) => {
    const el = event.target;
    if (el.name !== "tint" && !SETTING_IDS.includes(el.id)) return;
    // These show at once on this page; saving passes them to the others.
    if (el.name === "tint") document.documentElement.dataset.tint = el.value;
    if (el.id === "glass" || el.id === "lite_mode") showGlass(document.getElementById("glass").value === "on");
    if (el.id === "sleep_idle_hours") syncSleepNote();
    if (el.id === "language") I18n.setLang(el.value);
    if (PROXY.includes(el.id)) proxyError = "";
    syncDependents();
    syncCards();
    showProxyProblem();
    save(el.name === "tint" ? "tint" : el.id);
  });
  for (const id of ["quiet_start", "quiet_end"]) {
    const field = document.getElementById(id);
    field.addEventListener("blur", () => { if (!field.value && shown) field.value = shown[id]; });
  }
  for (const card of document.querySelectorAll("button[data-for]")) {
    card.addEventListener("click", () => {
      const select = document.getElementById(card.dataset.for);
      select.value = card.dataset.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  document.getElementById("menu_bar_icon").addEventListener("change", (e) => { menuBarIconChecked = e.target.checked; });
  document.getElementById("proxy_mode").addEventListener("change", syncProxyRows);
  document.getElementById("add_account").addEventListener("click", addAccount);
  renderContributors();
  document.getElementById("issues_refresh").addEventListener("click", () => loadIssues(true));
  document.getElementById("issues_tab_open").addEventListener("click", () => setIssuesTab("open"));
  document.getElementById("issues_tab_closed").addEventListener("click", () => setIssuesTab("closed"));
  document.getElementById("issues_filter").addEventListener("input", () => renderIssues());
  document.getElementById("issues_new").addEventListener("click", () => {
    document.getElementById("issues_form").hidden = false;
    document.getElementById("issue_title").focus();
  });
  document.getElementById("issue_cancel").addEventListener("click", () => {
    document.getElementById("issues_form").hidden = true;
  });
  document.getElementById("issues_form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await invoke("open_new_issue", {
        title: document.getElementById("issue_title").value,
        body: document.getElementById("issue_body").value,
        labels: document.getElementById("issue_labels").value,
      });
      document.getElementById("issues_form").hidden = true;
      delete document.getElementById("issues_form").dataset.edited;
      flash(t("O GitHub foi aberto. Envie a issue por lá e clique em Atualizar."), 6000);
    } catch (err) {
      flash(String(err), 6000);
    }
  });
  renderIssues();
  document.getElementById('startup_account').addEventListener('change', event => {
    const id = event.target.value;
    accountAction(() => invoke('set_default_account', { id }));
  });
  document.getElementById("new_account_name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") addAccount();
  });
  document.getElementById("record_hotkey").addEventListener("click", () => toggleRecording("hotkey", "record_hotkey"));
  document.getElementById("record_blur_hotkey").addEventListener("click", () => toggleRecording("blur_hotkey", "record_blur_hotkey"));
  document.getElementById("choose_download_dir").addEventListener("click", chooseDownloadDir);
  document.getElementById("reset_download_dir").addEventListener("click", resetDownloadDir);
  document.getElementById("choose_notification_sound").addEventListener("click", chooseNotificationSound);
  document.getElementById("reset_notification_sound").addEventListener("click", resetNotificationSound);
  document.getElementById("notification_sound").addEventListener("change", showVolumes);
  // The value shows while dragging; it is saved on release.
  for (const id of VOLUMES) document.getElementById(id).addEventListener("input", showVolumes);
  document.getElementById("choose_icon").addEventListener("click", chooseIcon);
  document.getElementById("reset_icon").addEventListener("click", resetIcon);
  document.getElementById("quiet_hours").addEventListener("change", syncQuietRow);
  document.getElementById("export_backup").addEventListener("click", exportBackup);
  document.getElementById("import_backup").addEventListener("click", importBackup);
  // The tray, a shortcut or another window may have changed things meanwhile.
  window.addEventListener("focus", () => {
    const busy = () => saving > 0 || editing();
    // Nothing loaded yet: try again, keeping what was changed meanwhile.
    if (shown) load({ skip: busy, keep: edits }).then(() => { if (!busy()) save(); }).catch(() => {});
    else if (!busy()) save();
  });
});

// --- App lock ---

async function loadLock() {
  let s;
  try {
    s = await invoke("get_lock_status");
  } catch (e) {
    return;
  }
  const disabled = document.getElementById("lock-disabled");
  const enabled = document.getElementById("lock-enabled");
  disabled.hidden = s.enabled;
  enabled.hidden = !s.enabled;

  if (s.enabled) {
    const row = document.getElementById("biometric_row");
    row.hidden = !s.biometric_available;
    document.getElementById("biometric_label").textContent = t("Usar {0}", [s.biometric_label]);
    document.getElementById("biometric_enabled").checked = s.biometric_enabled;
    document.getElementById("lock_on_launch").checked = s.lock_on_launch;
    document.getElementById("lock_on_hide").checked = s.lock_on_hide;
    document.getElementById("idle_min").value = String(Math.round(s.idle_secs / 60));
  }
}

async function saveLockOptions() {
  const idleMin = parseInt(document.getElementById("idle_min").value, 10) || 0;
  await invoke("set_app_lock_options", {
    lockOnLaunch: document.getElementById("lock_on_launch").checked,
    lockOnHide: document.getElementById("lock_on_hide").checked,
    idleSecs: Math.max(0, idleMin) * 60,
  });
}

function wireLock() {
  document.getElementById("enable_lock").addEventListener("click", async () => {
    const a = document.getElementById("lock_pw1").value;
    const b = document.getElementById("lock_pw2").value;
    try {
      await invoke("set_app_lock_password", { new: a, confirm: b });
      document.getElementById("lock_pw1").value = "";
      document.getElementById("lock_pw2").value = "";
      await loadLock();
    } catch (e) { await Dlg.alert(String(e), { title: "Não foi possível ativar o bloqueio" }); }
  });

  document.getElementById("lock_now").addEventListener("click", async () => {
    try { await invoke("lock_app"); } catch (e) { await Dlg.alert(String(e), { title: "Não foi possível bloquear" }); }
  });

  document.getElementById("change_pw").addEventListener("click", async () => {
    const current = await Dlg.prompt("", {
      title: "Senha atual",
      password: true,
      okLabel: "Continuar",
      requiredMessage: "Informe sua senha atual.",
    });
    if (current === null) return;
    const next = await Dlg.prompt("Pelo menos 6 caracteres.", {
      title: "Nova senha",
      password: true,
      okLabel: "Alterar",
      requiredMessage: "Informe uma nova senha.",
    });
    if (next === null) return;
    try {
      await invoke("change_app_lock_password", { current, new: next, confirm: next });
      await Dlg.alert("Sua senha de bloqueio foi alterada.", { title: "Senha alterada" });
    } catch (e) { await Dlg.alert(String(e), { title: "Não foi possível alterar a senha" }); }
  });

  document.getElementById("disable_lock").addEventListener("click", async () => {
    const current = await Dlg.prompt("Informe sua senha atual para desativar o bloqueio.", {
      title: "Desativar bloqueio",
      password: true,
      okLabel: "Desativar",
      danger: true,
      requiredMessage: "Informe sua senha atual.",
    });
    if (current === null) return;
    try {
      await invoke("disable_app_lock", { current });
      await loadLock();
    } catch (e) { await Dlg.alert(String(e), { title: "Não foi possível desativar o bloqueio" }); }
  });

  document.getElementById("biometric_enabled").addEventListener("change", async (e) => {
    try {
      await invoke("set_biometric_enabled", { enabled: e.target.checked });
    } catch (err) {
      e.target.checked = !e.target.checked; // revert on failure
      await Dlg.alert(String(err), { title: "Não foi possível alterar a biometria" });
    }
    await loadLock();
  });

  const reportLockOptionFailure = (e) => Dlg.alert(String(e), { title: "Não foi possível salvar" });
  for (const id of ["lock_on_launch", "lock_on_hide"]) {
    document.getElementById(id).addEventListener("change", () => saveLockOptions().catch(reportLockOptionFailure));
  }
  document.getElementById("idle_min").addEventListener("change", () => saveLockOptions().catch(reportLockOptionFailure));
}

// --- Shortcut recorder ---

let recordingHotkey = false;
let hotkeyPrev = "";
let recordInputId = "hotkey";
let recordBtnId = "record_hotkey";
const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta"]);

function setHotkeyHint(msg) {
  const hint = document.getElementById("hotkey_hint");
  if (!msg) { hint.hidden = true; hint.textContent = ""; }
  else { hint.textContent = msg; hint.hidden = false; }
}

function stopRecording(restore) {
  if (!recordingHotkey) return;
  recordingHotkey = false;
  window.removeEventListener("keydown", onRecordKeydown, true);
  window.removeEventListener("blur", onRecordBlur, true);
  const btn = document.getElementById(recordBtnId);
  btn.textContent = "Gravar";
  btn.classList.remove("recording");
  if (restore) document.getElementById(recordInputId).value = hotkeyPrev;
}

function onRecordBlur() { setHotkeyHint(""); stopRecording(true); }

function onRecordKeydown(e) {
  e.preventDefault();
  e.stopPropagation();
  if (MODIFIER_KEYS.has(e.key)) return;            // ignore bare modifiers
  if (e.key === "Escape") { setHotkeyHint(""); stopRecording(true); return; }
  const mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey };
  const accel = window.HotkeyFmt.comboToAccelerator(mods, e.code);
  if (accel === null) { setHotkeyHint("Tecla não suportada. Tente outra."); return; }
  if (!window.HotkeyFmt.isValidCombo(mods, e.code)) {
    setHotkeyHint("Inclua Ctrl, Alt ou Shift.");
    return;
  }
  const recorded = recordInputId;
  document.getElementById(recorded).value = window.HotkeyFmt.toDisplay(accel);
  setHotkeyHint("");
  stopRecording(false);
  save(recorded);
}

function toggleRecording(inputId, btnId) {
  if (recordingHotkey) { setHotkeyHint(""); stopRecording(true); return; }
  recordingHotkey = true;
  recordInputId = inputId;
  recordBtnId = btnId;
  hotkeyPrev = document.getElementById(inputId).value;
  const btn = document.getElementById(btnId);
  btn.textContent = "Pressione as teclas… (Esc cancela)";
  btn.classList.add("recording");
  setHotkeyHint("");
  window.addEventListener("keydown", onRecordKeydown, true);
  window.addEventListener("blur", onRecordBlur, true);
}
