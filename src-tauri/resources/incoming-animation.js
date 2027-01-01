// Wastaw: the other side of the conversation. While the open chat's header says
// that somebody is typing, a small bubble with three dots waits below the last
// message; when the message arrives the bubble grows to its size and the text
// appears. Purely visual and only on this screen: message text is never read,
// copied, stored or sent. The header is only compared with "typing…".
//
// The dots are one element of ours at the end of the message list, so they
// scroll with it. The growing bubble is plain colour on top of the real one,
// which is shown underneath once the size is right. As in send-animation.js,
// every motion is computed ahead as keyframes for `transform`, `translate` and
// `opacity`, and played by the browser's compositor.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.__wastawIncoming) return;
  var wanted = window.__WASTAW_INCOMING || { dots: true, grow: true };

  var GRACE = 1200; // ms the dots stay after the header stops: the message often comes a little later
  var SETTLE = 800; // ms after a chat opens in which rows are its history, not news
  var DOTS_W = 56, DOTS_H = 34;

  // What WhatsApp writes in the header, in the languages it is most used in
  // here. It always ends in an ellipsis; a group puts a name in front.
  var TYPING = /(^|\s)(typing|sedang mengetik|mengetik|menaip|sedang menaip|escribiendo|digitando|a escrever|yazıyor|يكتب|يكتب الآن|جارٍ الكتابة|schreibt|écrit|en train d[’']écrire|sta scrivendo|aan het typen)\s*(…|\.\.\.)$/i;
  function isTyping(text) {
    text = String(text).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
    return text.length < 90 && TYPING.test(text);
  }

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  var paused = false;
  var chat = null; // { main, header, list, known, since, bottom, watchers }
  var dots = null; // { host, bubble, room, pad }
  var growth = null;
  var glide = []; // older messages on the move
  var typing = false, quietUntil = 0, graceTimer = 0;
  var noted = {};

  // Once per page and without content, so that a log can tell what was found.
  var sized = 0;
  function note(what) {
    if (noted[what]) return;
    noted[what] = true;
    var t = window.__TAURI__;
    if (t && t.core) t.core.invoke("dlog", { msg: "incoming: " + what }).catch(function () {});
  }
  function clock() { return performance.now(); }
  // send-animation.js follows the page while a message flies: nothing else may move it.
  function sending() { return !!document.querySelector("[data-wa-anim-ghost]"); }
  function off() { return paused || reduced.matches || document.hidden; }

  // ---- reading the page ------------------------------------------------------
  function boxOf(el) {
    while (el && getComputedStyle(el).display === "contents") el = el.firstElementChild;
    return el;
  }
  function alpha(color) {
    if (!color || color === "transparent") return 0;
    var m = /^rgba\(.*[,/]\s*([\d.]+)(%?)\)$/.exec(color);
    return m ? parseFloat(m[1]) / (m[2] ? 100 : 1) : 1;
  }
  // The coloured bubble in a full-width row: the outermost painted element that
  // is most of the row. A quoted message inside it is painted too, but smaller.
  function bubbleOf(box) {
    var all = [box].concat(Array.from(box.querySelectorAll("*"))), square = null;
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!(el instanceof HTMLElement) || el.offsetWidth < 24 || el.offsetHeight < box.offsetHeight * 0.66) continue;
      if (el.offsetWidth > box.offsetWidth * 0.97 && el.childElementCount) continue;
      var cs = getComputedStyle(el);
      if (alpha(cs.backgroundColor) <= 0.05) continue;
      if (parseFloat(cs.borderBottomLeftRadius) || parseFloat(cs.borderBottomRightRadius)) return el;
      square = square || el; // a box around the bubble has no round corners
    }
    return square;
  }
  function isIncoming(rect) {
    var m = chat.main.getBoundingClientRect();
    var left = rect.left - m.left, right = m.right - rect.right;
    if (Math.abs(left - right) < 24) return false; // in the middle: a notice, not a message
    return chat.rtl ? right < left : left < right;
  }
  function idsIn(el) {
    var out = Array.from(el.querySelectorAll("[data-id]"));
    if (el.hasAttribute("data-id")) out.unshift(el);
    return out.filter(function (n) { return !n.querySelector("[data-id]") && !n.closest("header, footer"); });
  }
  // Rows from the lowest on screen upwards; DOM order can be reversed.
  function rows() {
    return idsIn(chat.list).map(function (el) {
      var box = boxOf(el);
      return box && { id: el.getAttribute("data-id"), box: box, bottom: box.getBoundingClientRect().bottom, height: box.offsetHeight };
    }).filter(function (r) { return r && r.height > 0; }).sort(function (a, b) { return b.bottom - a.bottom; });
  }
  function headerTyping() {
    if (!chat || !chat.header) return false;
    var walker = document.createTreeWalker(chat.header, NodeFilter.SHOW_TEXT), node, first = true;
    while ((node = walker.nextNode())) {
      if (!node.data.trim()) continue;
      if (!first && isTyping(node.data)) return true;
      first = false; // the name of the chat
    }
    return false;
  }
  function fromBottom() {
    var l = chat.list;
    return chat.reversed ? -l.scrollTop : l.scrollHeight - l.clientHeight - l.scrollTop;
  }
  function toBottom() { chat.list.scrollTop = chat.reversed ? 0 : chat.list.scrollHeight; }

  // ---- motion ----------------------------------------------------------------
  // A spring that never goes past its goal: a few percent over the size of a
  // long message is a bubble visibly bigger than the message.
  var SOFT_TIME = 0.42;
  function settled(t) { return 1 - (1 + 19 * t) * Math.exp(-19 * t); }
  function SOFT(t) { return settled(t) / settled(SOFT_TIME); } // 0 → 1
  function progress(a) { return SOFT(Math.min(SOFT_TIME, (a.currentTime || 0) / 1000)); }
  function play(el, frameAt) {
    var frames = [], n = Math.round(SOFT_TIME * 60);
    for (var i = 0; i < n; i++) frames.push(frameAt(SOFT(SOFT_TIME * i / n)));
    frames.push(frameAt(1));
    return el.animate(frames, { duration: SOFT_TIME * 1000, fill: "both" });
  }
  function fade(el, from, to, ms, delay) {
    return el.animate([{ opacity: from }, { opacity: to }], { duration: ms, delay: delay || 0, easing: "ease-in-out", fill: "both" });
  }
  function after(a, fn) { a.finished.then(fn, function () {}); }

  // The older messages are already in their new place; let them glide there.
  function glideFrom(shift, node) {
    glide.splice(0).forEach(function (a) { a.cancel(); });
    if (Math.abs(shift) < 1 || Math.abs(shift) > chat.list.clientHeight) return;
    var view = chat.list.getBoundingClientRect(), edge = node.getBoundingClientRect().top + 1, pieces = [];
    for (; node && node !== chat.list; node = node.parentElement) {
      Array.from(node.parentElement.children).forEach(function (el) {
        if (el === node || (dots && el === dots.host) || (growth && el === growth.stage)) return;
        el = boxOf(el);
        if (!(el instanceof HTMLElement)) return;
        var r = el.getBoundingClientRect();
        if (r.height && r.bottom <= edge && r.bottom > view.top - Math.abs(shift)) pieces.push(el);
      });
    }
    pieces.slice(0, 60).forEach(function (el) {
      var a = play(el, function (p) { return { translate: "0px " + ((1 - p) * shift).toFixed(2) + "px" }; });
      glide.push(a);
      after(a, function () { a.cancel(); });
    });
  }

  // ---- the dots ---------------------------------------------------------------
  function div(parent, style) {
    var d = document.createElement("div");
    Object.assign(d.style, { boxSizing: "border-box", margin: "0", padding: "0" }, style);
    if (parent) parent.appendChild(d);
    return d;
  }
  // An element of ours at the end of the list, outside every message.
  function atEnd(height) {
    var el = div(null, { position: "relative", flex: "none", width: "100%", height: height + "px", pointerEvents: "none", zIndex: "1" });
    el.setAttribute("data-whatrust", "typing");
    el.setAttribute("aria-hidden", "true");
    if (chat.reversed) chat.list.prepend(el); else chat.list.append(el);
    return el;
  }
  // Looks and place of an incoming bubble, from the ones on screen.
  function looks(list) {
    var css = getComputedStyle(chat.main), m = chat.main.getBoundingClientRect();
    var light = Number((/\d+/.exec(css.color) || [0])[0]) > 128;
    var out = { color: css.getPropertyValue("--WDS-systems-bubble-surface-incoming").trim() || (light ? "#242626" : "#ffffff"), radius: 7.5, side: 63, gap: 12 };
    for (var i = 0; i < list.length && i < 25; i++) {
      var b = bubbleOf(list[i].box);
      if (!b) continue;
      var r = b.getBoundingClientRect();
      if (!isIncoming(r)) continue;
      var cs = getComputedStyle(b);
      out.color = cs.backgroundColor;
      out.radius = parseFloat(cs.borderBottomLeftRadius) || parseFloat(cs.borderBottomRightRadius) || 7.5;
      out.side = chat.rtl ? m.right - r.right : r.left - m.left;
      if (i === 0) out.gap = 4;
      break;
    }
    return out;
  }
  // WhatsApp may show a typing bubble of its own one day: then ours is not needed.
  function pageHasOne(last) {
    for (var node = last.box; node && node !== chat.list; node = node.parentElement) {
      for (var i = 0, kids = node.parentElement.children; i < kids.length; i++) {
        var el = kids[i];
        if (el === node || el.hasAttribute("data-whatrust") || idsIn(el).length) continue;
        var r = el.getBoundingClientRect();
        if (r.height < 20 || r.top < last.bottom - 2) continue;
        if ([el].concat(Array.from(el.querySelectorAll("*"))).some(function (n) {
          return n.offsetWidth >= 24 && n.offsetWidth <= 160 && n.offsetHeight >= 18 && alpha(getComputedStyle(n).backgroundColor) > 0.5;
        })) return true;
      }
    }
    return false;
  }

  function showDots() {
    if (dots || growth || !wanted.dots || off() || clock() < chat.since + SETTLE || clock() < quietUntil || clock() < chat.retry || sending()) return;
    var list = rows();
    if (!list.length) return;
    if (pageHasOne(list[0])) { chat.retry = clock() + 10000; return note("the page has its own typing bubble"); }
    var look = looks(list), stay = chat.bottom;
    var room = DOTS_H + look.gap;
    var host = atEnd(room);
    // Anywhere but below the last message would be wrong: leave it out.
    if (host.getBoundingClientRect().top < list[0].box.getBoundingClientRect().bottom - 2) { host.remove(); chat.retry = clock() + 10000; return note("no place for the dots"); }
    var h = host.getBoundingClientRect(), m = chat.main.getBoundingClientRect();
    var left = chat.rtl ? m.right - look.side - DOTS_W - h.left : m.left + look.side - h.left;
    var bubble = div(host, {
      position: "absolute", left: left + "px", bottom: "2px", width: DOTS_W + "px", height: DOTS_H + "px", borderRadius: look.radius + "px",
      backgroundColor: look.color, display: "flex", alignItems: "center", justifyContent: "center", gap: "4px", transformOrigin: (chat.rtl ? "100%" : "0") + " 100%"
    });
    for (var i = 0; i < 3; i++) {
      div(bubble, { width: "7px", height: "7px", borderRadius: "50%", backgroundColor: "var(--WDS-content-deemphasized,#8696a0)" }).animate(
        [{ opacity: 0.35, transform: "translateY(0)" }, { opacity: 1, transform: "translateY(-3px)", offset: 0.3 }, { opacity: 0.35, transform: "translateY(0)", offset: 0.6 }, { opacity: 0.35, transform: "translateY(0)" }],
        { duration: 1200, delay: i * 160, iterations: Infinity, easing: "ease-in-out" });
    }
    dots = { host: host, bubble: bubble, room: room };
    if (stay) { toBottom(); glideFrom(room, host); }
    play(bubble, function (p) { return { transform: "scale(" + (0.5 + 0.5 * p).toFixed(4) + ")", opacity: Math.min(1, p * 1.6) }; });
    note("typing shown");
  }
  function dropDots() {
    clearTimeout(graceTimer);
    graceTimer = 0;
    if (dots) dots.host.remove();
    dots = null;
  }
  // Typing stopped and nothing came.
  function hideDots() {
    var d = dots;
    if (!d || d.leaving) return;
    if (off() || sending()) return dropDots();
    d.leaving = true;
    after(fade(d.bubble, 1, 0, 140), function () {
      if (dots !== d) return;
      var stay = chat && chat.bottom && !sending(), last = stay && rows()[0];
      dropDots();
      if (last) { toBottom(); var end = atEnd(0); glideFrom(-d.room, end); end.remove(); }
      if (typing) showDots();
    });
  }

  function readHeader() {
    var now = headerTyping();
    if (now) {
      clearTimeout(graceTimer);
      graceTimer = 0;
      typing = true;
      showDots();
    } else {
      if (typing) quietUntil = 0;
      typing = false;
      if (dots && !graceTimer) graceTimer = setTimeout(function () { graceTimer = 0; hideDots(); }, GRACE);
    }
  }

  // ---- a message arrives --------------------------------------------------------
  // A rounded rectangle of any size without touching width or height: two bars
  // and four corners, each only moved or scaled. `aim` changes the goal on the way.
  function skin(stage, a, b, radius, color) {
    var solid = alpha(color), root = div(stage, { position: "absolute", left: "0", top: "0", width: "0", height: "0", opacity: String(solid) });
    var rgb = solid < 1 ? "rgb(" + (color.match(/[\d.]+/g) || []).slice(0, 3).join(",") + ")" : color;
    var W = Math.max(a.w, b.w), H = Math.max(a.h, b.h), d = radius * 2;
    var part = function (w, h, round) { return div(root, { position: "absolute", left: "0", top: "0", width: w + "px", height: h + "px", transformOrigin: "0 0", backgroundColor: rgb, borderRadius: round ? "50%" : "0" }); };
    var at = function (p) {
      var w = Math.max(d, a.w + (b.w - a.w) * p), h = Math.max(d, a.h + (b.h - a.h) * p);
      var y = a.y + a.h + (b.y + b.h - a.y - a.h) * p - h;
      var x = chat.rtl ? a.x + a.w + (b.x + b.w - a.x - a.w) * p - w : a.x + (b.x - a.x) * p;
      return { x: x, y: y, w: w, h: h };
    };
    var move = function (x, y, sx, sy) { return { transform: "translate(" + x.toFixed(3) + "px," + y.toFixed(3) + "px) scale(" + sx.toFixed(5) + "," + sy.toFixed(5) + ")" }; };
    var parts = [
      [part(W, H), function (p) { var r = at(p); return move(r.x, r.y + radius, r.w / W, (r.h - d) / H); }],
      [part(W, H), function (p) { var r = at(p); return move(r.x + radius, r.y, (r.w - d) / W, r.h / H); }]
    ].concat([[0, 0], [1, 0], [0, 1], [1, 1]].map(function (c) {
      return [part(d, d, true), function (p) { var r = at(p); return move(r.x + c[0] * (r.w - d), r.y + c[1] * (r.h - d), 1, 1); }];
    }));
    var running = [], out = { root: root, opacity: solid };
    var run = function () {
      var old = running;
      running = parts.map(function (x) { return play(x[0], x[1]); });
      old.forEach(function (o) { o.cancel(); });
      var mine = running[0];
      after(mine, function () { if (running[0] === mine) out.done(); });
    };
    out.aim = function (to) { a = at(progress(running[0])); b = to; run(); };
    run();
    return out;
  }

  // The privacy blur softens the edge of the real one; a sharp one looks bigger.
  function blurOf(el) {
    var out = [];
    for (; el && el !== chat.list; el = el.parentElement) {
      var f = getComputedStyle(el).filter;
      if (f && f !== "none") out.push(f);
    }
    return out.join(" ");
  }
  // For the log: the size aimed at and every other painted box, no content.
  function sizes(bubble, box) {
    var out = [];
    Array.from(box.querySelectorAll("*")).some(function (el) {
      if (el !== bubble && el.offsetWidth >= 24 && el.offsetHeight >= 16 && alpha(getComputedStyle(el).backgroundColor) > 0.05) out.push(el.offsetWidth + "x" + el.offsetHeight);
      return out.length > 3;
    });
    return bubble.offsetWidth + "x" + bubble.offsetHeight + " of " + box.offsetWidth + "x" + box.offsetHeight + (out.length ? ", inside " + out.join(" ") : "");
  }

  // Everything at its final place, at once.
  function settle() {
    glide.splice(0).forEach(function (a) { a.cancel(); });
    var g = growth;
    growth = null;
    if (!g) return;
    if (g.watcher) g.watcher.disconnect();
    if (g.hold) g.hold.cancel();
    g.stage.remove();
  }

  function grow(row, older) {
    var bubble = bubbleOf(row.box);
    if (!bubble) { // a sticker: whoever sent it, there is nothing to grow
      if (dots && typing) quietUntil = clock() + 2500;
      return dropDots();
    }
    if (!isIncoming(bubble.getBoundingClientRect())) return; // ours, or a notice: the dots stay
    clearTimeout(graceTimer);
    graceTimer = 0;
    quietUntil = typing ? clock() + 2500 : 0; // the header can lag behind the message
    var d = dots, room = d ? d.room : 0, from = null, stay = chat.bottom;
    if (d && !d.leaving) {
      from = d.host.getBoundingClientRect().left + parseFloat(d.bubble.style.left);
    }
    var marks = d && d.bubble;
    dropDots();
    if (!stay || !wanted.grow || sending()) return;
    glide.splice(0).forEach(function (a) { a.cancel(); }); // measure the page at rest
    var stage = atEnd(0);
    toBottom();
    var place = function () {
      var s = stage.getBoundingClientRect(), r = bubble.getBoundingClientRect();
      return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
    };
    var s = stage.getBoundingClientRect(), r = bubble.getBoundingClientRect();
    if (r.height > chat.list.clientHeight || r.bottom > s.top + 2) return stage.remove();
    var to = place();
    var start = from !== null ? { x: from - s.left, y: -2 - DOTS_H, w: DOTS_W, h: DOTS_H }
      : { x: chat.rtl ? to.x + to.w - Math.min(DOTS_W, to.w) : to.x, y: to.y + to.h - Math.min(DOTS_H, to.h), w: Math.min(DOTS_W, to.w), h: Math.min(DOTS_H, to.h) };
    var cs = getComputedStyle(bubble);
    var radius = Math.min(parseFloat(cs.borderBottomLeftRadius) || parseFloat(cs.borderBottomRightRadius) || 7.5, start.h / 2, to.h / 2, to.w / 2);
    var g = growth = { stage: stage, hold: row.box.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 3000 }) }; // ends by itself, whatever happens
    glideFrom(row.box.getBoundingClientRect().bottom - older.box.getBoundingClientRect().bottom - room, row.box);
    var body = skin(stage, start, to, radius, cs.backgroundColor);
    body.root.style.filter = blurOf(bubble);
    if (from !== null) {
      Object.assign(marks.style, { left: start.x + "px", top: start.y + "px", bottom: "auto", backgroundColor: "transparent" });
      stage.appendChild(marks);
      marks.getAnimations().forEach(function (a) { a.cancel(); }); // only listed while on the page
      fade(marks, 1, 0, 130);
    } else fade(body.root, 0, body.opacity, 90);
    // WhatsApp may add to the message a moment later, such as the one it quotes.
    var changes = 0;
    g.watcher = new ResizeObserver(guarded(function () {
      if (growth !== g) return;
      var now = place();
      if (Math.max(Math.abs(now.x - to.x), Math.abs(now.y - to.y), Math.abs(now.w - to.w), Math.abs(now.h - to.h)) < 0.5) return;
      note("the size changed on the way");
      if (g.shown || ++changes > 4 || !now.h) return settle();
      to = now;
      body.aim(now);
    }));
    g.watcher.observe(bubble);
    body.done = guarded(function () {
      if (growth !== g) return;
      g.shown = true;
      g.hold.cancel(); // the real one, hidden under the colour
      after(fade(body.root, body.opacity, 0, 170), function () { if (growth === g) settle(); });
    });
    note(from !== null ? "grown from the dots" : "grown");
    if (sized++ < 6) note("size " + sizes(bubble, row.box));
  }

  function onRows(records) {
    if (!chat) return;
    var fresh = [];
    records.forEach(function (rec) {
      rec.addedNodes.forEach(function (n) {
        if (n.nodeType !== 1 || !chat.list.contains(n)) return;
        idsIn(n).forEach(function (el) {
          var id = el.getAttribute("data-id");
          if (chat.known.has(id)) return;
          chat.known.add(id);
          fresh.push(id);
        });
      });
    });
    if (!fresh.length) return;
    if (growth) settle();
    // One message at the end, in a chat that was already open. Several at once
    // are history being loaded, or came too fast to be worth an animation.
    if (fresh.length !== 1 || off() || clock() < chat.since + SETTLE) { if (dots && fresh.length > 1) dropDots(); return; }
    var all = rows();
    if (all.length < 2 || all[0].id !== fresh[0]) return;
    grow(all[0], all[1]);
  }

  // ---- the open chat --------------------------------------------------------------
  // The page may change under this script; a message must never stay hidden.
  function guarded(fn) {
    return function (arg) { try { fn(arg); } catch (e) { try { dropDots(); settle(); } catch (x) {} note("error " + e.name); } };
  }
  function close() {
    if (!chat) return;
    chat.watchers.forEach(function (w) { w.disconnect(); });
    chat.list.removeEventListener("scroll", chat.onScroll);
    dropDots();
    settle();
    chat = null;
    typing = false;
    quietUntil = 0;
  }
  function look() {
    if (document.hidden) return;
    var main = document.getElementById("main");
    if (chat && (chat.main !== main || !chat.list.isConnected || !chat.header.isConnected)) close();
    if (!chat && main) {
      var header = main.querySelector("header"), row = main.querySelector("[data-id]"), list = row;
      while (list && list !== main && !/auto|scroll|overlay/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
      if (!header || !list || list === main) return;
      var c = chat = { main: main, header: header, list: list, known: new Set(), since: clock(), retry: 0, watchers: [] };
      c.reversed = getComputedStyle(list).flexDirection === "column-reverse";
      c.rtl = getComputedStyle(main).direction === "rtl";
      c.bottom = fromBottom() < 60;
      c.onScroll = function () { c.bottom = fromBottom() < 60; };
      list.addEventListener("scroll", c.onScroll, { passive: true });
      idsIn(list).forEach(function (el) { c.known.add(el.getAttribute("data-id")); });
      c.watchers = [new MutationObserver(guarded(onRows)), new MutationObserver(guarded(readHeader))];
      c.watchers[0].observe(list, { childList: true, subtree: true });
      c.watchers[1].observe(header, { childList: true, characterData: true, subtree: true });
    }
    if (chat && wanted.dots && (typing || !dots)) readHeader();
  }
  // Sending measures the page: nothing of ours may be moving then.
  function onSend(e) {
    if (!growth && !glide.length) return;
    if (e.type === "keydown" ? e.key === "Enter" && !e.shiftKey : true) if (e.target.closest && e.target.closest("#main footer")) settle();
  }
  window.addEventListener("keydown", onSend, true);
  window.addEventListener("click", onSend, true);
  document.addEventListener("visibilitychange", guarded(function () { if (document.hidden) { dropDots(); settle(); } else look(); }));
  setInterval(guarded(look), 500);

  window.__wastawIncoming = {
    isTyping: isTyping,
    // Lite mode.
    pause: function (on) { paused = !!on; if (paused) { dropDots(); settle(); } }
  };
})();
