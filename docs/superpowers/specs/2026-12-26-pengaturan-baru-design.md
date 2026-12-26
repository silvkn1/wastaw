# Settings redesign

Approved on 26 December 2026 from a clickable prototype.

**Why.** Settings had 12 sections, one of them (Appearance) with 22 unrelated rows, a long
explanation under almost every row, no search, and nothing was kept until Save was pressed.

**Goals.** Eight sections grouped by what people want to do; search; changes are kept at once;
one place that says a restart is needed; short texts.

**Not goals.** No setting is removed, renamed in `settings.json` or given another default.
macOS-only and Linux-only rows stay and keep appearing only there. Element ids stay, since
`main.js`, `scenes.js`, `updates.js`, `smoke.rs` and the tests use them.

**Approaches.** (1) Regroup the existing markup and keep the ids (chosen: small risk, the
scripts keep working). (2) Generate the page from a description in JavaScript: tidier, but
rewrites every script and test. (3) Only add search: does not fix the mixed sections.

## Sections

In this order in `.settings-nav`. `sec-contas`, `sec-aparencia` and `sec-atualizacoes` keep their
ids because Rust clicks their links. Contas stays the section shown first.

| id | Title (pt key) | Rows, in groups |
|---|---|---|
| sec-geral | Geral | *Ao abrir e fechar*: autostart, start_minimized, close_to_tray, menu_bar_icon_row, menubar_only, hide_dock_icon. *Idioma e arquivos*: language, download dir, auto_extract_zips. *Backup*: export/import |
| sec-contas | Contas | accounts-list, add-row, macos-note, accounts-note. *Troca de conta*: account_tabs, startup_account, show_profile_picker, single_window_row, sleep_idle_hours |
| sec-aparencia | Aparência | Theme cards, tint swatches and style cards in one box, no heading. *Conversas*: zoom, send_animation, sidebar_resize, show_unread_counts. *Janela*: page_overlays, title_bar_row, icon |
| sec-notificacoes | Notificações | *Novas mensagens*: notifications, notification_sound, sound file, notification_volume, call_volume. *Quando avisar*: notify_when_focused, notify_active_chat, notify_when_locked, respect_muted. *Não perturbe*: quiet_hours, quiet_times_row. *Não apareceu?*: test-notification, windows-notifications, diagnostic-note |
| sec-seguranca | Privacidade e bloqueio | *Bloqueio do Wastaw*: lock-disabled / lock-enabled and the note. *Tela e mensagens*: block_capture, warn_sensitive |
| sec-ambientes | Ambientes e respostas | *Ambientes*, *Respostas salvas*, *Lembretes* with their notes and editors |
| sec-avancado | Avançado | *Atalhos*: both hotkeys, hint, Wayland note. *Rede*: proxy. *Compatibilidade*: rendering_row, hide_app_banner, suppress_web_notification_sounds. *Atividade desta sessão*: route-status, activity-recording, clear-activity, history. *Problemas*: the GitHub issues block |
| sec-atualizacoes | Sobre | as today |

Old hashes (`#sec-sistema`, `#sec-rede`, `#sec-atalhos`, `#sec-diagnostico`, `#sec-problemas`,
`#sec-paleta`) open the section that now holds their rows.

A section is a `.group` with an `h2.group-title`, one line of `.group-lead` text, then
`.subgroup` blocks (`h3` + `.boxed-list`). Rows sit in boxes with rounded corners, 60px high.

Rows that depend on another are hidden, not greyed, while that one is off: everything under
*Novas mensagens* except call_volume, and *Quando avisar*, on `notifications`; sound file and
notification_volume on `notification_sound`; the key field on its hotkey switch.
A row hidden this way keeps its value. Rows hidden for the platform stay hidden.

## Theme and style

`#theme` and `#glass` stay `<select>` elements (the smoke test drives `#glass`) but are visually
hidden, `tabindex=-1` and `aria-hidden`. Cards are `button[data-for][data-value]` with
`aria-pressed`; a click sets the select and dispatches `change`. Whatever changes the select
(load, a failed save) updates the cards. Theme cards show a small drawing of a chat.

## Saving

There is no Save button and no footer. The header has a `#note` live region.

* Any `change` in `.prefs` on a control that is part of the settings saves, through one listener.
  Accounts, scenes, replies, lock and activity controls keep their own commands.
* `collect()` reads the page's settings. `shown` is `collect()` right after `load()`. A save sends the
  stored settings with **only the fields that differ from `shown`** replaced, so an open page never
  undoes what the tray, a shortcut or another window changed. Nothing is saved before the first load.
* Saves run one after another. A save with no difference sends nothing.
* Success: note "Salvo ✓" for 1.5 s. Failure: the error in the note, then `load()`, so the page shows
  what is really stored.
* An incomplete proxy (mode on, host empty or port not 1–65535) is left out of the save and
  `#proxy_incomplete` explains why. Other settings still save.
* A recorded shortcut saves when recording ends.
* Back and Escape first blur the focused field, so a half-typed value is saved, and wait for
  the queue. They still ask "Voltar sem salvar?" while the proxy is incomplete or an open scene,
  reply or issue form was edited, and stay if the last save failed.
* On window focus the page reloads the settings, unless a save is running or a field of the page has focus.

## Restart

`get_settings` returns `restart_needed: bool`: true when a stored setting that is only read at
startup differs from its value at startup (`suppress_web_notification_sounds`, `hide_app_banner`,
`page_overlays`, `sidebar_resize`, `send_animation`, `show_profile_picker`, `rendering` on Linux,
`single_window` where supported, and the proxy against `proxy::in_use()`). Turning it back makes
it false. `#restart_bar` (role=status), fixed at the bottom of the content, shows
"Esta mudança vale depois de reabrir o Wastaw." and `#relaunch` "Reabrir agora". It replaces
`#proxy_restart` and every "Vale ao reiniciar" sentence.

## Search

`#settings_search` in the header. While it has text, every section is shown at once, rows that do
not match are hidden, and so are groups, leads, notes and sections with no match; section titles
become small headings. It matches the visible (translated) text of a row, its group heading and its
section title, ignoring case and accents. Rows hidden for another reason never appear. Hiding uses
a class of its own (`.no-match`), never the `hidden` attribute, so it cannot undo other code.
No match: "Nenhuma configuração encontrada." Escape clears the search first, then a
second Escape closes. Clicking a section clears it. Ctrl/Cmd+F focuses it.

## Texts

Portuguese is the key; every new or changed text is added in en, es, ar, id and tr, and unused
keys are removed. A row has a subtitle only when the title is not enough. Safety and privacy
statements keep their meaning: lock does not encrypt; capture blocking's limits; the sensitive-data
warning is only a warning; the backup excludes logins, chats and the password; replies are stored
unencrypted; a sleeping account gets no notifications; what the update check sends.
