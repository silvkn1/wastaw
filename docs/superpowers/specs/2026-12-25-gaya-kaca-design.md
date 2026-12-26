# Gaya kaca: rancangan

## Tujuan
Pilihan **Gaya: Biasa / Kaca** di **Pengaturan → Tampilan**, di bawah **Warna tema**. Bawaannya Biasa. Kaca berlaku langsung, digabung dengan keenam warna, terang dan gelap. Contoh yang disetujui pemilik: panel tembus pandang di atas latar gradasi, pesan blur saat lewat di belakang bagian atas chat dan kolom ketik, pinggir panel berkilau dan membelokkan gambar.

Rancangan dan namanya sendiri; tidak memakai nama, aset, atau kode Apple.

## Yang menjadi kaca
| Bagian | Isi | Blur di belakang | Pembelokan pinggir |
|---|---|---|---|
| Daftar chat (`#side` dan bungkusnya) | tembus pandang, kilau pinggir, sudut membulat | tidak perlu: di belakangnya hanya gradasi halus | tidak |
| Bagian atas chat (`#main > header`) | sama | ya | ya, Chromium saja |
| Kolom ketik (`#main footer`) | sama | ya | ya, Chromium saja |
| Panel Wastaw: Pengaturan, pemilih akun, menu akun, palet cepat | tembus pandang di atas gradasi, kilau pinggir | hanya menu dan palet | tidak |

Gelembung pesan, foto, dialog WhatsApp, penampil media, dan layar kunci tetap padat. Gelembung masuk/keluar tidak diubah transparansinya, supaya teks terbaca dan animasi kirim tetap cocok.

Paling banyak dua permukaan dengan `backdrop-filter` di halaman WhatsApp pada saat yang sama, tiga selama menu akun atau palet terbuka. Blur ≤ 12 px. Tidak ada animasi baru.

## Cara kerja di halaman WhatsApp
1. Skrip hanya memberi atribut `data-wastaw-glass="…"` pada elemen dan memasang satu `<style>`. Tidak memindahkan atau membuat elemen di dalam susunan WhatsApp, kecuali satu `<svg>` penyaring milik kita di `<body>`.
2. Latar gradasi dipasang di bungkus terluar aplikasi. Bungkus di antaranya (rantai induk `#side` dan `#main`) dibuat tembus pandang.
3. Supaya pesan lewat di belakang bagian atas dan kolom ketik, area pesan dilebarkan ke atas dan bawah sebesar tinggi keduanya, dan penggulirnya diberi padding yang sama. Tinggi diukur dengan `ResizeObserver`.
4. **Pemeriksaan diri.** Sesudah dipasang, skrip mengukur: header dan footer tidak bergeser lebih dari 1 px, keduanya berada di atas area pesan, posisi gulir terjaga (di dasar tetap di dasar), dan tidak ada gulir mendatar. Bila satu saja gagal, langkah 3 dibatalkan untuk halaman itu: panel tetap tembus pandang tanpa pesan di belakangnya. Bila `#side` tidak ditemukan, tidak ada yang diubah. Bila belum ada chat terbuka (`#main` tidak ada), hanya daftar chat yang menjadi kaca.
5. Dimatikan = semua atribut, gaya, dan `<svg>` milik kita hilang, dan posisi gulir terjaga.

## Kapan kaca tidak dipakai
- `prefers-reduced-transparency: reduce` atau `forced-colors: active`: tampil Biasa. Berlaku langsung bila setelan Windows diganti.
- `backdrop-filter` tidak didukung: panel hampir padat (≥ 92%).
- Pembelokan (`backdrop-filter: url(#…)`) hanya di mesin Chromium. Di WebKit hanya blur dan kilau.

## Keterbacaan
Teks panel di atas isi kaca, dengan latar terburuk (gelembung keluar, gelembung masuk, foto putih, foto hitam di belakangnya), minimal 4,5:1 untuk teks utama. Karena itu isi kaca header dan footer 62% di mode terang dan 66% di mode gelap (60% hanya memberi sekitar 4,3:1 di atas foto putih). Uji menghitungnya.

Supaya tetap tampak seperti kaca pada isi sepadat itu: panel mengambang 4-6 px dari tepi, dan isiannya memudar di pinggir; pada jarak 10 px, tempat tulisan mulai, isiannya sudah penuh (kontras 4,5:1 dihitung di titik itu).

## Yang tidak boleh rusak
Animasi kirim, blur privasi (termasuk saat menggulir di belakang kaca: yang diblur tetap diblur), pengatur lebar daftar chat, peringatan data sensitif, tema chat pilihan pengguna, garis warna akun, seret-lepas berkas, pencarian dalam chat, panel info kontak, balasan yang membuat kolom ketik meninggi.

## Privasi
Skrip hanya membaca ukuran dan gaya elemen. Tidak membaca teks pesan, tidak meminta jaringan.

## Belum bisa dibuktikan sebelum login
Susunan sebenarnya di `#main` saat login. Karena itu ada pemeriksaan diri, dan pemilik mencobanya sebelum rilis.
