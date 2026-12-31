// Wastaw: iOS-style send animation for WhatsApp Web. Purely visual: it
// never stores or transmits message content.
//
// How it works. The moment the composer empties, a temporary copy of the typed
// text takes off, shrinks into a bubble and lands on the real row, which the
// page adds a little later. The page is busiest exactly then, so nothing here
// is moved from script frame by frame: every motion is computed ahead as
// keyframes for `transform`, `translate` and `opacity` only, which the browser
// plays on its compositor thread. Script merely watches for the real row and,
// if the target turns out different, re-aims the motion without changing its
// position or speed.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com") return;

  // Tuning
  var DEBUG = false; // logs stages, sizes and timings only, never message text
  var SPEED = 1; // 0.8 = slower and more dramatic, 1.3 = snappier
  var BOUNCE = 1; // 0 = no bounce, 1 = soft bounce, 1.6 = lively
  var SEND_WINDOW = 3000; // ms to wait for the page after a send

  // Page hooks: adjust here if WhatsApp changes its DOM.
  var COMPOSER = "#main footer";
  var INPUT = '#main footer [contenteditable="true"]';
  var ROWS = "#main [data-id]";

  var earlier = window.__whatrustSendAnimation;
  if (earlier && !earlier.stop) {
    if (DEBUG) console.warn("[wa-anim] an older version is still active: reload the page (F5), then try again");
    return;
  }
  if (earlier) earlier.stop();

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  var flights = [];
  var armed = 0;
  var paused = false;

  function log(stage, info) {
    if (DEBUG) console.info("[wa-anim] " + stage, info ? JSON.stringify(info) : "");
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function clock() { return document.timeline.currentTime; }
  // Whole screen pixels, halves rounded up as the browser does.
  function toPixel(v) { var d = window.devicePixelRatio || 1; return Math.floor(v * d + 0.505) / d; }

  // ---- motion ----------------------------------------------------------------
  // Both kinds can be re-aimed at any moment and carry on with the speed they
  // have. Times are in seconds.

  function Spring(from, to, omega, zeta, wait) {
    this.x = from;
    this.v = 0;
    this.to = to;
    this.o = omega;
    this.z = Math.min(zeta, 0.999);
    this.wait = wait || 0;
  }
  Spring.prototype.at = function (t) {
    t -= this.wait;
    if (t <= 0) return [this.x, this.v];
    var d = this.x - this.to;
    var a = this.z * this.o;
    var w = this.o * Math.sqrt(1 - this.z * this.z);
    var k = (this.v + a * d) / w;
    var e = Math.exp(-a * t), c = Math.cos(w * t), s = Math.sin(w * t);
    return [this.to + e * (d * c + k * s), e * (this.v * c - (d * w + a * k) * s)];
  };
  Spring.prototype.aim = function (to, t, jump) {
    var n = this.at(t);
    this.x = n[0] + (jump || 0);
    this.v = n[1];
    this.to = to;
    this.wait = Math.max(0, this.wait - t);
  };
  Spring.prototype.rest = function () { // when it is within a third of a pixel for good
    var size = Math.hypot(this.x - this.to, this.v / this.o) * 1.5;
    return this.wait + Math.max(0, Math.log(size / 0.3) / (this.z * this.o));
  };

  // Minimum-jerk path: eases in and out with continuous speed and acceleration.
  function Glide(from, to, time) { this.plan(from, 0, 0, to, time); }
  Glide.prototype.plan = function (x, v, a, to, T) {
    var d = to - x;
    this.c = [x, v, a / 2,
      (20 * d - 12 * v * T - 3 * a * T * T) / (2 * Math.pow(T, 3)),
      (-30 * d + 16 * v * T + 3 * a * T * T) / (2 * Math.pow(T, 4)),
      (12 * d - 6 * v * T - a * T * T) / (2 * Math.pow(T, 5))];
    this.to = to;
    this.T = T;
  };
  Glide.prototype.at = function (t) {
    if (t >= this.T) return [this.to, 0, 0];
    t = Math.max(0, t);
    var c = this.c;
    return [
      c[0] + t * (c[1] + t * (c[2] + t * (c[3] + t * (c[4] + t * c[5])))),
      c[1] + t * (2 * c[2] + t * (3 * c[3] + t * (4 * c[4] + t * 5 * c[5]))),
      2 * c[2] + t * (6 * c[3] + t * (12 * c[4] + t * 20 * c[5]))
    ];
  };
  Glide.prototype.aim = function (to, t) {
    var n = this.at(t);
    this.plan(n[0], n[1], n[2], to, Math.max(this.T - t, 0.26));
  };

  // Turns a function of time into keyframes. Without `start` the animation
  // begins with the first frame that reaches the screen; with it, it takes over
  // seamlessly from the one it replaces.
  function play(el, seconds, rate, frameAt, start) {
    seconds = Math.max(seconds, 0.02);
    var n = Math.max(2, Math.ceil(seconds * rate));
    var frames = [];
    for (var i = 0; i < n; i++) frames.push(frameAt(seconds * i / n));
    frames.push(frameAt(1e6)); // ends exactly on target
    var a = el.animate(frames, { duration: seconds * 1000 / SPEED, fill: "both" });
    if (start !== undefined) a.startTime = start;
    return a;
  }
  function elapsed(a) {
    return a.startTime === null ? 0 : Math.max(0, (clock() - a.startTime) / 1000 * SPEED);
  }
  function fade(el, from, to, ms, delay) {
    return el.animate([{ opacity: from }, { opacity: to }], { duration: ms / SPEED, delay: (delay || 0) / SPEED, easing: "ease-in-out", fill: "both" });
  }
  function after(a, fn) { a.finished.then(fn, function () {}); }

  // ---- reading the page --------------------------------------------------------

  // A row can be display:contents; use the first descendant that has a box.
  function boxOf(el) {
    while (el && getComputedStyle(el).display === "contents") el = el.firstElementChild;
    return el;
  }

  // Innermost [data-id] elements, top to bottom on screen: DOM order is not
  // reliable (reversed lists), nor is the outermost match (a wrapper may have one).
  // Positions are the page's own, without the shift this script is animating.
  function rows() {
    return Array.from(document.querySelectorAll(ROWS))
      .filter(function (el) { return !el.querySelector("[data-id]") && !el.closest("footer, header"); })
      .map(function (el) {
        var box = boxOf(el);
        return box && { id: el.getAttribute("data-id"), box: box, bottom: box.getBoundingClientRect().bottom - shiftOf(pieceOf(el)), height: box.offsetHeight };
      })
      .filter(function (r) { return r && r.height > 0; })
      .sort(function (a, b) { return a.bottom - b.bottom; });
  }

  function alpha(color) {
    if (!color || color === "transparent") return 0;
    var m = /^rgba\(.*[,/]\s*([\d.]+)(%?)\)$/.exec(color);
    return m ? parseFloat(m[1]) / (m[2] ? 100 : 1) : 1;
  }

  // The coloured bubble inside a full-width row: first painted element that is
  // most of the row's height and narrower than the row.
  function bubbleOf(row) {
    var width = row.box.offsetWidth;
    var fallback = null;
    var all = [row.box].concat(Array.from(row.box.querySelectorAll("*")));
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!(el instanceof HTMLElement) || el.offsetWidth < 24 || el.offsetHeight < row.height * 0.5) continue;
      if (el.offsetWidth > width * 0.97 && el !== all[all.length - 1] && el.childElementCount) continue;
      if (alpha(getComputedStyle(el).backgroundColor) > 0.5) return el;
      if (!fallback && el.offsetWidth < width * 0.9) fallback = el;
    }
    return fallback;
  }

  function isOutgoing(bubble, main) {
    var r = bubble.getBoundingClientRect();
    return main.right - r.right < r.left - main.left;
  }

  // Lines of text inside an element, from the text itself rather than its boxes.
  function linesOf(el) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var range = document.createRange();
    var lines = [];
    var node;
    while ((node = walker.nextNode())) {
      var rects = [];
      if (node.nodeType === 3 && node.data.trim()) {
        range.selectNodeContents(node);
        rects = Array.from(range.getClientRects());
      } else if (node.nodeName === "IMG") rects = [node.getBoundingClientRect()];
      rects.forEach(function (r) {
        if (r.width <= 0 || r.height <= 0) return;
        var mid = (r.top + r.bottom) / 2;
        var line = lines.filter(function (l) { return Math.abs(l.mid - mid) < 8; })[0];
        if (!line) lines.push({ mid: mid, left: r.left, right: r.right, height: r.height });
        else { line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right); }
      });
    }
    return lines.sort(function (a, b) { return a.mid - b.mid; });
  }

  // The message text of a bubble: its largest type. Time and names are smaller.
  function textOf(bubble) {
    var walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT);
    var best = null, node;
    while ((node = walker.nextNode())) {
      if (!node.data.trim()) continue;
      var cs = getComputedStyle(node.parentElement);
      var size = parseFloat(cs.fontSize);
      if (!best || size > best.size + 0.1) best = { size: size, cs: cs, nodes: [node] };
      else if (Math.abs(size - best.size) <= 0.1) best.nodes.push(node);
    }
    if (!best) return null;
    var range = document.createRange();
    range.selectNodeContents(best.nodes[0]);
    var r = range.getClientRects()[0];
    if (!r) return null;
    var b = bubble.getBoundingClientRect();
    var plain = best.nodes.length === 1 && range.getClientRects().length === 1 && b.height < r.height * 2.6;
    return { cs: best.cs, size: best.size, left: r.left - b.left, top: r.top - b.top, extra: plain ? b.width - r.width : 0, height: plain ? b.height : 0 };
  }

  // The widest a bubble may get, from the max-width the page's own style gives it.
  function widestOf(bubble, row) {
    var limit = Infinity;
    for (var el = bubble; el && el.parentElement && el !== row.box.parentElement; el = el.parentElement) {
      var value = getComputedStyle(el).maxWidth;
      var px = parseFloat(value);
      if (/^[\d.]+%$/.test(value)) {
        var up = boxAbove(el), cs = getComputedStyle(up);
        px = (up.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * px / 100;
      } else if (!/^[\d.]+px$/.test(value)) continue;
      if (px > 80) limit = Math.min(limit, px);
    }
    return limit;
  }
  function boxAbove(el) {
    do el = el.parentElement; while (el.parentElement && getComputedStyle(el).display === "contents");
    return el;
  }

  function typeOf(cs) {
    var t = {};
    ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "direction"].forEach(function (k) { t[k] = cs[k]; });
    return t;
  }

  // What the new bubble will look like and where it will land, learned from the
  // bubbles on screen, so the copy is right before the real one exists.
  function forecast(list, input) {
    var main = document.querySelector("#main").getBoundingClientRect();
    var ics = getComputedStyle(input);
    var light = Number((/\d+/.exec(ics.color) || [0])[0]) > 128;
    var m = {
      color: ics.getPropertyValue("--WDS-systems-bubble-surface-outgoing").trim() || (light ? "#144d37" : "#d9fdd3"), text: light ? "#e9edef" : "#111b21", radius: 7.5,
      right: main.right - 63, max: (main.width - 126) * 0.65,
      left: 9, top: 7, extra: 84, height: 0, font: typeOf(ics), size: 14.2
    };
    m.font.fontSize = "14.2px";
    m.font.lineHeight = "19px";
    var colour = false, type = false;
    for (var i = list.length - 1; i >= 0 && i > list.length - 25 && !(colour && type && m.height); i--) {
      var b = bubbleOf(list[i]);
      if (!b || !isOutgoing(b, main)) continue;
      if (!colour) {
        var cs = getComputedStyle(b);
        if (alpha(cs.backgroundColor) > 0.5) m.color = cs.backgroundColor;
        m.radius = parseFloat(cs.borderTopLeftRadius) || parseFloat(cs.borderBottomLeftRadius) || 7.5;
        m.right = b.getBoundingClientRect().right;
        m.max = Math.min(widestOf(b, list[i]), main.width - 80);
        if (m.max === main.width - 80) m.max = (main.width - 126) * 0.65;
        colour = true;
      }
      var t = textOf(b);
      if (!t || t.left < 3 || t.left > 24 || t.top < 1 || t.top > 15) continue;
      if (!type) {
        m.font = typeOf(t.cs);
        m.size = t.size;
        m.text = t.cs.color;
        m.left = t.left;
        m.top = t.top;
        type = true;
      }
      if (t.height && t.extra > 40 && t.extra < 140) { m.extra = t.extra; m.height = t.height; }
    }
    return m;
  }

  // The new bubble takes the place of the last one, which moves up.
  function landingSpot(last) {
    var main = document.querySelector("#main").getBoundingClientRect();
    var foot = document.querySelector(COMPOSER).getBoundingClientRect();
    var bubble = last && bubbleOf(last);
    var bottom = bubble ? bubble.getBoundingClientRect().bottom - shiftOf(pieceOf(bubble)) : 0;
    return {
      bottom: bottom < foot.top && bottom > foot.top - 80 ? bottom : foot.top - 16,
      gap: bubble && isOutgoing(bubble, main) ? 2 : 12
    };
  }

  // ---- older messages ----------------------------------------------------------
  // They make room as soon as the bubble takes off. When the page inserts the
  // row it moves them itself in one jump; that jump is cancelled out and the
  // glide goes on.

  // `tracks`: element -> { spring, anim }. `marks`: a few older rows whose
  // position tells how far the page itself has moved the list.
  var pile = { tracks: new Map(), marks: [], clock: null, to: 0 };

  function shiftOf(el) {
    var t = el ? getComputedStyle(el).translate : "none";
    return !t || t === "none" ? 0 : parseFloat(t.split(" ")[1]) || 0;
  }
  function pieceOf(el) {
    for (; el && el.id !== "main"; el = el.parentElement) if (pile.tracks.has(el)) return el;
    return null;
  }
  // Shared by all flights, so that every jump is made good exactly once.
  function drift() {
    var moved = null;
    pile.marks.forEach(function (k) {
      if (!k.el.isConnected) return;
      var top = k.el.getBoundingClientRect().top - shiftOf(pieceOf(k.el));
      if (moved === null && k.top !== null) moved = top - k.top;
      k.top = top;
    });
    return moved || 0;
  }
  function setMarks(list) {
    if (flights.length && pile.marks.some(function (k) { return k.el.isConnected; })) return;
    pile.marks = list.slice(-3).reverse().map(function (r) { return { el: r.box, top: null }; });
    drift();
  }

  // The largest element that holds this row and no other.
  function branchOf(row) {
    var node = row.box;
    for (var up = node.parentElement; up && up.id !== "main" && !scrolls(up); up = up.parentElement) {
      if (up.querySelectorAll("[data-id]").length > 1) break;
      node = up;
    }
    return node;
  }
  function scrolls(el) { return /auto|scroll|overlay/.test(getComputedStyle(el).overflowY); }

  // Everything in the scroller around the last row, plus that row, as separate
  // pieces that never contain one another: nothing is ever moved twice.
  function piecesAround(row, known) {
    var main = document.querySelector("#main");
    var node = branchOf(row), view = null;
    var out = [node];
    while (node && node !== main) {
      var up = node.parentElement;
      if (!up || up === main || up.querySelector("footer")) break;
      for (var i = 0; i < up.children.length; i++) if (up.children[i] !== node) out.push(up.children[i]);
      if (scrolls(up)) { view = up.getBoundingClientRect(); break; }
      node = up;
    }
    if (!view) return [];
    return out.map(boxOf).filter(function (el) {
      if (!(el instanceof HTMLElement) || el.getAttribute("data-whatrust") === "typing") return false; // the dots stay below the new message
      var r = el.getBoundingClientRect();
      if (!r.height || r.bottom < view.top - 80 || r.top > view.bottom + 80) return false;
      return !isNew(el, known);
    }).sort(function (a, b) { return b.getBoundingClientRect().top - a.getBoundingClientRect().top; }).slice(0, 40);
  }
  // Holds only rows that were not there when the message was sent.
  function isNew(el, known) {
    var ids = Array.from(el.querySelectorAll("[data-id]"));
    if (el.hasAttribute("data-id")) ids.push(el);
    return ids.length > 0 && ids.every(function (n) { return !known.has(n.getAttribute("data-id")); });
  }

  function dropPiece(el) {
    var p = pile.tracks.get(el);
    if (!p) return;
    pile.tracks.delete(el);
    if (p.anim) p.anim.cancel();
  }

  function movePile(to, jump, add, feel) {
    var running = pile.clock;
    var t = running ? elapsed(running) : 0;
    var start = running ? clock() : undefined;
    var limit = Math.abs(to) * 2 + 160;
    if (feel) pile.feel = feel;
    pile.to = to;
    pile.tracks.forEach(function (p, el) {
      if (el.isConnected) p.spring.aim(to, t, jump);
      else pile.tracks.delete(el);
    });
    (add || []).forEach(function (el, i) {
      for (var other of pile.tracks.keys()) if (other.contains(el) || el.contains(other)) return;
      // Each one starts a touch later than the one below it.
      var spring = new Spring(jump || 0, to, pile.feel.omega, pile.feel.zeta, Math.min(i, 14) * 0.007);
      pile.tracks.set(el, { spring: spring, anim: null });
    });
    pile.clock = null;
    pile.tracks.forEach(function (p, el) {
      var spring = p.spring, old = p.anim;
      // The list was scrolled up and jumped to its end: do not chase it.
      if (Math.abs(spring.x) > limit) { spring.x = to; spring.v = 0; }
      p.anim = play(el, spring.rest(), 60, function (s) { return { translate: "0px " + spring.at(s)[0].toFixed(3) + "px" }; }, start);
      if (old) old.cancel();
      if (!pile.clock) pile.clock = p.anim;
    });
    if (to !== 0 || !pile.clock) return;
    // Back in place: leave no trace on the page.
    var mine = pile.clock;
    Promise.all(Array.from(pile.tracks.values(), function (p) { return p.anim.finished; })).then(function () {
      if (pile.clock !== mine) return;
      Array.from(pile.tracks.keys()).forEach(dropPiece);
      pile.clock = null;
    }, function () {});
  }

  // ---- the copy ----------------------------------------------------------------

  function div(parent, style) {
    var d = document.createElement("div");
    Object.assign(d.style, { boxSizing: "border-box", margin: "0", padding: "0" }, style);
    if (parent) parent.appendChild(d);
    return d;
  }

  function strip(el) {
    [el].concat(Array.from(el.querySelectorAll("*"))).forEach(function (n) {
      ["id", "data-id", "contenteditable", "role", "tabindex", "data-tab", "aria-label", "data-testid"].forEach(function (a) { n.removeAttribute(a); });
    });
    return el;
  }

  // The typed text, re-set in the type of a bubble.
  function typeset(source, m) {
    var d = div(null, { position: "absolute", left: "0", top: "0", width: "max-content", whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: m.text });
    Object.assign(d.style, m.font);
    d.appendChild(source.cloneNode(true));
    d.querySelectorAll("*").forEach(function (n) {
      if (n.nodeName === "IMG" || !n.style) return;
      Object.assign(n.style, { font: "inherit", lineHeight: "inherit", letterSpacing: "inherit", color: "inherit", margin: "0", minHeight: "0", maxHeight: "none", textIndent: "0" });
    });
    return d;
  }

  // Structure, outermost first. Only `mover` and `fill` move.
  //   root   fixed, zero size, shadow
  //   mover  its origin is the bubble's bottom right corner: place and scale
  //   clip   rounds the right-hand corners and hides what lies beyond them
  //   fill   slides sideways, so the visible width shrinks without any layout;
  //          holds the colour, the typed text and later a sheet with the real
  //          content, each on top of the one before
  function build(f) {
    var m = f.m;
    f.root = div(document.body, { position: "fixed", left: "0", top: "0", width: "0", height: "0", zIndex: "2147483000", pointerEvents: "none", visibility: "hidden", filter: "drop-shadow(0 2px 6px rgba(0,0,0,.2))" });
    f.root.setAttribute("aria-hidden", "true");
    f.root.setAttribute("data-wa-anim-ghost", "");
    var text = typeset(f.typed, m);
    text.setAttribute("data-wa-anim-text", ""); // privacy.js blurs both copies by these names
    f.root.appendChild(text);
    var room = m.max - m.left - 7;
    var wraps = text.getBoundingClientRect().width > room;
    text.style.maxWidth = room + "px";

    var box = text.getBoundingClientRect();
    var lines = linesOf(text);
    if (!lines.length) lines = [{ mid: (box.top + box.bottom) / 2, left: box.left, right: box.right, height: box.height }];
    var wide = Math.max.apply(null, lines.map(function (l) { return l.right - box.left; }));
    var end = lines[lines.length - 1].right - box.left;
    var lineHeight = parseFloat(m.font.lineHeight) || m.size * 1.35;
    var top = m.top - (lines[0].mid - lines[0].height / 2 - box.top);
    var single = m.height || lineHeight + 15;
    f.h0 = single;
    f.h = single + (lines.length - 1) * lineHeight;
    // The time shares the last line if it fits, otherwise it gets its own.
    if (end + m.extra > m.max) f.h += lineHeight;
    var w = wraps ? m.max : Math.min(m.max, Math.max(end + m.extra, wide + m.left + 7));

    // Take-off: the text exactly where, and as large as, it was typed.
    var from = f.from;
    var s0 = clamp(from.size / m.size, 0.85, 1.3);
    var left = from.left - m.left * s0;
    var bottom = from.lines === 1 && lines.length === 1
      ? from.mid + (f.h - (top + lines[0].mid - box.top)) * s0
      : from.bottom + (f.h - (top + box.height)) * s0;
    var right = Math.max(from.right, left + w * s0);
    var to = { right: toPixel(m.right), left: toPixel(m.right - w), bottom: toPixel(f.spot.bottom) };

    // Longer trips take longer, so the text never races across a wide window.
    f.time = clamp(0.5 + Math.abs(to.left - left) / 3000, 0.5, 0.86);
    f.omega = 5.4 / f.time; // up and sideways arrive together
    f.zeta = clamp(1 - 0.28 * BOUNCE, 0.35, 1);
    f.s0 = s0;
    f.age = 0;
    f.R = new Glide(right, to.right, f.time);
    f.L = new Glide(left, to.left, f.time);
    f.Y = new Spring(bottom, to.bottom, f.omega, f.zeta);
    f.W = Math.ceil((right - left) / Math.min(1, s0)) + 60;

    f.mover = div(f.root, { position: "absolute", left: "0", top: "0", width: "0", height: "0", transformOrigin: "0 0" });
    f.clip = div(f.mover, { position: "absolute", right: "0", bottom: "0", width: f.W + "px", height: f.h + "px", overflow: "hidden", borderRadius: m.radius + "px" });
    f.fill = div(f.clip, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%" });
    f.skin = sheetOn(f, m.color);
    Object.assign(text.style, { left: m.left + "px", top: top + "px", width: Math.ceil(box.width + 0.5) + "px", maxWidth: "none" });
    f.fill.appendChild(text);
    f.text = text;
    f.width = w;
    f.lines = lines.length;
    // The text is there from the first frame; the colour appears behind it.
    fade(f.skin, 0, 1, 110);

    // Resizes every frame, which makes its observer report after all other
    // scripts of the frame and before paint: late scrolling is caught in time.
    f.probe = div(f.root, { position: "absolute", width: "1px", height: "1px", visibility: "hidden" });
    f.observer = new ResizeObserver(function () { guarded(f, look); });
    f.observer.observe(f.probe);
    f.root.style.visibility = "visible";
  }

  // As wide as `fill`, so its right edge always stays beyond the clip.
  function sheetOn(f, color) {
    return div(f.fill, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", overflow: "hidden", borderRadius: f.m.radius + "px", backgroundColor: color });
  }

  function scaleAt(f, age) {
    var u = clamp(age / (f.time * 0.6), 0, 1);
    var lift = Math.sin(Math.PI * clamp(age / (f.time * 0.8), 0, 1)); // over before touchdown
    return f.s0 + (1 - f.s0) * u * u * (3 - 2 * u) + 0.045 * Math.min(BOUNCE, 2) * lift * lift;
  }

  // Hands the current plan to the compositor.
  function steer(f, start) {
    var age = f.age;
    var seconds = Math.max(f.R.T, f.L.T, f.Y.rest(), f.time - age);
    var old = f.anims || [];
    f.anims = [
      play(f.mover, seconds, 120, function (t) {
        return { transform: "translate(" + f.R.at(t)[0].toFixed(3) + "px," + f.Y.at(t)[0].toFixed(3) + "px) scale(" + scaleAt(f, age + t).toFixed(5) + ")" };
      }, start),
      play(f.fill, seconds, 120, function (t) {
        // Never narrower than the bubble itself, or its text would be cut off.
        var w = Math.max((f.R.at(t)[0] - f.L.at(t)[0]) / scaleAt(f, age + t), f.R.to - f.L.to);
        return { transform: "translateX(" + (f.W - w).toFixed(3) + "px)" };
      }, start)
    ];
    old.forEach(function (a) { a.cancel(); });
  }

  // ---- a flight ------------------------------------------------------------------

  function plain(text) { return text.replace(/\s+/g, ""); }

  // The row of this very message: new, on the sender's side, with the same text.
  // Formatting marks and emoji can make the text differ; the newest row is then
  // taken, unless several messages are on their way at once.
  function find(f) {
    var unseen = Array.from(document.querySelectorAll(ROWS)).some(function (el) { return !f.known.has(el.getAttribute("data-id")); });
    if (!unseen) return null;
    var main = document.querySelector("#main").getBoundingClientRect();
    var all = rows();
    var added = all.filter(function (r) {
      if (f.known.has(r.id) || /^false_/.test(r.id)) return false;
      // A known element with a new id is an earlier message being confirmed.
      if (f.boxes.has(r.box) && all.length <= f.boxes.size) return false;
      var b = bubbleOf(r);
      return !b || isOutgoing(b, main);
    });
    var same = added.filter(function (r) { return f.words && plain(r.box.textContent).indexOf(f.words) >= 0; });
    if (same.length) return same[same.length - 1];
    if (f.crowded && clock() - f.begun < 700) return null;
    return added[added.length - 1] || null;
  }

  // None of the rows from before are left: another chat was opened.
  function elsewhere(f) {
    return f.started > 0 && !Array.from(document.querySelectorAll(ROWS)).some(function (el) { return f.known.has(el.getAttribute("data-id")); });
  }

  function arrive(f, row) {
    f.row = row;
    f.lostAt = 0;
    f.bubble = bubbleOf(row) || row.box;
    if (f.hold) f.hold.cancel();
    f.hold = row.box.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 5000 }); // ends by itself, whatever happens to this script
    pile.tracks.forEach(function (p, el) { if (el.contains(row.box) && isNew(el, f.known)) dropPiece(el); });

    var cs = getComputedStyle(f.bubble);
    var real = strip(f.bubble.cloneNode(true));
    ["color", "fontFamily", "fontSize", "fontWeight", "lineHeight", "display", "flexDirection", "alignItems", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"].forEach(function (k) { real.style[k] = cs[k]; });
    Object.assign(real.style, {
      position: "absolute", inset: "auto", left: "0", top: "0", margin: "0", boxSizing: "border-box", maxWidth: "none", boxShadow: "none", borderRadius: "0", transform: "none",
      width: f.bubble.getBoundingClientRect().width + "px",
      background: "none"
    });
    var sheet = sheetOn(f, alpha(cs.backgroundColor) > 0.5 ? cs.backgroundColor : f.m.color);
    real.setAttribute("data-wa-anim-content", "");
    sheet.appendChild(real);
    var shown = f.real ? Number(getComputedStyle(f.real).opacity) : 0;
    var before = f.real;
    f.real = sheet;
    f.content = real;
    f.nudge = "";
    // Same text in the same place: only the time and ticks appear, late in the
    // flight, when the bubble is slow enough to read.
    var age = f.age + elapsed(f.anims[0]);
    after(fade(sheet, shown, 1, 200, shown > 0 ? 0 : Math.max(0, (f.time * 0.55 - age) * 1000)), function () { if (before) before.remove(); f.dressed = true; });
    f.dressed = false;
  }

  // The page may change under this script. A sent message must never stay hidden
  // because of that: on any error the flight is dropped and the page left as it was.
  function guarded(f, step) {
    try { step(f); } catch (e) { drop(f); log("error", { name: e.name }); }
  }
  function drop(f) {
    f.over = true;
    flights = flights.filter(function (o) { return o !== f; });
    if (f.observer) f.observer.disconnect();
    if (f.hold) f.hold.cancel();
    if (f.root) f.root.remove();
    Array.from(pile.tracks.keys()).forEach(dropPiece);
    pile.clock = null;
    pile.marks = [];
  }

  function look(f) {
    if (f.over) return;
    var now = clock();
    var landed = false;
    if (!f.main.isConnected || (!f.row && elsewhere(f))) return leave(f, "another chat was opened");
    if (!f.row || !f.row.box.isConnected) {
      var row = find(f);
      if (row) { landed = !f.row; arrive(f, row); }
      else if (f.row) {
        if (!f.lostAt) f.lostAt = now;
        else if (now - f.lostAt > 400) return leave(f, "row is gone");
      } else if (now - f.begun > SEND_WINDOW) return leave(f, "timeout: no new row");
    }

    var moved = drift();
    if (landed) movePile(0, -moved);
    else if (Math.abs(moved) > 0.3) {
      if (f.row) movePile(0, -moved);
      // Upwards: the row is in but not recognisable yet. Downwards: the composer shrank.
      else if (moved < 0) movePile(Math.min(0, pile.to - moved), -moved);
      else movePile(pile.to, -moved);
    }

    var goal = null;
    if (f.row && f.bubble.isConnected) {
      var r = f.bubble.getBoundingClientRect();
      // The browser paints boxes on whole screen pixels but keeps the fraction
      // for the text inside. Doing the same makes the hand-over invisible.
      goal = { left: toPixel(r.left), right: toPixel(r.right), bottom: toPixel(r.bottom) };
      var top = toPixel(r.top), height = goal.bottom - top;
      var nudge = (r.left - goal.left).toFixed(3) + "px " + (r.top - top).toFixed(3) + "px";
      if (f.nudge !== nudge) f.content.style.translate = f.nudge = nudge;
      if (Math.abs(height - f.h) > 0.01) {
        if (Math.abs(height - f.h) > 1.5) f.clip.animate([{ height: f.h + "px" }, { height: height + "px" }], { duration: 220 / SPEED, easing: "ease-out" });
        f.clip.style.height = height + "px";
        f.h = height;
      }
    } else if (!f.row && moved > 0.3) goal = { left: f.L.to, right: f.R.to, bottom: toPixel(f.Y.to + moved) };
    if (goal) {
      var off = [goal.left - f.L.to, goal.right - f.R.to, goal.bottom - f.Y.to];
      // The page wrapped the text differently: follow it at once, so that the
      // same lines sit on top of each other when the real content fades in.
      var width = goal.right - goal.left;
      if (landed && Math.abs(width - f.width) > 1 && (f.lines > 1 || r.height > f.h0 + 4)) {
        f.text.style.width = Math.max(20, width - f.m.left - 7) + "px";
      }
      if (landed) log("row arrived", { afterMs: Math.round(now - f.begun), size: [Math.round(goal.right - goal.left), Math.round(f.h)], correctionPx: off.map(function (v) { return Math.round(v * 10) / 10; }) });
      if (Math.max.apply(null, off.map(Math.abs)) > 0.3) {
        var t = elapsed(f.anims[0]);
        f.L.aim(goal.left, t);
        f.R.aim(goal.right, t);
        f.Y.aim(goal.bottom, t);
        f.age += t;
        steer(f, now);
      }
    }
    if (f.row && f.dressed && f.anims[0].playState === "finished") land(f);
  }

  function watch(f) {
    var last = 0;
    (function frame(ts) {
      if (f.over) return;
      if (last) f.gap = Math.max(f.gap, ts - last);
      last = ts || 0;
      guarded(f, look);
      if (f.over) return;
      f.flip = !f.flip;
      f.probe.style.width = f.flip ? "2px" : "1px";
      requestAnimationFrame(frame);
    })();
  }

  function close(f) {
    f.over = true;
    f.observer.disconnect();
    flights = flights.filter(function (o) { return o !== f; });
  }
  function reveal(f, ms) {
    if (!f.hold) return;
    var a = fade(f.row.box, 0, 1, ms);
    f.hold.cancel();
    after(a, function () { a.cancel(); });
  }
  // Under the copy the real row appears, then the copy dissolves into it.
  function land(f) {
    close(f);
    reveal(f, 120);
    after(fade(f.root, 1, 0, 140, 110), function () { f.root.remove(); });
    log("landed", { totalMs: Math.round(clock() - f.begun), pageBusyMs: Math.round(f.gap), screenHz: Math.round(1000 / f.frame) });
  }
  function leave(f, why) {
    close(f);
    reveal(f, 120);
    after(fade(f.root, 1, 0, 140), function () { f.root.remove(); });
    if (pile.clock) movePile(0, 0);
    log(why);
  }

  // Cut short, but still as a soft change.
  function handOver(f) {
    close(f);
    reveal(f, 100);
    after(fade(f.root, 1, 0, 120, f.row ? 40 : 0), function () { f.root.remove(); });
  }
  // Whoever scrolls wants to read: give way at once.
  function onScroll(e) {
    if (!flights.length || !e.target.closest || !e.target.closest("#main")) return;
    flights.slice().forEach(handOver);
    pile.marks = [];
    if (pile.clock) movePile(0, 0);
  }

  function launch(f) {
    // A message sent while another is in the air: that one hands over at once.
    flights.slice().forEach(function (o) {
      if (!o.row) f.crowded = true;
      handOver(o);
    });
    f.begun = clock();
    // Whatever is on screen by now, apart from this very message, is older.
    var own = find(f);
    var older = rows().filter(function (r) { return !own || r.id !== own.id; });
    older.forEach(function (r) { f.known.add(r.id); f.boxes.add(r.box); });
    var last = older[older.length - 1];
    f.spot = landingSpot(last);
    flights.push(f);
    build(f);
    movePile(-(f.h + f.spot.gap), 0, last ? piecesAround(last, f.known) : [], { omega: f.omega * 1.1, zeta: clamp(f.zeta - 0.1 * BOUNCE, 0.3, 1) });
    steer(f);
    log("launched", { afterMs: Math.round(performance.now() - f.armedAt) });
    watch(f);
  }

  function arm(source) {
    var input = document.querySelector(INPUT);
    if (!input || !input.textContent.trim()) return;
    if (paused) { log("skipped: lite mode"); return; }
    if (reduced.matches) { log("skipped: animations are turned off in the system settings"); return; }

    // Everything about the text box is read now: it empties as soon as it sends.
    var lines = linesOf(input);
    var ir = input.getBoundingClientRect();
    if (!lines.length) lines = [{ mid: (ir.top + ir.bottom) / 2, left: ir.left, height: 18 }];
    var walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
    var first = walker.nextNode();
    var tcs = getComputedStyle(first ? first.parentElement : input);
    var typed = document.createDocumentFragment();
    Array.from(input.childNodes).forEach(function (n) { typed.appendChild(n.nodeType === 1 ? strip(n.cloneNode(true)) : n.cloneNode(true)); });
    var before = rows();
    var tail = lines[lines.length - 1];
    var f = {
      main: document.querySelector("#main"), typed: typed, words: plain(input.textContent), m: forecast(before, input), gap: 0, frame: 1000 / 60, armedAt: performance.now(),
      known: new Set(before.map(function (r) { return r.id; })),
      boxes: new Set(before.map(function (r) { return r.box; })),
      from: { left: lines[0].left, mid: lines[0].mid, bottom: tail.mid + tail.height / 2, right: ir.right + 8, lines: lines.length, size: parseFloat(tcs.fontSize) }
    };
    f.started = before.length;
    setMarks(before);
    log("armed", { source: source, rows: before.length });

    var token = ++armed;
    var last = 0;
    (function wait(ts) {
      if (token !== armed) return;
      if (last && ts - last > 3) f.frame = Math.min(f.frame, ts - last);
      last = ts || 0;
      // Emptied = really sent. Emoji pickers and mentions never get here.
      var box = document.querySelector(INPUT);
      if (!box || !f.main.isConnected || elsewhere(f)) return;
      if (!box.textContent.trim() || find(f)) return guarded(f, launch);
      if (!flights.length) drift(); // seen on screen already: nothing to make good
      if (performance.now() - f.armedAt < SEND_WINDOW) requestAnimationFrame(wait);
    })();
  }

  function onKey(e) {
    // The text is being deleted, not sent.
    if (e.key === "Backspace" || e.key === "Delete" || (e.key.toLowerCase() === "x" && (e.ctrlKey || e.metaKey))) armed++;
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    if (e.target.closest && e.target.closest(COMPOSER)) arm("enter");
  }
  // Any composer button arms: icon names change often, and a button that does
  // not send never empties the composer.
  function onClick(e) {
    var button = e.target.closest && e.target.closest('button, [role="button"]');
    if (button && button.closest(COMPOSER)) arm("button");
  }
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("wheel", onScroll, { capture: true, passive: true });
  document.addEventListener("touchmove", onScroll, { capture: true, passive: true });
  window.__whatrustSendAnimation = {
    // Lite mode. A message already on its way still lands.
    pause: function (on) { paused = !!on; },
    stop: function () {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("wheel", onScroll, true);
      document.removeEventListener("touchmove", onScroll, true);
      armed++;
      flights.slice().forEach(function (f) { leave(f, "stopped"); });
    }
  };
  log("ready", { version: 4, reducedMotion: reduced.matches });
})();
