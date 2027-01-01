// Wastaw: focus mode. Ctrl+Shift+F (⌘+Shift+F) or its button in the tab bar hides the chat list, so that only
// the open conversation shows. The list keeps its size and stays loaded behind
// it, for the scripts and notifications that look a chat up there. It comes
// back with the same keys, a click in WhatsApp's side bar, or when the chat is
// closed, and is never hidden at the next start.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.__wastawFocus) return;
  var TEXT = {
    "pt-BR": "Modo foco ligado. Pressione {0} para mostrar a lista de conversas.",
    en: "Focus mode is on. Press {0} to show the chat list.",
    es: "Modo de concentración activado. Pulsa {0} para mostrar la lista de chats.",
    ar: "وضع التركيز مفعّل. اضغط {0} لإظهار قائمة الدردشات.",
    id: "Mode fokus aktif. Tekan {0} untuk menampilkan daftar chat.",
    tr: "Odak modu açık. Sohbet listesini göstermek için {0} tuşlarına basın."
  };
  var NONE = {
    "pt-BR": "Abra uma conversa para usar o modo foco.",
    en: "Open a chat to use focus mode.",
    es: "Abre un chat para usar el modo de concentración.",
    ar: "افتح دردشة لاستخدام وضع التركيز.",
    id: "Buka sebuah chat untuk memakai mode fokus.",
    tr: "Odak modunu kullanmak için bir sohbet açın."
  };
  var KEYS = /Mac/.test(navigator.platform || "") ? "⌘+Shift+F" : "Ctrl+Shift+F";
  var CSS =
    'html[data-wr-focus="on"] [data-wr-focus-side]{position:absolute!important;top:0;bottom:0;left:0;width:var(--wr-focus-width)!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important}' +
    'html[data-wr-focus="on"] [data-wr-focus-side] *{visibility:hidden!important;pointer-events:none!important}' +
    'html[data-wr-focus="on"] [data-wr-focus-main]{flex:1 1 0%!important;width:auto!important;min-width:0!important;max-width:none!important}' +
    // What WhatsApp draws where the list met the chat (see sweep).
    'html[data-wr-focus="on"] [data-wr-focus-line],html[data-wr-focus="on"] [data-wr-focus-line] *{visibility:hidden!important}' +
    'html[data-wr-focus="on"] [data-wr-focus-edge]{border-color:transparent!important;box-shadow:none!important;outline:0!important}' +
    'html[data-wr-focus="on"] [data-wr-focus-bare]::before,html[data-wr-focus="on"] [data-wr-focus-bare]::after{display:none!important}';
  var on = false, seam = 0, rtl = false, turn = 0, told = false, lines = [], side = null, main = null, rest = [], timer = 0, misses = 0, toast = null, toastTimer = 0;

  // The two columns: the parts of the page that hold the list and the chat and
  // sit next to each other.
  function columns() {
    var list = document.getElementById("side") || document.getElementById("pane-side"), chat = document.getElementById("main");
    if (!list || !chat || list.contains(chat) || chat.contains(list)) return null;
    var a = list, b = chat;
    while (a.parentElement && !a.parentElement.contains(chat)) a = a.parentElement;
    while (b.parentElement && b.parentElement !== a.parentElement) b = b.parentElement;
    if (!a.parentElement || a.parentElement === document.documentElement) return null;
    return { side: a, main: b };
  }
  function hideToast() {
    clearTimeout(toastTimer);
    if (toast) toast.remove();
    toast = null;
  }
  function showToast(text) {
    hideToast();
    toast = document.createElement("aside");
    toast.setAttribute("data-whatrust", "focus");
    var box = document.createElement("div");
    box.setAttribute("role", "status");
    box.setAttribute("dir", window.__WR_LANG === "ar" ? "rtl" : "ltr");
    box.textContent = (text[window.__WR_LANG] || text["pt-BR"]).split("{0}").join(KEYS);
    box.style.cssText = "position:fixed;top:76px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:calc(100vw - 24px);box-sizing:border-box;padding:10px 14px;border-radius:10px;background:#233138;color:#e9edef;font:14px 'Segoe UI',system-ui,sans-serif;box-shadow:0 4px 18px #0006;pointer-events:none";
    toast.appendChild(box);
    document.documentElement.appendChild(toast);
    toastTimer = setTimeout(hideToast, 3500);
  }
  function clear() {
    if (side) side.removeAttribute("data-wr-focus-side");
    if (main) main.removeAttribute("data-wr-focus-main");
    lines.splice(0).forEach(function (x) { x[0].removeAttribute(x[1]); });
    rest.splice(0).forEach(function (el) { el.removeAttribute("data-wr-focus-side"); });
    side = main = null;
  }
  function mark() {
    var c = columns();
    if (!c) return false;
    if (c.side !== side || c.main !== main) {
      clear();
      side = c.side;
      main = c.main;
      document.documentElement.style.setProperty("--wr-focus-width", Math.round(side.getBoundingClientRect().width || 400) + "px");
      var box = side.getBoundingClientRect();
      rtl = getComputedStyle(side).direction === "rtl";
      seam = rtl ? box.left : box.right;
      markRest();
      side.setAttribute("data-wr-focus-side", "");
      main.setAttribute("data-wr-focus-main", "");
    }
    return true;
  }
  // What else stands where the list was: WhatsApp keeps panels and dividers of
  // that column beside it. The strip of icons before it stays.
  function markRest() {
    var a = side.getBoundingClientRect();
    Array.prototype.forEach.call(side.parentElement.children, function (el) {
      if (el === side || el === main || el.hasAttribute("data-wr-focus-side")) return;
      var r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > a.height / 2 && r.left >= a.left - 2 && r.right <= a.right + 2) { el.setAttribute("data-wr-focus-side", ""); rest.push(el); }
    });
  }
  // The list is gone and the chat moved over, but a divider WhatsApp draws in a
  // layer of its own, such as a closed panel, stays where the two met. Looked up
  // by place, as its name and depth change: everything tall with an edge there.
  var OPEN = "[role=dialog],[role=menu],[popover],[data-animate-media-viewer]"; // never a divider
  function sweep() {
    if (document.hidden) return;
    var chat = document.getElementById("main"), tall = innerHeight / 2, left = 400, seen = [];
    function at(x) { return Math.abs(x - seam) <= 3; }
    // What to do with an element at that place, if anything. A closed panel has no
    // width: hiding it would also hide what WhatsApp opens in it later.
    function kind(el, r, inChat) {
      var last = at(rtl ? r.left : r.right);
      if (r.height <= tall || r.width <= 0 || !(last || at(rtl ? r.right : r.left))) return "";
      if (r.width <= 4 || (last && !inChat && !el.querySelector("header," + OPEN))) return "data-wr-focus-line";
      return "data-wr-focus-edge";
    }
    lines = lines.filter(function (x) {
      if (x[0].isConnected && (x[1] === "data-wr-focus-bare" || kind(x[0], x[0].getBoundingClientRect(), chat && chat.contains(x[0])) === x[1])) return true;
      x[0].removeAttribute(x[1]);
    });
    function mark(el, name) {
      if (el.hasAttribute(name)) return;
      el.setAttribute(name, "");
      lines.push([el, name]);
    }
    function walk(parent, inChat) {
      Array.prototype.forEach.call(parent.children, function (el) {
        if (el.hasAttribute("data-wr-focus-side") || el.hasAttribute("data-wr-focus-line") || el.matches(OPEN) || --left < 0) return;
        if (el === main || el.contains(main)) {
          ["::before", "::after"].forEach(function (which) {
            var s = getComputedStyle(el, which);
            if (s.content && s.content !== "none" && parseFloat(s.width) <= 4) mark(el, "data-wr-focus-bare");
          });
          return walk(el, el === chat ? 1 : 0);
        }
        var r = el.getBoundingClientRect(), what = kind(el, r, inChat);
        if (r.height > tall && seen.length < 12) seen.push(el.tagName.toLowerCase() + " " + Math.round(r.left) + "-" + Math.round(r.right));
        if (what) mark(el, what);
        if (what === "data-wr-focus-line") return;
        // Not the strip of icons, and only the outer layers of the chat.
        if (el.tagName === "HEADER" || inChat > 3) return;
        walk(el, inChat ? inChat + 1 : el === chat ? 1 : 0);
      });
    }
    walk(document.body, 0);
    if (told) return;
    told = true; // once, sizes only: what there is to hide differs between versions
    var t = window.__TAURI__;
    if (t && t.core) t.core.invoke("dlog", { msg: "focus: seam " + Math.round(seam) + ", hidden " + lines.length + ", tall: " + seen.join(", ") }).catch(function () {});
  }
  // The handle of the divider goes with the list, and comes back with it.
  function divider() { if (window.__whatrustSidebarResize) window.__whatrustSidebarResize.sync(); }
  function set(value) {
    if (!!value === on) return on;
    if (value) {
      if (!document.getElementById("__wastaw_focus_style")) {
        var style = document.createElement("style");
        style.id = "__wastaw_focus_style";
        style.textContent = CSS;
        document.documentElement.appendChild(style);
      }
      if (!mark()) { showToast(NONE); return on; } // nothing would be left to see
      on = true;
      misses = 0;
      document.documentElement.setAttribute("data-wr-focus", "on");
      divider();
      sweep();
      showToast(TEXT);
      // Opening another chat replaces the column for a moment.
      timer = setInterval(function () { if (mark()) { misses = 0; if (++turn % 3 === 0) sweep(); } else if (++misses > 1) set(false); }, 300);
    } else {
      on = false;
      clearInterval(timer);
      document.documentElement.removeAttribute("data-wr-focus");
      document.documentElement.style.removeProperty("--wr-focus-width");
      clear();
      hideToast();
      divider(); // it let go of a dragged width while the list was hidden
    }
    return on;
  }

  // The place where the two met moves with the window: measure it again, with the
  // list back in the page for a moment that is never painted.
  var resizing = 0;
  window.addEventListener("resize", function () {
    clearTimeout(resizing);
    resizing = on && setTimeout(function () {
      if (!on) return;
      clear();
      divider();
      if (!mark()) return;
      divider();
      sweep();
    }, 150);
  });

  // WhatsApp's own keys for a new chat, search, profile and settings.
  var LIST_KEYS = ["KeyN", "Slash", "KeyP", "Comma"];
  window.addEventListener("keydown", function (e) {
    if (on && (e.ctrlKey || e.metaKey) && e.altKey && LIST_KEYS.indexOf(e.code) >= 0) set(false);
    if (e.defaultPrevented || e.altKey || !e.shiftKey || !(e.ctrlKey || e.metaKey) || e.code !== "KeyF") return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) set(!on);
  }, true);
  // Status, channels and settings open where the list was.
  window.addEventListener("click", function (e) {
    if (!on || !e.isTrusted || !e.target.closest) return;
    var bar = !main.contains(e.target) && !side.contains(e.target) && e.target.closest("#app header, #app nav");
    if (!bar) return;
    // Not the header of a panel on the other side of the chat.
    var b = bar.getBoundingClientRect(), m = main.getBoundingClientRect();
    if (getComputedStyle(main).direction === "rtl" ? b.left >= m.right - 1 : b.right <= m.left + 1) set(false);
  }, true);
  window.__wastawFocus = { set: set, active: function () { return on; } };
})();
