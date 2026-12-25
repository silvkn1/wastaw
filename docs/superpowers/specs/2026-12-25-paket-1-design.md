# Paket 1 (v0.8.1): rancangan

Status: disetujui untuk dikerjakan di branch `fitur/paket-1`. Push dan rilis menunggu izin terpisah.

## Tujuan

Orang yang memakai beberapa akun WhatsApp perlu tahu akun mana yang sedang terbuka, mengatur kapan akun mana boleh mengganggu, dan menulis balasan berulang lebih cepat, tanpa membuka isi obrolan ke orang di sekitarnya.

## Yang dibuat

1. **Warna akun.** Pemilik memilih satu warna bebas (`#rrggbb`) per akun. Warnanya tampil sebagai garis 3px di tepi jendela dan titik di daftar akun pada Pengaturan, header, dan palet cepat. Di Windows 11 bingkai jendela ikut berwarna.
   Tanpa pilihan, perilaku lama tetap: bingkai otomatis hanya jika akunnya lebih dari satu.
2. **Suasana.** Profil buatan pengguna: nama, akun yang dibisukan, blur, kunci, dan jadwal (hari, jam mulai, jam selesai; boleh melewati tengah malam).
   - Hanya satu suasana aktif pada satu waktu, atau tidak ada.
   - Pilihan manual bertahan sampai jadwal berikutnya mulai atau berakhir. Setelah aplikasi dibuka ulang, pilihan itu tetap berlaku selama jadwalnya belum berganti.
   - Akun baru boleh memberi notifikasi, kecuali dibisukan; pesan tidak hilang diam-diam.
   - Blur dari suasana tidak mengubah setelan blur pengguna. Pintasan blur tetap bisa mematikannya sampai suasana berganti.
   - "Kunci" mengunci aplikasi sekali saat suasana mulai, dan hanya bekerja jika kunci aplikasi sudah dipasang.
3. **Palet cepat.** `Ctrl+Shift+K` (`⌘+Shift+K`) atau menu jendela membuka satu kotak cari berisi balasan tersimpan, akun, dan suasana. Memilih balasan hanya mengisi kolom ketik. **Wastaw tidak pernah mengirimnya.**
4. **Notifikasi samar.** Pilihan baru, bawaannya mati. Saat terkunci, muncul "Ada pesan baru" tanpa nama akun, pengirim, isi, atau foto, paling sering sekali per 30 detik. Mengekliknya membuka layar kunci. Jam tenang, akun yang dimatikan, dan suasana tetap dipatuhi.
5. **Tautan Channel.** `whatsapp.com/channel/<kode>` dan `whatsapp://channel/<kode>` terbuka di dalam Wastaw lewat `https://web.whatsapp.com/accept?channel_invite_code=<kode>`, alamat yang dipakai halaman resmi WhatsApp sendiri (dicek 25 Desember 2026).

## Bukan tujuan

Kirim otomatis, kirim massal, balasan terjadwal, sinkronisasi balasan, variabel nama penerima, dan pengumpulan data.

## Data dan privasi

- Balasan dan suasana disimpan lokal di `settings.json`, tanpa enkripsi, dan ikut dalam cadangan yang dibuat pengguna. Halaman pengaturan menyarankan tidak menyimpan kata sandi atau data pribadi di balasan.
- Balasan diserahkan ke halaman WhatsApp Web hanya saat palet dibuka, dan ditolak saat aplikasi terkunci. Ini perilaku `palette.js`, bukan batas teknis: skrip lain di halaman itu bisa memanggil perintah yang sama selama aplikasi tidak terkunci.
- Log tidak memuat nama suasana, judul balasan, atau isinya.
- Judul balasan paling panjang 60 karakter, isi 2.000 karakter, paling banyak 100 balasan dan 12 suasana.

## Pendekatan

- **Dipilih: suasana dan balasan masuk `Settings`.** Cadangan, sanitasi, dan izin yang ada langsung berlaku. Harganya, `settings.json` memuat teks pengguna.
- Berkas JSON terpisah: lebih rapi, tetapi perlu perintah IPC, izin, dan format cadangan baru.
- Palet sebagai jendela lokal terpisah: balasan tidak pernah menyentuh halaman WhatsApp sampai dipilih, tetapi fokus dan penempatan jendelanya berbeda di tiga sistem operasi. Ditolak karena teks itu memang akan ditulis di WhatsApp.

Ide umumnya terinspirasi klien lain; seluruh kode, teks, dan tampilan ditulis sendiri.
