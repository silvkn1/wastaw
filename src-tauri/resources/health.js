// Says so when a WhatsApp Web change seems to have broken one of Wastaw's
// features: once per session, in the page, with nothing sent anywhere. It only
// asks each feature whether it finds what it hangs on; it reads no chat text and
// changes nothing. A missed problem is better than a false alarm, so it speaks
// only about a loaded chat list in a large enough, visible window, after two
// spaced checks, and then stops.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.__wastawHealth) return;
  window.__wastawHealth = true;
  var TEXT = {
    "pt-BR": { notice: "Alguns recursos do Wastaw podem não funcionar: {0}. O WhatsApp Web provavelmente mudou.", close: "Fechar aviso", controls: "seletor de contas", sidebar: "redimensionar a lista de conversas", blur: "desfoque de privacidade" },
    en: { notice: "Some Wastaw features may not work: {0}. WhatsApp Web has probably changed.", close: "Dismiss notice", controls: "account switcher", sidebar: "chat list resizing", blur: "privacy blur" },
    tr: { notice: "Bazı Wastaw özellikleri çalışmayabilir: {0}. WhatsApp Web muhtemelen değişti.", close: "Bildirimi kapat", controls: "hesap değiştirici", sidebar: "sohbet listesini boyutlandırma", blur: "gizlilik bulanıklığı" },
    id: { notice: "Sebagian fitur Wastaw mungkin tidak bekerja: {0}. WhatsApp Web kemungkinan berubah.", close: "Tutup pemberitahuan", controls: "pemilih akun", sidebar: "pengatur lebar daftar obrolan", blur: "blur privasi" },
    es: { notice: "Puede que algunas funciones de Wastaw no funcionen: {0}. Es probable que WhatsApp Web haya cambiado.", close: "Cerrar aviso", controls: "selector de cuentas", sidebar: "cambiar el ancho de la lista de chats", blur: "desenfoque de privacidad" },
    ar: { notice: "قد لا تعمل بعض ميزات Wastaw: {0}. ربما تغيّر WhatsApp Web.", close: "إغلاق الإشعار", controls: "مبدّل الحسابات", sidebar: "تغيير عرض قائمة المحادثات", blur: "طمس الخصوصية" }
  };
  var CSS =
    "div{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(560px,calc(100vw - 24px));display:flex;align-items:center;gap:8px;padding:10px 10px 10px 16px;border-radius:10px;background:#233138;color:#e9edef;box-shadow:0 4px 18px #0006;font:14px/1.4 system-ui,sans-serif}" +
    "button{all:unset;cursor:pointer;flex:none;padding:4px 9px;border-radius:6px;color:#aebac1}button:hover,button:focus-visible{background:#ffffff14}";
  // Each feature answers true only when it is on and cannot find its place.
  var PROBES = { controls: "__wastawControls", sidebar: "__whatrustSidebarResize", blur: "__whatrustPrivacy" };
  var SEEN = "wastaw.health.shown";
  var FIRST = 20000, AGAIN = 30000, TRIES = 20;
  var timer = 0, tries = 0, suspects = null, done = false;

  function seen() { try { return window.sessionStorage.getItem(SEEN) === "1"; } catch (e) { return false; } }
  // Loaded with chats on screen: never the QR code or a loading page.
  function ready() {
    if (window.innerWidth < 900 || window.innerHeight < 500) return false;
    var pane = document.getElementById("pane-side");
    if (!pane) return false;
    var r = pane.getBoundingClientRect();
    return r.width >= 200 && r.height >= 200 && pane.querySelectorAll('[role="row"],[role="listitem"]').length >= 3;
  }
  function missing() {
    var pane = document.getElementById("pane-side");
    return Object.keys(PROBES).filter(function (name) {
      // The switcher needs a header this wide (integration.js).
      if (name === "controls" && !(pane && pane.getBoundingClientRect().width >= 260)) return false;
      try { return window[PROBES[name]].broken() === true; } catch (e) { return false; }
    });
  }
  function schedule(ms) { if (!done && !timer) timer = setTimeout(check, ms); }
  function check() {
    timer = 0;
    // A hidden window is not measured; showing it starts over.
    if (done || document.visibilityState === "hidden") return;
    if (ready()) {
      var now = missing();
      if (suspects) {
        done = true;
        var both = now.filter(function (name) { return suspects.indexOf(name) >= 0; });
        if (both.length) show(both);
        return;
      }
      suspects = now;
      if (!now.length) { done = true; return; }
    }
    if (++tries < TRIES) schedule(AGAIN);
    else done = true;
  }
  function el(tag, value) {
    var e = document.createElement(tag);
    if (value !== undefined) e.textContent = value;
    return e;
  }
  function show(names) {
    if (seen()) return;
    try { window.sessionStorage.setItem(SEEN, "1"); } catch (e) {}
    var s = TEXT[window.__WR_LANG] || TEXT["pt-BR"];
    var host = el("aside");
    host.setAttribute("data-whatrust", "health");
    var box = el("div");
    box.setAttribute("role", "status");
    box.setAttribute("dir", window.__WR_LANG === "ar" ? "rtl" : "ltr");
    var list = names.map(function (name) { return s[name]; }).join(", ");
    var close = el("button", "×");
    close.setAttribute("type", "button");
    close.setAttribute("aria-label", s.close);
    close.addEventListener("click", function () { host.remove(); });
    box.append(el("span", s.notice.split("{0}").join(list)), close);
    host.attachShadow({ mode: "open" }).append(el("style", CSS), box);
    document.documentElement.appendChild(host);
    // Only the fixed feature names reach the log.
    var t = window.__TAURI__;
    if (t && t.core) t.core.invoke("dlog", { msg: "health: anchor missing for " + names.join(",") }).catch(function () {});
  }

  if (seen()) return;
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "hidden") schedule(FIRST);
  });
  schedule(FIRST);
})();
