// Run: node settings-ui/i18n.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const I18n = require("./i18n.js");
const { EN, norm, t } = I18n;
const dir = new URL(".", import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), "utf8");

let failures = 0;
function check(name, fn) {
  try { fn(); console.log("  ok  " + name); }
  catch (e) { failures++; console.log("  FAIL " + name + "\n       " + e.message.split("\n").join("\n       ")); }
}

// Text that is the same in both languages, or a proper name.
const SAME = new Set(["Wastaw", "WhatsApp", "OK", "Português (Brasil)", "English", "Español", "العربية", "Bahasa Indonesia", "Türkçe", "⇄", "⋮", "⚙",
  "CmdOrCtrl+Shift+W", "CmdOrCtrl+Shift+B", "Cmd/Ctrl+Shift+W", "Cmd/Ctrl+Shift+B", "wastaw --toggle", "Esc", "SOCKS5", "HTTP", "127.0.0.1", "1080"]);

function visibleTexts(html) {
  html = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "").replace(/<code>[\s\S]*?<\/code>/g, "<code></code>");
  const out = [];
  for (const m of html.matchAll(/>([^<>]+)</g)) {
    const s = norm(m[1].replace(/&[a-z]+;/g, " "));
    if (s) out.push(s);
  }
  for (const m of html.matchAll(/\b(?:aria-label|title|placeholder)="([^"]+)"/g)) out.push(norm(m[1]));
  return out;
}

check("English is the identity for Portuguese and translates known keys", () => {
  assert.equal(t("Salvar"), "Salvar"); // default language is pt-BR
  assert.equal(t("Abrir {0}", ["Ana"]), "Abrir Ana");
});

check("placeholders match between Portuguese and English", () => {
  for (const [pt, en] of Object.entries(EN)) {
    for (let i = 0; i < 4; i++) {
      assert.equal(pt.includes(`{${i}}`), en.includes(`{${i}}`), `placeholder {${i}} in "${pt}"`);
    }
  }
});

check("every static string in the HTML pages has an English entry", () => {
  const missing = [];
  for (const f of ["index.html", "lock.html", "shell.html"]) {
    for (const s of visibleTexts(read(f))) {
      if (!(s in EN) && !SAME.has(s)) missing.push(`${f}: ${s}`);
    }
  }
  assert.deepEqual(missing, []);
});

