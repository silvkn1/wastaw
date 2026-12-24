// whatRust fork: iOS-style send animation for WhatsApp Web. Purely visual: it
// never stores or transmits message content. It only checks that the composer is
// not empty, then animates the next new row with the Web Animations API (no
// injected stylesheet, so the page's CSP is not involved).
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com") return;
  if (window.__whatrustSendAnimation) return;
  window.__whatrustSendAnimation = true;

  // Tuning
  var DURATION = 480; // ms
  var SPRING = "cubic-bezier(0.2, 1.35, 0.4, 1)"; // second value > 1 = overshoot
  var SMOOTH = "cubic-bezier(0.2, 0.9, 0.3, 1)";
  var SEND_WINDOW = 1500; // ms to wait for the row after a send
  var PUSH_ROWS = 15; // older rows that slide up with it

  // Page hooks: adjust here if WhatsApp changes its DOM.
  var COMPOSER = "#main footer";
  var INPUT = '#main footer [contenteditable="true"]';
  var ROWS = "#main [data-id]";
  var ROWS_FALLBACK = "#main .message-in, #main .message-out";

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  var sentAt = 0;
  var known = new WeakSet();

  // Outermost rows only, so nested matches are never transformed twice.
  function rows() {
    var found = document.querySelectorAll(ROWS);
    if (!found.length) return Array.from(document.querySelectorAll(ROWS_FALLBACK));
    return Array.from(found).filter(function (el) {
      return !el.parentElement.closest(ROWS);
    });
  }

  function arm() {
    var input = document.querySelector(INPUT);
    if (!input || !input.textContent.trim()) return;
    known = new WeakSet(rows());
    sentAt = performance.now();
  }

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    if (e.target.closest && e.target.closest(COMPOSER)) arm();
  }, true);

  // Any composer button arms: icon names change often, and a button that does
  // not send simply produces no new row before SEND_WINDOW runs out.
  document.addEventListener("click", function (e) {
    var button = e.target.closest && e.target.closest('button, [role="button"]');
    if (button && button.closest(COMPOSER)) arm();
  }, true);

  function play(row, all) {
    var height = row.offsetHeight;
    row.style.transformOrigin = "bottom right";
    row.animate([
      { transform: "translateY(" + (height + 24) + "px) scale(0.86)", opacity: 0.4 },
      { opacity: 1, offset: 0.35 },
      { transform: "none", opacity: 1 }
    ], { duration: DURATION, easing: SPRING });
    all.slice(0, -1).slice(-PUSH_ROWS).forEach(function (el) {
      el.animate(
        [{ transform: "translateY(" + height + "px)" }, { transform: "none" }],
        { duration: DURATION * 0.8, easing: SMOOTH }
      );
    });
  }

  new MutationObserver(function () {
    if (!sentAt) return;
    if (performance.now() - sentAt > SEND_WINDOW) { sentAt = 0; return; }
    var all = rows();
    var last = all[all.length - 1];
    if (!last || known.has(last)) return;
    // A reply that lands first is not ours; keep waiting for the sent row.
    if (last.matches(".message-in") || last.querySelector(".message-in")) return;
    sentAt = 0;
    if (!reduced.matches) play(last, all);
  }).observe(document, { childList: true, subtree: true });
})();
