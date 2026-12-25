// Glass style (Settings -> Appearance) on WhatsApp Web: translucent panels over
// a soft gradient, with the messages passing behind the two bars of a chat.
// Elements are only given a data-wastaw-glass attribute and styled from one
// sheet; the one element added to the page is our own <svg> filter. Only sizes
// and styles are read, never text. See
// docs/superpowers/specs/2026-12-25-gaya-kaca-design.md.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.top !== window || window.__wastawGlass) return;

  var ATTR = "data-wastaw-glass";
  var SVG = "http://www.w3.org/2000/svg";
  var WALL = "--WDS-systems-chat-background-wallpaper";
  var QUIET = ["(prefers-reduced-transparency: reduce)", "(forced-colors: active)"];

  var on = false, queries = null, observer = null, themeObserver = null, resizer = null, timer = 0;
  var style = null, svg = null, filters = null;
  var marks = new Map();    // element -> its attribute value
  var floating = new Map(); // controls over the messages -> "up" or "down"
  var base = new WeakMap(); // element -> its own styles, read before we touch it
  var layout = null;        // what the last pass found and did
  var observed = [];
  var wall = "", wallOf = null, themeDirty = false;
  // The self-check failed once: never widen the message area again on this page.
  var failed = false;

  function supportsBlur() {
    return CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)");
  }

  // The glass floats inside the bars and the column, clear of their edges.
  var INSET = { head: [5, 6], foot: [4, 6] };
  var RIM = 4;

  function px(value) { return Math.round(value * 100) / 100 + "px"; }

  function own(el) {
    var known = base.get(el);
    if (!known) {
      var s = getComputedStyle(el);
      known = {
        still: s.position === "static", flat: s.zIndex === "auto" || !s.zIndex,
        padTop: parseFloat(s.paddingTop) || 0, padBottom: parseFloat(s.paddingBottom) || 0,
        marginTop: parseFloat(s.marginTop) || 0, marginBottom: parseFloat(s.marginBottom) || 0
      };
      base.set(el, known);
    }
    return known;
  }

  // ---- finding the parts, by id and tag only ----------------------------------

  // The bar of the chat itself, not one inside a message.
  function barOf(main, tag) {
    return Array.prototype.find.call(main.querySelectorAll(tag), function (el) { return !el.closest("[data-id]"); }) || null;
  }

  function scrollerOf(main) {
    if (layout && layout.scroller && main.contains(layout.scroller)) return layout.scroller;
    var row = main.querySelector("[data-id]");
    for (var el = row && row.parentElement; el && el !== main; el = el.parentElement) {
      if (/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) return el;
    }
    return null;
  }

  function find() {
    var side = document.getElementById("side"), main = document.getElementById("main");
    if (!side) return null;
    // No chat open: only the chat list turns to glass.
    var head = main && barOf(main, "header"), foot = main && barOf(main, "footer");
    var app = side;
    while (app.parentElement && app.parentElement !== document.body) app = app.parentElement;
    if (main && !app.contains(main)) return null;
    return { side: side, main: main, head: head, foot: foot, app: app, scroller: main && scrollerOf(main) };
  }

  // Changes when a part, or anything around the chat list, is replaced.
  function signature(f) {
    var out = [f.side, f.main, f.head, f.foot, f.scroller];
    for (var el = f.side.parentElement; el && el !== document.body; el = el.parentElement) {
      out.push(el);
      out.push.apply(out, el.children);
    }
    [f.main, f.scroller].forEach(function (from) {
      for (var up = from && from.parentElement; up && up !== document.body; up = up.parentElement) out.push(up);
    });
    var row = rowOf(f);
    if (row) out.push.apply(out, row.parent.children);
    return out;
  }

  function same(a, b) {
    return !!b && a.length === b.length && a.every(function (x, i) { return x === b[i]; });
  }

  function childOf(parent, el) {
    while (el.parentElement !== parent) el = el.parentElement;
    return el;
  }

  // The column the chat list lives in, with its own header above the list.
  function columnOf(f) {
    var el = f.side, width = el.getBoundingClientRect().width;
    while (el.parentElement !== f.app && !(f.main && el.parentElement.contains(f.main)) && el.parentElement.getBoundingClientRect().width <= width + 16) el = el.parentElement;
    return el;
  }

  // The three siblings the widening moves, when the page is laid out that way.
  function rowOf(f) {
    if (!f.head || !f.foot || !f.scroller) return null;
    var parent = f.head.parentElement;
    while (parent !== f.main && !(parent.contains(f.foot) && parent.contains(f.scroller))) parent = parent.parentElement;
    if (!parent.contains(f.foot) || !parent.contains(f.scroller)) return null;
    var head = childOf(parent, f.head), foot = childOf(parent, f.foot), area = childOf(parent, f.scroller);
    return head !== foot && head !== area && foot !== area ? { parent: parent, head: head, foot: foot, area: area } : null;
  }

  // What else WhatsApp put in line with them, such as a pinned message.
  function othersOf(row) {
    return Array.prototype.filter.call(row.parent.children, function (el) {
      return el !== row.head && el !== row.foot && el !== row.area && !/absolute|fixed/.test(getComputedStyle(el).position);
    });
  }

  // Element -> tokens for everything but the floating controls.
  function plan(f, boxes) {
    var out = new Map();
    function add(el, token) {
      if (!out.has(el)) out.set(el, []);
      if (out.get(el).indexOf(token) < 0) out.get(el).push(token);
    }
    function clearBetween(from, to) {
      for (var el = from.parentElement; el && el !== to; el = el.parentElement) add(el, "clear");
    }
    var column = columnOf(f);
    add(f.app, "clear");
    if (f.main) clearBetween(f.main, f.app);
    clearBetween(column, f.app);
    add(column, "side");
    if (own(column).still) add(column, "rel");
    // The narrow strip of icons next to the list.
    Array.prototype.forEach.call(column.parentElement.children, function (el) {
      var width = el.getBoundingClientRect().width;
      // A closed drawer has no width yet and must stay solid.
      if (el !== column && !el.contains(f.main) && width > 0 && width <= 90) add(el, "list");
    });
    add(f.side, "list");
    for (var el = f.side; el !== column; el = el.parentElement) {
      if (el !== f.side) add(el, "clear");
      var siblings = el.parentElement.children;
      for (var i = 0; i < siblings.length && siblings[i] !== el; i++) {
        var s = siblings[i];
        if ((s.tagName === "HEADER" || s.querySelector("header")) && s.getBoundingClientRect().height <= 140) add(s, "list");
      }
    }
    if (f.main) add(f.main, "chat");
    [[f.head, "head"], [f.foot, "foot"]].forEach(function (bar) {
      if (!bar[0]) return;
      add(bar[0], bar[1]);
      // The glass is a ::before of the bar, which needs a positioned bar.
      if (own(bar[0]).still) add(bar[0], "rel");
      // Isolated below: what opens from the bar must stay above the messages.
      if (own(bar[0]).flat) add(bar[0], "lift");
    });
    if (boxes) {
      [[boxes.head, f.head], [boxes.foot, f.foot]].forEach(function (pair) {
        add(pair[0], "top");
        if (own(pair[0]).still) add(pair[0], "rel");
        for (var up = pair[1]; up !== pair[0]; up = up.parentElement) add(up.parentElement, "clear");
      });
      own(boxes.area);
      own(f.scroller);
      add(boxes.area, "area");
      add(f.scroller, "scroller");
    }
    return out;
  }

  // ---- the look ----------------------------------------------------------------

  // The text colour of a bar tells the theme, as in integration.js.
  function isDark(f) {
    var rgb = String(getComputedStyle(f.head || f.side).color).match(/[\d.]+/g);
    if (rgb && rgb.length >= 3) return 0.2126 * +rgb[0] + 0.7152 * +rgb[1] + 0.0722 * +rgb[2] > 140;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  // WhatsApp's wallpaper colour for this chat, without our own override.
  function readWall(main) {
    if (!main) return "";
    var mine = main.getAttribute(ATTR);
    if (mine !== null) main.removeAttribute(ATTR);
    var value = String(getComputedStyle(main).getPropertyValue(WALL)).trim();
    if (mine !== null) main.setAttribute(ATTR, mine);
    return value && !/[;{}<>]/.test(value) && CSS.supports("color", value) ? value : "";
  }

  function sel(token, suffix) { return "[" + ATTR + '~="' + token + '"]' + (suffix || ""); }

  function css(dark, size) {
    var blur = supportsBlur(), refract = blur && !!window.__WHATRUST_WINDOWS__;
    // Alpha of the fills: text keeps 4.5:1 over anything behind (glass.test.mjs).
    var bar = "rgba(" + (dark ? "28,30,32" : "255,255,255") + "," + (blur ? (dark ? ".66" : ".62") : ".94") + ")";
    var side = "rgba(" + (dark ? "28,30,32" : "255,255,255") + "," + (blur ? (dark ? ".6" : ".62") : ".94") + ")";
    var menu = blur ? ".84" : ".96";
    var shine = "0 0 0 1px rgba(255,255,255," + (dark ? ".2" : ".7") + ")," +
      "inset 0 0 7px rgba(255,255,255," + (dark ? ".14" : ".8") + ")," +
      "0 6px 22px rgba(0,0,0," + (dark ? ".34" : ".18") + ")";
    // The fill stops short of the rim, which stays clear and catches the light.
    function pane(fill) {
      function light(a) { return "rgba(255,255,255," + a + ")"; }
      return "border:" + RIM + "px solid transparent;background:linear-gradient(" + fill + "," + fill + ") padding-box,linear-gradient(135deg," +
        (dark ? [light(".34"), light(".06") + " 30%", light(".04") + " 70%", light(".24")] : [light(".85"), light(".3") + " 30%", light(".2") + " 70%", light(".7")]).join(",") +
        ") border-box!important;box-shadow:" + shine;
    }
    function glow(at, tone, hue, end) {
      return "radial-gradient(circle at " + at + ",color-mix(in srgb,color-mix(in srgb,var(--wastaw-accent-" + tone + ",#5f8f76)," + hue + ") " +
        (dark ? "46" : "58") + "%,transparent),transparent " + end + ")";
    }
    var inset = "rgba(134,150,160,.16)";
    var out = [
      // The gradient is the canvas of the page: an isolated app would drop below
      // everything else in <body>.
      'html[' + ATTR + '="on"]{--wastaw-glass-menu:light-dark(rgba(255,255,255,' + menu + "),rgba(35,38,38," + menu + "))" +
        (blur ? ";--wastaw-glass-blur:blur(10px)" : "") + ";background:" + glow("12% 18%", "light", "#6aa9ff 20%", "45%") + "," + glow("85% 12%", "dark", "#8b6cf0 45%", "45%") + "," +
        glow("60% 95%", "light", "#2fb7c4 45%", "55%") + "," + (dark ? "#101418" : "#eef1f4") + " fixed!important}",
      'html[' + ATTR + '="on"]>body{background:transparent!important}',
      sel("clear") + "{background:transparent!important}",
      sel("list") + "{--WDS-surface-default:transparent!important;--WDS-background-wash-plain:transparent!important;" +
        "--WDS-background-wash-inset:" + inset + "!important;background:transparent!important}",
      sel("side") + "{background:transparent!important}",
      // Not isolated: menus WhatsApp opens from the list must stay above the chat.
      sel("side", "::before") + '{content:"";position:absolute;inset:6px 4px 6px 6px;z-index:-1;pointer-events:none;border-radius:24px;' + pane(side) + "}",
      "#pane-side{clip-path:inset(0 0 8px 0 round 0 0 20px 20px)}",
      sel("head") + "{--WDS-surface-default:transparent!important;--WDS-background-wash-plain:transparent!important;" +
        "background:transparent!important;isolation:isolate}",
      sel("foot") + "{--WDS-background-wash-plain:transparent!important;--WDS-systems-chat-surface-tray:transparent!important;" +
        "--WDS-systems-chat-surface-composer:transparent!important;background:transparent!important;isolation:isolate}",
      // On a ::before so the bar itself does not become the containing block of
      // the lists WhatsApp opens from it.
      sel("head", "::before") + "," + sel("foot", "::before") + '{content:"";position:absolute;z-index:-1;' +
        "pointer-events:none;border-radius:27px;" + pane(bar) + "}",
      sel("head", "::before") + "{inset:" + INSET.head.map(px).join(" ") + "}",
      sel("foot", "::before") + "{inset:" + INSET.foot.map(px).join(" ") + "}",
      sel("rel") + "{position:relative!important}",
      sel("lift") + "{z-index:2!important}"
    ];
    if (wall) out.push(sel("chat") + "{" + WALL + ":color-mix(in srgb," + wall + " 35%,transparent)!important}");
    if (blur) {
      ["head", "foot"].forEach(function (part) {
        var value = "blur(8px)" + (refract ? " url(#wastaw-glass-" + part + ")" : "");
        out.push(sel(part, "::before") + "{-webkit-backdrop-filter:" + value + ";backdrop-filter:" + value + "}");
      });
    }
    if (size) {
      out.push(
        sel("top") + "{z-index:2!important}",
        sel("area") + "{margin-top:" + px(size.area.marginTop - size.head) + "!important;margin-bottom:" +
          px(size.area.marginBottom - size.foot) + "!important}",
        sel("scroller") + "{padding-top:" + px(size.scroller.padTop + size.head) + "!important;padding-bottom:" +
          px(size.scroller.padBottom + size.foot) + "!important;scroll-padding-top:" + px(size.head) +
          "!important;scroll-padding-bottom:" + px(size.foot) + "!important;" +
          // Back to auto, or bridge.js's thin scrollbar ignores the track margin below.
          "scrollbar-width:auto!important;scrollbar-color:auto!important}",
        sel("scroller", "::-webkit-scrollbar-track") + "{margin-top:" + px(size.head) + "!important;margin-bottom:" +
          px(size.foot) + "!important}",
        sel("up") + "{translate:0 " + px(-size.foot) + "!important}",
        sel("down") + "{translate:0 " + px(size.head) + "!important}"
      );
    }
    return out.join("\n");
  }

  // ---- edge refraction (Chromium only) ----------------------------------------

  // Red bends sideways and green up or down; 128 does nothing. Each ramp is as
  // wide as the rim, so only the rim bends, and always towards the inside: no
  // pixel is taken from outside the bar, where there is none.
  function bendMap(w, h, rim) {
    function ramp(id, to, colour, half, size) {
      var at = Math.round(rim / size * 1e4) / 1e4;
      function stop(offset, value) { return "<stop offset='" + offset + "' stop-color='" + value + "'/>"; }
      return "<linearGradient id='" + id + "'" + to + ">" + stop(0, colour) + stop(at, half) + stop(1 - at, half) + stop(1, "#000") + "</linearGradient>";
    }
    function rect(fill) { return "<rect width='100%' height='100%' fill='" + fill + "' style='mix-blend-mode:screen'/>"; }
    return "data:image/svg+xml," + encodeURIComponent(
      "<svg xmlns='" + SVG + "' width='" + w + "' height='" + h + "'>" +
      ramp("x", "", "#f00", "#800000", w) + ramp("y", " x2='0' y2='1'", "#0f0", "#008000", h) +
      "<rect width='100%' height='100%' fill='#000'/>" + rect("url(#x)") + rect("url(#y)") + "</svg>");
  }

  function set(el, attributes) {
    Object.keys(attributes).forEach(function (name) { el.setAttribute(name, attributes[name]); });
    return el;
  }

  function refraction(f) {
    if (!supportsBlur() || !window.__WHATRUST_WINDOWS__) return;
    if (!svg) {
      var make = function (tag, attributes) { return set(document.createElementNS(SVG, tag), attributes); };
      svg = make("svg", { width: "0", height: "0", "aria-hidden": "true", style: "position:absolute", "data-wastaw": "glass" });
      filters = ["head", "foot"].map(function (part) {
        var filter = make("filter", { id: "wastaw-glass-" + part, x: "0", y: "0", filterUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" });
        var image = make("feImage", { x: "0", y: "0", preserveAspectRatio: "none", result: "map" });
        var bend = make("feDisplacementMap", { in: "SourceGraphic", in2: "map", xChannelSelector: "R", yChannelSelector: "G" });
        filter.appendChild(image);
        filter.appendChild(bend);
        svg.appendChild(filter);
        return { part: part, filter: filter, image: image, bend: bend, key: "" };
      });
    }
    filters.forEach(function (item) {
      var el = f[item.part];
      if (!el) return;
      var box = el.getBoundingClientRect();
      var r = { width: Math.max(1, box.width - 2 * INSET[item.part][1]), height: Math.max(1, box.height - 2 * INSET[item.part][0]) };
      var size = { width: String(r.width), height: String(r.height) };
      set(item.filter, size);
      set(item.image, size);
      var w = Math.max(16, Math.round(r.width / 8) * 8), h = Math.max(16, Math.round(r.height / 8) * 8);
      if (item.key === w + "x" + h) return;
      item.key = w + "x" + h;
      var rim = Math.min(14, h / 3);
      item.image.setAttribute("href", bendMap(w, h, rim));
      // Below twice the rim, so the picture never folds over itself.
      item.bend.setAttribute("scale", String(Math.round(rim * 1.6)));
    });
    if (svg.parentNode !== document.body) document.body.appendChild(svg);
  }

  // ---- applying ----------------------------------------------------------------

  function write(wanted, text) {
    marks.forEach(function (value, el) {
      if (!wanted.has(el)) el.removeAttribute(ATTR);
    });
    marks = new Map();
    wanted.forEach(function (tokens, el) {
      var value = tokens.join(" ");
      if (el.getAttribute(ATTR) !== value) el.setAttribute(ATTR, value);
      marks.set(el, value);
    });
    if (!style) {
      style = document.createElement("style");
      style.setAttribute("data-wastaw", "glass");
    }
    if (style.textContent !== text) style.textContent = text;
    var parent = document.head || document.documentElement;
    if (style.parentNode !== parent) parent.appendChild(style);
    document.documentElement.setAttribute(ATTR, "on");
  }

  // Where the reader is. `grown`: how much taller the bars just became.
  function position(el, grown) {
    var left = el.scrollHeight - el.clientHeight - el.scrollTop;
    return { el: el, top: el.scrollTop, end: left <= grown + 2 };
  }

  function hold(where) {
    var el = where.el, want = where.end ? el.scrollHeight - el.clientHeight : where.top;
    if (Math.abs(el.scrollTop - want) > 0.5) el.scrollTop = want;
  }

  function sideways(f) {
    return [f.scroller, f.main, document.documentElement].map(function (el) {
      return Math.max(0, el.scrollWidth - el.clientWidth - 1);
    });
  }

  // Did widening the message area break anything? Returns what, or "".
  function check(f, boxes, before) {
    var head = f.head.getBoundingClientRect(), foot = f.foot.getBoundingClientRect();
    var area = boxes.area.getBoundingClientRect();
    function moved(a, b) {
      return Math.abs(a.top - b.top) > 1 || Math.abs(a.left - b.left) > 1 || Math.abs(a.height - b.height) > 1;
    }
    function covered(r) {
      var hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return !!hit && boxes.area.contains(hit);
    }
    if (moved(before.head, head)) return "head moved";
    if (moved(before.foot, foot)) return "foot moved";
    if (covered(head)) return "head covered";
    if (covered(foot)) return "foot covered";
    if (area.top > head.top + 1 || area.bottom < foot.bottom - 1) return "no reach";
    var where = before.where, el = where.el;
    if (where.end ? el.scrollHeight - el.clientHeight - el.scrollTop > 2 : Math.abs(el.scrollTop - where.top) > 1) return "scroll lost";
    if (sideways(f).some(function (over, i) { return over > before.sideways[i]; })) return "sideways scroll";
    return "";
  }

  function apply(f, key) {
    var boxes = !failed && supportsBlur() ? rowOf(f) : null, others = boxes ? othersOf(boxes) : [];
    // Widened messages would cover it. Not a failure: the next chat may have none.
    if (others.some(function (el) { return el.getBoundingClientRect().height > 0; })) boxes = null;
    if (themeDirty || wallOf !== f.main || !layout || !same(key, layout.key)) {
      wall = readWall(f.main);
      wallOf = f.main;
      themeDirty = false;
    }
    var head = 0, foot = 0;
    if (boxes) {
      head = boxes.head.getBoundingClientRect().height;
      foot = boxes.foot.getBoundingClientRect().height;
      // Hidden or very short for now: not a failure, a size change brings us back.
      if (f.main.clientHeight <= head + foot + 40) boxes = null;
    }
    var dark = isDark(f), wanted = plan(f, boxes), size = null, before = null, where = null;
    if (boxes) size = { head: head, foot: foot, area: own(boxes.area), scroller: own(f.scroller) };
    if (f.scroller) {
      var last = layout && layout.scroller === f.scroller && layout.size;
      var grown = last && size ? Math.max(0, size.head + size.foot - last.head - last.foot) : 0;
      where = position(f.scroller, grown);
    }
    if (boxes) {
      before = { head: f.head.getBoundingClientRect(), foot: f.foot.getBoundingClientRect(), sideways: sideways(f), where: where };
    }
    write(wanted, css(dark, size));
    if (where) hold(where);
    if (boxes) {
      var broken = check(f, boxes, before);
      if (broken) {
        failed = true;
        console.warn("[wastaw] glass: messages cannot pass behind the bars here (" + broken + "); panels only");
        boxes = size = null;
        write(plan(f, null), css(dark, null));
        hold(where);
      }
    }
    refraction(f);
    layout = { key: key, parts: [f.main, f.head, f.foot], scroller: f.scroller, area: boxes && boxes.area, size: size };
    if (size) {
      var headBox = boxes.head.getBoundingClientRect(), footBox = boxes.foot.getBoundingClientRect();
      layout.headEnd = headBox.bottom;
      layout.footStart = footBox.top;
    }
    watchSizes([f.head, f.foot, f.main].concat(others).filter(Boolean));
    for (var up = f.main; up && up !== document.body; up = up.parentElement) watchTheme(up);
    float();
  }

  // Buttons and chips WhatsApp lays over the messages: keep them clear of the bars.
  function float() {
    var area = layout && layout.area;
    floating.forEach(function (token, el) {
      if (area && area.contains(el)) return;
      el.removeAttribute(ATTR);
      floating.delete(el);
    });
    if (!area) return;
    var middle = null;
    var look = function (el) {
      for (;;) {
        if (floating.has(el)) return;
        var r = el.getBoundingClientRect();
        if (r.height || el.children.length !== 1) break;
        el = el.children[0];
      }
      if (!r.height) return;
      middle = middle || area.getBoundingClientRect();
      if (r.height >= middle.height / 2) return;
      var token = r.bottom > layout.footStart + 1 ? "up" : r.top < layout.headEnd - 1 ? "down" : "";
      if (!token) return;
      el.setAttribute(ATTR, token);
      floating.set(el, token);
    };
    for (var node = layout.scroller; node !== area; node = node.parentElement) {
      var siblings = node.parentElement.children;
      for (var i = 0; i < siblings.length; i++) if (siblings[i] !== node) look(siblings[i]);
    }
  }

  // Take back everything we put on the page.
  function restore() {
    var scroller = layout && layout.scroller;
    var where = scroller && scroller.isConnected ? position(scroller, 0) : null;
    marks.forEach(function (value, el) { el.removeAttribute(ATTR); });
    marks = new Map();
    floating.forEach(function (token, el) { el.removeAttribute(ATTR); });
    floating = new Map();
    if (style) style.remove();
    if (svg) svg.remove();
    style = svg = filters = layout = wallOf = null;
    base = new WeakMap();
    if (document.documentElement) document.documentElement.removeAttribute(ATTR);
    watchSizes([]);
    if (where) hold(where);
  }

  // ---- watching ----------------------------------------------------------------

  function watchSizes(list) {
    if (!resizer || same(list, observed)) return;
    observed = list;
    resizer.disconnect();
    list.forEach(function (el) { resizer.observe(el); });
  }

  var THEME = { attributes: true, attributeFilter: ["class", "style", "data-theme"] };

  // Observing an element twice only renews its options.
  function watchTheme(el) { if (themeObserver) themeObserver.observe(el, THEME); }

  // sidebar-resize.js writes the width of the list on <html> while it is dragged.
  function rootStyle() {
    var s = document.documentElement.style;
    return s ? String(s.cssText).replace(/--wr-side-width:[^;]*;?/g, "").trim() : "";
  }

  // The chat was closed or rebuilt: no waiting, or it shows without glass for a moment.
  function stale() {
    return !!layout && (layout.parts[0] !== document.getElementById("main") ||
      layout.parts.some(function (el) { return el && !el.isConnected; }));
  }

  function pass() {
    var f = find();
    if (!f) return restore();
    var key = signature(f);
    if (themeDirty || !layout || !same(key, layout.key)) apply(f, key);
    else float();
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = 0; if (observer) pass(); }, 100);
  }

  // A bar or the chat changed size: follow before the next paint.
  function resized() {
    var f = layout && find();
    if (f) apply(f, signature(f));
  }

  function ours(node) { return !!svg && (node === svg || svg.contains(node)); }

  function watch() {
    observer = new MutationObserver(function (records) {
      var theirs = records.some(function (r) {
        if (ours(r.target)) return false;
        return !Array.prototype.every.call(r.addedNodes, ours) || !Array.prototype.every.call(r.removedNodes, function (n) { return n === svg; });
      });
      if (!theirs) return;
      if (stale()) pass();
      schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    var lastStyle = rootStyle();
    themeObserver = new MutationObserver(function (records) {
      var now = rootStyle(), sameStyle = now === lastStyle;
      lastStyle = now;
      if (sameStyle && records.every(function (r) { return r.target === document.documentElement && r.attributeName === "style"; })) return;
      themeDirty = true;
      schedule();
    });
    [document.documentElement, document.body].forEach(watchTheme);
    if (window.ResizeObserver || typeof ResizeObserver === "function") resizer = new ResizeObserver(resized);
  }

  function halt() {
    if (observer) observer.disconnect();
    if (themeObserver) themeObserver.disconnect();
    if (timer) clearTimeout(timer);
    restore();
    if (resizer) resizer.disconnect();
    observer = themeObserver = resizer = null;
    observed = [];
    timer = 0;
  }

  // Reduced transparency and forced colours keep the normal look.
  function refresh() {
    if (queries.some(function (q) { return q.matches; })) return halt();
    if (!observer) watch();
    themeDirty = true;
    pass();
  }

  function start() {
    if (!on || queries || !document.body) return;
    queries = QUIET.map(function (query) { return window.matchMedia(query); });
    queries.forEach(function (q) { q.addEventListener("change", refresh); });
    refresh();
  }

  function stop() {
    if (!queries) return;
    queries.forEach(function (q) { q.removeEventListener("change", refresh); });
    queries = null;
    halt();
  }

  window.__wastawGlass = function (value) {
    var next = value === true;
    if (next === on) return;
    on = window.__wastawGlass.on = next;
    if (!next) return stop();
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  };
  window.__wastawGlass(window.__WASTAW_GLASS);
})();
