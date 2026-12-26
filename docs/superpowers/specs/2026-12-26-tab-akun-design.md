# Tab akun

Permintaan pemilik (26 Des 2026): semua akun tampil sebagai tab yang langsung terlihat di bagian atas jendela.

## Perilaku
- Bilah setinggi 44 px di atas halaman WhatsApp, tampil bila ada dua akun atau lebih, mode satu jendela, dan setelan **Tab akun** (Pengaturan → Tampilan) menyala. Bawaannya menyala.
- Isi tab: foto atau inisial dalam lingkaran berwarna akun, nama, jumlah chat belum dibaca. Tab yang tampil berbentuk pil. Akun di jendela lain berlingkar garis putus-putus; kliknya membuka jendela itu.
- Di ujung: tambah akun (membuka bagian Akun di Pengaturan) dan Pengaturan. Bila tidak muat, tab digulir.
- Pengalih akun di dalam halaman WhatsApp dilepas selama tab tampil.

## Cara kerja
- Memakai webview `shell-main` yang sudah ada; halaman WhatsApp tidak disentuh.
- `sessions::refresh_tabs` mengikuti setelan dan jumlah akun pada setiap `integration::broadcast`; `layout` memberi tempat dan menandai halaman dengan `data-tabs`.
- Bentuk dan kode dibuat sendiri, tidak meniru aplikasi lain.

## Tidak termasuk
Menyusun ulang tab dengan menyeret (urutan tetap diatur di Pengaturan), dan tombol selain tambah akun dan Pengaturan.
