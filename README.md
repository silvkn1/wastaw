<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" alt="Ikon Wastaw: huruf W putih di atas hijau tua, goresan terakhirnya kuning dan melesat naik">
</p>

<h1 align="center">Wastaw</h1>

<p align="center">Klien desktop ringan untuk WhatsApp Web, dengan animasi kirim ala iOS, tab akun, dan gaya kaca.</p>

<p align="center">
  <a href="https://github.com/silvkn1/wastaw/releases/latest"><img src="https://img.shields.io/github/v/release/silvkn1/wastaw?label=rilis&color=1daa61" alt="Rilis terbaru"></a>
  <a href="https://github.com/silvkn1/wastaw/actions/workflows/check.yml"><img src="https://github.com/silvkn1/wastaw/actions/workflows/check.yml/badge.svg?branch=whatlas" alt="Hasil uji otomatis"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/lisensi-MIT-1daa61" alt="Lisensi MIT"></a>
</p>

<p align="center">
  <b><a href="https://github.com/silvkn1/wastaw/releases/latest">Unduh</a></b> ·
  <a href="#sekilas">Sekilas</a> ·
  <a href="#fitur">Fitur</a> ·
  <a href="#mulai-memakai">Mulai memakai</a> ·
  <a href="#privasi-dan-keamanan">Privasi</a>
</p>

<p align="center">
  <img src="docs/media/kirim.webp" width="860" alt="Animasi: teks yang diketik melayang dari kolom ketik, menyusut menjadi balon, lalu mendarat di posisi pesannya">
</p>

> **Tidak resmi, tidak berafiliasi dengan WhatsApp atau Meta.**
> *Unofficial. Not affiliated with, endorsed by, or sponsored by WhatsApp or Meta.*

