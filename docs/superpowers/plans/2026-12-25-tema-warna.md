# Tema warna: rencana

Rancangan: `docs/superpowers/specs/2026-12-25-tema-warna-design.md`. Branch `fitur/tema-warna` dari `fitur/paket-3`. Versi tetap 0.8.1.

## Batasan
- Tanpa dependensi baru. Komentar kode berbahasa Inggris, singkat, mengikuti gaya berkas.
- `send-animation.js`: jangan menggerakkan elemen per frame dari `requestAnimationFrame`, jangan menganimasikan `width`, `left`, atau `box-shadow`. Hanya nilai cadangan warna di `forecast` yang boleh berubah.
- Halaman WhatsApp tidak mendapat perintah baru. Tidak ada perubahan `capabilities/` atau `build.rs`.
- Nilai dari luar hanya dipakai setelah cocok dengan daftar enam nama.
- Kunci teks UI berbahasa Portugis, diterjemahkan ke en, es, ar, id, tr.
- JANGAN menjalankan `cargo build`/`cargo run`: `src-tauri/target/debug/wastaw.exe` dipakai pemilik. `cargo test --lib` dan `cargo clippy` boleh.

## Nama dan warna
Id: `green` (bawaan), `blue`, `purple`, `pink`, `orange`, `slate`. Kolom: aksen terang `light`, aksen gelap `dark`, `deep`, `action`, `soft`, `softDark`, `bubble`, `bubbleDark`, `dot`.

| id | light | dark | deep | action | soft | softDark | bubble | bubbleDark | dot |
|---|---|---|---|---|---|---|---|---|---|
| blue | 2f8ae5 | 55a7f7 | 164a80 | 1a66b5 | d6eaff | 12314f | d9ecff | 173f66 | 3d9bf5 |
| purple | a06be8 | b993f6 | 512d86 | 7440bd | eaddff | 352253 | ece1ff | 452b6e | a877f0 |
| pink | e05594 | f283b5 | 7f1d4b | b02a68 | ffdce9 | 4d1c33 | ffe1ec | 662543 | ea5f9d |
| orange | d9731a | f29a52 | 733905 | a04d08 | ffe5cf | 47270c | ffe8d4 | 5f3410 | ee8127 |
| slate | 768492 | a3afbc | 38434d | 4d5965 | e3e8ed | 2a323a | e5eaef | 37424d | 8594a3 |

`green` tidak punya baris: artinya tidak ada yang ditimpa (`#1daa61` / `#21c063`).

## Task 1: Setelan (Rust)
Berkas: buat `src/tint.rs`; ubah `src/{lib,settings,sessions,lock,integration,window}.rs`.

- [x] `tint::sanitize(&str) -> String`: enam id lolos, selain itu `green`. Uji termasuk `"Blue"`, `""`, `"red;}"`.
- [x] `Settings.tint: String`, bawaan `green`, disaring di `sanitized`. Berkas lama tanpa `tint` terbaca. Pastikan ikut dicadangkan dan dipulihkan bila `theme` ikut.
- [x] `tint::current()` dan `tint::apply(app, &str)` mengikuti pola `theme::apply` (tidak berbuat apa-apa bila sama): panggil `sessions::refresh_theme`, terapkan ke halaman kunci yang terbuka, lalu `integration::broadcast`. Panggil dari `settings::apply` tepat sebelum `theme::apply`.
- [x] Halaman lokal (`settings`, `shell-*`, `lock`, dialog) mendapat `document.documentElement.dataset.tint` di setiap tempat `dataset.theme` dipasang, dan lewat skrip awal supaya tidak berkedip hijau. Pembaruan tunda-kedip di `sessions.rs` (shell) memeriksa keduanya.
- [x] `BridgeState.tint: String`. `window.rs`: skrip awal `window.__WASTAW_TINT="<id>";` lalu `tint.js`, sebelum `integration.js`. Skrip awal dibuat dari nilai `tint::sanitize` dan punya uji.

## Task 2: Halaman WhatsApp
Berkas: buat `resources/tint.js`, `resources/tint.test.mjs`; ubah `resources/{integration,palette,privacy,sidebar-resize,bridge,send-animation}.js`.

- [x] `window.__wastawTint(name)`: terapkan nama; nama tak dikenal = `green`. Dipanggil saat awal dari `__WASTAW_TINT` dan dari `__whatrustState` dengan `next.tint`. Nama yang sama tidak bekerja dua kali. Hanya di `https://web.whatsapp.com`, bingkai utama.
- [x] Memasang `--wastaw-accent-light`, `--wastaw-accent-dark` di `<html>` lewat satu elemen `<style>` milik kita (menunggu `documentElement` bila belum ada). `green` menghapusnya.
- [x] Memindai `document.styleSheets`: kumpulkan aturan yang `--WDS-accent`-nya persis `#1daa61` atau `#21c063` (huruf besar/kecil bebas, juga di dalam `@media`/`@supports`/`@layer`). Keluarkan aturan bayangan dengan pemilih dan pembungkus yang sama. Terang atau gelap ditentukan oleh nilai hijaunya.
- [x] Hanya menimpa variabel yang memang dideklarasikan aturan itu, beserta pasangan `-RGB` (`r, g, b`):
  - `--WDS-accent`: light / dark
  - `--WDS-accent-deemphasized`, `--WDS-components-filter-surface-selected`: soft / softDark
  - `--WDS-accent-emphasized`: deep / soft
  - `--WDS-content-action-emphasized`: action / dark
  - `--WDS-content-external-link`: action / dark, hanya bila nilai aslinya hijau (`#1B8755` / `#21C063`)
  - `--WDS-persistent-activity-indicator`: dot / dot
  - `--WDS-persistent-always-branded`: light / dark
  - `--WDS-systems-bubble-surface-outgoing`: bubble / bubbleDark
  - `--WDS-components-message-bubble-state-layer-outgoing`: hanya terang, `rgba(light, .12)`
