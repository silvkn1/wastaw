# Tema warna: rancangan

## Tujuan
Pemilik memilih satu dari enam warna untuk seluruh aplikasi. Hijau tetap bawaan. Warna berlaku langsung, di halaman Wastaw dan di halaman WhatsApp, dalam mode terang maupun gelap.

Berbeda dari **Warna akun**, yang menandai satu akun dan tidak berubah oleh fitur ini.

## Pilihan
Hijau, Biru, Ungu, Merah muda, Jingga, Abu-abu. Nama, warna, dan tampilan dirancang sendiri.

Letaknya di **Pengaturan → Tampilan**, tepat di bawah **Tema** (Sistem/Terang/Gelap): enam bulatan warna yang bisa dipilih dengan papan ketik.

## Yang ikut berubah
- Wastaw: tombol, sakelar, sorotan, dan lencana di Pengaturan, pemilih akun, dialog, layar kunci, palet cepat, panel blur, kontrol di header, dan pemberitahuan unduhan.
- WhatsApp: tombol utama, tautan, filter terpilih, penanda belum dibaca, dan gelembung pesan keluar.

## Yang sengaja tidak berubah
- Tema chat yang dipilih pengguna di WhatsApp. Tema itu tetap menang di chat-nya.
- Warna bermakna atau penanda orang: tanda berhasil, warna nama anggota grup, warna foto profil, akun bisnis.
- Warna peringatan dan galat Wastaw, ikon aplikasi, warna akun.

## Cara mewarnai WhatsApp
Diperiksa di web.whatsapp.com, 25 Des 2026, tanpa login. WhatsApp menaruh warnanya di variabel `--WDS-*`. Tema bawaannya adalah aturan CSS yang isinya `--WDS-accent: #1DAA61` (terang) atau `#21C063` (gelap); nama kelasnya acak dan berganti antarrilis. Tema chat pilihan pengguna memakai `var(...)` atau warna lain.

Skrip mencari aturan bawaan itu dari nilainya, lalu menambahkan aturan dengan pemilih dan `@media` yang sama tetapi warna pilihan. Jadi:
- nama kelas tidak ditulis di kode;
- tema chat pengguna tidak tersentuh;
- jika WhatsApp mengganti caranya, tidak ada aturan yang cocok dan halaman kembali hijau, tanpa kerusakan.

Pendekatan yang ditolak: menimpa `--WDS-*` pada semua elemen (menghapus tema chat pengguna), dan `filter: hue-rotate` (mengubah warna foto dan video).

## Aksesibilitas
Kontras minimum, diuji otomatis: teks putih dan teks `#0a0a0a` di atas aksen terang ≥ 3 dan ≥ 4,5; aksen gelap di atas `#161717` ≥ 4,5; teks tindakan di atas putih ≥ 4,5; teks pesan di atas gelembung ≥ 7.

## Privasi
Skrip hanya membaca lembar gaya halaman. Tidak membaca pesan, tidak mengirim apa pun. Satu permintaan baru yang mungkin terjadi: membaca ulang berkas CSS WhatsApp dari alamat yang sudah dimuat halaman, hanya bila browser menolak membacanya langsung. Bila warna hijau dipilih, skrip tidak memindai apa pun.
