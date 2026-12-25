# Paket 2: privasi dan kerja harian

Tanggal: 25 Desember 2026. Lanjutan [Paket 1](2026-12-25-paket-1-design.md). Kode, teks, dan tampilan dibuat sendiri.

## Tujuan

Mengurangi kebocoran data yang tidak disengaja, dan membantu pekerjaan harian tanpa mengotomatiskan pesan.

## Fitur

1. **Cegah tangkapan layar.** Saklar di Keamanan, bawaannya mati. Jendela Wastaw tidak ikut terlihat atau tampil kosong di tangkapan, rekaman, dan berbagi layar. Notifikasi tetap terlihat. Berlaku langsung tanpa mulai ulang. Layar kunci selalu terlindungi seperti sekarang. Linux tidak mendukungnya, dan macOS baru mungkin tidak mematuhinya.
2. **Peringatan data sensitif.** Saklar di Keamanan, bawaannya mati. Saat pengguna menekan Enter atau tombol kirim dan teksnya mirip NIK, NPWP, nomor kartu, atau nomor rekening, pengiriman pertama ditahan dan muncul peringatan. Menekan Enter atau tombol kirim sekali lagi pada teks yang sama, setidaknya setengah detik kemudian, meneruskannya. Pemeriksaan terjadi di halaman; teksnya tidak disimpan, dicatat, atau dikirim ke Rust.
3. **Pengingat balas.** Dibuat dari palet cepat: 15 menit, 1 jam, 3 jam, atau besok pukul 08.00. Teks di kotak cari menjadi catatannya. Wastaw tidak membaca nama atau isi obrolan. Pada waktunya muncul notifikasi, dan kliknya membuka akun itu (di macOS tidak, karena plugin notifikasinya tidak melaporkan klik). Kunci aplikasi menghapus notifikasi, jadi pengingat yang sudah muncul ditampilkan sekali lagi setelah kunci dibuka. Daftarnya ada di Pengaturan → Palet cepat, dan bisa dihapus.
4. **Folder unduhan per akun.** Dipilih di menu akun. Urutannya: folder akun, folder umum di pengaturan, lalu folder Unduhan sistem.

## Bukan tujuan

- Mengirim, menjadwalkan, atau membalas pesan otomatis.
- Mencegah data sensitif terkirim. Ini pengingat, bukan sistem pencegahan kebocoran data.
- Blur otomatis saat menganggur: sudah ada di panel blur.
- Pratinjau dokumen: paket berikutnya, karena perlu menilai keamanan pembaca berkasnya.

## Privasi dan keamanan

- Catatan pengingat ditulis pengguna sendiri dan disimpan di `reminders.json` tanpa enkripsi, sampai sehari setelah terakhir muncul, supaya tidak hilang bila notifikasinya terlewat. Tidak ikut dicadangkan. Ikut terhapus saat akun dihapus atau kunci direset.
- Saat terkunci, pengingat ditahan dan baru muncul setelah kunci dibuka.
- Log tidak memuat catatan, nama akun, jalur folder, atau jenis data yang terdeteksi.
- Halaman WhatsApp hanya boleh menambah pengingat, tidak membaca daftarnya.

## Pendekatan yang dipertimbangkan

- Peringatan data sensitif di Rust: ditolak, karena teks pesan harus meninggalkan halaman.
- Tombol "Kirim saja" yang mengirimkan: ditolak, karena Wastaw tidak boleh mengirim pesan. Pengguna menekan kirim sekali lagi.
- Pengingat yang menyimpan nama obrolan: ditolak demi minimisasi data.
