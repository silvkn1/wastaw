// Answers whether nothing would be lost if this page were loaded again
// (refresh.rs asks before it does). Reads no chat text beyond "is it empty".
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.__wastawIdle) return;
  // Microphone, camera and screen in use: a call, even a muted one, or a recording.
  var tracks = [];
  var devices = window.navigator.mediaDevices;
  ["getUserMedia", "getDisplayMedia"].forEach(function (name) {
    var own = devices && devices[name];
    if (typeof own !== "function") return;
    devices[name] = function () {
      var asked = own.apply(devices, arguments);
      asked.then(function (stream) {
        tracks = tracks.filter(live).concat(stream.getTracks());
      }, function () {});
      return asked;
    };
  });
  function live(track) { return track.readyState === "live"; }

  function filled(el) {
    return !!String(el.isContentEditable || el.hasAttribute("contenteditable") ? el.textContent : el.value || "").trim();
  }
  function composer(main) { return main && main.querySelector('footer [contenteditable="true"]'); }

  // Drafts left in other chats are not on the page: remember where one was typed.
  var drafts = new Set();
  function note() {
    var main = document.getElementById("main"), box = composer(main);
    var name = main && main.querySelector('header span[dir="auto"]');
    if (!box || !name) return;
    if (filled(box)) drafts.add(name.textContent); else drafts.delete(name.textContent);
  }
  function soon() { setTimeout(note, 500); }
  document.addEventListener("input", note, true);
  document.addEventListener("keydown", function (e) { if (e.key === "Enter") soon(); }, true);
  document.addEventListener("click", soon, true);

  // A message still on its way, in the open chat or in the list.
  function sending() {
    if (document.querySelector('[data-icon*="msg-time"],[data-icon*="status-time"]')) return true;
    return Array.prototype.some.call(document.querySelectorAll("svg title"), function (title) {
      return /(msg|status)-time/.test(title.textContent);
    });
  }

  window.__wastawIdle = function () {
    var main = document.getElementById("main");
    note();
    return !drafts.size && !!document.getElementById("pane-side") && window.navigator.onLine !== false &&
      !tracks.some(live) &&
      !document.querySelector('[role="dialog"],[aria-modal="true"]') &&
      // An open chat without its message box: a picture or a voice message about to be sent.
      !(main && !composer(main)) &&
      !Array.prototype.some.call(document.querySelectorAll('[contenteditable="true"],input[type="text"],textarea'), filled) &&
      !sending();
  };
})();
