// Wastaw: focus mode. Ctrl+Shift+F (⌘+Shift+F) hides the chat list, so that only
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
  var KEYS = /Mac/.test(navigator.platform || "") ? "⌘+Shift+F" : "Ctrl+Shift+F";
  var CSS =
    'html[data-wr-focus="on"] [data-wr-focus-side]{position:absolute!important;top:0;bottom:0;left:0;width:var(--wr-focus-width)!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important}' +
    'html[data-wr-focus="on"] [data-wr-focus-side] *{visibility:hidden!important;pointer-events:none!important}' +
    'html[data-wr-focus="on"] [data-wr-focus-main]{flex:1 1 0%!important;width:auto!important;min-width:0!important;max-width:none!important}';
  var on = false, side = null, main = null, rest = [], timer = 0, misses = 0, toast = null, toastTimer = 0;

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
  function showToast() {
    hideToast();
    toast = document.createElement("aside");
    toast.setAttribute("data-whatrust", "focus");
    var box = document.createElement("div");
    box.setAttribute("role", "status");
    box.setAttribute("dir", window.__WR_LANG === "ar" ? "rtl" : "ltr");
    box.textContent = (TEXT[window.__WR_LANG] || TEXT["pt-BR"]).split("{0}").join(KEYS);
    box.style.cssText = "position:fixed;top:76px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:calc(100vw - 24px);box-sizing:border-box;padding:10px 14px;border-radius:10px;background:#233138;color:#e9edef;font:14px 'Segoe UI',system-ui,sans-serif;box-shadow:0 4px 18px #0006;pointer-events:none";
    toast.appendChild(box);
    document.documentElement.appendChild(toast);
    toastTimer = setTimeout(hideToast, 3500);
  }
  function clear() {
    if (side) side.removeAttribute("data-wr-focus-side");
    if (main) main.removeAttribute("data-wr-focus-main");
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
      if (!mark()) return on; // no chat is open: there would be nothing left to see
      on = true;
      misses = 0;
      document.documentElement.setAttribute("data-wr-focus", "on");
      divider();
      showToast();
      // Opening another chat replaces the column for a moment.
      timer = setInterval(function () { if (mark()) misses = 0; else if (++misses > 1) set(false); }, 300);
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
