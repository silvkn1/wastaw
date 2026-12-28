"use strict";
// The tutorial, what is new and the shortcut list (Settings → About). The tutorial
// opens by itself only while Rust says it is pending, which is for new users.
(function () {
  const invoke = window.__TAURI__.core.invoke;
  const $ = (id) => document.getElementById(id);
  const command = /Mac/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl";
  for (const key of document.querySelectorAll(".sheet code")) key.textContent = key.textContent.replace(/Ctrl/g, command);

  const tour = $("tutorial");
  const cards = [...tour.querySelectorAll(".tour-card")];
  let step = 0, automatic = false;

  const dot = (name, value) => document.querySelector(`input[name="${name}"][value="${value}"]`);
  const styles = [...tour.querySelectorAll("button[data-tour-glass]")];
  const showStyle = () => styles.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tourGlass === $("glass").value)));

  function go(to) {
    step = Math.max(0, Math.min(to, cards.length - 1));
    const last = step === cards.length - 1;
    cards.forEach((card, i) => (card.hidden = i !== step));
    tour.setAttribute("aria-labelledby", "tour_title_" + (step + 1));
    $("tour_step").textContent = t("{0} de {1}", [step + 1, cards.length]);
    $("tour_prev").hidden = step === 0;
    $("tour_skip").hidden = last;
    $("tour_next").hidden = last;
    $("tour_start").hidden = !last;
    // The last card shows the colour and style the settings hold.
    showStyle();
    const chosen = document.querySelector('input[name="tint"]:checked');
    if (last && chosen) dot("tour_tint", chosen.value).checked = true;
    $(last ? "tour_start" : "tour_next").focus();
  }

  function openTour() {
    if (tour.open) return;
    tour.showModal();
    go(0);
  }

  $("tour_next").addEventListener("click", () => go(step + 1));
  $("tour_prev").addEventListener("click", () => go(step - 1));
  for (const id of ["tour_skip", "tour_start"]) $(id).addEventListener("click", () => tour.close());
  // Colour and style are chosen through the controls of the settings page, which save them.
  for (const button of styles) button.addEventListener("click", () => {
    document.querySelector(`button[data-for="glass"][data-value="${button.dataset.tourGlass}"]`).click();
    showStyle();
  });
  tour.addEventListener("change", (event) => {
    if (event.target.name !== "tour_tint") return;
    const real = dot("tint", event.target.value);
    real.checked = true;
    real.dispatchEvent(new Event("change", { bubbles: true }));
  });
  // Every way out, Escape included.
  tour.addEventListener("close", async () => {
    if (!automatic) return;
    automatic = false;
    // Choices made on the last card are saved first: the window may close.
    const saved = await settle();
    try { await invoke("tutorial_done", { close: saved }); } catch (e) { return; }
    // It opened Settings by itself, so it leads back to the chat.
    if (saved && !$("back-to-chat").hidden) await invoke("close_app_panel");
  });

  function openShortcuts() {
    const shown = (id) => $(id).value.replace(/Cmd\/Ctrl|CmdOrCtrl/g, command);
    const toggle = $("hotkey_enabled").checked, blur = $("blur_hotkey_enabled").checked;
    $("key_toggle").textContent = shown("hotkey");
    $("key_blur").textContent = shown("blur_hotkey");
    $("key_toggle_row").hidden = !toggle;
    $("key_blur_row").hidden = !blur;
    $("key_global").hidden = !toggle && !blur;
    $("shortcuts").showModal();
  }

  $("show_tutorial").addEventListener("click", openTour);
  $("show_news").addEventListener("click", () => $("news").showModal());
  $("show_shortcuts").addEventListener("click", openShortcuts);
  $("news_close").addEventListener("click", () => $("news").close());
  $("shortcuts_close").addEventListener("click", () => $("shortcuts").close());

  invoke("tutorial_pending").then((pending) => {
    if (pending !== true) return;
    automatic = true;
    openTour();
  }).catch(() => {});
})();
