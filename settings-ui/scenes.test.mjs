// Run: node settings-ui/scenes.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { test } from "node:test";

const source = readFileSync(new URL("./scenes.js", import.meta.url), "utf8");
const I18n = createRequire(import.meta.url)("./i18n.js"); // pt-BR: identity
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
const plain = (v) => JSON.parse(JSON.stringify(v));

class El {
  constructor(tag, id = "") {
    this.tagName = tag; this.id = id; this.children = []; this.listeners = {}; this.style = {}; this.attrs = {}; this.dataset = {};
    this.hidden = false; this.disabled = false; this.checked = false; this.value = ""; this.className = ""; this._text = "";
  }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set innerHTML(_) { throw new Error("innerHTML must not be used"); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  appendChild(c) { this.children.push(c); return c; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = []; this._text = ""; this.append(...c); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  focus() {}
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  async fire(type, extra = {}) {
    const event = { type, target: this, defaultPrevented: false, stopped: false, ...extra,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
    for (const fn of this.listeners[type] || []) await fn(event);
    await flush();
    return event;
  }
}

const MODE = { id: "s-work", name: "Trabalho", muted: ["b"], blur: true, lock: false, scheduled: true, days: [1, 2, 3, 4, 5], from: "08:00", to: "17:00" };

async function harness({ modes = [MODE], replies = [{ id: "r-1", title: "Oi", text: "Olá" }], reminders = [], active = null, confirm = true, fail, locked = false } = {}) {
  let settings = { language: "pt-BR", other: 1, modes: plain(modes), replies: plain(replies) };
  let activeMode = active;
  let failRead = "";
  let pending = plain(reminders);
  const calls = [], elements = new Map(), winListeners = {};
  const getElementById = (id) => {
    if (!elements.has(id)) elements.set(id, new El("div", id));
    return elements.get(id);
  };
  for (const id of ["mode_editor", "reply_editor"]) getElementById(id).hidden = true;
  const window = {
    addEventListener(type, fn) { (winListeners[type] ||= []).push(fn); },
    __TAURI__: { core: { invoke: async (cmd, args) => {
      calls.push([cmd, args && plain(args)]);
      if (locked && cmd !== "set_mode") throw "locked";
      if (cmd === "get_settings") return plain(settings);
      if (cmd === "set_settings") { if (fail) throw new Error(fail); settings = plain(args.settings); return null; }
      if (cmd === "active_mode") { if (failRead) throw new Error(failRead); return activeMode; }
      if (cmd === "set_mode") { activeMode = args.id; return null; }
      if (cmd === "list_reminders") return plain(pending);
      if (cmd === "delete_reminder") { pending = pending.filter((r) => r.id !== args.id); return null; }
      if (cmd === "list_accounts") return [{ id: "a", name: "Pessoal", color: "#1daa61" }, { id: "b", name: "Loja", color: "bad" }];
      return null;
    } } },
  };
  runInNewContext(source, {
    window, I18n, t: I18n.t, setInterval: () => 0,
    Dlg: { confirm: async () => confirm },
    document: { hidden: false, getElementById, createElement: (tag) => new El(tag) },
  });
  await flush();
  const $ = getElementById;
  const rows = (list) => $(list).children;
  const row = (list, title) => rows(list).find((r) => r.all().some((c) => c.className === "row-title" && c.textContent === title));
  const button = (list, title, label) => row(list, title).all().find((c) => c.tagName === "button" && c.textContent === label);
  const checks = () => $("mode_accounts").all().filter((c) => c.tagName === "input");
  return {
    $, calls, rows, row, button, checks,
    settings: () => settings,
    saves: () => calls.filter((c) => c[0] === "set_settings").length,
    emit: async (type) => { for (const fn of winListeners[type] || []) await fn({ type }); await flush(); },
    setActive: (id) => { activeMode = id; },
    setLocked: (on) => { locked = on; },
    setFail: (message) => { failRead = message; },
    setReminders: (list) => { pending = plain(list); },
  };
}

test("lists no-scene and the scenes, marks the active one, and saves nothing on load", async () => {
  const h = await harness();
  assert.ok(h.row("modes-list", "Sem ambiente"));
  assert.ok(h.row("modes-list", "Sem ambiente").textContent.includes("Ativo"));
  const summary = h.row("modes-list", "Trabalho").textContent;
  assert.ok(summary.includes("08:00–17:00") && summary.includes("Seg") && summary.includes("Desfoque"), summary);
  assert.ok(h.row("replies-list", "Oi"));
  assert.equal(h.saves(), 0);
});

test("adding a scene writes it into freshly read settings", async () => {
  const h = await harness({ modes: [] });
  await h.$("mode_add").fire("click");
  assert.equal(h.$("mode_editor").hidden, false);
  assert.deepEqual(h.checks().map((c) => c.checked), [true, true], "every account may notify by default");
  h.checks()[1].checked = false;
  h.$("mode_name").value = "  Foco  ";
  h.$("mode_blur").checked = true;
  h.$("mode_scheduled").checked = true;
  await h.$("mode_scheduled").fire("change");
  assert.equal(h.$("mode_schedule").hidden, false);
  for (let d = 1; d <= 7; d++) h.$("mode_day_" + d).checked = d >= 6;
  h.$("mode_from").value = "22:00";
  h.$("mode_to").value = "06:00";
  h.settings().other = 2; // changed elsewhere after the page loaded
  const submit = await h.$("mode_editor").fire("submit");
  assert.ok(submit.defaultPrevented);
  const [mode] = h.settings().modes;
  assert.match(mode.id, /^s-[a-z0-9-]{1,30}$/);
  assert.deepEqual({ ...mode, id: "" }, { id: "", name: "Foco", muted: ["b"], blur: true, lock: false, scheduled: true, days: [6, 7], from: "22:00", to: "06:00" });
  assert.equal(h.settings().other, 2);
  assert.equal(h.$("mode_editor").hidden, true);
  assert.ok(h.row("modes-list", "Foco"));
});

test("a scene needs a name, and a schedule needs a day and two different times", async () => {
  const h = await harness({ modes: [] });
  await h.$("mode_add").fire("click");
  await h.$("mode_editor").fire("submit");
  assert.equal(h.$("mode_error").textContent, "Informe um nome.");
  h.$("mode_name").value = "x";
  h.$("mode_scheduled").checked = true;
  for (let d = 1; d <= 7; d++) h.$("mode_day_" + d).checked = false;
  await h.$("mode_editor").fire("submit");
  assert.equal(h.$("mode_error").textContent, "Escolha pelo menos um dia.");
  h.$("mode_day_1").checked = true;
  h.$("mode_from").value = h.$("mode_to").value = "09:00";
  await h.$("mode_editor").fire("submit");
  assert.equal(h.$("mode_error").textContent, "O início e o fim precisam ser diferentes.");
  assert.equal(h.saves(), 0);
});

test("editing keeps the id, and deleting asks first", async () => {
  const h = await harness();
  await h.button("modes-list", "Trabalho", "Editar").fire("click");
  assert.equal(h.$("mode_name").value, "Trabalho");
  assert.deepEqual(h.checks().map((c) => c.checked), [true, false]);
  h.$("mode_name").value = "Escritório";
  await h.$("mode_editor").fire("submit");
  assert.deepEqual(h.settings().modes, [{ ...MODE, name: "Escritório" }]);
  await h.button("modes-list", "Escritório", "Excluir").fire("click");
  assert.deepEqual(h.settings().modes, []);

  const no = await harness({ confirm: false });
  await no.button("modes-list", "Trabalho", "Excluir").fire("click");
  assert.equal(no.saves(), 0);
});

test("use now and no scene go through set_mode, and a scheduled change shows up", async () => {
  const h = await harness();
  await h.button("modes-list", "Trabalho", "Usar agora").fire("click");
  assert.deepEqual(h.calls.filter((c) => c[0] === "set_mode").pop()[1], { id: "s-work" });
  assert.ok(h.row("modes-list", "Trabalho").textContent.includes("Ativo"));
  await h.button("modes-list", "Sem ambiente", "Usar agora").fire("click");
  assert.deepEqual(h.calls.filter((c) => c[0] === "set_mode").pop()[1], { id: null });
  h.setActive("s-work");
  await h.emit("focus");
  assert.ok(h.row("modes-list", "Trabalho").textContent.includes("Ativo"));
  assert.equal(h.saves(), 0);
});

test("replies can be added, edited and deleted", async () => {
  const h = await harness({ replies: [] });
  await h.$("reply_add").fire("click");
  h.$("reply_title").value = "<b>Horário</b>";
  h.$("reply_text").value = "   ";
  await h.$("reply_editor").fire("submit");
  assert.equal(h.$("reply_error").textContent, "Escreva o texto da resposta.");
  h.$("reply_text").value = "Das 8h às 17h\nObrigado";
  await h.$("reply_editor").fire("submit");
  const [reply] = h.settings().replies;
  assert.match(reply.id, /^r-[a-z0-9-]{1,30}$/);
  assert.equal(reply.text, "Das 8h às 17h\nObrigado");
  assert.equal(h.$("reply_text").value, "");
  await h.button("replies-list", "<b>Horário</b>", "Editar").fire("click");
  h.$("reply_title").value = "Horários";
  await h.$("reply_editor").fire("submit");
  assert.deepEqual(h.settings().replies, [{ id: reply.id, title: "Horários", text: reply.text }]);
  await h.button("replies-list", "Horários", "Excluir").fire("click");
  assert.deepEqual(h.settings().replies, []);
});

test("an opened editor starts unedited, and Escape only closes the editor", async () => {
  const h = await harness();
  for (const [id, add] of [["mode_editor", "mode_add"], ["reply_editor", "reply_add"]]) {
    // panel.js marks a form that was typed in; opening it again starts over.
    h.$(id).dataset.edited = "1";
    await h.$(add).fire("click");
    assert.equal(h.$(id).dataset.edited, undefined, id);
    const escape = await h.$(id).fire("keydown", { key: "Escape" });
    assert.ok(escape.defaultPrevented);
    assert.equal(h.$(id).hidden, true);
  }
});

test("a refused save keeps the editor open and says why", async () => {
  const h = await harness({ fail: "nope" });
  await h.$("reply_add").fire("click");
  h.$("reply_title").value = "a";
  h.$("reply_text").value = "b";
  await h.$("reply_editor").fire("submit");
  assert.equal(h.$("reply_editor").hidden, false);
  assert.ok(h.$("reply_error").textContent.includes("nope"));
});

test("the add buttons stop at 12 scenes and 100 replies", async () => {
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const h = await harness({
    modes: many(12, (i) => ({ ...MODE, id: "s-" + i, name: "m" + i })),
    replies: many(100, (i) => ({ id: "r-" + i, title: "t" + i, text: "x" })),
  });
  assert.equal(h.$("mode_add").disabled, true);
  assert.equal(h.$("reply_add").disabled, true);
});

test("a scene that locks the app leaves no raw error behind", async () => {
  const h = await harness();
  h.setLocked(true);
  await h.button("modes-list", "Trabalho", "Usar agora").fire("click");
  assert.equal(h.$("modes-note").textContent, "");
});

test("a failed refresh is cleared by the next one that works", async () => {
  const h = await harness();
  h.setFail("x");
  await h.button("modes-list", "Trabalho", "Usar agora").fire("click");
  assert.ok(h.$("modes-note").textContent);
  h.setFail("");
  await h.emit("focus");
  assert.equal(h.$("modes-note").textContent, "");
});

const DUE = Date.UTC(2026, 11, 26, 1, 0) / 1000;
const REMINDERS = [
  { id: 7, account: "Pessoal", note: "<b>Ligar</b>", due: DUE },
  { id: 8, account: "Loja", note: "", due: DUE + 3600 },
];

test("reminders are listed with note, account and local time", async () => {
  const h = await harness({ reminders: REMINDERS });
  const when = (due) => new Date(due * 1000).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  assert.equal(h.rows("reminders-list").length, 2);
  assert.ok(h.row("reminders-list", "<b>Ligar</b>").textContent.includes("Pessoal · " + when(DUE)));
  assert.ok(h.row("reminders-list", "Responder à conversa").textContent.includes("Loja · " + when(DUE + 3600)));
  h.setReminders([]);
  await h.emit("focus");
  assert.equal(h.rows("reminders-list").length, 0);
});

test("a reminder is deleted by its id, after asking", async () => {
  const h = await harness({ reminders: REMINDERS });
  await h.button("reminders-list", "<b>Ligar</b>", "Excluir").fire("click");
  assert.deepEqual(h.calls.filter((c) => c[0] === "delete_reminder"), [["delete_reminder", { id: 7 }]]);
  assert.equal(h.rows("reminders-list").length, 1);
  assert.equal(h.saves(), 0);

  const no = await harness({ reminders: REMINDERS, confirm: false });
  await no.button("reminders-list", "<b>Ligar</b>", "Excluir").fire("click");
  assert.equal(no.calls.filter((c) => c[0] === "delete_reminder").length, 0);
});
