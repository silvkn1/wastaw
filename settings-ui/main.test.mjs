// Run: node --test settings-ui/main.test.mjs
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { test } from "node:test";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const source = read("./main.js");
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

class El {
  constructor(tag, id = "") {
    this.tagName = tag; this.id = id; this.children = []; this.style = {}; this.dataset = {}; this.attrs = {};
    this.checked = false; this.value = ""; this.textContent = ""; this.scrollHeight = 0; this.isConnected = true;
  }
  appendChild(c) { this.children.push(c); return c; }
  replaceChildren(...c) { this.children = c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener() {}
  querySelector() { return this.children[0] || null; }
  // What load() needs besides the above: the Windows wording and the zoom list.
  get options() { return this.children; }
  insertBefore(c) { this.children.push(c); return c; }
  closest() { const row = new El("label"); row.querySelector = () => new El("span"); return row; }
  getBoundingClientRect() { return { top: 0, bottom: 10, left: 0, right: 10, width: 10, height: 10 }; }
  focus() {}
  contains() { return false; }
}

function load(invoke = () => null) {
  const calls = [], elements = new Map(), body = new El("body");
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, new El("div", id));
    return elements.get(id);
  };
  const context = {
    window: {
      addEventListener() {}, dispatchEvent() {},
      HotkeyFmt: { fromDisplay: (v) => v, toDisplay: (v) => v },
      __TAURI__: { core: { invoke: async (cmd, args) => { calls.push([cmd, args && JSON.parse(JSON.stringify(args))]); return invoke(cmd, args); } } },
    },
    document: {
      body, documentElement: { dir: "ltr", dataset: {} },
      getElementById: (id) => (id === "account-actions" ? null : element(id)),
      createElement: (tag) => new El(tag),
      querySelector: () => new El("main"),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    navigator: { platform: "Win32", userAgent: "" },
    I18n: { lang: () => "en", setLang() {} },
    innerHeight: 800, innerWidth: 600, AbortController, Event: class {}, setTimeout: () => 0,
    t: (s) => s,
  };
  runInNewContext(source, context);
  return { context, calls, body, element };
}

const ACCOUNT = { id: "a", name: "Pessoal", download_dir: null };

async function menu(account) {
  const page = load((cmd) => (cmd === "list_accounts" ? [] : null));
  page.context.accountMenu(account, [account], new El("button"));
  const items = page.body.children.at(-1).children;
  return { ...page, labels: items.map((b) => b.textContent), pick: async (label) => { items.find((b) => b.textContent === label).onclick(); await flush(); } };
}

test("the account menu chooses a download folder", async () => {
  const m = await menu(ACCOUNT);
  assert.ok(m.labels.includes("Pasta de downloads…"));
  assert.ok(!m.labels.includes("Usar a pasta padrão"));
  await m.pick("Pasta de downloads…");
  assert.deepEqual(m.calls[0], ["pick_account_download_dir", { id: "a" }]);
  assert.equal(m.element("accounts-note").textContent, "");
});

test("an account with its own folder can go back to the general one", async () => {
  const m = await menu({ ...ACCOUNT, download_dir: "D:\\x" });
  await m.pick("Usar a pasta padrão");
  assert.deepEqual(m.calls[0], ["clear_account_download_dir", { id: "a" }]);
});

test("the two privacy switches are saved like the other switches", async () => {
  const html = read("./index.html");
  const security = html.slice(html.indexOf('id="sec-seguranca"'));
  for (const id of ["block_capture", "warn_sensitive"]) {
    assert.match(security.slice(0, security.indexOf("</section>")), new RegExp(`class="switch" id="${id}"`));
    const page = load((cmd) => (cmd === "get_settings" ? { block_capture: false, warn_sensitive: false } : null));
    await page.context.load();
    page.element(id).checked = true;
    await page.context.save();
    assert.equal(page.calls.find((c) => c[0] === "set_settings")[1].settings[id], true, id);
  }
});
