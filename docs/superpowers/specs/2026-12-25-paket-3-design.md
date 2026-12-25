# Paket 3: pratinjau dokumen

Tanggal: 25 Desember 2026. Lanjutan [Paket 2](2026-12-25-paket-2-design.md). Kode, teks, dan tampilan dibuat sendiri.

## Tujuan

Melihat isi berkas yang baru diunduh tanpa membukanya di aplikasi lain, dengan risiko sekecil mungkin bila berkasnya berbahaya.

## Fitur

Pemberitahuan "unduhan selesai" mendapat tombol **Pratinjau** di Windows dan macOS, untuk:

| Jenis | Dikenali dari | Batas |
|---|---|---|
| Gambar: JPEG, PNG, GIF, WebP | isi berkas | 50 MB |
| PDF | isi berkas | 50 MB |
| Teks: txt, md, csv, log, json, xml | ekstensi, dan isinya bukan biner | 1 MB pertama yang ditampilkan |

Pratinjau tampil di satu jendela Wastaw sendiri. Pratinjau berikutnya memakai jendela yang sama.

## Bukan tujuan

- Word, Excel, PowerPoint, HTML, SVG, video, dan isi ZIP. Office perlu pembaca berkas tambahan yang harus terus ditambal.
- Linux: jendela privat di sana tidak menerima skema pratinjau, dan WebKitGTK tidak selalu punya pembaca PDF. Tombolnya tidak muncul sampai ada yang bisa mengujinya di Linux.
- Menyunting berkas, atau pratinjau sebelum menyimpan.

## Privasi dan keamanan

- Berkas dibaca oleh mesin browser sistem di proses terisolasinya, bukan oleh kode Wastaw. Tambalannya ikut pembaruan sistem.
- Halaman gambar dan teks tidak memuat skrip. PDF dijalankan oleh pembaca PDF milik mesin browser, dengan pembatasannya sendiri.
- Jendela pratinjau tidak punya izin memanggil perintah Wastaw, tidak bisa membuka alamat lain, membuka jendela baru, atau mengunduh. Tautan di dalam PDF tidak berfungsi.
- Halaman WhatsApp hanya mengirim nomor unduhan, seperti tombol Buka. Halaman itu tidak bisa membaca isi pratinjau, dan tidak tahu lokasi berkas.
- Hanya berkas yang sedang ditampilkan yang bisa diminta. Wastaw tidak membuat salinan, riwayat, atau cache di disk.
- Jendela ditutup saat aplikasi terkunci, dan ikut terlindung bila tangkapan layar dicegah.
- Log tidak memuat nama, lokasi, atau isi berkas.

## Pendekatan yang dipertimbangkan

- Membundel PDF.js: ditolak, karena kerentanannya harus kami pantau dan tambal sendiri.
- Pembaca pratinjau sistem (Quick Look, preview handler Windows): ditolak, karena menjalankan kode pihak ketiga.
- Pratinjau di dalam halaman WhatsApp: ditolak, karena isi berkas akan terbaca oleh halaman itu.
