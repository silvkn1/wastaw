// Sensitive data warning (see docs/superpowers/specs/2026-12-25-paket-2-design.md):
// the first send of text that looks like a NIK, NPWP, card or account number is
// held back with a warning. Everything stays in the page: the text is never
// logged, stored or passed on, and nothing here ever sends a message.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.__wastawSensitive) return;
  var COMPOSER = '#main footer [contenteditable="true"]';
  var EDITABLE = '[contenteditable="true"]';
  var BUTTON = 'button, [role="button"]';
  var TIMEOUT = 10000;
  var READ_TIME = 500; // a confirmation faster than this was not a decision
  var TEXT = {
    "pt-BR": { nik: "Isto parece um NIK (número de identidade)", npwp: "Isto parece um NPWP (número de contribuinte)", card: "Isto parece um número de cartão", account: "Isto parece um número de conta bancária", note: "Ainda não foi enviado. Pressione Enter ou o botão de envio outra vez para enviar mesmo assim. Esc cancela." },
    en: { nik: "This looks like a NIK (national ID number)", npwp: "This looks like an NPWP (tax number)", card: "This looks like a card number", account: "This looks like a bank account number", note: "Not sent yet. Press Enter or the send button again to send it anyway. Esc cancels." },
    es: { nik: "Esto parece un NIK (número de identidad)", npwp: "Esto parece un NPWP (número fiscal)", card: "Esto parece un número de tarjeta", account: "Esto parece un número de cuenta bancaria", note: "Aún no se ha enviado. Pulsa Enter o el botón de enviar otra vez para enviarlo de todos modos. Esc cancela." },
    ar: { nik: "يبدو أن هذا رقم هوية (NIK)", npwp: "يبدو أن هذا رقم ضريبي (NPWP)", card: "يبدو أن هذا رقم بطاقة", account: "يبدو أن هذا رقم حساب مصرفي", note: "لم يُرسل بعد. اضغط Enter أو زر الإرسال مرة أخرى لإرساله على أي حال. Esc للإلغاء." },
    id: { nik: "Ini mirip NIK", npwp: "Ini mirip NPWP", card: "Ini mirip nomor kartu", account: "Ini mirip nomor rekening", note: "Belum terkirim. Tekan Enter atau tombol kirim sekali lagi untuk tetap mengirim. Esc membatalkan." },
    tr: { nik: "Bu bir NIK'e (kimlik numarası) benziyor", npwp: "Bu bir NPWP'ye (vergi numarası) benziyor", card: "Bu bir kart numarasına benziyor", account: "Bu bir banka hesap numarasına benziyor", note: "Henüz gönderilmedi. Yine de göndermek için Enter'a ya da gönder düğmesine bir kez daha basın. Esc iptal eder." }
  };
  var CSS =
    "div{--bg:#fff;--fg:#0a0a0a;--dim:#626262;--line:#d98c00;position:fixed;z-index:2147483647;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:min(420px,calc(100vw - 24px));padding:10px 16px;border:2px solid var(--line);border-radius:12px;background:var(--bg);color:var(--fg);box-shadow:0 8px 28px #0005;font:14px/1.4 system-ui,sans-serif;text-align:start;pointer-events:none}" +
    ":host([data-theme=dark]) div{--bg:#232626;--fg:#fafafa;--dim:#a1a5a5;--line:#e6a93c}" +
    "strong,span{display:block}span{margin-top:4px;font-size:13px;color:var(--dim)}";

  // ---- detection -------------------------------------------------------------
  var LINK = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){0,8}\.(?:com|net|org|id|co|me|io|ly|gl|app)\/\S*/gi;
  var NPWP = /(?:^|\D)\d{2}\.\d{3}\.\d{3}\.\d[- ]\d{3}\.\d{3}(?!\d)|\bnpwp\D{0,5}\d{15,16}(?!\d)/i;
  var DATE = /(^|[^\d.\/-])(?:\d{1,2}([.\/-])\d{1,2}\2\d{4}|\d{4}([.\/-])\d{2}\3\d{2})(?!\d|[.\/-]\d)/g;
  var AMOUNT = /(?:\b(?:rp|idr|usd)|\$)\s{0,3}\.?\s{0,3}\d+(?:[.,]\d+)*/gi;
  var THOUSANDS = /(^|[^\d.])\d{1,3}(?:\.\d{3}){2,}(?:,\d+)?(?!\d|\.\d)/g;
  var KEYWORD = /\b(?:no)?rek(?:ening)?(?:nya|ku|mu)?\b|\baccount\b|\ba[.\/]n\b|\b(?:bca|bri|bni|mandiri|bsi|cimb|permata|btn|danamon)\b/i;
  var PHONE = /^(?:08\d|628)/;
  // Lengths and first digits of the usual card networks. IMEIs also pass Luhn.
  var CARD = /^(?:4\d{12}(?:\d{3}){0,2}|3[47]\d{13}|3[0689]\d{12}|(?:2[2-7]|35|5\d|6\d)\d{14}|6\d{16,18})$/;
  var YEAR = /^(?:19|20)\d\d$/;

  // Province 11-99, birth day 01-31 (women add 40) and month 01-12.
  function isNik(d) {
    var province = +d.slice(0, 2), day = +d.slice(6, 8), month = +d.slice(8, 10);
    return d.length === 16 && province >= 11 && (day > 40 ? day - 40 : day) >= 1 && (day > 40 ? day - 40 : day) <= 31 && month >= 1 && month <= 12;
  }
  function luhn(d) {
    var sum = 0;
    for (var i = 0; i < d.length; i++) {
      var n = +d[d.length - 1 - i] * (i % 2 ? 2 : 1);
      sum += n > 9 ? n - 9 : n;
    }
    return sum % 10 === 0;
  }
  // Not a date (20261225) or a round amount (15000000).
  function isAccount(d) {
    return d.length >= 8 && d.length <= 16 && !/0000$/.test(d) && !(d.length < 10 && /000$/.test(d)) &&
      !/^(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(d);
  }
  // The groups that are left once a phone number at the start is taken off.
  function withoutPhone(groups, plus) {
    if (!plus && !PHONE.test(groups[0])) return groups;
    var most = groups[0][0] === "0" ? 13 : 14, length = groups[0].length, i = 1;
    while (i < groups.length && length + groups[i].length <= most) length += groups[i++].length;
    return groups.slice(i);
  }
  function detect(value) {
    var s = String(value || "").replace(/[\u200B-\u200F\u2060\uFEFF]/g, "").replace(/[\u00A0\t]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/ {2,}/g, " ").replace(LINK, " | ");
    if (NPWP.test(s)) return "npwp";
    s = s.replace(DATE, "$1|").replace(AMOUNT, "|").replace(THOUSANDS, "$1|");
    var run = /\+?\d(?:[ .\-]?\d)*/g, m, card = false, account = false;
    while ((m = run.exec(s))) {
      var groups = withoutPhone(m[0].replace("+", "").split(/[ .\-]/), m[0][0] === "+");
      // Every stretch of whole groups, so a number next to the one we want does
      // not hide it.
      for (var i = 0; i < groups.length; i++) {
        var d = "";
        for (var j = i; j < groups.length && d.length + groups[j].length <= 19; j++) {
          d += groups[j];
          if (isNik(d)) return "nik";
          if (CARD.test(d) && !PHONE.test(d) && m[0].indexOf(".") < 0 && luhn(d)) card = true;
        }
      }
      var near = s.slice(Math.max(0, m.index - 40), m.index) + " | " + s.slice(run.lastIndex, run.lastIndex + 40);
      if (KEYWORD.test(near) && ((!groups.every(function (g) { return YEAR.test(g); }) && isAccount(groups.join(""))) || groups.some(function (g) { return isAccount(g) && !PHONE.test(g); }))) account = true;
    }
    return card ? "card" : account ? "account" : null;
  }

  // ---- page ------------------------------------------------------------------
  var enabled = !!window.__wastawWarnSensitive;
  var armed = null; // { field, text, at, host, timer, observer }
  var holding = false, through = false;

  // innerText keeps the line breaks, so numbers on two lines stay apart.
  function read(field) { return field.innerText || field.textContent || ""; }
  // Icons are either data-icon spans or an <svg><title> (see bridge.js).
  function isSend(button) {
    return !!button.querySelector('[data-icon*="send"]') ||
      Array.prototype.some.call(button.querySelectorAll("svg > title"), function (t) { return t.textContent.indexOf("send") >= 0; });
  }
  function sendButton(target) {
    var button = target && target.closest && target.closest(BUTTON);
    return button && isSend(button) ? button : null;
  }
  // The first hit in the boxes around `from`. A box that also holds the chat
  // list is the whole page, not the media preview.
  function around(from, find) {
    for (var up = from; up && up !== document.body; up = up.parentNode) {
      if (up.querySelector("#pane-side")) return null;
      var hit = find(up);
      if (hit) return hit;
    }
    return null;
  }
  // The text a send button would send: the composer, or a media caption.
  function fieldFor(button) {
    if (button.closest("#main footer")) return document.querySelector(COMPOSER);
    return around(button, function (up) { return up.querySelector(EDITABLE); });
  }
  // The field Enter would send from, if the key was pressed in one.
  function fieldOf(target) {
    var field = target && target.closest && target.closest(EDITABLE);
    if (!field) return null;
    if (field.closest("#main footer")) return field;
    var sends = around(field, function (up) { return Array.prototype.some.call(up.querySelectorAll(BUTTON), isSend); });
    return sends ? field : null;
  }

  function hold(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  // Holds the event back if it must not send. `fresh` is false for a held key
  // or a double click: those never confirm, and never count as the warning.
  function stop(e, field, fresh) {
    var value = read(field), kind = detect(value);
    var same = !!armed && armed.field === field && armed.text === value;
    if (!kind || (fresh && same && Date.now() - armed.at >= READ_TIME)) {
      dismiss();
      return false;
    }
    hold(e);
    if (fresh && !same) warn(field, value, kind);
    return true;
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
  function el(tag, value) {
    var e = document.createElement(tag);
    if (value !== undefined) e.textContent = value;
    return e;
  }
  // Shown above the field. It has no buttons and never takes the focus.
  function warn(field, value, kind) {
    dismiss();
    var s = TEXT[window.__WR_LANG] || TEXT["pt-BR"];
    var host = el("div");
    host.setAttribute("data-whatrust", "sensitive");
    host.setAttribute("data-theme", theme());
    var box = el("div");
    box.setAttribute("role", "alert");
    box.setAttribute("dir", window.__WR_LANG === "ar" ? "rtl" : "ltr");
    var at = field.getBoundingClientRect();
    box.style.bottom = Math.max(12, window.innerHeight - at.top + 12) + "px";
    box.style.left = at.left + at.width / 2 + "px";
    box.append(el("strong", s[kind]), el("span", s.note));
    host.attachShadow({ mode: "open" }).append(el("style", CSS), box);
    document.documentElement.appendChild(host);
    var observer = new MutationObserver(function () { if (armed && read(armed.field) !== armed.text) dismiss(); });
    observer.observe(field, { subtree: true, childList: true, characterData: true });
    armed = { field: field, text: value, at: Date.now(), host: host, observer: observer, timer: setTimeout(dismiss, TIMEOUT) };
  }
  function dismiss() {
    if (!armed) return;
    var gone = armed;
    armed = null; // no text stays behind
    clearTimeout(gone.timer);
    gone.observer.disconnect();
    gone.host.remove();
  }

  // Registered on window in the capture phase before WhatsApp's own scripts and
  // the send animation: a held send goes no further than this.
  function onKey(e) {
    if (!enabled) return;
    var press = e.key === "Enter" || e.key === " ";
    if (e.type !== "keydown") {
      if (!holding || !press) return;
      if (e.type === "keyup") holding = false;
      hold(e);
      return;
    }
    if (e.repeat && through) return; // still the press that was let through
    // A new press: the release of the held one may have gone to another window.
    if (!e.repeat) holding = false;
    if (e.key === "Escape") {
      if (!armed) return;
      if (armed.field.contains(e.target)) hold(e); // close the warning, not the chat
      dismiss();
      return;
    }
    through = false;
    if (!press || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    var field = e.key === "Enter" ? fieldOf(e.target) : null;
    var button = field ? null : sendButton(e.target);
    if (button) field = fieldFor(button);
    if (!field) return;
    holding = stop(e, field, !e.repeat);
    through = !!button && !holding;
  }
  function onClick(e) {
    if (!enabled) return;
    // The click the browser makes out of a key press that was already let through.
    if (through && e.detail === 0) { through = false; return; }
    var button = sendButton(e.target);
    var field = button && fieldFor(button);
    if (field) stop(e, field, !(e.detail > 1));
  }
  ["keydown", "keypress", "keyup"].forEach(function (type) { window.addEventListener(type, onKey, true); });
  window.addEventListener("click", onClick, true);
  window.addEventListener("blur", function () { holding = through = false; });

  window.__wastawSensitive = {
    set: function (on) {
      enabled = !!on;
      if (!enabled) { holding = through = false; dismiss(); }
    },
    _detect: detect
  };
})();
