// Zero-dependency tests for settings-ui/updates.js: the page while update checks are off.
// Run: node --test settings-ui/updates.test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "updates.js"), "utf8");
const CONTROLS = ["upd_check", "auto_update_check", "auto_update_install"];

// Loads the page script against a fake document and lets it render `status`.
async function page(status) {
  const elements = new Map();
  const $ = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        hidden: false,
        disabled: false,
        textContent: "",
        addEventListener() {},
        removeAttribute() {},
      });
    }
    return elements.get(id);
  };
  let loaded;
  vm.runInNewContext(source, {
    window: {
      __TAURI__: { core: { invoke: async () => status } },
      addEventListener(type, fn) {
        if (type === "DOMContentLoaded") loaded = fn;
      },
    },
    document: { getElementById: $ },
    I18n: { locale: () => "en" },
    ReleaseNotes: { render() {} },
    t: (s) => s,
  });
  loaded();
  await new Promise((r) => setTimeout(r, 0));
  return $;
}

function status(over) {
  return {
    current: "0.7.2",
    state: "idle",
    newer: false,
    latest: null,
    received: 0,
    total: 0,
    error: "",
    opened: "",
    note: "",
    lastCheck: 0,
    method: { id: "windows-nsis", label: "Windows", canInstall: true, assetAvailable: true, needsPassword: false },
    ...over,
  };
}

test("checks turned off: the controls are disabled and the page says why", async () => {
  const $ = await page(status({ enabled: false }));
  for (const id of CONTROLS) assert.equal($(id).disabled, true, `${id} is disabled`);
  assert.equal($("upd_panel").hidden, false);
  assert.equal($("upd_title").textContent, "A verificação de atualizações está desativada");
  assert.equal($("upd_message").textContent, "O Whatlas ainda não publicou nenhuma versão.");
  assert.equal($("upd_message").hidden, false);
  for (const id of ["upd_install", "upd_apply", "upd_restart", "upd_page"]) {
    assert.equal($(id).hidden, true, `${id} is hidden`);
  }
});

test("checks turned on: the controls work and the result is shown", async () => {
  const $ = await page(status({ enabled: true, state: "current" }));
  for (const id of CONTROLS) assert.equal($(id).disabled, false, `${id} is enabled`);
  assert.equal($("upd_title").textContent, "Você está na versão mais recente");
});
