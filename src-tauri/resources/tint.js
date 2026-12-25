// Colour theme (Settings -> Appearance): repaint WhatsApp Web's default green.
// Its own theme rules set `--WDS-accent` to one fixed green; each such rule gets
// a shadow copy with the same selector and wrappers, in our colour. Chat themes
// use other values and are left alone. If nothing matches, the page stays green.
// Only style sheets are read. See
// docs/superpowers/specs/2026-12-25-tema-warna-design.md.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com" || window.top !== window || window.__wastawTint) return;

  // `green` has no row: it overrides nothing. Keep in step with
  // settings-ui/tints.css and src/tint.rs.
  var TINTS = {
    blue: { light: "#2f8ae5", dark: "#55a7f7", deep: "#164a80", action: "#1a66b5", soft: "#d6eaff", softDark: "#12314f", bubble: "#d9ecff", bubbleDark: "#173f66", dot: "#3d9bf5" },
    purple: { light: "#a06be8", dark: "#b993f6", deep: "#512d86", action: "#7440bd", soft: "#eaddff", softDark: "#352253", bubble: "#ece1ff", bubbleDark: "#452b6e", dot: "#a877f0" },
    pink: { light: "#e05594", dark: "#f283b5", deep: "#7f1d4b", action: "#b02a68", soft: "#ffdce9", softDark: "#4d1c33", bubble: "#ffe1ec", bubbleDark: "#662543", dot: "#ea5f9d" },
    orange: { light: "#d9731a", dark: "#f29a52", deep: "#733905", action: "#a04d08", soft: "#ffe5cf", softDark: "#47270c", bubble: "#ffe8d4", bubbleDark: "#5f3410", dot: "#ee8127" },
    slate: { light: "#768492", dark: "#a3afbc", deep: "#38434d", action: "#4d5965", soft: "#e3e8ed", softDark: "#2a323a", bubble: "#e5eaef", bubbleDark: "#37424d", dot: "#8594a3" }
  };
  // The greens that mark a default rule, and the ones a link may have.
  var LIGHT = "#1daa61", DARK = "#21c063", LINKS = ["#1b8755", "#21c063"];
  // [variable, colour in light rules, colour in dark rules (null: leave it)]
  var VARS = [
    ["--WDS-accent", "light", "dark"],
    ["--WDS-accent-deemphasized", "soft", "softDark"],
    ["--WDS-components-filter-surface-selected", "soft", "softDark"],
    ["--WDS-accent-emphasized", "deep", "soft"],
    ["--WDS-content-action-emphasized", "action", "dark"],
    ["--WDS-content-external-link", "action", "dark"],
    ["--WDS-persistent-activity-indicator", "dot", "dot"],
    ["--WDS-persistent-always-branded", "light", "dark"],
    ["--WDS-systems-bubble-surface-outgoing", "bubble", "bubbleDark"],
    ["--WDS-components-message-bubble-state-layer-outgoing", "light", null]
  ];
  var LINK_VAR = "--WDS-content-external-link";
  var LAYER_VAR = "--WDS-components-message-bubble-state-layer-outgoing";
  var FETCHABLE = ["https://static.whatsapp.net/", "https://web.whatsapp.com/"];

  var current = "green", style = null, observer = null;
  // Default rules found, per readable sheet and per address of an unreadable one.
  var bySheet = new WeakMap(), byHref = Object.create(null), tries = Object.create(null);

  function read(rule, name) { return String(rule.style.getPropertyValue(name)).trim(); }

  // The text before "{" of an @media, @supports or @layer rule.
  function preamble(rule) {
    var text = rule.cssText;
    return text.slice(0, text.indexOf("{")).trim();
  }

  function match(rule, parents) {
    var accent = read(rule, "--WDS-accent").toLowerCase();
    if (accent !== LIGHT && accent !== DARK) return null;
    var dark = accent === DARK, sets = [];
    VARS.forEach(function (row) {
      var name = row[0], key = row[dark ? 2 : 1];
      if (!key) return;
      var value = read(rule, name);
      if (name === LINK_VAR && LINKS.indexOf(value.toLowerCase()) < 0) return;
      var plain = !!value, triple = !!read(rule, name + "-RGB");
      if (plain || triple) sets.push({ name: name, key: key, plain: plain, triple: triple });
    });
    return { selector: rule.selectorText, wrappers: parents.map(preamble), sets: sets };
  }

  function collect(rules, parents, found) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (rule.selectorText && rule.style) {
        var hit = match(rule, parents);
        if (hit) found.push(hit);
      } else if (rule.cssRules) {
        collect(rule.cssRules, parents.concat(rule), found);
      }
    }
    return found;
  }

  function shadow(hit, tint) {
    var body = [];
    hit.sets.forEach(function (set) {
      var hex = tint[set.key];
      var triple = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }).join(", ");
      if (set.plain) body.push(set.name + ":" + (set.name === LAYER_VAR ? "rgba(" + triple + ", .12)" : hex));
      if (set.triple) body.push(set.name + "-RGB:" + triple);
    });
    var text = hit.selector + "{" + body.join(";") + "}";
    for (var i = hit.wrappers.length - 1; i >= 0; i--) text = hit.wrappers[i] + "{" + text + "}";
    return text;
  }

  // Sheet order decides which shadow wins, as it does for the originals.
  function css() {
    var tint = TINTS[current];
    var out = ["html{--wastaw-accent-light:" + tint.light + ";--wastaw-accent-dark:" + tint.dark + "}"];
    var sheets = document.styleSheets;
    for (var i = 0; i < sheets.length; i++) {
      var known = bySheet.get(sheets[i]);
      var found = known ? known.found : sheets[i].href && byHref[sheets[i].href];
      if (found) found.forEach(function (hit) { out.push(shadow(hit, tint)); });
    }
    return out.join("\n");
  }

  // A sheet the browser will not let us read: parse our own copy of the file.
  function reread(href) {
    if (!href || byHref[href] || !FETCHABLE.some(function (start) { return href.indexOf(start) === 0; })) return;
    tries[href] = (tries[href] || 0) + 1;
    if (tries[href] > 3) return;
    byHref[href] = [];
    fetch(href, { redirect: "error" })
      .then(function (response) { if (!response.ok) throw new Error("unavailable"); return response.text(); })
      .then(function (text) { return new CSSStyleSheet().replace(text); })
      .then(function (parsed) { byHref[href] = collect(parsed.cssRules, [], []); render(); })
      .catch(function () { delete byHref[href]; });
  }

  function scan() {
    var sheets = document.styleSheets;
    for (var i = 0; i < sheets.length; i++) {
      var sheet = sheets[i];
      if (style && sheet.ownerNode === style) continue;
      var rules = null;
      try { rules = sheet.cssRules; } catch (e) {}
      if (!rules) { reread(sheet.href); continue; }
      // Scripts can fill a sheet after it was added.
      var known = bySheet.get(sheet);
      if (!known || known.size !== rules.length) bySheet.set(sheet, { size: rules.length, found: collect(rules, [], []) });
    }
  }

  function isSheetNode(node) {
    return node.nodeName === "STYLE" || (node.nodeName === "LINK" && /\bstylesheet\b/i.test(node.rel));
  }

  // Our rules must come after WhatsApp's: move the element only when a sheet
  // has landed behind it.
  function place() {
    var parent = document.head || document.documentElement;
    var move = style.parentNode !== parent;
    for (var node = style.nextSibling; !move && node; node = node.nextSibling) move = isSheetNode(node);
    if (move) parent.appendChild(style);
  }

  function render() {
    if (current === "green" || !document.documentElement) return;
    if (!style) {
      style = document.createElement("style");
      style.setAttribute("data-wastaw", "tint");
    }
    var text = css();
    if (style.textContent !== text) style.textContent = text;
    place();
  }

  function refresh() {
    if (current === "green") return;
    scan();
    render();
  }

  // The document element and the head may not exist yet.
  function watch() {
    if (!observer) observer = new MutationObserver(changed);
    var root = document.documentElement;
    observer.observe(root || document, { childList: true });
    if (document.head) observer.observe(document.head, { childList: true });
  }

  function changed(records) {
    var relevant = false;
    records.forEach(function (record) {
      Array.prototype.forEach.call(record.addedNodes, function (node) {
        if (node === style) return;
        if (node.nodeName === "HTML" || node.nodeName === "HEAD") { watch(); relevant = true; }
        else if (node.nodeName === "STYLE" || node.nodeName === "LINK") relevant = true;
      });
      Array.prototype.forEach.call(record.removedNodes, function (node) {
        if (node === style || isSheetNode(node)) relevant = true;
      });
    });
    if (relevant) refresh();
  }

  // A <link> has no rules until it has loaded.
  document.addEventListener("load", function (event) {
    if (event.target && event.target.nodeName === "LINK") refresh();
  }, true);
  document.addEventListener("DOMContentLoaded", function () {
    if (current !== "green") { watch(); refresh(); }
  });

  window.__wastawTint = function (name) {
    var next = Object.prototype.hasOwnProperty.call(TINTS, name) ? name : "green";
    if (next === current) return;
    current = next;
    if (next === "green") {
      if (observer) observer.disconnect();
      if (style) style.remove();
      return;
    }
    watch();
    refresh();
  };
  window.__wastawTint(window.__WASTAW_TINT);
})();
