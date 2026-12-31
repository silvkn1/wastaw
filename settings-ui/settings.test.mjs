// Settings page behaviour on the real index.html with its real scripts, using a
// small DOM of our own (no dependencies). Run: node settings-ui/settings.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import assert from "node:assert/strict";
import { test } from "node:test";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const html = read("./index.html");
const I18n = createRequire(import.meta.url)("./i18n.js");
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
const plain = (v) => JSON.parse(JSON.stringify(v));

// --- A small DOM -------------------------------------------------------------
const VOID = new Set(["meta", "link", "input", "br", "img", "hr"]);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|nbsp);/g, (_, n) => ENTITIES[n]);

function compound(sel) {
  const parts = sel.match(/^[a-zA-Z0-9-]+|#[\w-]+|\.[\w-]+|\[[^\]]+\]|:checked|:not\([^)]*\)/g) || [];
  assert.equal(parts.join(""), sel, "unsupported selector: " + sel);
  return (el) => parts.every((p) => {
    if (p[0] === "#") return el.id === p.slice(1);
    if (p[0] === ".") return el.classList.contains(p.slice(1));
    if (p === ":checked") return el.checked;
    if (p.startsWith(":not(")) return p.slice(5, -1).split("|").every((s) => !compound(s)(el));
    if (p[0] === "[") {
      const m = /^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(p);
      return m[2] === undefined ? el.hasAttribute(m[1]) : el.getAttribute(m[1]) === m[2];
    }
    return el.tagName === p.toUpperCase();
  });
}

function matcher(selector) {
  // The list inside :not() is kept in one piece.
  const whole = selector.replace(/:not\(([^)]*)\)/g, (_, list) => `:not(${list.replace(/\s+/g, "").replace(/,/g, "|")})`);
  const groups = whole.split(",").map((group) => {
    const tokens = group.trim().replace(/\s*>\s*/g, " > ").split(/\s+/);
    const steps = [];
    let child = false;
    for (const token of tokens) {
      if (token === ">") { child = true; continue; }
      steps.push({ test: compound(token), child });
      child = false;
    }
    return steps;
  });
  const matches = (el, steps, i) => {
    if (!steps[i].test(el)) return false;
    if (i === 0) return true;
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (matches(p, steps, i - 1)) return true;
      if (steps[i].child) return false;
    }
    return false;
  };
  return (el) => groups.some((steps) => matches(el, steps, steps.length - 1));
}

class Text {
  constructor(value) { this.nodeType = 3; this.nodeValue = value; this.parentElement = null; }
  get textContent() { return this.nodeValue; }
}

