"use strict";
// Settings search: while there is text, every section is shown and only the
// matching rows stay. It hides with a class of its own (.no-match), never the
// `hidden` attribute, so it cannot undo what other code hid.
(function () {
  const input = document.getElementById("settings_search");
  const prefs = document.querySelector(".prefs");
  const layout = document.querySelector(".settings-layout");
  const head = document.getElementById("search_head");
  const empty = document.getElementById("search_empty");
  const UNITS = ".row,.account-row,.add-row,.group-actions,[data-search]";
  const NOTES = ".group-note,.hotkey-hint";
  const DIALOG = ".dlg-backdrop,dialog[open],.account-actions[data-open=true]";

  // Case and accents do not matter.
  const fold = (s) => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
  const elsewhere = (el) => el.hidden || el.getAttribute("data-off") !== null;

  // The text a row shows, already translated (i18n.js).
  function text(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1 || elsewhere(node)) return "";
    if (node.tagName === "SELECT") {
      const chosen = [...node.options].find((o) => o.value === node.value);
      return chosen ? chosen.textContent : "";
    }
    return (node.getAttribute("placeholder") || "") + " " + [...node.childNodes].map(text).join(" ");
  }

  // Hidden for the platform, a switch or the lock: never a result. The section
  // itself is hidden only because another one is shown.
  function available(el, section) {
    for (; el && el !== section; el = el.parentElement) {
      if (elsewhere(el)) return false;
    }
    return true;
  }

  // Not the parts of a form, nor of another unit.
  const whole = (el) => !el.closest("form") && !el.parentElement.closest(UNITS);

  function rows(group) {
    const found = group.matches(UNITS) ? [group] : [...group.querySelectorAll(UNITS)];
    return found.filter(whole);
  }

  const editing = (el) => [...el.querySelectorAll("form")].some((form) => !form.hidden);

  // The switches and lists a row depends on: data-needs hides it while one is
  // off (main.js), data-follows names what else brings it up.
  function controllers(row, section) {
    const ids = [];
    for (let el = row; el && el !== section; el = el.parentElement) {
      const named = (el.getAttribute("data-needs") || "") + " " + (el.getAttribute("data-follows") || "");
      ids.push(...named.split(" ").filter(Boolean));
    }
    return ids;
  }

  function show(el, on) {
    if (el.hidden === on) el.hidden = !on;
  }

  function apply() {
    const query = fold(input.value);
    prefs.classList.toggle("searching", !!query);
    layout.classList.toggle("searching", !!query);
    show(head, !!query);
    if (!query) {
      for (const el of prefs.querySelectorAll(".no-match")) el.classList.remove("no-match");
      show(empty, false);
      return;
    }
    const has = (s) => fold(s).includes(query);
    // First what the text itself matches: a whole group by its heading, its
    // section title or a note; otherwise row by row.
    const hits = new Set();
    const groups = [];
    for (const section of prefs.querySelectorAll(".prefs>.group")) {
      const title = has(section.querySelector(".group-title").textContent);
      for (const group of section.querySelectorAll(".subgroup")) {
        const all = available(group, section) && (title
          || has(group.querySelector("h3")?.textContent || "")
          || [...group.querySelectorAll(NOTES)].some((note) => whole(note) && available(note, section) && has(text(note))));
        for (const row of rows(group)) {
          if (available(row, section) && (all || has(text(row)))) hits.add(row);
        }
        groups.push({ section, group, all });
      }
    }
    // Then the rows that follow a matching one, and whatever holds an open form.
    const matched = (id) => hits.has(document.getElementById(id)?.closest(".row"));
    const found = new Set();
    for (const { section, group, all } of groups) {
      const open = editing(group);
      let shown = all || open;
      for (const row of rows(group)) {
        const match = hits.has(row) || editing(row)
          || (available(row, section) && controllers(row, section).some(matched));
        row.classList.toggle("no-match", !match);
        shown = shown || match;
      }
      // No empty boxes.
      for (const list of group.querySelectorAll(".boxed-list")) {
        if (!whole(list)) continue;
        const units = list.querySelectorAll(UNITS);
        list.classList.toggle("no-match", units.length > 0 && [...units].every((unit) => unit.classList.contains("no-match")));
      }
      group.classList.toggle("no-match", !shown);
      if (shown) found.add(section);
    }
    for (const section of prefs.querySelectorAll(".prefs>.group")) section.classList.toggle("no-match", !found.has(section));
    show(empty, !found.size);
  }

  function clear() {
    input.value = "";
    apply();
  }

  input.addEventListener("input", () => {
    apply();
    prefs.scrollTop = 0;
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "f") {
      e.preventDefault();
      if (document.querySelector(DIALOG)) return;
      input.focus();
      input.select();
      return;
    }
    // Escape clears the search first; panel.js closes on the next one.
    if (e.key === "Escape" && input.value && !e.defaultPrevented && !document.querySelector(DIALOG)) {
      e.preventDefault();
      clear();
    }
  });
  prefs.addEventListener("change", () => { if (input.value) apply(); });
  // Rows are drawn and hidden later too: accounts, scenes, activity, the lock.
  if (typeof MutationObserver === "function") {
    new MutationObserver(() => { if (input.value) apply(); })
      .observe(prefs, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "data-off"] });
  }

  window.SettingsSearch = { clear };
})();
