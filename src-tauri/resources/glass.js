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
  var style = null, svg = null, filters = null, canvas = null;
  var marks = new Map();    // element -> its attribute value
  var floating = new Map(); // controls over the messages -> "up" or "down"
  var base = new WeakMap(); // element -> its own styles, read before we touch it
  var layout = null;        // what the last pass found and did
  var observed = [], measured = "";
  // Kept while a chat is being built: every new text of our sheet makes the
  // browser restyle the whole page, and rules without a match cost nothing.
  var lastSize = null;
  var wall = "", wallOf = null, themeDirty = false;
  // The self-check failed once: never widen the message area again on this page.
  var failed = false;

  function supportsBlur() {
    return CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)");
  }

  // The glass floats inside the bars and the column, clear of their edges.
  var INSET = { head: [5, 6], foot: [4, 6] };
  var RADIUS = 27;
  // How far in from its edge a bar bends the picture, and how far it reaches for it.
  // Reaching further than the bend is wide mirrors the picture at the edge, like a
  // thick lens.
  var BEZEL = 15, REACH = 24;

  // A chat with an AI or a channel can have a header with a large picture over the
  // name. That is no bar: a panel of that size only hides messages.
  var TALL = 110;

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
      if (bar[1] === "head" && f.tall) {
        // Its own layers as wide as the chat go too; the name and buttons keep theirs.
        var r = bar[0].getBoundingClientRect();
        add(bar[0], "clear");
        Array.prototype.slice.call(bar[0].querySelectorAll("*"), 0, 12).forEach(function (el) {
          var s = el.getBoundingClientRect();
          if (s.width >= r.width * 0.9 && s.height >= r.height * 0.6) add(el, "clear");
        });
        return;
      }
      add(bar[0], bar[1]);
      // The glass is a ::before of the bar, which needs a positioned bar.
      if (own(bar[0]).still) add(bar[0], "rel");
      // Isolated below: what opens from the bar must stay above the messages.
      if (own(bar[0]).flat) add(bar[0], "lift");
    });
    if (boxes) {
      [[boxes.head, f.head], [boxes.foot, f.foot]].forEach(function (pair) {
        if (pair[1] !== f.head || !f.tall) {
          add(pair[0], "top");
          if (own(pair[0]).still) add(pair[0], "rel");
        }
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

  function softFill(fill) {
    var side = 3 * RADIUS, at = 4, size = side - 2 * at;
    return "data:image/svg+xml," + encodeURIComponent(
      "<svg xmlns='" + SVG + "' width='" + side + "' height='" + side + "'><filter id='f'><feGaussianBlur stdDeviation='2'/></filter>" +
      "<rect x='" + at + "' y='" + at + "' width='" + size + "' height='" + size + "' rx='" + (RADIUS - at) + "' fill='" + fill + "' filter='url(#f)'/></svg>");
  }

  function css(dark, size) {
    var blur = supportsBlur(), refract = blur && !!window.__WHATRUST_WINDOWS__;
    // Alpha of the fills: text keeps 4.5:1 over anything behind (glass.test.mjs).
    var bar = "rgba(" + (dark ? "28,30,32" : "255,255,255") + "," + (blur ? (dark ? ".66" : ".62") : ".94") + ")";
    var side = "rgba(" + (dark ? "28,30,32" : "255,255,255") + "," + (blur ? (dark ? ".6" : ".62") : ".94") + ")";
    var menu = blur ? ".84" : ".96";
    // One thin line of light, brightest where the light comes from and opposite.
    function light(a) { return "rgba(255,255,255," + a + ")"; }
    var shine = "inset 0 0 0 .75px " + light(dark ? ".16" : ".5") + ",inset 1.5px 1.5px 1px -1px " + light(dark ? ".6" : ".95") +
      ",inset -1.5px -1.5px 1px -1px " + light(dark ? ".38" : ".8") + ",0 0 0 .5px rgba(0,0,0," + (dark ? ".3" : ".08") + ")," +
      "0 6px 20px rgba(0,0,0," + (dark ? ".32" : ".13") + ")";
    // The fill fades out towards the edge, where the glass is clear. A picture cut
    // in nine, so it fits every size without being drawn again.
    function pane(fill) {
      return "border:0 solid transparent;box-shadow:" + shine + ";border-image:url(\"" + softFill(fill) + "\") " + RADIUS + " fill/" + RADIUS + "px stretch";
    }
    function glow(at, tone, hue, end) {
      return "radial-gradient(circle at " + at + ",color-mix(in srgb,color-mix(in srgb,var(--wastaw-accent-" + tone + ",#5f8f76)," + hue + ") " +
        (dark ? "46" : "58") + "%,transparent),transparent " + end + ")";
    }
    var backdrop = glow("12% 18%", "light", "#6aa9ff 20%", "45%") + "," + glow("85% 12%", "dark", "#8b6cf0 45%", "45%") + "," +
      glow("60% 95%", "light", "#2fb7c4 45%", "55%") + "," + (dark ? "#101418" : "#eef1f4") + " fixed";
    var inset = "rgba(134,150,160,.16)";
    var out = [
      // The gradient is the canvas of the page: an isolated app would drop below
      // everything else in <body>.
      'html[' + ATTR + '="on"]{--wastaw-glass-menu:light-dark(rgba(255,255,255,' + menu + "),rgba(35,38,38," + menu + "))" +
        (blur ? ";--wastaw-glass-blur:blur(10px)" : "") + ";background:" + backdrop + "!important}",
      'html[' + ATTR + '="on"]>body{background:transparent!important}',
      sel("clear") + "{background:transparent!important}",
      sel("list") + "{--WDS-surface-default:transparent!important;--WDS-background-wash-plain:transparent!important;" +
        "--WDS-background-wash-inset:" + inset + "!important;background:transparent!important}",
      sel("side") + "{background:transparent!important}",
      // Not isolated: menus WhatsApp opens from the list must stay above the chat.
      sel("side", "::before") + '{content:"";position:absolute;inset:6px 4px 6px 6px;z-index:-1;pointer-events:none;border-radius:24px;' + pane(side) + "}",
      // The page's gradient again, behind the glass: WhatsApp lays Calls and other
      // panels over the chat list, which stays there and would show through.
      sel("side", "::after") + '{content:"";position:absolute;inset:0;z-index:-2;pointer-events:none;background:' + backdrop + "}",
      "#pane-side{clip-path:inset(0 0 8px 0 round 0 0 20px 20px)}",
      sel("head") + "{--WDS-surface-default:transparent!important;--WDS-background-wash-plain:transparent!important;" +
        "background:transparent!important;isolation:isolate}",
      sel("foot") + "{--WDS-background-wash-plain:transparent!important;--WDS-systems-chat-surface-tray:transparent!important;" +
        "--WDS-systems-chat-surface-composer:transparent!important;background:transparent!important;isolation:isolate}",
      // On a ::before so the bar itself does not become the containing block of
      // the lists WhatsApp opens from it.
      sel("head", "::before") + "," + sel("foot", "::before") + '{content:"";position:absolute;z-index:-1;' +
        "pointer-events:none;border-radius:" + RADIUS + "px;" + pane(bar) + "}",
      sel("head", "::before") + "{inset:" + INSET.head.map(px).join(" ") + "}",
      sel("foot", "::before") + "{inset:" + INSET.foot.map(px).join(" ") + "}",
      sel("rel") + "{position:relative!important}",
      sel("lift") + "{z-index:2!important}"
    ];
    if (wall) out.push(sel("chat") + "{" + WALL + ":color-mix(in srgb," + wall + " 35%,transparent)!important}");
    if (blur) {
      ["head", "foot"].forEach(function (part) {
        // The filter blurs as well, except at the edge.
        var value = refract ? "url(#wastaw-glass-" + part + ") saturate(1.6)" : "blur(8px) saturate(1.6)";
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

  // The lens as a picture. Red bends sideways and green up or down, 128 does
  // nothing; blue is 255 where the picture is blurred, 0 at the clear edge. It
  // follows the round corners and always reaches inwards: no pixel is taken from
  // outside the bar, where there is none. One dot covers 2 by 2 pixels: that looks
  // the same and scrolls much lighter than a full-size picture.
  function drawMap(canvas, w, h) {
    var cols = canvas.width = Math.ceil(w / 2), rows = canvas.height = Math.ceil(h / 2);
    var context = canvas.getContext("2d", { willReadFrequently: true }), image = context.createImageData(cols, rows), data = image.data;
    var radius = Math.min(RADIUS, w / 2, h / 2), bezel = Math.min(BEZEL, h / 3);
    // A very low bar has less to reach for.
    var strength = Math.min(1, h / (2 * REACH));
    function ease(t) { t = Math.min(1, t); return t * t * (3 - 2 * t); }
    function put(x, y, dx, dy, soft) {
      var i = 4 * (y * cols + x);
      data[i] = Math.round(128 + 127 * dx);
      data[i + 1] = Math.round(128 + 127 * dy);
      data[i + 2] = soft;
      data[i + 3] = 255;
    }
    // One quarter, mirrored.
    for (var y = 0; y < Math.ceil(rows / 2); y++) {
      for (var x = 0; x < Math.ceil(cols / 2); x++) {
        var left = 2 * x + 1, top = 2 * y + 1, nx = 0, ny = 0, depth;
        if (left < radius && top < radius) {
          var ox = radius - left, oy = radius - top, far = Math.sqrt(ox * ox + oy * oy);
          depth = Math.max(0, radius - far);
          nx = ox / far;
          ny = oy / far;
        } else {
          depth = Math.min(left, top);
          if (left < top) nx = 1; else ny = 1;
        }
        var bend = strength * Math.pow(1 - Math.min(1, depth / bezel), 2), soft = Math.round(255 * ease(depth / bezel));
        nx *= bend;
        ny *= bend;
        put(x, y, nx, ny, soft);
        put(cols - 1 - x, y, -nx, ny, soft);
        put(x, rows - 1 - y, nx, -ny, soft);
        put(cols - 1 - x, rows - 1 - y, -nx, -ny, soft);
      }
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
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
        filter.appendChild(image);
        // Bent and almost sharp at the edge, blurred behind the text.
        [["feGaussianBlur", { in: "SourceGraphic", stdDeviation: "1.2", result: "thin" }],
          ["feDisplacementMap", { in: "thin", in2: "map", xChannelSelector: "R", yChannelSelector: "G", scale: String(2 * REACH), result: "edge" }],
          ["feGaussianBlur", { in: "SourceGraphic", stdDeviation: "6", result: "soft" }],
          ["feColorMatrix", { in: "map", values: "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0", result: "middle" }],
          ["feComposite", { in: "soft", in2: "middle", operator: "in" }],
          ["feComposite", { in2: "edge", operator: "over" }]
        ].forEach(function (step) { filter.appendChild(make(step[0], step[1])); });
        svg.appendChild(filter);
        return { part: part, filter: filter, image: image, key: "" };
      });
    }
    filters.forEach(function (item) {
      var el = f[item.part];
      if (!el || item.part === "head" && f.tall) return;
      var box = el.getBoundingClientRect();
      var r = { width: Math.max(1, box.width - 2 * INSET[item.part][1]), height: Math.max(1, box.height - 2 * INSET[item.part][0]) };
      var size = { width: String(r.width), height: String(r.height) };
      set(item.filter, size);
      set(item.image, size);
      var w = Math.max(16, Math.round(r.width / 8) * 8), h = Math.max(16, Math.round(r.height / 8) * 8);
      if (item.key === w + "x" + h) return;
      item.key = w + "x" + h;
      canvas = canvas || document.createElement("canvas");
      item.image.setAttribute("href", drawMap(canvas, w, h));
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
    if (!f.tall && covered(head)) return "head covered";
    if (covered(foot)) return "foot covered";
    if (!f.tall && area.top > head.top + 1 || area.bottom < foot.bottom - 1) return "no reach";
    var where = before.where, el = where.el;
    if (where.end ? el.scrollHeight - el.clientHeight - el.scrollTop > 2 : Math.abs(el.scrollTop - where.top) > 1) return "scroll lost";
    if (sideways(f).some(function (over, i) { return over > before.sideways[i]; })) return "sideways scroll";
    return "";
  }

  function apply(f, key) {
    f.tall = !!f.head && f.head.getBoundingClientRect().height >= TALL;
    var boxes = !failed && supportsBlur() ? rowOf(f) : null, others = boxes ? othersOf(boxes) : [];
    // Widened messages would cover it. Not a failure: the next chat may have none.
    if (others.some(function (el) { return el.getBoundingClientRect().height > 0; })) boxes = null;
    if (f.main && (themeDirty || wallOf !== f.main || !layout || !same(key, layout.key))) {
      wall = readWall(f.main);
      wallOf = f.main;
    }
    themeDirty = false;
    var head = 0, foot = 0;
    if (boxes) {
      head = boxes.head.getBoundingClientRect().height;
      foot = boxes.foot.getBoundingClientRect().height;
      // Hidden or very short for now: not a failure, a size change brings us back.
      if (!head || !foot || f.main.clientHeight <= head + foot + 40) boxes = null;
      if (f.tall) head = 0; // messages stop below it, as WhatsApp lays them out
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
    if (size) lastSize = size;
    write(wanted, css(dark, lastSize));
    if (where) hold(where);
    if (boxes) {
      var broken = check(f, boxes, before);
      if (broken) {
        failed = true;
        console.warn("[wastaw] glass: messages cannot pass behind the bars here (" + broken + "); panels only");
        boxes = size = lastSize = null;
        write(plan(f, null), css(dark, null));
        hold(where);
      }
    }
    refraction(f);
    layout = { key: key, parts: [f.main, f.head, f.foot], row: hasRow(f.main), scroller: f.scroller, area: boxes && boxes.area, size: size };
    if (size) {
      var headBox = boxes.head.getBoundingClientRect(), footBox = boxes.foot.getBoundingClientRect();
      layout.headEnd = headBox.bottom;
      layout.footStart = footBox.top;
    }
    watchSizes([f.head, f.foot, f.main].concat(others).filter(Boolean));
    measured = sizes();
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
    style = svg = filters = canvas = layout = wallOf = lastSize = null;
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

  function sizes() {
    return observed.map(function (el) {
      var r = el.getBoundingClientRect();
      return r.width + "x" + r.height;
    }).join();
  }

  var THEME = { attributes: true, attributeFilter: ["class", "style", "data-theme"] };

  // Observing an element twice only renews its options.
  function watchTheme(el) { if (themeObserver) themeObserver.observe(el, THEME); }

  // sidebar-resize.js writes the width of the list on <html> while it is dragged.
  function rootStyle() {
    var s = document.documentElement.style;
    return s ? String(s.cssText).replace(/--wr-side-width:[^;]*;?/g, "").trim() : "";
  }

  function hasRow(main) { return !!main && !!main.querySelector("[data-id]"); }

  // The chat was closed, rebuilt or got its missing part: no waiting, or it shows
  // without glass for a moment.
  function stale() {
    if (!layout) return false;
    var main = document.getElementById("main"), parts = layout.parts;
    return parts[0] !== main || parts.some(function (el) { return el && !el.isConnected; }) ||
      !!main && (!parts[1] && !!barOf(main, "header") || !parts[2] && !!barOf(main, "footer") || !layout.row && hasRow(main));
  }

  function pass() {
    var f = find();
    if (!f) return restore();
    var key = signature(f);
    if (themeDirty || !layout || !same(key, layout.key)) apply(f, key);
    else {
      // The rows are not part of the signature.
      layout.row = layout.row || hasRow(f.main);
      float();
    }
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = 0; if (observer) pass(); }, 100);
  }

  // A bar or the chat changed size: follow before the next paint.
  function resized() {
    // Watching an element reports it once at once, with the size we just used.
    if (!layout || sizes() === measured) return;
    var f = find();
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