- [x] Lembar yang tidak bisa dibaca (`cssRules` melempar) diambil lewat `fetch(href)` hanya bila `href` berawalan `https://static.whatsapp.net/` atau `https://web.whatsapp.com/`, diurai dengan `new CSSStyleSheet().replace()`. Gagal = diam. Hasil disimpan per `href`.
- [x] Lembar baru setelah awal: `MutationObserver` pada `<head>` (childList), tunggu `load` pada `<link>`, pindai hanya lembar yang belum dipindai. Aturan bayangan harus tetap berada SETELAH lembar WhatsApp: pindahkan `<style>` kita ke akhir `<head>` atau pakai `!important`; pilih satu dan uji.
- [x] `green`: tidak ada pemindaian, tidak ada pengamat, `<style>` dilepas. Berganti biru → hijau → ungu benar.
- [x] Warna tertulis tetap di skrip dalam halaman memakai variabel: gelap `var(--wastaw-accent-dark,#21c063)`, terang `var(--wastaw-accent-light,#1daa61)`. Berlaku di `integration.js` (lencana, garis fokus), `palette.js`, `privacy.js` (termasuk sakelar `#1f9d3f`), `sidebar-resize.js`, `bridge.js` (pemberitahuan unduhan dan tombol akun).
- [x] `send-animation.js` `forecast`: warna cadangan membaca `--WDS-systems-bubble-surface-outgoing` dari `ics`, bila kosong nilai lama. Tidak ada perubahan lain.
- [x] Uji Node memakai tiruan `styleSheets` sederhana: hijau tak menyentuh apa pun; terang, gelap, dan `@media`; tema chat `var(--x4nsuzh)` dan `rgb(100, 144, 44)` tidak tersentuh; tautan biru `#0063CB` tidak tersentuh; `-RGB` benar; nama buruk = hijau; lembar menyusul; `fetch` ke host lain tidak pernah terjadi; kontras dari rancangan untuk setiap baris tabel.

## Task 3: Pengaturan dan halaman lokal
Berkas: buat `settings-ui/tints.css`; ubah `settings-ui/{index.html,shell.html,lock.html,main.js,style.css,lock.css,i18n.js}`.

- [x] `tints.css`: `:root[data-tint=blue]{--accent-light:#2f8ae5;--accent-dark:#55a7f7}` dan seterusnya. `style.css`, `lock.css`, `shell.html`: `--green`/`--accent` menjadi `var(--accent-light,#1daa61)` di blok terang dan `var(--accent-dark,#21c063)` di blok gelap. Muat `tints.css` di ketiga halaman. `dialog.css` memakai `var(--green,…)` untuk garis fokus.
- [x] Uji: nilai `tints.css` sama dengan tabel di `tint.js`.
- [x] Baris baru di bawah **Tema**, judul "Cor do tema", keterangan "Muda a cor do Wastaw e do WhatsApp. Um tema de conversa escolhido no WhatsApp continua valendo." `<div role="radiogroup">` berisi enam `<input type="radio" name="tint">` berbentuk bulatan warna, masing-masing dengan `aria-label` dan `title` terjemahan. Yang terpilih ditandai cincin, bukan hanya warna. Fokus papan ketik terlihat. Muat dalam jendela sempit (360 px) dan arah kanan-ke-kiri.
- [x] `main.js`: isi dari `s.tint`, simpan lewat `save` yang sama seperti `theme`, dan pasang `dataset.tint` langsung supaya terasa seketika.
- [x] Terjemahan id: "Warna tema"; "Mengubah warna Wastaw dan WhatsApp. Tema chat yang Anda pilih di WhatsApp tetap berlaku."; Hijau, Biru, Ungu, Merah muda, Jingga, Abu-abu.

## Task 4: Dokumen dan CI
- [x] `README.md`: satu baris di **Fitur**, dan satu baris di **Keterbatasan** (warna di WhatsApp bisa kembali hijau bila WhatsApp mengubah halamannya).
- [x] `docs/release-notes/v0.8.1.md`: lengkapi "Yang baru" dengan Paket 2, Paket 3, dan tema warna; perbarui "Perlu diketahui". Jangan mengarahkan orang ke whatRust.
- [x] `check.yml`: jalankan `tint.test.mjs`.

## Penerimaan
`cargo test --locked --lib`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo fmt --check`, dan `node --test settings-ui/*.test.mjs src-tauri/resources/*.test.mjs tests/*.test.js` lulus.

## Perubahan setelah tinjauan

- Lembar gaya yang isinya bertambah dipindai ulang; pembacaan ulang yang gagal dicoba lagi, paling banyak tiga kali.
- Simpan gagal: pilihan warna kembali ke nilai tersimpan.
- Uji aplikasi mensyaratkan aturan WhatsApp benar-benar terganti, dan hilang lagi saat kembali ke hijau.
- Cadangan warna untuk mesin tanpa `color-mix()`, dan aturan kontras tinggi untuk bulatan warna.