check("every t(\"…\") literal in the scripts has an English entry", () => {
  const missing = [];
  for (const f of ["main.js", "search.js", "panel.js", "scenes.js", "lock.js", "shell.js", "dialog.js", "hotkey.js", "updates.js", "tutorial.js"]) {
    for (const m of read(f).matchAll(/\bt\(\s*(["'])((?:\\.|(?!\1).)*)\1/g)) {
      const s = norm(m[2].replace(/\\(.)/g, "$1"));
      if (!(s in EN)) missing.push(`${f}: ${s}`);
    }
  }
  assert.deepEqual(missing, []);
});

check("strings assigned to the page by the scripts have an English entry", () => {
  // textContent = "…" / Dlg.*("…", {title: "…", okLabel: "…"}) literals.
  const missing = [];
  const re = /(?:textContent\s*=\s*|title\s*:\s*|okLabel\s*:\s*|requiredMessage\s*:\s*|Dlg\.(?:alert|confirm|prompt)\(\s*)(["'])((?:\\.|(?!\1).)*[A-Za-zÀ-ú](?:\\.|(?!\1).)*)\1/g;
  for (const f of ["main.js", "search.js", "lock.js", "panel.js", "scenes.js", "updates.js", "tutorial.js"]) {
    for (const m of read(f).matchAll(re)) {
      const s = norm(m[2].replace(/\\(.)/g, "$1"));
      if (!/[À-ú]|\s/.test(s) && !(s in EN)) {
        // single-word ASCII strings (ids, "Mac") are not UI text unless in EN already
        continue;
      }
      if (!(s in EN) && !SAME.has(s)) missing.push(`${f}: ${s}`);
    }
  }
  assert.deepEqual(missing, []);
});

check("every language option is offered", () => {
  const html = read("index.html");
  assert.match(html, /<option value="pt-BR">/);
  assert.match(html, /<option value="en">/);
  assert.match(html, /<option value="es">/);
  assert.match(html, /<option value="ar">/);
  assert.match(html, /<option value="id">/);
  assert.match(html, /<option value="tr">/);
});

// English is mandatory; the other languages may lag behind (a missing key falls
// back to English) but must not carry stale keys or broken placeholders.
for (const [name, table] of [["Spanish", I18n.ES], ["Arabic", I18n.AR], ["Indonesian", I18n.ID], ["Turkish", I18n.TR]]) {
  check(`${name} has no stale keys and keeps the placeholders`, () => {
    const extra = Object.keys(table).filter((k) => !(k in EN));
    assert.deepEqual(extra, [], `${name} entry with no English one`);
    for (const [pt, text] of Object.entries(table)) {
      for (let i = 0; i < 4; i++) {
        assert.equal(pt.includes(`{${i}}`), text.includes(`{${i}}`), `placeholder {${i}} in "${pt}"`);
      }
    }
  });
}

check("Arabic, Indonesian and Turkish are present, translate and fall back to English", () => {
  const { AR, ID, TR } = I18n;
  assert.ok(Object.keys(AR).length > 200 && Object.keys(ID).length > 200);
  assert.equal(Object.keys(TR).length, Object.keys(EN).length);
  assert.equal(AR["Cancelar"], "إلغاء");
  assert.equal(ID["Cancelar"], "Batal");
  assert.equal(TR["Cancelar"], "İptal");
  assert.equal(AR["Configurações"], "الإعدادات");
  assert.equal(TR["Configurações"], "Ayarlar");
});

check("scenes and quick palette strings exist in every language", () => {
  const names = {
    "Ambientes": ["Scenes", "Ambientes", "الأوضاع", "Suasana", "Ortamlar"],
    "Ambientes e respostas": ["Scenes and replies", "Ambientes y respuestas", "الأوضاع والردود", "Suasana dan balasan", "Ortamlar ve yanıtlar"],
  };
  for (const [pt, expected] of Object.entries(names)) {
    assert.deepEqual([I18n.EN, I18n.ES, I18n.AR, I18n.ID, I18n.TR].map((table) => table[pt]), expected);
  }
  const used = new Set();
  const html = read("index.html");
  for (const id of ["sec-notificacoes", "sec-ambientes", "sec-paleta"]) {
    const start = html.indexOf(`id="${id}"`);
    assert.ok(start > 0, id);
    visibleTexts(html.slice(start, html.indexOf("</section>", start))).forEach((s) => used.add(s));
  }
  for (const m of read("scenes.js").matchAll(/\bt\(\s*"((?:\\.|[^"\\])*)"/g)) used.add(norm(m[1].replace(/\\(.)/g, "$1")));
  for (const s of ["Cor da conta de {0}", "Remover cor da conta", "Silenciada pelo ambiente", "Conteúdo oculto (app bloqueado)"]) {
    assert.ok(s in EN, s);
    used.add(s);
  }
  const missing = [];
  for (const [name, table] of [["es", I18n.ES], ["ar", I18n.AR], ["id", I18n.ID], ["tr", I18n.TR]]) {
    for (const s of used) if (s in EN && !SAME.has(s) && !(s in table)) missing.push(`${name}: ${s}`);
  }
  assert.deepEqual(missing, []);
});

check("privacy switches, reminders and the account folder exist in every language", () => {
  const used = new Set(["Responder à conversa", "Excluir o lembrete?", "Pasta de downloads…", "Usar a pasta padrão"]);
  const html = read("index.html");
  for (const id of ["sec-paleta", "sec-seguranca"]) {
    const start = html.indexOf(`id="${id}"`);
    visibleTexts(html.slice(start, html.indexOf("</section>", start))).forEach((s) => used.add(s));
  }
  for (const s of ["Bloquear capturas de tela", "Avisar antes de enviar dados sensíveis", "Lembretes"]) assert.ok(used.has(s), s);
  const missing = [];
  for (const [name, table] of [["en", EN], ["es", I18n.ES], ["ar", I18n.AR], ["id", I18n.ID], ["tr", I18n.TR]]) {
    // Sentences added here; older Security strings are covered where they were added.
    for (const s of ["Bloquear capturas de tela", "Avisar antes de enviar dados sensíveis", "Lembretes", "Responder à conversa", "Excluir o lembrete?", "Pasta de downloads…", "Usar a pasta padrão", ...[...used].filter((u) => /capturas|primeiro envio|lembrete/i.test(u))]) {
      if (!(s in table)) missing.push(`${name}: ${s}`);
    }
  }
  assert.deepEqual(missing, []);
});

check("every static string of the settings page exists in every language", () => {
  const missing = [];
  for (const [name, table] of [["es", I18n.ES], ["ar", I18n.AR], ["id", I18n.ID], ["tr", I18n.TR]]) {
    for (const s of visibleTexts(read("index.html"))) if (s in EN && !SAME.has(s) && !(s in table)) missing.push(`${name}: ${s}`);
  }
  assert.deepEqual(missing, []);
});

check("the tutorial, what is new and the shortcut list exist in every language", () => {
  const html = read("index.html");
  const used = new Set(["{0} de {1}"]);
  for (const id of ["tutorial", "news", "shortcuts"]) {
    const start = html.indexOf(`<dialog class="sheet" id="${id}"`);
    assert.ok(start > 0, id);
    visibleTexts(html.slice(start, html.indexOf("</dialog>", start))).forEach((s) => used.add(s));
  }
  assert.ok(used.size > 40, String(used.size));
  const missing = [];
  for (const [name, table] of [["en", EN], ["es", I18n.ES], ["ar", I18n.AR], ["id", I18n.ID], ["tr", I18n.TR]]) {
    for (const s of used) if (!SAME.has(s) && !/^[\d\s+…←→-]*$/.test(s) && !(s in table)) missing.push(`${name}: ${s}`);
  }
  assert.deepEqual(missing, []);
});

check("the animation card says what the plan promises in Indonesian", () => {
  const card = "A animação é só um efeito visual. O Wastaw não guarda nem envia o conteúdo das mensagens para lugar nenhum. Dá para desligar em Configurações → Aparência e depois reabrir o app. Sem vínculo com a Apple.";
  assert.equal(I18n.ID[card], "Animasi ini hanya efek tampilan. Isi pesan tidak disimpan atau dikirim ke mana pun oleh Wastaw. Bisa dimatikan di Pengaturan → Tampilan, lalu mulai ulang. Tidak berafiliasi dengan Apple.");
  assert.equal(I18n.ID["Envie mensagens com animação no estilo do iOS"], "Kirim pesan dengan animasi ala iOS");
  assert.equal(I18n.ID["Começar a usar"], "Mulai pakai");
  assert.equal(I18n.ID["Ver tutorial"], "Lihat tutorial");
  assert.equal(I18n.ID["O que há de novo"], "Yang baru");
  assert.equal(I18n.ID["Atalhos do teclado"], "Pintasan keyboard");
});

check("only Arabic is right to left", () => {
  const html = read("i18n.js");
  assert.match(html, /function dir\(c\) \{ return c === "ar" \? "rtl" : "ltr"; \}/);
  assert.match(html, /document\.documentElement\.dir = dir\(lang\)/);
  assert.equal(I18n.dir(), "ltr");
});

check("the stylesheets use logical properties for left/right", () => {
  for (const f of ["style.css", "dialog.css"]) {
    const css = read(f);
    assert.doesNotMatch(css, /text-align:\s*(left|right)/, f);
    assert.doesNotMatch(css, /\b(margin|padding|border)-(left|right)\b/, f);
  }
});

if (failures) { console.log(`\n${failures} i18n test(s) failed`); process.exit(1); }
console.log("\nall i18n tests passed");
