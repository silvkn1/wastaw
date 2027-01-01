// Run with: node --test settings-ui/shell.test.mjs
// The account tabs above WhatsApp (shell.js), on a very small DOM.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

class El {
  constructor(doc, tag) { Object.assign(this, { doc, tag, children: [], attrs: {}, dataset: {}, text: "", className: "", handlers: {}, vars: {}, scrollLeft: 0, scrollWidth: 0, clientWidth: 0, tabIndex: 0 }); this.style = { setProperty: (k, v) => { this.vars[k] = v; }, removeProperty: (k) => { delete this.vars[k]; } }; }
  set textContent(v) { this.text = String(v); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(""); }
  get selectedOptions() { return []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...c) { this.children.push(...c); }
  appendChild(c) { this.children.push(c); return c; }
  replaceChildren(...c) { if (this.contains(this.doc.activeElement)) this.doc.activeElement = null; this.children = c; }
  contains(n) { return n === this || this.children.some((c) => c.contains(n)); }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  focus() { this.doc.activeElement = this; }
  scrollIntoView() { this.doc.scrolledTo = this; }
  getBoundingClientRect() { return this.rect || { left: 0, width: 0, bottom: 0 }; }
  setPointerCapture(id) { this.captured = id; }
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const LIST = [
  { id: "b", name: "Work", unread: 4, color: "#d9731a", order: 2 },
  { id: "a", name: "Personal", unread: 0, color: "red", order: 1, is_default: true },
  { id: "c", name: "<b>Shop</b>", unread: 0, color: null, order: 3, detached: true },
];

async function shell({ list = LIST, open = async () => {} } = {}) {
  const ids = {}, calls = [], keys = {}, document = { activeElement: null, focused: true, hasFocus: () => document.focused, documentElement: { dir: "" } };
  document.createElement = (tag) => new El(document, tag);
  document.createElementNS = (_, tag) => new El(document, tag);
  document.getElementById = (id) => (ids[id] ||= new El(document, id));
  const box = { document, console, list, lists: 0 };
  const invoke = (cmd, args) => {
    calls.push(args === undefined ? [cmd] : [cmd, JSON.parse(JSON.stringify(args))]);
    if (cmd === "list_accounts") { box.lists++; return Promise.resolve(box.list); }
    return cmd === "open_account" ? open() : Promise.resolve(null);
  };
  Object.assign(box, { setTimeout, addEventListener(type, fn) { keys[type] = fn; }, window: box, __TAURI__: { core: { invoke } }, t: (s) => s });
  runInNewContext(read("./profiles.js"), box);
  runInNewContext(read("./shell.js"), box);
  await flush();
  const tabs = document.getElementById("tabs");
  return { box, keys, window: box, document, calls, tabs, ids, tab: (id) => tabs.children.find((b) => b.dataset.id === id), selected: () => tabs.children.filter((b) => b.attrs["aria-selected"] === "true").map((b) => b.dataset.id) };
}

test("one tab per account, in order, with name, colour and unread chats", async () => {
  const s = await shell();
  await s.window.refresh("b");
  assert.deepEqual(s.tabs.children.map((b) => b.dataset.id), ["a", "b", "c"]);
  assert.deepEqual(s.selected(), ["b"]);
  assert.equal(s.tab("b").textContent, "WWork4");
  assert.equal(s.tab("b").vars["--own"], "#d9731a");
  assert.equal(s.tab("a").vars["--own"], undefined, "only #rrggbb reaches a style");
  assert.match(s.tab("b").attrs["aria-label"], /Work · 4 /);
  assert.equal(s.tab("c").children[1].text, "<b>Shop</b>", "a name stays text");
  assert.match(s.tab("c").title, /em outra janela/);
  assert.equal(s.document.scrolledTo, s.tab("b"));
});

test("a click marks the tab at once and opens the account", async () => {
  const s = await shell();
  await s.window.refresh("a");
  s.tab("b").onclick();
  assert.deepEqual(s.selected(), ["b"]);
  assert.deepEqual(s.calls.at(-1), ["open_account", { id: "b" }]);
});

test("a tab whose account does not open gives the mark back", async () => {
  const s = await shell({ open: () => Promise.reject(new Error("no view")) });
  await s.window.refresh("a");
  s.tab("b").onclick();
  assert.deepEqual(s.selected(), ["b"]);
  await flush();
  assert.deepEqual(s.selected(), ["a"]);
});

test("a failed click does not undo an account shown since", async () => {
  let fail;
  const s = await shell({ open: () => new Promise((_, no) => { fail = no; }) });
  await s.window.refresh("a");
  s.tab("b").onclick();
  await s.window.refresh("c");
  fail(new Error("no view"));
  await flush();
  assert.deepEqual(s.selected(), ["c"]);
});

test("an update keeps the buttons, so a click in progress is not lost", async () => {
  const s = await shell();
  await s.window.refresh("a");
  const before = s.tab("b");
  s.box.list = LIST.map((a) => ({ ...a, unread: 9 }));
  await s.window.refresh("a");
  assert.equal(s.tab("b"), before);
  assert.match(before.textContent, /9$/);
});

test("while WhatsApp has the focus, a tab clicked before takes neither focus nor scroll", async () => {
  const s = await shell();
  await s.window.refresh("a");
  s.tab("a").focus();
  s.document.focused = false;
  let taken = 0;
  s.tabs.children.forEach((b) => { b.focus = () => { taken++; }; });
  s.document.scrolledTo = null;
  s.box.list = LIST.map((a) => ({ ...a, unread: 9 }));
  await s.window.refresh("a");
  assert.equal(s.document.scrolledTo, null, "a new count does not scroll the tabs");
  await s.window.refresh("b");
  assert.equal(taken, 0);
  assert.equal(s.document.scrolledTo, s.tab("b"));
});

test("a name that is also a word of the interface is not translated", async () => {
  const s = await shell({ list: [{ id: "a", name: "Rosa", order: 1 }] });
  await s.window.refresh("a");
  assert.equal(s.tab("a").attrs.translate, "no");
});

test("an account in its own window does not become the shown tab", async () => {
  const s = await shell();
  await s.window.refresh("a");
  s.tab("c").onclick();
  assert.deepEqual(s.selected(), ["a"]);
  assert.deepEqual(s.calls.at(-1), ["open_account", { id: "c" }]);
});

test("an update that arrives while the list loads is not lost", async () => {
  const s = await shell();
  const first = s.window.refresh("a");
  s.box.list = LIST.map((a) => ({ ...a, unread: 9 }));
  s.window.refresh("b");
  await first;
  await flush();
  assert.deepEqual(s.selected(), ["b"]);
  assert.match(s.tab("a").textContent, /9$/);
});

test("arrow keys walk the tabs without opening them, and a redraw keeps the focus", async () => {
  const s = await shell();
  await s.window.refresh("a");
  s.tab("a").focus();
  const key = (k) => s.tabs.onkeydown({ key: k, preventDefault() {} });
  key("ArrowLeft");
  assert.equal(s.document.activeElement.dataset.id, "c");
  key("Home");
  key("ArrowRight");
  assert.equal(s.document.activeElement.dataset.id, "b");
  assert.ok(!s.calls.some((c) => c[0] === "open_account"));
  await s.window.refresh("a");
  assert.equal(s.document.activeElement, s.tab("b"));
  assert.deepEqual(s.tabs.children.map((b) => b.tabIndex), [-1, 0, -1]);
});

test("the plus goes to the accounts section of Settings", async () => {
  const s = await shell();
  s.ids["add-tab"].onclick();
  assert.deepEqual(s.calls.at(-1), ["open_app_panel", { section: "accounts" }]);
});

test("the tabs show only while the window says so, and replace the switcher", () => {
  const html = read("./shell.html");
  assert.match(html, /#tabs,#add-tab,#privacy,#focus\{display:none\}/);
  assert.match(html, /\[data-tabs=on\] \.head-start\{display:none\}/);
  assert.match(html, /\[data-tabs=on\] #tabs\{display:flex/);
  // The bar is as tall as the space sessions.rs keeps free for it.
  const height = +/const TOP_BAR: f64 = (\d+)\./.exec(read("../src-tauri/src/sessions.rs"))[1];
  assert.match(html, new RegExp(`header\\{height:${height}px;min-height:${height}px`));
});

// Three tabs, 100px each, from x=0.
function placed(s) { s.tabs.children.forEach((b, i) => { b.rect = { left: i * 100, width: 100, bottom: 39 }; }); }
function drag(s, id, from, to) {
  const e = (clientX) => ({ target: s.tab(id), button: 0, buttons: 1, pointerId: 1, clientX, preventDefault() {} });
  s.tabs.handlers.pointerdown(e(from));
  s.tabs.handlers.pointermove(e(to));
  s.tabs.handlers.pointerup(e(to));
}

test("a right click on a tab asks for its menu there, and not for the page's", async () => {
  const s = await shell();
  await s.window.refresh("a");
  let stopped = false;
  s.tabs.handlers.contextmenu({ target: s.tab("b"), clientX: 120, clientY: 20, preventDefault() { stopped = true; } });
  assert.ok(stopped);
  assert.deepEqual(s.calls.at(-1), ["account_tab_menu", { id: "b", x: 120, y: 20 }]);
  const before = s.calls.length;
  s.tabs.handlers.contextmenu({ target: s.tabs, clientX: 1, clientY: 1, preventDefault() {} });
  assert.equal(s.calls.length, before, "nothing between the tabs");
});

test("Shift+F10 and the menu key open the menu under the focused tab", async () => {
  const s = await shell();
  await s.window.refresh("a");
  placed(s);
  s.tab("b").focus();
  for (const key of [{ key: "F10", shiftKey: true }, { key: "ContextMenu" }]) {
    let stopped = false;
    s.tabs.onkeydown({ ...key, preventDefault() { stopped = true; } });
    assert.ok(stopped);
    assert.deepEqual(s.calls.at(-1), ["account_tab_menu", { id: "b", x: 100, y: 39 }]);
  }
  const before = s.calls.length;
  // Windows also sends the key's own contextmenu event: one menu, not two.
  s.tabs.handlers.contextmenu({ target: s.tab("b"), clientX: 150, clientY: 20, preventDefault() {} });
  s.tabs.onkeydown({ key: "F10", preventDefault() {} });
  assert.equal(s.calls.length, before);
});

test("dragging a tab past another saves the new order and opens nothing", async () => {
  const s = await shell();
  await s.window.refresh("a");
  placed(s);
  drag(s, "a", 50, 180);
  assert.deepEqual(s.calls.at(-1), ["reorder_accounts", { ids: ["b", "a", "c"] }]);
  s.tab("a").onclick();
  assert.equal(s.calls.at(-1)[0], "reorder_accounts", "the click that ends a drag is not a choice");
  await flush();
  s.tab("b").onclick();
  assert.deepEqual(s.calls.at(-1), ["open_account", { id: "b" }]);
});

test("right to left, a drag counts from the right", async () => {
  const s = await shell();
  await s.window.refresh("a");
  s.document.documentElement.dir = "rtl";
  s.tabs.children.forEach((b, i) => { b.rect = { left: (2 - i) * 100, width: 100, bottom: 39 }; });
  drag(s, "a", 250, 20);
  assert.deepEqual(s.calls.at(-1), ["reorder_accounts", { ids: ["b", "c", "a"] }]);
});

test("a shaky click is still a click, and a drag back to the start saves nothing", async () => {
  const s = await shell();
  await s.window.refresh("a");
  placed(s);
  drag(s, "b", 150, 153);
  s.tab("b").onclick();
  assert.deepEqual(s.calls.at(-1), ["open_account", { id: "b" }]);
  drag(s, "b", 150, 130);
  assert.ok(!s.calls.some((c) => c[0] === "reorder_accounts"));
});

// Pressed on the first tab and released outside the bar: no capture yet, so the
// bar never hears of the release.
function pressed(s, extra = {}) {
  s.tabs.handlers.pointerdown({ target: s.tab("a"), button: 0, buttons: 1, pointerId: 1, clientX: 50, ...extra });
}

test("a drag whose release was never seen does not reorder later", async () => {
  const s = await shell();
  await s.window.refresh("a");
  placed(s);
  pressed(s);
  const e = (buttons) => ({ target: s.tab("c"), button: 0, buttons, pointerId: 1, clientX: 280 });
  s.tabs.handlers.pointermove(e(0));
  s.tabs.handlers.pointermove(e(1));
  s.tabs.handlers.pointerup(e(0));
  assert.equal(s.tab("a").dataset.dragging, undefined);
  assert.ok(!s.calls.some((c) => c[0] === "reorder_accounts"));
});

test("a new press or a lost capture clears a drag left behind", async () => {
  for (const end of ["pointerdown", "lostpointercapture"]) {
    const s = await shell();
    await s.window.refresh("a");
    placed(s);
    pressed(s);
    s.tabs.handlers.pointermove({ target: s.tab("a"), buttons: 1, pointerId: 1, clientX: 180 });
    assert.equal(s.tab("a").dataset.dragging, "", end);
    s.tabs.handlers[end]({ target: s.tabs, button: 0, buttons: 1, pointerId: 1, clientX: 280 });
    assert.equal(s.tab("a").dataset.dragging, undefined, end);
    s.tabs.handlers.pointerup({ target: s.tab("c"), button: 0, buttons: 0, pointerId: 1, clientX: 280 });
    assert.ok(!s.calls.some((c) => c[0] === "reorder_accounts"), end);
  }
});
test("the privacy button opens the blur panel, and only shows with a chat below", async () => {
  const s = await shell();
  assert.equal(s.ids.privacy.hidden, true);
  await s.window.refresh("b");
  assert.equal(s.ids.privacy.hidden, false);
  s.ids.privacy.onclick();
  assert.deepEqual(s.calls.at(-1), ["open_privacy_panel"]);
});

test("the focus button switches focus mode, only with a chat below and the feature on", async () => {
  const s = await shell();
  assert.equal(s.ids.focus.hidden, true);
  await s.window.refresh("b");
  assert.equal(s.ids.focus.hidden, false);
  s.ids.focus.onclick();
  assert.deepEqual(s.calls.at(-1), ["toggle_focus_mode"]);
  const html = read("./shell.html");
  assert.match(html, /\[data-tabs=on\]\[data-focus=on\] #focus:not\(\[hidden\]\)/);
  assert.ok(html.indexOf('id="privacy"') < html.indexOf('id="focus"') && html.indexOf('id="focus"') < html.indexOf('id="settings"'));
});

test("Ctrl+, opens Settings and Ctrl+Shift+A its accounts, nothing else", async () => {
  const s = await shell();
  const press = (o) => { let taken = false; s.keys.keydown({ key: "", code: "", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, repeat: false, preventDefault() { taken = true; }, ...o }); return taken; };
  assert.ok(press({ key: ",", code: "Comma" }));
  assert.deepEqual(s.calls.at(-1), ["open_app_panel", {}]);
  assert.ok(press({ key: "A", code: "KeyA", shiftKey: true }));
  assert.deepEqual(s.calls.at(-1), ["open_app_panel", { section: "accounts" }]);
  const before = s.calls.length;
  for (const o of [{ key: "a", code: "KeyA" }, { key: ",", altKey: true }, { key: ",", ctrlKey: false }, { key: ",", repeat: true }]) assert.ok(!press(o));
  assert.equal(s.calls.length, before);
});

test("a sleeping account says so on its tab, until it is open again", async () => {
  const s = await shell({ list: [{ ...LIST[0], asleep: true }, LIST[1]] });
  await s.window.refresh("a");
  assert.equal(s.tab("b").dataset.asleep, "");
  assert.match(s.tab("b").title, /suspensa/);
  assert.match(s.tab("b").attrs["aria-label"], /suspensa/);
  s.box.list = [LIST[0], LIST[1]];
  await s.window.refresh("b");
  assert.equal(s.tab("b").dataset.asleep, undefined);
  assert.equal(s.tab("b").title, "Work");
});
