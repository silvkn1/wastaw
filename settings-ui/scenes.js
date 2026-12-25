"use strict";
// Settings -> Scenes and Quick palette (saved replies and reminders). Changes
// are stored at once: read the settings, change modes or replies, write them
// back. The Save button and the unsaved-changes prompt are not involved.
(function () {
  const invoke = window.__TAURI__.core.invoke;
  const MAX_MODES = 12, MAX_REPLIES = 100, DAYS = [1, 2, 3, 4, 5, 6, 7];
  const DAY_NAMES = () => [t("Seg"), t("Ter"), t("Qua"), t("Qui"), t("Sex"), t("Sáb"), t("Dom")];
  const $ = (id) => document.getElementById(id);
  let modes = [], replies = [], reminders = [], active = null, drawn = "";
  let editingMode = null, editingReply = null, accountChecks = [];
  let queue = Promise.resolve(), refreshFailed = false;

  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(label, className, onClick) {
    const b = el("button", className, label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }
  function row(title, subtitle, controls) {
    const r = el("div", "row"), text = el("span", "row-text"), actions = el("div", "hotkey-row");
    text.append(el("span", "row-title", title), el("span", "row-subtitle one-line", subtitle));
    actions.append(...controls);
    r.append(text, actions);
    return r;
  }
  // Same shape the backend accepts: [a-z0-9-], at most 32 characters.
  function newId(prefix, list) {
    const base = prefix + Date.now().toString(36);
    let id = base;
    for (let n = 1; list.some((x) => x.id === id); n++) id = base + "-" + n;
    return id;
  }
  function summary(mode) {
    const names = DAY_NAMES();
    const parts = [mode.scheduled
      ? mode.days.map((d) => names[d - 1]).join(", ") + " " + mode.from + "–" + mode.to
      : t("Sem horário")];
    if (mode.blur) parts.push(t("Desfoque"));
    if (mode.lock) parts.push(t("Bloqueio"));
    if (mode.muted.length) parts.push(t("Contas silenciadas: {0}", [mode.muted.length]));
    return parts.join(" · ");
  }

  // `due` is in epoch seconds.
  const localTime = (due) => new Date(due * 1000).toLocaleString(I18n.locale(), { dateStyle: "short", timeStyle: "short" });

  function render(force) {
    const state = JSON.stringify([modes, replies, reminders, active]);
    if (!force && state === drawn) return;
    drawn = state;
    const use = (id) => (active === id
      ? el("span", "active-tag", t("Ativo"))
      : button(t("Usar agora"), "secondary", () => useMode(id)));
    $("modes-list").replaceChildren(
      row(t("Sem ambiente"), t("Notificações, desfoque e bloqueio seguem as suas configurações."), [use(null)]),
      ...modes.map((m) => row(m.name, summary(m), [
        use(m.id),
        button(t("Editar"), "secondary", () => openMode(m)),
        button(t("Excluir"), "secondary", () => removeMode(m)),
      ])));
    $("replies-list").replaceChildren(...replies.map((r) => row(r.title, r.text, [
      button(t("Editar"), "secondary", () => openReply(r)),
      button(t("Excluir"), "secondary", () => removeReply(r)),
    ])));
    $("reminders-list").replaceChildren(...reminders.map((r) => row(r.note || t("Responder à conversa"), r.account + " · " + localTime(r.due) + (r.shown ? " · " + t("já exibido") : ""), [
      button(t("Excluir"), "secondary", () => removeReminder(r)),
    ])));
    $("mode_add").disabled = modes.length >= MAX_MODES;
    $("reply_add").disabled = replies.length >= MAX_REPLIES;
  }

  async function refresh() {
    try {
      const [s, current, due] = await Promise.all([invoke("get_settings"), invoke("active_mode"), invoke("list_reminders")]);
      reminders = due || [];
      modes = s.modes || [];
      replies = s.replies || [];
      active = current || null;
      render();
      if (refreshFailed) $("modes-note").textContent = "";
      refreshFailed = false;
    } catch (e) {
      // A scene can lock the app: nothing to show until it is unlocked.
      if (String(e) === "locked") return;
      refreshFailed = true;
      $("modes-note").textContent = String(e);
    }
  }

  // One change at a time, each on top of what is stored now.
  function update(change) {
    const next = queue.then(async () => {
      const s = await invoke("get_settings");
      s.modes = s.modes || [];
      s.replies = s.replies || [];
      change(s);
      await invoke("set_settings", { settings: s });
      await refresh();
    });
    queue = next.catch(() => {});
    return next;
  }
  function upsert(list, item) {
    const at = list.findIndex((x) => x.id === item.id);
    if (at < 0) list.push(item); else list[at] = item;
  }

  async function useMode(id) {
    $("modes-note").textContent = "";
    try {
      await invoke("set_mode", { id });
      await refresh();
    } catch (e) { $("modes-note").textContent = String(e); }
  }

  async function openMode(mode) {
    let accounts = [];
    try { accounts = await invoke("list_accounts"); } catch (e) { $("modes-note").textContent = String(e); return; }
    editingMode = mode || { muted: [], blur: false, lock: false, scheduled: false, days: [1, 2, 3, 4, 5], from: "08:00", to: "17:00" };
    $("mode_name").value = editingMode.name || "";
    accountChecks = accounts.map((a) => {
      const box = el("input");
      box.type = "checkbox";
      box.checked = !editingMode.muted.includes(a.id);
      return [a, box];
    });
    $("mode_accounts").replaceChildren(...accountChecks.map(([a, box]) => {
      const label = el("label", "check");
      const dot = el("span", "account-dot");
      if (/^#[0-9a-f]{6}$/.test(a.color)) dot.style.background = a.color;
      label.append(box, dot, el("span", "", a.name));
      return label;
    }));
    $("mode_blur").checked = editingMode.blur;
    $("mode_lock").checked = editingMode.lock;
    $("mode_scheduled").checked = editingMode.scheduled;
    for (const d of DAYS) $("mode_day_" + d).checked = editingMode.days.includes(d);
    $("mode_from").value = editingMode.from;
    $("mode_to").value = editingMode.to;
    $("mode_schedule").hidden = !editingMode.scheduled;
    $("mode_error").textContent = "";
    $("mode_editor").hidden = false;
    $("mode_name").focus();
  }
  function closeMode() {
    $("mode_editor").hidden = true;
    editingMode = null;
  }

  async function saveMode(e) {
    e.preventDefault();
    if (!editingMode) return;
    const fail = (message) => { $("mode_error").textContent = message; };
    const mode = {
      id: editingMode.id || newId("s-", modes),
      name: $("mode_name").value.trim(),
      muted: accountChecks.filter(([, box]) => !box.checked).map(([a]) => a.id),
      blur: $("mode_blur").checked,
      lock: $("mode_lock").checked,
      scheduled: $("mode_scheduled").checked,
      days: DAYS.filter((d) => $("mode_day_" + d).checked),
      from: $("mode_from").value || "08:00",
      to: $("mode_to").value || "17:00",
    };
    if (!mode.name) return fail(t("Informe um nome."));
    if (mode.scheduled && !mode.days.length) return fail(t("Escolha pelo menos um dia."));
    if (mode.scheduled && mode.from === mode.to) return fail(t("O início e o fim precisam ser diferentes."));
    try {
      await update((s) => upsert(s.modes, mode));
      closeMode();
    } catch (err) { fail(String(err)); }
  }

  async function removeMode(mode) {
    if (!await Dlg.confirm(t("Esta ação não pode ser desfeita."), { title: t("Excluir o ambiente \"{0}\"?", [mode.name]), okLabel: t("Excluir"), danger: true })) return;
    try {
      await update((s) => { s.modes = s.modes.filter((m) => m.id !== mode.id); });
      if (editingMode && editingMode.id === mode.id) closeMode();
    } catch (e) { $("modes-note").textContent = String(e); }
  }

  function openReply(reply) {
    editingReply = reply || {};
    $("reply_title").value = editingReply.title || "";
    $("reply_text").value = editingReply.text || "";
    $("reply_error").textContent = "";
    $("reply_editor").hidden = false;
    $("reply_title").focus();
  }
  function closeReply() {
    $("reply_editor").hidden = true;
    $("reply_title").value = $("reply_text").value = "";
    editingReply = null;
  }

  async function saveReply(e) {
    e.preventDefault();
    if (!editingReply) return;
    const fail = (message) => { $("reply_error").textContent = message; };
    const reply = {
      id: editingReply.id || newId("r-", replies),
      title: $("reply_title").value.trim(),
      text: $("reply_text").value,
    };
    if (!reply.title) return fail(t("Informe um título."));
    if (!reply.text.trim()) return fail(t("Escreva o texto da resposta."));
    try {
      await update((s) => upsert(s.replies, reply));
      closeReply();
    } catch (err) { fail(String(err)); }
  }

  async function removeReply(reply) {
    if (!await Dlg.confirm(t("Esta ação não pode ser desfeita."), { title: t("Excluir a resposta \"{0}\"?", [reply.title]), okLabel: t("Excluir"), danger: true })) return;
    try {
      await update((s) => { s.replies = s.replies.filter((r) => r.id !== reply.id); });
      if (editingReply && editingReply.id === reply.id) closeReply();
    } catch (e) { $("replies-note").textContent = String(e); }
  }

  async function removeReminder(reminder) {
    if (!await Dlg.confirm(t("Esta ação não pode ser desfeita."), { title: t("Excluir o lembrete?"), okLabel: t("Excluir"), danger: true })) return;
    $("reminders-note").textContent = "";
    try {
      await invoke("delete_reminder", { id: reminder.id });
      await refresh();
    } catch (e) { $("reminders-note").textContent = String(e); }
  }

  $("mode_add").addEventListener("click", () => openMode(null));
  $("reply_add").addEventListener("click", () => openReply(null));
  $("mode_editor").addEventListener("submit", saveMode);
  $("reply_editor").addEventListener("submit", saveReply);
  $("mode_cancel").addEventListener("click", closeMode);
  $("reply_cancel").addEventListener("click", closeReply);
  $("mode_scheduled").addEventListener("change", () => { $("mode_schedule").hidden = !$("mode_scheduled").checked; });
  for (const [id, close] of [["mode_editor", closeMode], ["reply_editor", closeReply]]) {
    // Typing here is not an unsaved change of the page (panel.js).
    $(id).addEventListener("input", (e) => e.stopPropagation());
    // Escape leaves the editor, not the whole panel.
    $(id).addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } });
  }
  // A schedule, the palette or a restored backup can change things meanwhile.
  window.addEventListener("focus", refresh);
  window.addEventListener("whatrust:restored", refresh);
  window.addEventListener("i18n", () => render(true));
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
  refresh();
})();