Wastaw membuka `web.whatsapp.com` yang resmi di webview bawaan sistem operasi, lalu menambahkan hal yang tidak dimiliki tab browser: ikon tray, notifikasi, beberapa akun sekaligus, dan kunci aplikasi. Dibuat dengan Rust dan [Tauri v2](https://tauri.app/).

Wastaw adalah fork dari **[whatRust](https://github.com/karem505/whatRust)** karya Karem ([@karem505](https://github.com/karem505)) dan para kontributornya. Sebagian besar fitur di bagian [Fitur](#fitur) adalah hasil kerja mereka. Lihat [Kredit](#kredit).

## Sekilas

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/kaca.webp" alt="Animasi: pesan digulir di belakang panel tembus pandang dengan blur">
      <p><b>Gaya kaca.</b> Pesan terlihat buram saat lewat di belakang panel. Terinspirasi Liquid Glass di Apple iOS, tidak berafiliasi dengan Apple.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/tab.webp" alt="Animasi: berpindah dari akun Pribadi ke akun Kerja lewat tab di atas jendela">
      <p><b>Tab akun.</b> Semua akun ada di atas jendela, lengkap dengan jumlah chat yang belum dibaca.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/palet.webp" alt="Animasi: palet cepat dibuka, kata alamat diketik, lalu balasan tersimpan masuk ke kolom ketik">
      <p><b>Palet cepat.</b> <code>Ctrl+Shift+K</code> untuk mencari balasan, akun, dan suasana. Balasan hanya diisikan; Anda yang mengirim.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/pengaturan.webp" alt="Animasi: warna tema dan gaya kaca dipilih di Pengaturan, lalu kata suara dicari">
      <p><b>Pengaturan yang mudah dicari.</b> Enam warna tema, dan setiap perubahan langsung tersimpan.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/blur.webp" alt="Pesan, nama, dan pratinjau chat diburamkan">
      <p><b>Blur privasi.</b> Pilih sendiri yang diburamkan: pesan, pratinjau, media, foto, atau nama.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/sensitif.webp" alt="Peringatan Ini mirip NIK muncul di atas kolom ketik sebelum pesan terkirim">
      <p><b>Peringatan data sensitif.</b> Jika dinyalakan, teks yang mirip NIK, NPWP, atau nomor kartu ditahan sekali sebelum terkirim.</p>
    </td>
  </tr>
</table>

<sub>Direkam dari halaman chat tiruan dengan data karangan. Tab, Pengaturan, palet, dan efeknya memakai kode Wastaw yang asli. Tampilan WhatsApp sebenarnya bisa berbeda.</sub>

## Status

Wastaw masih tahap awal. Semua rilis ada di halaman [Releases](https://github.com/silvkn1/wastaw/releases).

Wastaw baru dicoba di Windows 11. Versi Linux dan macOS dibuat dan diuji otomatis, tetapi belum dicoba di perangkat sungguhan sejak menjadi Wastaw.

## Memasang

Unduh berkas untuk sistem Anda dari [rilis terbaru](https://github.com/silvkn1/wastaw/releases/latest):

| Sistem | Berkas |
|---|---|
| Windows 10/11 | `x64-setup.exe`, atau `arm64-setup.exe` untuk Windows ARM |
| Windows tanpa internet | `x64-setup-offline.exe`, jauh lebih besar karena membawa WebView2 |
| Linux | `.deb`, `.rpm`, atau `.AppImage` |
| macOS 12.1+ | `.dmg` |

Installer belum ditandatangani, jadi Windows SmartScreen atau macOS bisa menampilkan peringatan. Setiap rilis menyertakan `SHA256SUMS` untuk mencocokkan berkas yang Anda unduh.

Di Windows, installer mendaftarkan Wastaw sebagai pembuka tautan `whatsapp://`, dan bisa menggantikan aplikasi lain yang memakainya.

## Yang berbeda dari whatRust

- **Animasi kirim ala iOS.** Teks yang dikirim melayang dari kolom ketik, menyusut menjadi balon, lalu mendarat di posisi pesan yang sebenarnya. Efeknya hanya visual: isi pesan tidak disimpan dan tidak dikirim ke mana pun. Saat blur privasi aktif, teks yang melayang ikut buram. Animasi dilewati jika efek animasi dimatikan di sistem operasi. Matikan lewat **Pengaturan → Tampilan → Animasi kirim gaya iOS**, lalu mulai ulang Wastaw.
- **Warna akun dan suasana.** Beri warna bebas pada setiap akun, lalu buat suasana seperti "Kerja" atau "Malam" yang menentukan akun mana yang boleh memberi notifikasi, kapan layar diblur, dan kapan aplikasi dikunci. Suasana bisa berganti sendiri menurut hari dan jam.
- **Palet cepat.** `Ctrl+Shift+K` membuka satu kotak cari untuk balasan tersimpan, akun, dan suasana. Balasan hanya diisikan ke kolom ketik; Anda sendiri yang mengirimnya. Dari kotak yang sama Anda bisa membuat pengingat untuk membalas nanti.
- **Peringatan data sensitif.** Jika dinyalakan, teks yang mirip NIK, NPWP, nomor kartu, atau nomor rekening ditahan sekali sebelum terkirim. Ini pengingat, bukan pencegahan: Anda tetap bisa mengirimnya, dan tidak semua bentuk nomor dikenali.
- **Nama, ikon, dan identitas sendiri.** Data dan login Wastaw terpisah dari whatRust, jadi keduanya bisa terpasang bersamaan. Pintasan bawaannya sama (`Ctrl+Shift+W`), jadi ganti salah satunya.
- **Pembaruan dari repo ini.** Wastaw hanya mencari dan mengunduh versi baru dari rilisnya sendiri. Pemasangan otomatis mati sampai Anda menyalakannya.

## Fitur

**Akun dan jendela**
- Beberapa akun WhatsApp sekaligus, masing-masing dengan login terpisah. `Ctrl+1` sampai `Ctrl+9` untuk berpindah akun. Di macOS perlu versi 14 atau lebih baru.
- Tab akun: jika ada dua akun atau lebih, semuanya tampil di bagian atas jendela beserta jumlah chat yang belum dibaca. Bisa dimatikan di **Pengaturan → Akun**. Di Linux dan macOS perlu mode satu jendela.
- Akun yang lama tidak dibuka bisa ditidurkan untuk menghemat memori. Selama tidur, akun itu tidak menerima notifikasi. Akun penting bisa dikecualikan.
- Mode Ringan mematikan gaya kaca dan animasi chat, selalu atau hanya saat memakai baterai (Windows). Pilih di **Pengaturan → Tampilan**.
- Login tersimpan, jadi kode QR cukup dipindai sekali.
- Ikon tray dengan penanda pesan belum dibaca. Menutup jendela tidak menghentikan aplikasi, kecuali diubah di Pengaturan.
- Titik mengetik ala iOS: balon tiga titik muncul saat lawan bicara mengetik, lalu membesar menjadi pesannya.
- Mode fokus: tombol **Fokus** di bilah tab atau `Ctrl+Shift+F` menyembunyikan daftar chat sampai ditekan lagi.
- Pintasan global untuk menampilkan atau menyembunyikan jendela.
- Warna tema untuk Wastaw dan WhatsApp: Hijau (bawaan), Biru, Ungu, Merah muda, Jingga, atau Abu-abu. Pilih di **Pengaturan → Tampilan**.
- Gaya kaca: panel tembus pandang dengan blur, dan pesan terlihat buram saat lewat di belakang bagian atas chat dan kolom ketik. Aktifkan di **Pengaturan → Tampilan → Gaya**.

**Privasi**
- Blur privasi untuk pesan, pratinjau, media, foto, atau nama. Buka panelnya dengan `Ctrl+Shift+P`, atau dengan tombol Privasi di bilah tab akun.
- Kunci aplikasi dengan kata sandi, atau dengan Windows Hello, Touch ID, dan polkit di Linux.
- Pilihan untuk menyembunyikan atau mengosongkan jendela Wastaw di tangkapan layar, rekaman, dan berbagi layar. Notifikasi tetap terlihat. Tidak didukung di Linux, dan alat tangkap layar baru di macOS mungkin mengabaikannya.

**Notifikasi**
- Notifikasi bawaan sistem, dengan volume pesan dan panggilan yang diatur terpisah.
- Jam "Jangan ganggu", dan jeda notifikasi dari ikon tray.
- Pilihan untuk tetap diberi tahu "Ada pesan baru" saat aplikasi terkunci, tanpa nama atau isi pesan.

**Lainnya**
- Tautan grup, nomor, dan Channel WhatsApp terbuka di dalam Wastaw.
- Tarik dan lepas berkas ke obrolan, tempel gambar dari clipboard, dan pilih folder unduhan sendiri, juga per akun.
- Pratinjau gambar, PDF, dan berkas teks yang baru diunduh (Windows dan macOS), di jendela terpisah yang tidak bisa memanggil perintah Wastaw atau membuka alamat lain.
- Proxy SOCKS5 atau HTTP, tanpa nama pengguna dan kata sandi. Di macOS perlu versi 14 atau lebih baru.
- Cadangan pengaturan ke berkas JSON, tanpa login, obrolan, atau kata sandi kunci.
- Antarmuka dalam bahasa Indonesia, Inggris, Spanyol, Arab, Turki, dan Portugis (Brasil).

Wastaw tidak punya fitur kirim massal atau otomasi pesan.

## Build dari kode sumber

Yang dibutuhkan:

| Sistem | Kebutuhan |
|---|---|
| Semua | [Rust](https://rustup.rs/) 1.90 atau lebih baru, dan Tauri CLI |
| Windows 10/11 | Visual Studio C++ Build Tools dan WebView2 (sudah ada di Windows 11) |
| Linux | WebKitGTK 2.46.1 atau lebih baru, dan paket di [CONTRIBUTING.md](CONTRIBUTING.md#building) |
| macOS 12.1+ | Xcode Command Line Tools |

```bash
git clone https://github.com/silvkn1/wastaw.git
cd wastaw
cargo install tauri-cli --version "^2.0" --locked

cargo tauri dev      # jalankan untuk pengembangan
cargo tauri build    # buat installer untuk sistem ini
```

Installer hasil build sendiri juga tidak ditandatangani.

## Mulai memakai

1. Buka Wastaw dan tunggu kode QR muncul.
2. Di ponsel, buka **WhatsApp → Perangkat Tertaut → Tautkan Perangkat**, lalu pindai kodenya.
3. Untuk menambah akun, buka **Pengaturan → Akun**.

## Privasi dan keamanan

- **Tidak ada telemetri.** Wastaw tidak mengumpulkan data. Obrolan berjalan antara halaman WhatsApp Web dan server WhatsApp.
- **Permintaan ke GitHub.** Wastaw menanyakan versi terbaru ke `api.github.com` sekitar satu menit setelah dibuka dan setiap enam jam. Matikan lewat **Pengaturan → Tentang → Cek pembaruan otomatis**. Pembaruan diunduh dari `github.com`. Bagian **Pengaturan → Lanjutan → Masalah** mengambil daftar issue, hanya setelah Anda memuat ulang daftarnya di sana. Selain itu Wastaw tidak menghubungi server lain atas kemauannya sendiri.
- **Penyimpanan.** Pengaturan, log, dan sesi login disimpan di komputer Anda. Log tidak memuat isi pesan.
- **Balasan tersimpan** ada di `settings.json` dan berkas cadangan, tanpa enkripsi. Jangan simpan kata sandi atau data pribadi di sana. Halaman WhatsApp Web menerima balasan saat Anda membuka palet cepat.
- **Pengingat** menyimpan catatan yang Anda tulis di `reminders.json`, tanpa enkripsi, sampai sehari setelah pengingatnya muncul. Wastaw tidak membaca nama atau isi obrolan untuk membuatnya.
- **Peringatan data sensitif** memeriksa teks di halaman saja. Teksnya tidak disimpan, dicatat, atau dikirim ke mana pun oleh Wastaw.
- **Batas kunci aplikasi.** Kunci hanya membatasi siapa yang bisa membuka jendela Wastaw, dan **tidak mengenkripsi data di disk**. Untuk itu, gunakan BitLocker, FileVault, atau LUKS.
- **Risiko klien tidak resmi.** WhatsApp yang menentukan aturan dan peninjauan akun. Wastaw tidak bisa menjamin atau memengaruhi keputusannya.

## Keterbatasan

- WhatsApp bisa mengubah halamannya kapan saja. Animasi, blur privasi, dan kontrol tambahan bisa berhenti bekerja sampai Wastaw disesuaikan. Jangan jadikan blur satu-satunya pelindung saat berbagi layar.
- Warna tema di WhatsApp bisa kembali hijau jika WhatsApp mengubah halamannya. Tema chat yang Anda pilih di WhatsApp tetap berlaku.
- Gaya kaca memakai kartu grafis lebih berat. Jika tata letak WhatsApp tidak cocok, pesan tidak lewat di belakang panel; pembiasan di pinggir panel hanya ada di Windows.
- Panggilan suara dan video tidak berfungsi di Linux. Pesan suara tetap bisa.
- Di Wayland, pintasan global tidak berfungsi. Pasang perintah `wastaw --toggle` pada pintasan sistem sebagai gantinya.
- Di Windows, ikon tray tidak menampilkan angka. Jumlah obrolan belum dibaca ada di tooltip-nya dan di tombol taskbar.

## Berkontribusi

Laporan bug dan perbaikan diterima lewat [issue](https://github.com/silvkn1/wastaw/issues). Langkah build dan pemeriksaan yang harus lolos ada di [CONTRIBUTING.md](CONTRIBUTING.md) (bahasa Inggris). Tutupi obrolan, nama, dan nomor telepon sebelum mengirim tangkapan layar.

Laporkan masalah Wastaw di repo ini, bukan ke whatRust.

## Kredit

- **[whatRust](https://github.com/karem505/whatRust)**, hak cipta © 2026 Karem, lisensi MIT. Wastaw dibangun dari versi 0.7.2, dan riwayat commit para kontributornya tetap disimpan di repo ini. Jika Wastaw berguna, pertimbangkan untuk [mendukung pembuat whatRust](https://github.com/sponsors/karem505).
- **[Tauri](https://tauri.app/)**, kerangka aplikasinya. Templat installer Windows juga berasal dari Tauri ([rincian](src-tauri/windows/README.md)).
- **[Lucide](https://lucide.dev/)**, ikon roda gigi pengaturan, lisensi ISC.

Wastaw adalah proyek terpisah. Pembuat whatRust tidak terlibat di dalamnya dan tidak bertanggung jawab atasnya.

## Penafian

Wastaw adalah proyek independen. Tidak resmi, tidak berafiliasi dengan, didukung, atau disponsori oleh WhatsApp LLC maupun Meta Platforms, Inc. "WhatsApp" adalah merek dagang pemiliknya dan disebut di sini hanya untuk menjelaskan layanan yang dibuka aplikasi ini.

Perangkat lunak ini disediakan apa adanya, tanpa jaminan, sesuai lisensinya.

## Lisensi

[MIT](LICENSE), dengan hak cipta pembuat asli tetap dipertahankan.
