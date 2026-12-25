// Quick palette (see docs/superpowers/specs/2026-12-25-paket-1-design.md):
// search saved replies, accounts and scenes, or set a reminder. Picking a reply
// only fills the composer: nothing here ever presses Enter or the send button.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.__wastawPalette) return;
  var COMPOSER = '#main footer [contenteditable="true"]';
  var TEXT = {
    "pt-BR": { title: "Paleta rápida", search: "Buscar respostas, contas e ambientes", replies: "Respostas salvas", accounts: "Contas", modes: "Ambientes", noMode: "Sem ambiente", current: "Atual", active: "Ativo", unread: "{0} não lidas", empty: "Nada encontrado", noChat: "Abra uma conversa primeiro", failed: "A paleta não está disponível agora", add: "Adicionar respostas em Configurações", hint: "Enter escolhe · Esc fecha · O Wastaw nunca envia a mensagem", reminders: "Lembretes", in15m: "Em 15 minutos", in1h: "Em 1 hora", in3h: "Em 3 horas", tomorrow: "Amanhã às 08:00", reminded: "Lembrete criado", full: "Já há 50 lembretes. Exclua alguns em Configurações." },
    en: { title: "Quick palette", search: "Search replies, accounts and scenes", replies: "Saved replies", accounts: "Accounts", modes: "Scenes", noMode: "No scene", current: "Current", active: "Active", unread: "{0} unread", empty: "Nothing found", noChat: "Open a chat first", failed: "The palette is not available right now", add: "Add replies in Settings", hint: "Enter picks · Esc closes · Wastaw never sends the message", reminders: "Reminders", in15m: "In 15 minutes", in1h: "In 1 hour", in3h: "In 3 hours", tomorrow: "Tomorrow at 08:00", reminded: "Reminder set", full: "You already have 50 reminders. Delete some in Settings." },
    es: { title: "Paleta rápida", search: "Buscar respuestas, cuentas y ambientes", replies: "Respuestas guardadas", accounts: "Cuentas", modes: "Ambientes", noMode: "Sin ambiente", current: "Actual", active: "Activo", unread: "{0} sin leer", empty: "No se encontró nada", noChat: "Abre un chat primero", failed: "La paleta no está disponible ahora", add: "Añadir respuestas en Configuración", hint: "Enter elige · Esc cierra · Wastaw nunca envía el mensaje", reminders: "Recordatorios", in15m: "En 15 minutos", in1h: "En 1 hora", in3h: "En 3 horas", tomorrow: "Mañana a las 08:00", reminded: "Recordatorio creado", full: "Ya hay 50 recordatorios. Elimina algunos en Configuración." },
    ar: { title: "اللوحة السريعة", search: "ابحث في الردود والحسابات والأوضاع", replies: "الردود المحفوظة", accounts: "الحسابات", modes: "الأوضاع", noMode: "بدون وضع", current: "الحالي", active: "مفعّل", unread: "{0} غير مقروءة", empty: "لا توجد نتائج", noChat: "افتح محادثة أولاً", failed: "اللوحة غير متاحة الآن", add: "أضف ردودًا من الإعدادات", hint: "Enter للاختيار · Esc للإغلاق · لا يرسل Wastaw الرسالة أبدًا", reminders: "التذكيرات", in15m: "بعد 15 دقيقة", in1h: "بعد ساعة", in3h: "بعد 3 ساعات", tomorrow: "غدًا الساعة 08:00", reminded: "تم إنشاء التذكير", full: "لديك 50 تذكيرًا بالفعل. احذف بعضها من الإعدادات." },
    id: { title: "Palet cepat", search: "Cari balasan, akun, dan suasana", replies: "Balasan tersimpan", accounts: "Akun", modes: "Suasana", noMode: "Tanpa suasana", current: "Saat ini", active: "Aktif", unread: "{0} belum dibaca", empty: "Tidak ada yang cocok", noChat: "Buka obrolan dulu", failed: "Palet belum bisa dipakai sekarang", add: "Tambah balasan di Pengaturan", hint: "Enter memilih · Esc menutup · Wastaw tidak pernah mengirim pesan", reminders: "Pengingat", in15m: "15 menit lagi", in1h: "1 jam lagi", in3h: "3 jam lagi", tomorrow: "Besok pukul 08.00", reminded: "Pengingat dibuat", full: "Sudah ada 50 pengingat. Hapus sebagian di Pengaturan." },
    tr: { title: "Hızlı palet", search: "Yanıt, hesap ve ortam ara", replies: "Kayıtlı yanıtlar", accounts: "Hesaplar", modes: "Ortamlar", noMode: "Ortam yok", current: "Geçerli", active: "Etkin", unread: "{0} okunmamış", empty: "Sonuç bulunamadı", noChat: "Önce bir sohbet açın", failed: "Palet şu anda kullanılamıyor", add: "Ayarlar'dan yanıt ekle", hint: "Enter seçer · Esc kapatır · Wastaw mesajı asla göndermez", reminders: "Hatırlatıcılar", in15m: "15 dakika sonra", in1h: "1 saat sonra", in3h: "3 saat sonra", tomorrow: "Yarın 08:00'de", reminded: "Hatırlatıcı kuruldu", full: "Zaten 50 hatırlatıcı var. Ayarlar'dan bazılarını silin." }
  };
  var CSS =
    "dialog{--bg:#fff;--fg:#0a0a0a;--dim:#626262;--line:#e9ebeb;--hover:#f1f2f2;--accent:var(--wastaw-accent-light,#1daa61);color-scheme:light;box-sizing:border-box;width:520px;max-width:calc(100vw - 24px);max-height:70vh;margin:12vh auto auto;padding:0;border:1px solid var(--line);border-radius:14px;background:var(--wastaw-glass-menu,var(--bg));-webkit-backdrop-filter:var(--wastaw-glass-blur,none);backdrop-filter:var(--wastaw-glass-blur,none);color:var(--fg);box-shadow:0 8px 36px #0006;font:14px/1.4 system-ui,sans-serif;text-align:start}" +
    ":host([data-theme=dark]) dialog{--bg:#232626;--fg:#fafafa;--dim:#a1a5a5;--line:#2c3030;--hover:#2a2d2d;--accent:var(--wastaw-accent-dark,#21c063);color-scheme:dark}" +
    "dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#0006}*{box-sizing:border-box}[hidden]{display:none!important}" +
    "input{font:inherit;font-size:15px;color:inherit;background:var(--hover);border:0;border-radius:22px;margin:12px 12px 8px;padding:12px 16px;flex:none}input:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:1px}" +
    ".list{overflow-y:auto;min-height:0;padding:0 8px 4px;scrollbar-width:thin}" +
    ".group{padding:8px 10px 4px;font-size:12px;font-weight:600;color:var(--accent)}" +
    ".item{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:8px;cursor:pointer}.item[aria-selected=true]{background:var(--hover)}" +
    ".dot{flex:none;width:8px;height:8px;border-radius:50%}" +
    ".name{flex:none;max-width:50%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.detail{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dim);font-size:13px}" +
    ".tag{flex:none;font-size:12px;color:var(--dim)}" +
    "p{margin:0;padding:8px 18px;font-size:13px}.hint{color:var(--dim);font-size:12px;border-top:1px solid var(--line)}" +
    "button{font:inherit;cursor:pointer;margin:4px 12px 8px;padding:9px 16px;border:0;border-radius:22px;background:var(--accent);color:#0a0a0a;font-weight:500;flex:none}";
  var TOAST_CSS =
    "p{--bg:#fff;--fg:#0a0a0a;--line:var(--wastaw-accent-light,#1daa61);position:fixed;z-index:2147483647;left:50%;bottom:88px;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);margin:0;padding:10px 18px;border:1px solid var(--line);border-radius:22px;background:var(--bg);color:var(--fg);box-shadow:0 8px 28px #0005;font:14px/1.4 system-ui,sans-serif;pointer-events:none}" +
    ":host([data-theme=dark]) p{--bg:#232626;--fg:#fafafa;--line:var(--wastaw-accent-dark,#21c063)}";
  var REMINDERS = [["15m", "in15m"], ["1h", "in1h"], ["3h", "in3h"], ["tomorrow", "tomorrow"]];
  var ui = null, swallowEnter = false;

  function text() { return TEXT[window.__WR_LANG] || TEXT["pt-BR"]; }
  function call(cmd, args) {
    var t = window.__TAURI__;
    if (!t || !t.core) return Promise.reject(new Error("no IPC"));
    return t.core.invoke(cmd, args);
  }
  function quiet(cmd, args) { call(cmd, args).catch(function () {}); }
  // Case and accent insensitive: every word must be in the title or the text.
  function fold(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i"); }
  function match(query, item) {
    var hay = fold(item.title) + " " + fold(item.text);
    return fold(query).split(/\s+/).every(function (word) { return hay.indexOf(word) >= 0; });
  }
  // Focusing our search box drops the page's caret, and focus() alone does not
  // bring it back: insertText would then have nowhere to type.
  function keepCaretIn(box) {
    var selection = window.getSelection && window.getSelection();
    if (!selection || (selection.rangeCount && box.contains(selection.anchorNode))) return;
    var range = document.createRange();
    range.selectNodeContents(box);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  // Put text into the composer the way a paste would. Returns false without one.
  function insert(value) {
    var box = document.querySelector(COMPOSER);
    if (!box) return false;
    box.focus();
    keepCaretIn(box);
    var handled = false;
    try {
      var data = new DataTransfer();
      data.setData("text/plain", value);
      var event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      // An engine that drops clipboardData would let the editor swallow an empty paste.
      if (event.clipboardData && event.clipboardData.getData("text/plain") === value) {
        box.dispatchEvent(event);
        handled = event.defaultPrevented;
      }
    } catch (e) {}
    if (!handled) document.execCommand("insertText", false, value);
    return true;
  }

  function el(tag, className, value) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (value !== undefined) e.textContent = value;
    return e;
  }
  function theme() {
    try {
      if (document.body.classList.contains("dark")) return "dark";
      var rgb = getComputedStyle(document.body).color.match(/[\d.]+/g);
      // Light text means WhatsApp is in its dark theme.
      if (rgb && rgb.length >= 3) return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] > 140 ? "dark" : "light";
    } catch (e) {}
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function toItems(data) {
    var s = text(), modes = data.modes || [];
    var items = (data.replies || []).map(function (r) { return { kind: "replies", title: r.title, text: r.text }; });
    (data.accounts || []).forEach(function (a) {
      var tags = [a.current ? s.current : "", a.unread ? s.unread.split("{0}").join(a.unread) : ""];
      items.push({ kind: "accounts", title: a.name, id: a.id, current: a.current, color: a.color, tag: tags.filter(Boolean).join(" · ") });
    });
    if (modes.length) {
      [{ id: null, name: s.noMode }].concat(modes).forEach(function (m) {
        items.push({ kind: "modes", title: m.name, id: m.id, tag: (data.active_mode || null) === m.id ? s.active : "" });
      });
    }
    return items;
  }
  // -1 highlights nothing, so Enter does nothing until an arrow is pressed.
  function setActive(index) {
    var n = ui.options.length;
    ui.active = n && index >= 0 ? index % n : -1;
    ui.options.forEach(function (o, i) { o.setAttribute("aria-selected", String(i === ui.active)); });
    var current = ui.options[ui.active];
    if (!current) { ui.input.removeAttribute("aria-activedescendant"); return; }
    ui.input.setAttribute("aria-activedescendant", "o" + ui.active);
    if (current.scrollIntoView) current.scrollIntoView({ block: "nearest" });
  }
  function move(step) {
    var n = ui.options.length;
    setActive(ui.active < 0 ? (step > 0 ? 0 : n - 1) : (ui.active + step + n) % n);
  }
  function render() {
    var s = text(), group = "";
    ui.shown = ui.items.filter(function (item) { return match(ui.input.value, item); });
    var found = ui.shown.length;
    // Reminders are not searched: what was typed becomes their note.
    if (ui.ready) {
      var note = noteText(ui.input.value);
      REMINDERS.forEach(function (r) { ui.shown.push({ kind: "reminders", title: s[r[1]], when: r[0], text: note }); });
    }
    ui.options = [];
    ui.list.replaceChildren();
    ui.shown.forEach(function (item, i) {
      if (item.kind !== group) {
        group = item.kind;
        var heading = el("div", "group", s[group]);
        heading.setAttribute("role", "presentation");
        ui.list.appendChild(heading);
      }
      var option = el("div", "item");
      option.setAttribute("role", "option");
      option.setAttribute("id", "o" + i);
      if (/^#[0-9a-f]{6}$/.test(item.color)) {
        var dot = el("span", "dot");
        dot.setAttribute("aria-hidden", "true");
        dot.style.background = item.color;
        option.appendChild(dot);
      }
      // The user's own words keep their own direction, also in a right-to-left UI.
      [["name", item.title], ["detail", item.text || ""]].forEach(function (part) {
        var span = el("span", part[0], part[1]);
        span.setAttribute("dir", "auto");
        option.appendChild(span);
      });
      if (item.tag) option.appendChild(el("span", "tag", item.tag));
      // Keep the focus in the search box.
      option.addEventListener("mousedown", function (e) { e.preventDefault(); });
      option.addEventListener("click", function () { pick(item); });
      ui.options.push(option);
      ui.list.appendChild(option);
    });
    ui.status.textContent = found ? "" : s.empty;
    setActive(found ? 0 : -1);
  }
  function pick(item) {
    if (!ui || !item) return;
    if (item.kind === "replies") {
      if (!document.querySelector(COMPOSER)) { ui.status.textContent = text().noChat; return; }
      var value = item.text;
      close(); // first: the modal dialog keeps the page inert while it is open
      insert(value);
      return;
    }
    if (item.kind === "reminders") { remind(item.when); return; }
    close();
    if (item.kind === "modes") quiet("set_mode", { id: item.id });
    else if (!item.current) quiet("switch_account", { id: item.id });
  }

  function openReplies() { close(); quiet("open_app_panel"); }

  // As long as reminders.rs keeps, so what is shown is what is saved.
  function noteText(value) { return Array.from(value.trim()).slice(0, 120).join(""); }

  // The palette stays until the answer is in, to say why nothing was saved.
  function remind(when) {
    var mine = ui;
    if (mine.busy) return;
    mine.busy = true;
    call("add_reminder", { note: noteText(mine.input.value), when: when }).then(function () {
      if (ui === mine) close();
      toast(text().reminded);
    }, function (error) {
      var message = String(error) === "full" ? text().full : text().failed;
      mine.busy = false;
      if (ui === mine) mine.status.textContent = message;
      else toast(message);
    });
  }
  function toast(message) {
    var host = el("div");
    host.setAttribute("data-whatrust", "toast");
    host.setAttribute("data-theme", theme());
    var box = el("p", "toast", message);
    box.setAttribute("role", "status");
    box.setAttribute("dir", window.__WR_LANG === "ar" ? "rtl" : "ltr");
    host.attachShadow({ mode: "open" }).append(el("style", "", TOAST_CSS), box);
    document.documentElement.appendChild(host);
    setTimeout(function () { host.remove(); }, 3000);
  }

  function close() {
    if (!ui) return;
    var gone = ui;
    ui = null;
    // No reply text stays behind, in the page or in memory.
    gone.list.replaceChildren();
    gone.input.value = "";
    gone.items = gone.shown = gone.options = [];
    try { gone.dialog.close(); } catch (e) {}
    gone.host.remove();
    if (gone.back && gone.back.isConnected && gone.back.focus) gone.back.focus();
    if (gone.caret && gone.caret.startContainer.isConnected) {
      var selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(gone.caret);
    }
  }

  function open() {
    if (ui) { ui.input.focus(); return; }
    if (!document.body) return;
    var s = text(), back = document.activeElement;
    var selection = window.getSelection && window.getSelection();
    var caret = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    var host = el("div");
    host.setAttribute("data-whatrust", "palette");
    host.setAttribute("data-theme", theme());
    var root = host.attachShadow({ mode: "open" });
    var dialog = el("dialog");
    dialog.setAttribute("aria-label", s.title);
    dialog.setAttribute("dir", window.__WR_LANG === "ar" ? "rtl" : "ltr");
    var input = el("input");
    [["type", "text"], ["role", "combobox"], ["aria-label", s.search], ["placeholder", s.search], ["aria-expanded", "true"], ["aria-controls", "list"], ["aria-autocomplete", "list"], ["autocomplete", "off"], ["spellcheck", "false"]]
      .forEach(function (a) { input.setAttribute(a[0], a[1]); });
    var list = el("div", "list");
    list.setAttribute("role", "listbox");
    list.setAttribute("id", "list");
    list.setAttribute("aria-label", s.title);
    var status = el("p");
    status.setAttribute("role", "status");
    var add = el("button", "", s.add);
    add.setAttribute("type", "button");
    add.hidden = true;
    var mine = ui = { host: host, root: root, dialog: dialog, input: input, list: list, status: status, add: add, back: back, caret: caret, items: [], shown: [], options: [], active: 0 };

    input.addEventListener("input", function () { if (ui === mine) render(); });
    add.addEventListener("click", openReplies);
    dialog.addEventListener("close", function () { if (ui === mine) close(); });
    // A click on the backdrop lands on the dialog itself, outside its box.
    dialog.addEventListener("click", function (e) {
      if (e.target !== dialog || !dialog.getBoundingClientRect) return;
      var r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    });
    ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "input", "beforeinput", "paste", "copy", "cut", "focusin", "focusout", "wheel", "contextmenu"].forEach(function (type) {
      host.addEventListener(type, function (e) { e.stopPropagation(); });
    });

    dialog.append(input, list, status, add, el("p", "hint", s.hint));
    var style = el("style", "", CSS);
    root.append(style, dialog);
    document.documentElement.appendChild(host);
    dialog.showModal();
    input.focus();

    call("palette_state").then(function (data) {
      if (ui !== mine) return;
      if (!data) { status.textContent = s.failed; return; }
      mine.items = toItems(data);
      mine.ready = true;
      add.hidden = !!(data.replies && data.replies.length);
      render();
    }).catch(function () { if (ui === mine) status.textContent = s.failed; });
  }

  // Registered on window in the capture phase before WhatsApp's own scripts
  // load. The open palette is modal: no key event travels past this point.
  function onKey(e) {
    // The Enter that picked an item must not reach the composer as a repeat or
    // a release. A fresh press is the user's own.
    if (swallowEnter && e.key === "Enter") {
      if (e.type === "keydown" && !e.repeat) swallowEnter = false;
      else {
        if (e.type === "keyup") swallowEnter = false;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyK") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === "keydown" && !e.repeat) { if (ui) close(); else open(); }
      return;
    }
    if (!ui) return;
    e.stopImmediatePropagation();
    if (e.type !== "keydown" || e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); move(e.key === "ArrowDown" ? 1 : -1); }
    else if (e.key === "Enter") {
      swallowEnter = true;
      e.preventDefault();
      if (e.repeat) return;
      if (ui.root.activeElement === ui.add) openReplies();
      else pick(ui.shown[ui.active]);
    }
  }
  ["keydown", "keypress", "keyup"].forEach(function (type) { window.addEventListener(type, onKey, true); });
  ["paste", "copy", "cut"].forEach(function (type) {
    window.addEventListener(type, function (e) { if (ui) e.stopImmediatePropagation(); }, true);
  });

  window.__wastawPalette = { open: open, close: close, _match: match, _insert: insert };
})();