class Element {
  constructor(tag, doc) {
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.doc = doc; this.attrs = new Map();
    this.childNodes = []; this.parentElement = null; this.listeners = {}; this.style = {};
  }
  get id() { return this.getAttribute("id") || ""; }
  set id(v) { this.setAttribute("id", v); }
  getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
  setAttribute(n, v) { this.attrs.set(n, String(v)); }
  hasAttribute(n) { return this.attrs.has(n); }
  removeAttribute(n) { this.attrs.delete(n); }
  flag(n, on) { if (on) this.setAttribute(n, ""); else this.removeAttribute(n); }
  get hidden() { return this.hasAttribute("hidden"); }
  set hidden(v) { this.flag("hidden", v); }
  get disabled() { return this.hasAttribute("disabled"); }
  set disabled(v) { this.flag("disabled", v); }
  get className() { return this.getAttribute("class") || ""; }
  set className(v) { this.setAttribute("class", v); }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean);
    const set = (items) => { this.className = items.join(" "); };
    const classes = {
      contains: (c) => list().includes(c),
      add: (c) => { if (!list().includes(c)) set([...list(), c]); },
      remove: (c) => { if (list().includes(c)) set(list().filter((x) => x !== c)); },
      toggle: (c, force = !list().includes(c)) => { classes[force ? "add" : "remove"](c); return force; },
    };
    return classes;
  }
  get dataset() {
    const name = (k) => "data-" + String(k).replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
    return new Proxy({}, {
      get: (_, k) => this.getAttribute(name(k)) ?? undefined,
      set: (_, k, v) => { this.setAttribute(name(k), v); return true; },
      deleteProperty: (_, k) => { this.removeAttribute(name(k)); return true; },
    });
  }
  get name() { return this.getAttribute("name") || ""; }
  get type() { return this.getAttribute("type") || ""; }
  set type(v) { this.setAttribute("type", v); }
  get placeholder() { return this.getAttribute("placeholder") || ""; }
  get title() { return this.getAttribute("title") || ""; }
  set title(v) { this.setAttribute("title", v); }
  get hash() { return this.getAttribute("href") || ""; }
  get options() { return this.querySelectorAll("option"); }
  get selected() { return !!this._selected; }
  set selected(v) { this._selected = !!v; }
  get value() {
    if (this.tagName === "SELECT") {
      const options = this.options;
      const chosen = options.find((o) => o.value === this._value) || (this._value === undefined ? options[0] : undefined);
      return chosen ? chosen.value : "";
    }
    if (this.tagName === "OPTION") return this._value ?? this.getAttribute("value") ?? this.textContent;
    return this._value ?? this.getAttribute("value") ?? "";
  }
  set value(v) { this._value = String(v); }
  get checked() { return this._checked ?? this.hasAttribute("checked"); }
  set checked(v) {
    if (v && this.type === "radio") {
      for (const other of this.doc.root.querySelectorAll(`input[name="${this.name}"]`)) other._checked = false;
    }
    this._checked = !!v;
  }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(v) { this.replaceChildren(); if (v !== "") this.appendChild(new Text(String(v))); }
  detach(node) {
    const from = node.parentElement;
    if (from) from.childNodes.splice(from.childNodes.indexOf(node), 1);
  }
  insertBefore(node, ref) {
    this.detach(node);
    node.parentElement = this;
    const at = ref ? this.childNodes.indexOf(ref) : -1;
    if (at < 0) this.childNodes.push(node); else this.childNodes.splice(at, 0, node);
    return node;
  }
  appendChild(node) { return this.insertBefore(node, null); }
  append(...nodes) { for (const n of nodes) this.appendChild(typeof n === "string" ? new Text(n) : n); }
  prepend(node) { this.insertBefore(node, this.childNodes[0] || null); }
  replaceChildren(...nodes) {
    for (const child of this.childNodes) child.parentElement = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  remove() { this.detach(this); this.parentElement = null; }
  contains(node) {
    for (let n = node; n; n = n.parentElement) if (n === this) return true;
    return false;
  }
  matches(sel) { return matcher(sel)(this); }
  closest(sel) {
    const test = matcher(sel);
    for (let e = this; e; e = e.parentElement) if (test(e)) return e;
    return null;
  }
  querySelectorAll(sel) {
    const test = matcher(sel), out = [];
    const walk = (el) => { for (const c of el.children) { if (test(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatchEvent(event) {
    event.target ||= this;
    for (let e = this; e && !event.stopped; e = event.bubbles ? e.parentElement : null) {
      for (const fn of [...(e.listeners[event.type] || [])]) fn.call(e, event);
    }
    if (event.bubbles && !event.stopped) this.doc.emit(event);
    return !event.defaultPrevented;
  }
  focus() { this.doc.activeElement = this; }
  select() {}
  // <dialog>, as far as the page uses it.
  get open() { return this.hasAttribute("open"); }
  showModal() { this.setAttribute("open", ""); }
  close() {
    if (!this.open) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Ev("close"));
  }
  // Like a browser: leaving a field whose value was typed fires `change`.
  blur() {
    if (this.doc.activeElement !== this) return;
    this.doc.activeElement = this.doc.body;
    if (this.typed) { this.typed = false; this.dispatchEvent(new Ev("change", { bubbles: true })); }
    this.dispatchEvent(new Ev("blur"));
  }
  click() { this.dispatchEvent(new Ev("click", { bubbles: true })); if (this.onclick) this.onclick({ preventDefault() {} }); }
}

class Ev {
  constructor(type, init = {}) {
    this.type = type; this.bubbles = !!init.bubbles; this.target = null;
    this.defaultPrevented = false; this.stopped = false; Object.assign(this, init);
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
}

function parse(source) {
  const doc = { listeners: {}, hidden: true, readyState: "complete" };
  doc.emit = (event) => { for (const fn of [...(doc.listeners[event.type] || [])]) fn(event); };
  const root = new Element("html", doc);
  doc.root = root;
  const stack = [root];
  const tokens = source.replace(/<!--[\s\S]*?-->|<!doctype[^>]*>|<script[\s\S]*?<\/script>/gi, "").match(/<[^>]+>|[^<]+/g);
  for (const token of tokens) {
    if (token.startsWith("</")) { if (stack.length > 1) stack.pop(); continue; }
    if (token[0] !== "<") { if (token.trim()) stack.at(-1).appendChild(new Text(decode(token))); continue; }
    const [, tag, rest] = /^<([a-zA-Z0-9-]+)([\s\S]*?)\/?>$/.exec(token);
    if (tag === "html") continue;
    const el = new Element(tag, doc);
    for (const [, name, value] of rest.matchAll(/([^\s=/>]+)(?:="([^"]*)")?/g)) el.setAttribute(name, decode(value ?? ""));
    stack.at(-1).appendChild(el);
    if (!VOID.has(tag) && !token.endsWith("/>")) stack.push(el);
  }
  doc.body = root.querySelector("body");
  doc.documentElement = root;
  doc.activeElement = doc.body;
  doc.getElementById = (id) => root.querySelector("#" + id);
  doc.querySelector = (sel) => root.querySelector(sel);
  doc.querySelectorAll = (sel) => root.querySelectorAll(sel);
  doc.createElement = (tag) => new Element(tag, doc);
  doc.createElementNS = (_, tag) => new Element(tag, doc);
  doc.addEventListener = (type, fn) => (doc.listeners[type] ||= []).push(fn);
  doc.removeEventListener = () => {};
  return doc;
}

// What style.css hides while searching or for a switch that is off.
const HIDES = [...read("./style.css").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*display:\s*none !important[^{}]*\}/g)]
  .flatMap((rule) => rule[1].split(/,(?![^(]*\))/))
  .map((selector) => selector.trim())
  .filter((selector) => /searching|no-match|data-off/.test(selector));

// --- The page with its scripts ----------------------------------------------
const STORED = {
  language: "pt-BR", zoom: 1, theme: "system", tint: "green", glass: false, lite_mode: "off", title_bar: "auto", rendering: "auto",
  close_to_tray: true, start_minimized: false, autostart: false, notifications: true, notification_sound: true,
  notification_volume: 100, call_volume: 80, notification_sound_file: null, download_dir: null,
  hotkey_enabled: true, hotkey: "CmdOrCtrl+Shift+W", blur_hotkey_enabled: false, blur_hotkey: "CmdOrCtrl+Shift+B",
  menu_bar_icon: true, menubar_only: false, hide_dock_icon: false, single_window: false, notify_when_focused: true,
  notify_active_chat: true, respect_muted: true, quiet_hours: false, quiet_start: "22:00", quiet_end: "08:00",
  suppress_web_notification_sounds: false, auto_update_check: true, auto_update_install: false,
  hide_app_banner: true, page_overlays: true, sidebar_resize: false, send_animation: true, typing_dots: true, receive_animation: true, focus_mode: true, show_unread_counts: true,
  show_profile_picker: false, sleep_idle_hours: 0, auto_extract_zips: false, notify_when_locked: false,
  block_capture: false, warn_sensitive: false, account_tabs: true, proxy_mode: "off", proxy_host: "", proxy_port: 0,
  modes: [], replies: [],
};
const VIEW = { platform: "windows", menubar_supported: false, proxy_supported: true, single_window_supported: false, single_window_active: true, accounts_supported: true, restart_needed: false };

async function page({ stored = {}, view = {}, fail, gate, hash = "", translate, locked = false, answer = false, failLoad, refuseProxy, tutorial = false, platform = "Win32" } = {}) {
  const doc = parse(html);
  const state = { stored: { ...plain(STORED), ...stored }, view: { ...VIEW, ...view }, fail, gate, failLoad, refuseProxy };
  const calls = [], timers = [], confirms = [], observers = [], winListeners = {};
  const invoke = async (cmd, args) => {
    calls.push([cmd, args && plain(args)]);
    if (cmd === "get_settings") {
      if (state.failLoad) throw state.failLoad;
      return plain({ ...state.stored, ...state.view });
    }
    if (cmd === "set_settings") {
      if (state.gate) await state.gate();
      if (state.fail) throw state.fail;
      if (state.failSave) throw state.failSave;
      const refused = typeof state.refuseProxy === "function" ? state.refuseProxy(args.settings.proxy_host) : state.refuseProxy;
      if (refused && args.settings.proxy_mode !== "off") throw "proxy: " + refused;
      state.stored = plain(args.settings);
      for (const key of Object.keys(VIEW)) delete state.stored[key];
      return null;
    }
    if (cmd === "list_accounts") return [];
    if (cmd === "get_lock_status") return { enabled: locked, biometric_available: false, biometric_label: "", idle_secs: 0 };
    if (cmd === "list_reminders") return [];
    if (cmd === "tutorial_pending") return tutorial;
    if (cmd === "notification_diagnostics") return { accounts: [], adapters: {}, recent: [], native: {}, recording: true };
    return null;
  };
  let lang = "pt-BR";
  const ctx = {
    document: doc, Event: Ev, AbortController,
    navigator: { platform, userAgent: platform },
    location: { hash }, history: { replaceState() {} },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} disconnect() {} },
    I18n: { lang: () => lang, locale: () => lang, setLang: (next) => { lang = next; } },
    t: (s, args) => (args || []).reduce((out, a, i) => out.split(`{${i}}`).join(String(a)), s),
    Dlg: { confirm: async (message, o) => { confirms.push({ message, o }); return answer; }, alert: async () => {}, prompt: async () => null },
    __TAURI__: { core: { invoke } },
    addEventListener: (type, fn) => (winListeners[type] ||= []).push(fn),
    removeEventListener: () => {},
    dispatchEvent: (event) => { for (const fn of winListeners[event.type] || []) fn(event); },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const file of ["hotkey.js", "main.js", "scenes.js", "search.js", "panel.js", "tutorial.js"]) vm.runInContext(read("./" + file), ctx);
  if (translate) {
    // What i18n.js does to the text nodes of the real page.
    const walk = (el) => el.childNodes.forEach((n) => {
      if (n.nodeType === 1) return walk(n);
      const hit = translate[I18n.norm(n.nodeValue)];
      if (hit) n.nodeValue = hit;
    });
    walk(doc.root);
  }
  ctx.dispatchEvent(new Ev("DOMContentLoaded"));
  await flush();

  const $ = (id) => {
    const el = doc.getElementById(id);
    assert.ok(el, "no element #" + id);
    return el;
  };
  const sent = () => calls.filter((c) => c[0] === "set_settings").map((c) => c[1].settings);
  const change = async (id, value) => {
    const el = $(id);
    if (typeof value === "boolean") el.checked = value; else el.value = value;
    el.dispatchEvent(new Ev("change", { bubbles: true }));
    await flush();
  };
  const key = async (name, extra = {}, target = doc.body) => {
    const event = new Ev("keydown", { bubbles: true, key: name, ...extra });
    target.dispatchEvent(event);
    await flush();
    return event;
  };
  const search = async (text) => {
    $("settings_search").value = text;
    $("settings_search").dispatchEvent(new Ev("input", { bubbles: true }));
    await flush();
  };
  // Shown the way style.css decides it, for the search.
  const hides = HIDES.map((selector) => matcher(selector));
  const found = (id) => {
    for (let e = $(id); e && !e.classList.contains("prefs"); e = e.parentElement) {
      if (hides.some((hit) => hit(e))) return false;
      if (e.hidden && !e.classList.contains("group")) return false;
    }
    return true;
  };
  // What the MutationObserver of a browser would do after the page changed.
  const redraw = () => { for (const o of observers) o.fn([]); };
  const click = async (id) => { $(id).click(); await flush(); redraw(); };
  const off = (id) => !!$(id).closest("[data-off]");
  return {
    doc, ctx, state, calls, timers, confirms, observers, $, sent, change, key, search, found, off, redraw, click,
    emit: async (type) => { ctx.dispatchEvent(new Ev(type)); await flush(); },
    closed: () => calls.some((c) => c[0] === "close_app_panel"),
    back: async () => { $("back-to-chat").click(); await flush(); },
    row: (id) => $(id).closest(".row"),
    current: () => doc.querySelectorAll(".prefs>.group").filter((g) => !g.hidden).map((g) => g.id),
  };
}

// --- Structure ---------------------------------------------------------------
const OLD_IDS = "back-to-chat nav_version sec-contas startup_account single_window_row single_window_subtitle single_window accounts-list new_account_name add_account macos-note accounts-note sec-notificacoes notifications notification_sound notification_volume notification_volume_value call_volume call_volume_value notification_sound_file_row notification_sound_file_subtitle choose_notification_sound reset_notification_sound suppress_web_notification_sounds notify_when_focused notify_when_locked notify_active_chat respect_muted quiet_hours quiet_times_row quiet_start quiet_end sec-ambientes modes-list mode_add modes-note mode_editor mode_name mode_accounts mode_blur mode_lock mode_scheduled mode_schedule mode_day_1 mode_day_2 mode_day_3 mode_day_4 mode_day_5 mode_day_6 mode_day_7 mode_from mode_to mode_error mode_cancel sec-paleta replies-list reply_add replies-note reply_editor reply_title reply_text reply_error reply_cancel reminders-list reminders-note sec-sistema close_to_tray start_minimized autostart menu_bar_icon_row menu_bar_icon_subtitle menu_bar_icon menubar_only_subtitle menubar_only hide_dock_icon sec-aparencia theme tint_title tint_subtitle glass account_tabs_row account_tabs zoom hide_app_banner page_overlays sidebar_resize send_animation show_unread_counts show_profile_picker title_bar_row title_bar_subtitle title_bar rendering_row rendering_subtitle rendering language icon_subtitle choose_icon reset_icon icon_note download_dir_subtitle choose_download_dir reset_download_dir auto_extract_zips sleep_idle_hours export_backup import_backup sec-rede proxy_mode proxy_host proxy_port sec-atalhos hotkey_enabled hotkey record_hotkey blur_hotkey_enabled blur_hotkey record_blur_hotkey hotkey_hint sec-seguranca lock-disabled lock_pw1 lock_pw2 enable_lock lock-enabled biometric_row biometric_label biometric_enabled lock_on_launch lock_on_hide idle_min lock_now change_pw disable_lock block_capture warn_sensitive sec-diagnostico test-notification windows-notifications diagnostic-note route-status activity-recording clear-activity notification-history sec-problemas issues_refresh issues_tab_open issues_tab_closed issues_new issues_filter issues_note issues_list issues_form issue_title issue_body issue_labels issue_submit issue_cancel sec-atualizacoes auto_update_check auto_update_install_subtitle auto_update_install upd_current upd_check upd_method upd_last upd_panel upd_title upd_progress upd_message upd_error upd_install upd_apply upd_restart upd_page upd_flatpak upd_command upd_copy upd_notes_box upd_notes contributors relaunch note".split(" ");

const SECTIONS = {
  "sec-geral": ["autostart", "start_minimized", "close_to_tray", "menu_bar_icon_row", "menubar_only", "hide_dock_icon", "language", "choose_download_dir", "auto_extract_zips", "export_backup", "import_backup"],
  "sec-contas": ["accounts-list", "new_account_name", "macos-note", "accounts-note", "account_tabs", "startup_account", "show_profile_picker", "single_window_row", "sleep_idle_hours"],
  "sec-aparencia": ["theme", "tint_title", "glass", "zoom", "send_animation", "typing_dots", "receive_animation", "focus_mode", "sidebar_resize", "show_unread_counts", "page_overlays", "title_bar_row", "choose_icon"],
  "sec-notificacoes": ["notifications", "notification_sound", "choose_notification_sound", "notification_volume", "call_volume", "notify_when_focused", "notify_active_chat", "notify_when_locked", "respect_muted", "quiet_hours", "quiet_times_row", "test-notification", "windows-notifications", "diagnostic-note"],
  "sec-seguranca": ["lock-disabled", "lock-enabled", "block_capture", "warn_sensitive"],
  "sec-ambientes": ["modes-list", "mode_editor", "replies-list", "reply_editor", "reminders-list"],
  "sec-avancado": ["hotkey_enabled", "hotkey", "blur_hotkey_enabled", "blur_hotkey", "hotkey_hint", "proxy_mode", "proxy_host", "proxy_port", "rendering_row", "hide_app_banner", "suppress_web_notification_sounds", "route-status", "activity-recording", "clear-activity", "notification-history", "issues_refresh", "issues_form"],
  "sec-atualizacoes": ["auto_update_check", "auto_update_install", "upd_check", "contributors"],
};

test("every earlier id is kept, once", () => {
  const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(OLD_IDS.filter((id) => !ids.includes(id)), []);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  for (const gone of ["save", "proxy_restart", "proxy_restart_btn"]) assert.ok(!ids.includes(gone), gone);
});

test("eight sections in the navigation order, each with its rows", () => {
  const doc = parse(html);
  const order = Object.keys(SECTIONS);
  assert.deepEqual(doc.querySelectorAll(".settings-nav a").map((a) => a.hash), order.map((id) => "#" + id));
  assert.deepEqual(doc.querySelectorAll(".prefs>.group").map((g) => g.id), order);
  for (const [section, ids] of Object.entries(SECTIONS)) {
    const group = doc.getElementById(section);
    assert.equal(group.querySelectorAll("h2.group-title").length, 1, section);
    assert.equal(group.querySelectorAll(".group-lead").length, 1, section);
    for (const id of ids) assert.equal(doc.getElementById(id).closest(".group").id, section, id);
  }
  assert.doesNotMatch(html, /Vale ao reiniciar|Requer reiniciar|class="footer"/);
});

test("Contas is shown first and old hashes open the section that holds their rows", async () => {
  assert.deepEqual((await page()).current(), ["sec-contas"]);
  for (const [hash, section] of [["sec-sistema", "sec-geral"], ["sec-rede", "sec-avancado"], ["sec-atalhos", "sec-avancado"], ["sec-diagnostico", "sec-avancado"], ["sec-problemas", "sec-avancado"], ["sec-paleta", "sec-ambientes"], ["sec-atualizacoes", "sec-atualizacoes"], ["nothing", "sec-contas"]]) {
    const p = await page({ hash: "#" + hash });
    assert.deepEqual(p.current(), [section], hash);
  }
});

// --- Saving ------------------------------------------------------------------
test("a change saves only what differs, on top of what is stored now", async () => {
  const p = await page();
  assert.equal(p.sent().length, 0, "loading saves nothing");
  // The zoom shortcut changed it while this page was open.
  p.state.stored.zoom = 1.5;
  await p.change("close_to_tray", false);
  assert.equal(p.sent().length, 1);
  assert.equal(p.sent()[0].close_to_tray, false);
  assert.equal(p.sent()[0].zoom, 1.5);
  assert.equal(p.$("note").textContent, "Salvo ✓");
  assert.equal(p.timers.filter((t) => t.ms === 1500).length, 1);
  await p.change("close_to_tray", false);
  assert.equal(p.sent().length, 1, "no difference, nothing sent");
  await p.change("close_to_tray", true);
  assert.equal(p.sent().length, 2, "turning it back is a change");
});

test("controls that are not settings do not save", async () => {
  const p = await page();
  for (const id of ["new_account_name", "activity-recording", "mode_name", "lock_on_hide", "issue_title"]) await p.change(id, "x");
  assert.equal(p.sent().length, 0);
});

test("nothing is saved before a load succeeds", async () => {
  const p = await page({ failLoad: "not ready" });
  await p.change("close_to_tray", false);
  assert.equal(p.sent().length, 0);
});

test("saves run one after another", async () => {
  const held = [];
  const p = await page({ gate: () => new Promise((r) => held.push(r)) });
  await p.change("close_to_tray", false);
  await p.change("autostart", true);
  assert.equal(p.sent().length, 1, "the second waits for the first");
  held.shift()();
  await flush();
  assert.equal(p.sent().length, 2);
  assert.equal(p.sent()[1].close_to_tray, false);
  assert.equal(p.sent()[1].autostart, true);
  held.shift()();
});

test("a failed save shows the error and reloads what is stored", async () => {
  const p = await page({ fail: "disk full" });
  await p.change("close_to_tray", false);
  assert.equal(p.$("note").textContent, "disk full");
  assert.equal(p.$("close_to_tray").checked, true);
});

test("an incomplete proxy is left out and explained; other settings still save", async () => {
  const p = await page();
  assert.equal(p.$("proxy_incomplete").hidden, true);
  await p.change("proxy_mode", "socks5");
  assert.equal(p.sent().length, 0);
  assert.equal(p.$("proxy_incomplete").hidden, false);
  await p.change("proxy_host", "127.0.0.1");
  await p.change("proxy_port", "70000");
  assert.equal(p.sent().length, 0, "port out of range");
  await p.change("autostart", true);
  assert.equal(p.sent().at(-1).proxy_mode, "off");
  assert.equal(p.sent().at(-1).proxy_host, "");
  await p.change("proxy_port", "1080");
  const last = p.sent().at(-1);
  assert.deepEqual([last.proxy_mode, last.proxy_host, last.proxy_port], ["socks5", "127.0.0.1", 1080]);
  assert.equal(p.$("proxy_incomplete").hidden, true);
});

test("a recorded shortcut saves when recording ends", async () => {
  const p = await page();
  p.$("record_hotkey").click();
  p.ctx.dispatchEvent(new Ev("keydown", { key: "k", code: "KeyK", ctrlKey: true }));
  await flush();
  assert.equal(p.sent().at(-1).hotkey, "CmdOrCtrl+K");
});

test("there is no Save button", async () => {
  const p = await page();
  assert.equal(p.doc.getElementById("save"), null);
  assert.equal(p.doc.querySelector(".footer"), null);
});

test("Back and Escape save a half-typed value and wait for it", async () => {
  for (const leave of ["back", "escape"]) {
    const held = [];
    const p = await page({ gate: () => new Promise((r) => held.push(r)) });
    const field = p.$("quiet_start");
    field.focus();
    field.value = "21:00";
    field.typed = true;
    if (leave === "back") await p.back(); else await p.key("Escape");
    assert.equal(p.sent().at(-1).quiet_start, "21:00", leave);
    assert.equal(p.closed(), false, "still saving");
    held.shift()();
    await flush();
    assert.equal(p.closed(), true, leave);
    assert.equal(p.confirms.length, 0);
  }
});

test("Back stays when the save it waited for failed", async () => {
  const p = await page({ fail: "disk full" });
  await p.change("close_to_tray", false);
  await p.back();
  assert.equal(p.closed(), false);
  // The page already shows what is stored, so a second Back may leave.
  await p.back();
  assert.equal(p.closed(), true);
});

test("Back asks while the proxy is incomplete or an open form was edited", async () => {
  const proxy = await page();
  await proxy.change("proxy_mode", "http");
  await proxy.back();
  assert.equal(proxy.confirms[0].o.title, "Voltar sem salvar?");
  assert.equal(proxy.closed(), false);
  for (const [form, field] of [["mode_editor", "mode_name"], ["reply_editor", "reply_title"], ["issues_form", "issue_title"]]) {
    const p = await page();
    p.$(form).hidden = false;
    p.$(field).dispatchEvent(new Ev("input", { bubbles: true }));
    await p.back();
    assert.equal(p.confirms.length, 1, form);
    assert.equal(p.closed(), false, form);
    p.$(form).hidden = true;
    await p.back();
    assert.equal(p.closed(), true, "a closed form asks nothing: " + form);
  }
});

test("focus reloads the settings, but not under a field or a running save", async () => {
  const p = await page();
  p.state.stored.autostart = true;
  p.$("proxy_host").focus();
  await p.emit("focus");
  assert.equal(p.$("autostart").checked, false, "a field has focus");
  // A switch keeps focus after a click and holds nothing half-typed.
  p.$("close_to_tray").focus();
  await p.emit("focus");
  assert.equal(p.$("autostart").checked, true);

  const held = [];
  const busy = await page({ gate: () => new Promise((r) => held.push(r)) });
  await busy.change("close_to_tray", false);
  await busy.emit("focus");
  assert.equal(busy.$("close_to_tray").checked, false);
  held.shift()();
});

test("focus does not wipe a half-filled proxy", async () => {
  const p = await page();
  await p.change("proxy_mode", "socks5");
  await p.change("proxy_host", "127.0.0.1");
  await p.emit("focus");
  assert.equal(p.$("proxy_mode").value, "socks5");
  assert.equal(p.$("proxy_host").value, "127.0.0.1");
  await p.change("proxy_port", "1080");
  assert.equal(p.sent().at(-1).proxy_port, 1080);
});

// --- Restart -----------------------------------------------------------------
test("one bar says a restart is needed", async () => {
  const p = await page();
  assert.equal(p.$("restart_bar").hidden, true);
  assert.equal(p.$("restart_bar").getAttribute("role"), "status");
  p.state.view.restart_needed = true;
  await p.change("send_animation", false);
  assert.equal(p.$("restart_bar").hidden, false);
  p.$("relaunch").click();
  await flush();
  assert.ok(p.calls.some((c) => c[0] === "restart_app"));
  p.state.view.restart_needed = false;
  await p.change("send_animation", true);
  assert.equal(p.$("restart_bar").hidden, true);
  assert.equal((await page({ view: { restart_needed: true } })).$("restart_bar").hidden, false);
});

// --- Dependent rows ----------------------------------------------------------
test("rows that depend on a switch are hidden, not lost", async () => {
  const p = await page();
  const dependent = ["notification_sound", "choose_notification_sound", "notification_volume", "notify_when_focused", "notify_active_chat", "notify_when_locked", "respect_muted"];
  for (const id of dependent) assert.equal(p.off(id), false, id);
  await p.change("notifications", false);
  for (const id of dependent) assert.equal(p.off(id), true, id);
  assert.equal(p.off("call_volume"), false);
  assert.equal(p.sent().at(-1).notification_sound, true, "hidden rows keep their value");
  await p.change("notifications", true);
  await p.change("notification_sound", false);
  assert.equal(p.off("choose_notification_sound"), true);
  assert.equal(p.off("notification_volume"), true);
  assert.equal(p.off("notify_when_focused"), false);
  assert.equal(p.off("hotkey"), false);
  assert.equal(p.off("blur_hotkey"), true);
  await p.change("blur_hotkey_enabled", true);
  assert.equal(p.off("blur_hotkey"), false);
  const linux = await page({ view: { platform: "linux" } });
  assert.equal(linux.$("notification_sound_file_row").hidden, true, "platform rows stay hidden");
});

// --- Theme and style ---------------------------------------------------------
test("lite mode hides the glass style at once and keeps the choice", async () => {
  const p = await page({ stored: { glass: true } });
  const glass = () => p.doc.documentElement.dataset.glass;
  const choose = async (value) => {
    p.$("lite_mode").value = value;
    p.$("lite_mode").dispatchEvent(new Ev("change", { bubbles: true }));
    await flush();
  };
  assert.equal(glass(), "on");
  await choose("on");
  assert.equal(glass(), undefined);
  assert.equal(p.sent().at(-1).lite_mode, "on");
  assert.equal(p.sent().at(-1).glass, true);
  await choose("battery");
  assert.equal(glass(), "on", "plugged in");
  await choose("off");
  assert.equal(glass(), "on");
  const unplugged = await page({ stored: { glass: true, lite_mode: "battery" }, view: { on_battery: true } });
  assert.equal(unplugged.doc.documentElement.dataset.glass, undefined);
  // The charger comes back while the page is open: the next save notices.
  unplugged.state.view.on_battery = false;
  await unplugged.change("send_animation", false);
  assert.equal(unplugged.doc.documentElement.dataset.glass, "on");
});

test("the battery choice is offered on Windows only", async () => {
  const has = (p) => p.$("lite_mode").options.some((o) => o.value === "battery");
  assert.equal(has(await page()), true);
  assert.equal(has(await page({ view: { platform: "linux" }, platform: "Linux x86_64" })), false);
});

test("the note about accounts that stay connected follows the sleep setting", async () => {
  assert.equal((await page()).$("keep_awake_note").hidden, true);
  assert.equal((await page({ stored: { sleep_idle_hours: 4 } })).$("keep_awake_note").hidden, false);
});

test("cards drive the hidden selects and follow them", async () => {
  const p = await page({ stored: { theme: "dark" } });
  for (const id of ["theme", "glass"]) {
    assert.equal(p.$(id).tagName, "SELECT");
    assert.equal(p.$(id).getAttribute("tabindex"), "-1");
    assert.equal(p.$(id).getAttribute("aria-hidden"), "true");
  }
  const card = (select, value) => p.doc.querySelector(`button[data-for="${select}"][data-value="${value}"]`);
  const pressed = (select) => p.doc.querySelectorAll(`button[data-for="${select}"]`).filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.value);
  assert.deepEqual(pressed("theme"), ["dark"]);
  assert.deepEqual(pressed("glass"), ["off"]);
  card("theme", "light").click();
  await flush();
  assert.equal(p.$("theme").value, "light");
  assert.equal(p.sent().at(-1).theme, "light");
  assert.deepEqual(pressed("theme"), ["light"]);
  card("glass", "on").click();
  await flush();
  assert.equal(p.sent().at(-1).glass, true);
  assert.equal(p.doc.documentElement.dataset.glass, "on");
  p.state.fail = "no";
  card("theme", "system").click();
  await flush();
  assert.deepEqual(pressed("theme"), ["light"], "a failed save shows the stored one");
});

// --- Search ------------------------------------------------------------------
test("search shows the matching rows of every section", async () => {
  const p = await page({ translate: I18n.ID });
  await p.search("JANGAN GANGGU");
  assert.ok(p.$("sec-notificacoes").closest(".prefs").classList.contains("searching"));
  assert.equal(p.found("quiet_hours"), true, "group heading");
  assert.equal(p.found("notifications"), false);
  assert.equal(p.found("sec-geral"), false, "sections with no match");
  assert.equal(p.$("search_empty").hidden, true);
  await p.search("privasi dan");
  assert.equal(p.found("block_capture"), true, "section title");
  assert.equal(p.found("notify_when_locked"), false);
  await p.search("cadangan");
  assert.equal(p.found("export_backup"), true);
  assert.equal(p.found("autostart"), false);
  assert.equal(p.found("sec-geral"), true);
});

test("search ignores case and accents", async () => {
  const p = await page();
  await p.search("notificacoes");
  assert.equal(p.found("notifications"), true);
  await p.search("ZIP");
  assert.equal(p.found("auto_extract_zips"), true);
  assert.equal(p.found("autostart"), false);
});

test("search never shows rows hidden for another reason, and never touches `hidden`", async () => {
  const p = await page({ stored: { notifications: false } });
  const hidden = () => p.doc.querySelectorAll("[hidden]").filter((e) => !["search_head", "search_empty"].includes(e.id)).map((e) => e.id + e.className.replace(/ ?no-match/, ""));
  const before = hidden();
  await p.search("a");
  assert.deepEqual(hidden(), before);
  assert.equal(p.found("menu_bar_icon"), false, "macOS only");
  assert.equal(p.found("title_bar"), false, "Linux only");
  assert.equal(p.found("notification_volume"), false, "depends on notifications");
  assert.equal(p.found("notify_when_focused"), false);
  assert.equal(p.found("call_volume"), true);
});

test("no match says so; Escape clears the search, then closes", async () => {
  const p = await page();
  await p.search("zzzz");
  assert.equal(p.$("search_empty").hidden, false);
  assert.equal(p.$("search_empty").textContent.trim(), "Nenhuma configuração encontrada.");
  const first = await p.key("Escape", {}, p.$("settings_search"));
  assert.ok(first.defaultPrevented);
  assert.equal(p.$("settings_search").value, "");
  assert.equal(p.$("search_empty").hidden, true);
  assert.equal(p.doc.querySelectorAll(".no-match").length, 0);
  assert.equal(p.closed(), false);
  await p.key("Escape");
  assert.equal(p.closed(), true);
});

test("clicking a section clears the search; Ctrl or Cmd+F focuses it", async () => {
  const p = await page();
  await p.search("zip");
  p.doc.querySelector('a[href="#sec-geral"]').click();
  await flush();
  assert.equal(p.$("settings_search").value, "");
  assert.equal(p.doc.querySelectorAll(".no-match").length, 0);
  assert.deepEqual(p.current(), ["sec-geral"]);
  for (const mod of ["ctrlKey", "metaKey"]) {
    p.doc.body.focus();
    const event = await p.key("f", { [mod]: true });
    assert.ok(event.defaultPrevented);
    assert.equal(p.doc.activeElement, p.$("settings_search"));
  }
});

test("rows drawn later are filtered too", async () => {
  const p = await page();
  await p.search("zip");
  const row = p.doc.createElement("div");
  row.className = "row";
  row.id = "late_row";
  row.textContent = "Trabalho";
  p.$("modes-list").appendChild(row);
  for (const o of p.observers) o.fn([]);
  assert.equal(p.found("late_row"), false);
});

// --- Search: what belongs together ------------------------------------------
test("buttons and the lock blocks can be found", async () => {
  const p = await page({ translate: I18n.ID });
  await p.search("kata sandi");
  for (const id of ["lock_pw1", "lock_pw2", "enable_lock"]) assert.equal(p.found(id), true, id);
  assert.equal(p.found("block_capture"), false);
  await p.search("suasana baru");
  assert.equal(p.found("mode_add"), true);
  assert.equal(p.found("reply_add"), false);
  const locked = await page({ translate: I18n.ID, locked: true });
  await locked.search("ganti sandi");
  assert.equal(locked.found("change_pw"), true);
  assert.equal(locked.found("lock_pw1"), false, "the other block is hidden");
});

test("a row that controls others brings them along", async () => {
  const on = { proxy_mode: "socks5", proxy_host: "127.0.0.1", proxy_port: 1080, quiet_hours: true, blur_hotkey_enabled: false };
  const p = await page({ stored: on });
  for (const [query, ids] of [
    ["Encaminha todo o tráfego", ["proxy_host", "proxy_port"]],
    ["Atalho para mostrar", ["hotkey", "record_hotkey"]],
    ["Silenciar em um", ["quiet_start", "quiet_end"]],
    ["Receber notificações", ["notification_sound", "notification_volume", "notify_when_focused", "respect_muted"]],
    ["Som de notificação", ["notification_volume"]],
  ]) {
    await p.search(query);
    for (const id of ids) assert.equal(p.found(id), true, query + " -> " + id);
  }
  await p.search("Atalho para mostrar");
  assert.equal(p.found("blur_hotkey"), false, "not the other switch's field");
  const off = await page({ stored: { proxy_mode: "off", notifications: false } });
  await off.search("Encaminha todo o tráfego");
  assert.equal(off.found("proxy_host"), false, "hidden for another reason");
  await off.search("Receber notificações");
  assert.equal(off.found("notify_when_focused"), false);
});

test("a form opened during a search can be seen", async () => {
  for (const [query, add, field] of [["Novo ambiente", "mode_add", "mode_name"], ["Nova resposta", "reply_add", "reply_title"], ["Problemas", "issues_new", "issue_title"]]) {
    const p = await page();
    await p.search(query);
    assert.equal(p.found(field), false, "closed: " + field);
    await p.click(add);
    assert.equal(p.found(field), true, field);
    // Also when the text no longer matches anything around it.
    await p.search("zzzz");
    assert.equal(p.found(field), true, "kept while open: " + field);
  }
});

test("a heading, a section title or a note shows its whole group", async () => {
  const p = await page();
  for (const [query, ids] of [
    ["Lembretes", ["reminders-list", "reminders-note"]],
    ["pela paleta rápida", ["reminders-list"]],
    ["Ambientes e respostas", ["reminders-list", "mode_add", "reply_add"]],
    ["Respostas salvas", ["reply_add", "replies-note"]],
    ["não criptografa", ["lock_pw1", "enable_lock"]],
  ]) {
    await p.search(query);
    for (const id of ids) assert.equal(p.found(id), true, query + " -> " + id);
  }
  await p.search("Lembretes");
  assert.equal(p.found("mode_add"), false);
});

test("Ctrl+F leaves an open dialog alone", async () => {
  const p = await page();
  const dialog = p.doc.createElement("div");
  dialog.className = "dlg-backdrop";
  p.doc.body.appendChild(dialog);
  await p.key("f", { ctrlKey: true });
  assert.notEqual(p.doc.activeElement, p.$("settings_search"));
});

// --- Saving: failures and leaving -------------------------------------------
test("a failed save reverts its own fields, not later edits", async () => {
  const held = [];
  const p = await page({ gate: () => new Promise((r) => held.push(r)) });
  await p.change("close_to_tray", false);
  await p.change("autostart", true);
  p.state.fail = "disk full";
  held.shift()();
  await flush();
  assert.equal(p.$("close_to_tray").checked, true, "reverted");
  assert.equal(p.$("autostart").checked, true, "kept");
  p.state.fail = null;
  held.shift()();
  await flush();
  assert.equal(p.state.stored.autostart, true);
  assert.equal(p.state.stored.close_to_tray, true);
});

test("a refused proxy stays typed, is not retried and is asked about", async () => {
  const p = await page({ refuseProxy: "Endereço do proxy inválido." });
  await p.change("proxy_mode", "socks5");
  await p.change("proxy_host", "nama host");
  await p.change("proxy_port", "1080");
  const typed = () => [p.$("proxy_mode").value, p.$("proxy_host").value, p.$("proxy_port").value];
  assert.deepEqual(typed(), ["socks5", "nama host", "1080"]);
  assert.equal(p.$("proxy_incomplete").hidden, false);
  assert.equal(p.$("proxy_incomplete").textContent, "Endereço do proxy inválido.");
  const tries = p.sent().length;
  await p.change("autostart", true);
  assert.equal(p.sent().length, tries + 1);
  assert.equal(p.sent().at(-1).proxy_mode, "off");
  assert.equal(p.state.stored.autostart, true);
  await p.emit("focus");
  assert.deepEqual(typed(), ["socks5", "nama host", "1080"], "focus keeps it");
  await p.back();
  assert.equal(p.confirms.length, 1);
  assert.equal(p.closed(), false);
  p.state.refuseProxy = null;
  await p.change("proxy_host", "127.0.0.1");
  assert.equal(p.state.stored.proxy_mode, "socks5");
  assert.equal(p.$("proxy_incomplete").hidden, true);
});

test("only the refusal of a save counts against the proxy", async () => {
  const p = await page();
  await p.change("proxy_mode", "socks5");
  await p.change("proxy_host", "127.0.0.1");
  p.state.failLoad = "locked";
  await p.change("proxy_port", "1080");
  assert.equal(p.$("proxy_incomplete").hidden, true, "nothing was refused");
  assert.equal(p.$("note").textContent, "locked");
});

test("a refused proxy does not take other changes of the same save with it", async () => {
  const held = [];
  const p = await page({ refuseProxy: "no", gate: () => new Promise((r) => held.push(r)) });
  await p.change("autostart", true);
  await p.change("proxy_mode", "socks5");
  await p.change("proxy_host", "127.0.0.1");
  await p.change("proxy_port", "1080");
  await p.change("close_to_tray", false);
  for (let i = 0; i < 6 && held.length; i++) { held.shift()(); await flush(); }
  assert.equal(p.state.stored.close_to_tray, false);
  assert.equal(p.$("close_to_tray").checked, false);
  assert.equal(p.$("proxy_host").value, "127.0.0.1");
});

test("Back asks about a typed new lock password and clears it on leaving", async () => {
  for (const field of ["lock_pw1", "lock_pw2"]) {
    const p = await page();
    p.$(field).value = "rahasia-contoh";
    await p.back();
    assert.equal(p.confirms.length, 1, field);
    assert.equal(p.closed(), false);
    assert.equal(p.$(field).value, "rahasia-contoh");
    await p.key("Escape");
    assert.equal(p.confirms.length, 2, field);
  }
  const leave = await page({ answer: true });
  leave.$("lock_pw1").value = leave.$("lock_pw2").value = "rahasia-contoh";
  await leave.back();
  assert.equal(leave.closed(), true);
  assert.equal(leave.$("lock_pw1").value + leave.$("lock_pw2").value, "");
  const set = await page({ locked: true });
  set.$("lock_pw1").value = "x";
  await set.back();
  assert.equal(set.confirms.length, 0, "the form is not shown");
});

test("a cleared quiet time is not saved and comes back", async () => {
  const p = await page({ stored: { quiet_hours: true } });
  p.$("quiet_start").focus();
  await p.change("quiet_start", "");
  assert.equal(p.sent().length, 0);
  await p.change("autostart", true);
  assert.equal(p.sent().at(-1).quiet_start, "22:00");
  p.$("quiet_start").blur();
  assert.equal(p.$("quiet_start").value, "22:00");
});

test("a focused list does not hold the reload back", async () => {
  const p = await page();
  p.$("zoom").focus();
  p.state.stored.zoom = 1.15;
  await p.emit("focus");
  assert.equal(p.$("zoom").value, "1.15");
});

test("neither does a volume slider", async () => {
  const p = await page();
  p.$("notification_volume").focus();
  p.state.stored.zoom = 1.15;
  await p.emit("focus");
  assert.equal(p.$("zoom").value, "1.15");
});

test("a save that fails for another reason is not blamed on the proxy", async () => {
  const p = await page();
  await p.change("proxy_mode", "socks5");
  await p.change("proxy_host", "127.0.0.1");
  p.state.failSave = "disk full";
  await p.change("proxy_port", "1080");
  assert.equal(p.$("note").textContent, "disk full");
  assert.equal(p.$("proxy_incomplete").hidden, true);
});

test("a proxy corrected while the refusal is on its way is saved", async () => {
  const held = [];
  const p = await page({ refuseProxy: (host) => host.includes(" ") && "no", gate: () => new Promise((r) => held.push(r)) });
  await p.change("proxy_mode", "socks5");
  await p.change("proxy_port", "1080");
  await p.change("proxy_host", "salah host");
  p.$("proxy_host").value = "127.0.0.1";
  for (let i = 0; i < 6 && held.length; i++) { held.shift()(); await flush(); }
  assert.equal(p.state.stored.proxy_host, "127.0.0.1");
  assert.equal(p.$("proxy_incomplete").hidden, true);
});

test("a change kept over a reload is saved", async () => {
  const p = await page();
  p.$("autostart").checked = !p.state.stored.autostart;
  const want = p.$("autostart").checked;
  await p.emit("focus");
  assert.equal(p.state.stored.autostart, want);
});

test("an old load error does not hold Back", async () => {
  const p = await page({ failLoad: "locked" });
  await p.emit("focus");
  p.state.failLoad = null;
  await p.emit("focus");
  await p.back();
  assert.equal(p.closed(), true);
});

test("closing Settings from elsewhere clears a typed lock password", async () => {
  const p = await page();
  p.$("lock_pw1").value = p.$("lock_pw2").value = "rahasia-contoh";
  await p.emit("wastaw:panel-hidden");
  assert.equal(p.$("lock_pw1").value + p.$("lock_pw2").value, "");
  assert.match(read("../src-tauri/src/sessions.rs"), /wastaw:panel-hidden/);
});

test("a failed first load is shown and tried again", async () => {
  const change = await page({ failLoad: "backend not ready" });
  assert.equal(change.$("note").textContent, "backend not ready");
  await change.change("autostart", true);
  assert.equal(change.sent().length, 0);
  assert.equal(change.$("note").textContent, "backend not ready");
  change.state.failLoad = null;
  change.state.stored.zoom = 1.15;
  await change.change("close_to_tray", false);
  assert.equal(change.sent().length, 1);
  assert.equal(change.state.stored.autostart, true, "the earlier change is not lost");
  assert.equal(change.state.stored.close_to_tray, false);
  assert.equal(change.state.stored.zoom, 1.15);
  assert.equal(change.$("zoom").value, "1.15");

  const focus = await page({ failLoad: "backend not ready", stored: { autostart: true } });
  focus.state.failLoad = null;
  await focus.emit("focus");
  assert.equal(focus.$("autostart").checked, true);
  assert.equal(focus.sent().length, 0);
});

// --- Texts, the update link and the look ------------------------------------
test("Indonesian texts keep what the action really does", () => {
  const zip = I18n.ID["Quando o WhatsApp baixar uma pasta ZIP de mídia, extrai os arquivos na pasta de downloads e apaga o ZIP."];
  assert.match(zip, /dihapus/);
  assert.equal(I18n.ID["Bloquear ao ocultar"], "Kunci saat jendela disembunyikan atau ditutup");
});

test("the updates page link is clicked once per request", () => {
  const rust = read("../src-tauri/src/update_service.rs");
  const template = /"(\(function\(\)\{\{[^\n]*sec-atualizacoes[^\n]*)"/.exec(rust);
  assert.ok(template, "the script sent to the page");
  const script = (id) => template[1].replace(/\\"/g, '"').replace(/\{\{/g, "{").replace(/\}\}/g, "}").replace(/\{id\}/g, String(id));
  let clicks = 0;
  const ctx = { window: {}, document: { readyState: "loading", querySelector: () => ({ click: () => clicks++ }) } };
  vm.createContext(ctx);
  vm.runInContext(script(1), ctx);
  assert.equal(clicks, 0, "the page is not ready");
  ctx.document.readyState = "complete";
  for (let i = 0; i < 3; i++) vm.runInContext(script(1), ctx);
  assert.equal(clicks, 1);
  vm.runInContext(script(2), ctx);
  assert.equal(clicks, 2, "a new request");
});

test("the Problems heading comes first, its refresh button last", () => {
  const head = parse(html).querySelector(".issues-head");
  assert.deepEqual(head.children.map((c) => c.id || c.tagName), ["H3", "issues_refresh"]);
});

test("a switch that is off is visible in light mode", () => {
  assert.match(read("./style.css"), /^ {2}--line: #e9ebeb; --hover: #f1f2f2; --switch-off: #8b9691;$/m);
});

// --- Style sheets ------------------------------------------------------------
test("the new style rules keep their promises", () => {
  const css = read("./style.css");
  assert.match(css, /\.no-match[^{]*\{[^}]*display:\s*none !important/);
  // A section with no match stays hidden although searching un-hides sections:
  // the same weight, declared later.
  const shown = css.indexOf(".prefs.searching > .group[hidden]");
  assert.ok(shown >= 0 && css.indexOf(".prefs.searching > .group.no-match") > shown);
  assert.doesNotMatch(css, /(\.note|\.group-note):empty/, "live regions stay in the page");
  assert.match(css, /\[data-off\][^{]*\{[^}]*display:\s*none !important/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.restart-bar[^{]*\{[^}]*background:\s*var\(--fg\)/);
});

// --- Tutorial, what is new and the shortcut list ------------------------------
const cardsOf = (p) => p.doc.querySelectorAll("#tutorial .tour-card");
const shownCard = (p) => cardsOf(p).findIndex((card) => !card.hidden) + 1;
const asked = (p, cmd) => p.calls.filter((c) => c[0] === cmd).length;

test("the tutorial opens by itself only while it is pending", async () => {
  const old = await page();
  assert.equal(old.$("tutorial").open, false);
  assert.equal(asked(old, "tutorial_done"), 0);
  const fresh = await page({ tutorial: true });
  assert.equal(fresh.$("tutorial").open, true);
  assert.equal(cardsOf(fresh).length, 6);
  assert.equal(shownCard(fresh), 1);
  assert.equal(asked(fresh, "tutorial_done"), 0, "not marked before it is closed");
});

test("six cards: next, back and the last button", async () => {
  const p = await page({ tutorial: true });
  assert.equal(p.$("tour_prev").hidden, true);
  assert.equal(p.$("tour_start").hidden, true);
  assert.equal(p.doc.activeElement, p.$("tour_next"));
  await p.click("tour_next");
  assert.equal(shownCard(p), 2);
  assert.equal(p.$("tour_step").textContent, "2 de 6");
  assert.equal(p.$("tutorial").getAttribute("aria-labelledby"), "tour_title_2");
  await p.click("tour_prev");
  assert.equal(shownCard(p), 1);
  for (let i = 0; i < 5; i++) await p.click("tour_next");
  assert.equal(shownCard(p), 6);
  assert.equal(p.$("tour_next").hidden, true);
  assert.equal(p.$("tour_skip").hidden, true);
  assert.equal(p.$("tour_start").hidden, false);
  assert.equal(p.doc.activeElement, p.$("tour_start"));
  await p.click("tour_start");
  assert.equal(p.$("tutorial").open, false);
  assert.equal(asked(p, "tutorial_done"), 1);
  assert.ok(p.closed(), "a new user lands on the chat");
});

test("with separate windows, leaving the automatic tutorial asks to close Settings", async () => {
  for (const button of ["tour_skip", "tour_start"]) {
    const p = await page({ tutorial: true, platform: "Linux x86_64", view: { single_window_supported: true, single_window_active: false } });
    await p.click(button);
    assert.deepEqual(p.calls.find((c) => c[0] === "tutorial_done")[1], { close: true }, button);
    assert.equal(asked(p, "close_app_panel"), 0, "there is no chat panel to go back to");
  }
});

test("skipping the automatic tutorial marks it done once", async () => {
  const p = await page({ tutorial: true });
  await p.click("tour_skip");
  assert.equal(p.$("tutorial").open, false);
  assert.equal(asked(p, "tutorial_done"), 1);
  assert.ok(p.closed());
});

test("opened again from About it starts at the first card and stays in Settings", async () => {
  const p = await page();
  await p.click("show_tutorial");
  assert.equal(p.$("tutorial").open, true);
  assert.equal(shownCard(p), 1);
  await p.click("tour_next");
  await p.click("tour_skip");
  assert.equal(asked(p, "tutorial_done"), 0);
  assert.ok(!p.closed());
  await p.click("show_tutorial");
  assert.equal(shownCard(p), 1);
});

test("Escape on the tutorial does not also leave Settings", async () => {
  const p = await page();
  await p.click("show_tutorial");
  await p.key("Escape");
  assert.ok(!p.closed());
});

test("the last card changes the colour and style through the settings controls", async () => {
  const p = await page({ stored: { tint: "purple" }, tutorial: true });
  for (let i = 0; i < 5; i++) await p.click("tour_next");
  const dot = (name, value) => p.doc.querySelector(`input[name="${name}"][value="${value}"]`);
  assert.equal(dot("tour_tint", "purple").checked, true);
  assert.equal(p.sent().length, 0, "showing the card saves nothing");
  dot("tour_tint", "blue").checked = true;
  dot("tour_tint", "blue").dispatchEvent(new Ev("change", { bubbles: true }));
  await flush();
  assert.equal(dot("tint", "blue").checked, true);
  assert.equal(p.sent().at(-1).tint, "blue");
  const glass = p.doc.querySelector('button[data-tour-glass="on"]');
  glass.click();
  await flush();
  assert.equal(p.sent().at(-1).glass, true);
  assert.equal(glass.getAttribute("aria-pressed"), "true");
});

test("About offers the tutorial, what is new and the shortcuts", async () => {
  const p = await page();
  for (const id of ["show_tutorial", "show_news", "show_shortcuts"]) {
    assert.ok(p.$("sec-atualizacoes").contains(p.$(id)), id);
  }
  assert.equal(p.$("news").open, false, "what is new never opens by itself");
  await p.click("show_news");
  assert.equal(p.$("news").open, true);
  await p.click("news_close");
  assert.equal(p.$("news").open, false);
});

test("the shortcut list shows the user's own global shortcuts", async () => {
  const p = await page({ stored: { hotkey: "CmdOrCtrl+Alt+J", blur_hotkey_enabled: false } });
  await p.click("show_shortcuts");
  assert.equal(p.$("shortcuts").open, true);
  assert.equal(p.$("key_toggle").textContent, "Ctrl+Alt+J");
  assert.equal(p.$("key_toggle_row").hidden, false);
  assert.equal(p.$("key_blur_row").hidden, true, "switched off, so not listed");
  await p.click("shortcuts_close");
  const none = await page({ stored: { hotkey_enabled: false } });
  await none.click("show_shortcuts");
  assert.equal(none.$("key_global").hidden, true);
});

// The keys as the page code takes them, so the list cannot drift from it.
test("the listed shortcuts are the ones the code takes", async () => {
  const code = (f) => read("../src-tauri/resources/" + f);
  assert.match(code("palette.js"), /\(e\.ctrlKey \|\| e\.metaKey\) && e\.shiftKey && !e\.altKey && e\.code === "KeyK"/);
  assert.match(code("privacy.js"), /e\.code === "KeyP"/);
  assert.match(code("bridge.js"), /function accountKeyIndex/);
  assert.match(code("bridge.js"), /function zoomKeyAction/);
  assert.match(readFileSync(new URL("../src-tauri/src/window.rs", import.meta.url), "utf8"), /VK_OEM_COMMA\.0\)[\s\S]{0,80}shift && vk == u32::from\(b'A'\)/);
  assert.match(readFileSync(new URL("./shell.js", import.meta.url), "utf8"), /e\.key==="F10"&&e\.shiftKey/);
  const p = await page();
  const listed = p.doc.querySelectorAll("#shortcuts code").map((k) => k.textContent);
  for (const keys of ["Ctrl+Shift+K", "Ctrl+Shift+P", "Ctrl+,", "Ctrl+Shift+A", "Ctrl + +", "Ctrl+-", "Ctrl+0", "Ctrl+1…9", "Shift+F10", "Ctrl+F", "Esc"]) {
    assert.ok(listed.includes(keys), keys);
  }
});

test("on macOS the keys say Command", async () => {
  const p = await page({ platform: "MacIntel", view: { platform: "macos" }, stored: { hotkey: "CmdOrCtrl+Shift+W" } });
  await p.click("show_shortcuts");
  assert.equal(p.$("key_toggle").textContent, "⌘+Shift+W");
  assert.ok(p.doc.querySelectorAll("#shortcuts code").some((k) => k.textContent === "⌘+Shift+K"));
  assert.ok(p.doc.querySelectorAll("#tutorial code").some((k) => k.textContent === "⌘+Shift+K"));
  assert.ok(p.doc.querySelectorAll("#shortcuts code").some((k) => k.textContent === "⌘+,"));
});

test("the example animation moves only transform and opacity, and rests for reduced motion", () => {
  const css = read("./style.css");
  const frames = [...css.matchAll(/@keyframes tour-[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.ok(frames.length > 0);
  for (const [, body] of frames) {
    for (const [, declarations] of body.matchAll(/\{([^{}]*)\}/g)) {
      for (const property of declarations.split(";").map((d) => d.split(":")[0].trim()).filter(Boolean)) {
        assert.ok(["transform", "opacity"].includes(property), property);
      }
    }
  }
  assert.match(css, /prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.tour-demo \*\s*\{\s*animation:\s*none/);
});
