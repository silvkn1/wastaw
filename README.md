<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="112" alt="Ikon Whatlas: huruf W putih di atas hijau tua, goresan terakhirnya kuning dan melesat naik">
</p>

<h1 align="center">Whatlas</h1>

<p align="center">Klien desktop ringan untuk WhatsApp Web, dengan animasi kirim ala iOS.</p>

> **Tidak resmi, tidak berafiliasi dengan WhatsApp atau Meta.**
> *Unofficial. Not affiliated with, endorsed by, or sponsored by WhatsApp or Meta.*

Whatlas membuka `web.whatsapp.com` yang resmi di webview bawaan sistem operasi, lalu menambahkan hal yang tidak dimiliki tab browser: ikon tray, notifikasi, beberapa akun sekaligus, dan kunci aplikasi. Dibuat dengan Rust dan [Tauri v2](https://tauri.app/).

Whatlas adalah fork dari **[whatRust](https://github.com/karem505/whatRust)** karya Karem ([@karem505](https://github.com/karem505)) dan para kontributornya. Hampir semua fitur di bawah ini adalah hasil kerja mereka. Lihat [Kredit](#kredit).

## Status

Whatlas masih tahap awal dan **belum punya rilis**. Untuk saat ini, aplikasi hanya bisa dijalankan dengan [build dari kode sumber](#build-dari-kode-sumber).

Whatlas baru dicoba di Windows 11. Kode untuk Linux dan macOS berasal dari whatRust dan belum dicoba lagi sejak menjadi Whatlas.

## Yang berbeda dari whatRust

- **Animasi kirim ala iOS.** Teks yang dikirim melayang dari kolom ketik, menyusut menjadi balon, lalu mendarat di posisi pesan yang sebenarnya. Efeknya hanya visual: isi pesan tidak disimpan dan tidak dikirim ke mana pun. Saat blur privasi aktif, teks yang melayang ikut buram. Animasi dilewati jika efek animasi dimatikan di sistem operasi. Matikan lewat **Pengaturan → Tampilan → Animasi kirim ala iOS**, lalu mulai ulang Whatlas.
- **Nama, ikon, dan identitas sendiri.** Data dan login Whatlas terpisah dari whatRust, jadi keduanya bisa terpasang bersamaan. Pintasan bawaannya sama (`Ctrl+Shift+W`), jadi ganti salah satunya.
- **Pengecekan pembaruan dimatikan** sampai Whatlas punya rilis sendiri.

## Fitur

**Akun dan jendela**
- Beberapa akun WhatsApp sekaligus, masing-masing dengan login terpisah. `Ctrl+1` sampai `Ctrl+9` untuk berpindah akun. Di macOS perlu versi 14 atau lebih baru.
- Akun yang lama tidak dibuka bisa ditidurkan untuk menghemat memori. Selama tidur, akun itu tidak menerima notifikasi.
- Login tersimpan, jadi kode QR cukup dipindai sekali.
- Ikon tray dengan penanda pesan belum dibaca. Menutup jendela tidak menghentikan aplikasi, kecuali diubah di Pengaturan.
- Pintasan global untuk menampilkan atau menyembunyikan jendela.

**Privasi**
- Blur privasi untuk pesan, pratinjau, media, foto, atau nama. Buka panelnya dengan `Ctrl+Shift+P`.
- Kunci aplikasi dengan kata sandi, atau dengan Windows Hello, Touch ID, dan polkit di Linux.

**Notifikasi**
- Notifikasi bawaan sistem, dengan volume pesan dan panggilan yang diatur terpisah.
- Jam "Jangan ganggu".

**Lainnya**
- Tarik dan lepas berkas ke obrolan, tempel gambar dari clipboard, dan pilih folder unduhan sendiri.
- Proxy SOCKS5 atau HTTP, tanpa nama pengguna dan kata sandi. Di macOS perlu versi 14 atau lebih baru.
- Cadangan pengaturan ke berkas JSON, tanpa login, obrolan, atau kata sandi kunci.
- Antarmuka dalam bahasa Indonesia, Inggris, Spanyol, Arab, Turki, dan Portugis (Brasil). Panel blur dan beberapa kontrol di halaman WhatsApp baru tersedia dalam bahasa Inggris, Turki, dan Portugis.

Whatlas tidak punya fitur kirim massal atau otomasi pesan.

## Build dari kode sumber

Yang dibutuhkan:

| Sistem | Kebutuhan |
|---|---|
| Semua | [Rust](https://rustup.rs/) 1.90 atau lebih baru, dan Tauri CLI |
| Windows 10/11 | Visual Studio C++ Build Tools dan WebView2 (sudah ada di Windows 11) |
| Linux | WebKitGTK 2.46.1 atau lebih baru, dan paket di [CONTRIBUTING.md](CONTRIBUTING.md#building) |
| macOS 12.1+ | Xcode Command Line Tools |

```bash
git clone https://github.com/silvkn1/whatlas.git
cd whatlas
cargo install tauri-cli --version "^2.0" --locked

cargo tauri dev      # jalankan untuk pengembangan
cargo tauri build    # buat installer untuk sistem ini
```

Installer hasil build tidak ditandatangani, jadi Windows SmartScreen atau macOS bisa menampilkan peringatan.

## Mulai memakai

1. Buka Whatlas dan tunggu kode QR muncul.
2. Di ponsel, buka **WhatsApp → Perangkat Tertaut → Tautkan Perangkat**, lalu pindai kodenya.
3. Untuk menambah akun, buka **Pengaturan → Akun**.

## Privasi dan keamanan

- **Tidak ada telemetri.** Whatlas tidak mengumpulkan data. Obrolan berjalan antara halaman WhatsApp Web dan server WhatsApp.
- **Permintaan ke GitHub.** Tab **Pengaturan → Masalah** mengambil daftar issue dari `api.github.com`, hanya setelah Anda memuat ulang daftarnya di sana. Selain itu Whatlas tidak menghubungi server lain atas kemauannya sendiri.
- **Penyimpanan.** Pengaturan, log, dan sesi login disimpan di komputer Anda. Log tidak memuat isi pesan.
- **Batas kunci aplikasi.** Kunci hanya membatasi siapa yang bisa membuka jendela Whatlas, dan **tidak mengenkripsi data di disk**. Untuk itu, gunakan BitLocker, FileVault, atau LUKS.
- **Risiko klien tidak resmi.** WhatsApp yang menentukan aturan dan peninjauan akun. Whatlas tidak bisa menjamin atau memengaruhi keputusannya.

## Keterbatasan

- WhatsApp bisa mengubah halamannya kapan saja. Animasi, blur privasi, dan kontrol tambahan bisa berhenti bekerja sampai Whatlas disesuaikan. Jangan jadikan blur satu-satunya pelindung saat berbagi layar.
- Panggilan suara dan video tidak berfungsi di Linux. Pesan suara tetap bisa.
- Di Wayland, pintasan global tidak berfungsi. Pasang perintah `whatlas --toggle` pada pintasan sistem sebagai gantinya.
- Di Windows, ikon tray tidak menampilkan angka. Jumlah obrolan belum dibaca ada di tooltip-nya dan di tombol taskbar.

## Berkontribusi

Laporan bug dan perbaikan diterima lewat [issue](https://github.com/silvkn1/whatlas/issues). Langkah build dan pemeriksaan yang harus lolos ada di [CONTRIBUTING.md](CONTRIBUTING.md) (bahasa Inggris). Tutupi obrolan, nama, dan nomor telepon sebelum mengirim tangkapan layar.

Laporkan masalah Whatlas di repo ini, bukan ke whatRust.

## Kredit

- **[whatRust](https://github.com/karem505/whatRust)**, hak cipta © 2026 Karem, lisensi MIT. Whatlas dibangun dari versi 0.7.2, dan riwayat commit para kontributornya tetap disimpan di repo ini. Jika Whatlas berguna, pertimbangkan untuk [mendukung pembuat whatRust](https://github.com/sponsors/karem505).
- **[Tauri](https://tauri.app/)**, kerangka aplikasinya. Templat installer Windows juga berasal dari Tauri ([rincian](src-tauri/windows/README.md)).
- **[Lucide](https://lucide.dev/)**, ikon roda gigi pengaturan, lisensi ISC.

Whatlas adalah proyek terpisah. Pembuat whatRust tidak terlibat di dalamnya dan tidak bertanggung jawab atasnya.

## Penafian

Whatlas adalah proyek independen. Tidak resmi, tidak berafiliasi dengan, didukung, atau disponsori oleh WhatsApp LLC maupun Meta Platforms, Inc. "WhatsApp" adalah merek dagang pemiliknya dan disebut di sini hanya untuk menjelaskan layanan yang dibuka aplikasi ini.

Perangkat lunak ini disediakan apa adanya, tanpa jaminan, sesuai lisensinya.

## Lisensi

[MIT](LICENSE), dengan hak cipta pembuat asli tetap dipertahankan.
