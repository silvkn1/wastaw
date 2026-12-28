# Rencana: paket pengalaman pengguna (tanpa push, tanpa rilis, versi tidak diubah)

Disetujui pemilik proyek: semua fitur di bawah, dikerjakan di branch `fitur/pengalaman`.

## Batasan umum
- Jangan menambah kirim massal, otomasi pesan, atau pengumpulan data. Tidak membaca isi chat. Log tanpa data pribadi.
- Tidak menambah dependensi. Aplikasi tetap ringan.
- Teks antarmuka: kunci sumber bahasa Portugis, lengkap di en, tr, id, es, ar (`settings-ui/i18n.js`, `src-tauri/src/i18n.rs`).
- Judul "Wastaw"; "Tidak resmi, tidak berafiliasi dengan WhatsApp atau Meta." Animasi disebut "terinspirasi iOS", tidak berafiliasi dengan Apple.
- `send-animation.js`: jangan menggerakkan elemen per frame dari requestAnimationFrame; jangan menganimasikan width, left, box-shadow.
- TDD: tes gagal dulu. Ikuti gaya kode yang ada. Validasi input; perintah baru diberi izin paling sempit.

## A. Tutorial, Yang baru, lembar pintasan (settings-ui + Rust kecil)
- Tutorial enam kartu di halaman milik Wastaw (panel `settings`, dialog di atasnya; file baru `tutorial.js`), bisa dilewati, keyboard bisa, menghormati prefers-reduced-motion (gambar diam).
  1 Selamat datang (tidak resmi; tautkan lewat QR). 2 "Kirim pesan dengan animasi ala iOS": contoh animasi chat karangan berulang (hanya transform/opacity), teks: "Animasi ini hanya efek tampilan. Isi pesan tidak disimpan atau dikirim ke mana pun oleh Wastaw. Bisa dimatikan di Pengaturan → Tampilan, lalu mulai ulang. Tidak berafiliasi dengan Apple." 3 Akun dan tab. 4 Privasi: blur dan kunci aplikasi. 5 Palet cepat (Ctrl+Shift+K; Cmd di macOS). 6 Tampilan: warna tema dan gaya kaca (kontrol yang sama dengan Pengaturan), tombol "Mulai pakai".
  Teks pintasan harus sesuai kode yang sebenarnya (periksa di privacy.js/palette.js, jangan menebak).
- Muncul otomatis sekali hanya untuk pengguna baru (berkas pengaturan belum ada saat mulai). Pengguna lama tidak diganggu. Penanda disimpan lokal. Jangan muncul saat aplikasi terkunci atau mulai tersembunyi (tampil saat jendela pertama kali dibuka bila sederhana; bila tidak, laporkan).
- Pengaturan → Tentang: "Lihat tutorial", "Yang baru" (daftar singkat fitur paket ini dan v0.8.1; tidak muncul otomatis), "Pintasan keyboard" (daftar baca-saja semua pintasan yang benar-benar ada, termasuk yang diatur pengguna).

## B. Jeda notifikasi dan menu tab
- Submenu tray "Jeda notifikasi": 30 menit, 1 jam, sampai besok (08:00 lokal), dan "Lanjutkan notifikasi" bila sedang dijeda. Disimpan sebagai waktu berakhir di pengaturan (bertahan setelah restart), diperlakukan sama seperti jam tenang di `notify.rs` (tes notifikasi tetap lolos). Label menu menunjukkan jam berakhir dan menu dibangun ulang saat jeda habis. Fungsi waktu murni diuji (termasuk lewat tengah malam). Menu tetap ikut aturan kunci yang ada.
- Tab akun: klik kanan (dan tombol menu/Shift+F10) membuka menu native dari Rust: warna (palet warna akun yang ada + tanpa warna), bisukan/bunyikan notifikasi akun, buka di jendela terpisah / gabungkan, geser kiri/kanan, pengaturan akun. Seret tab untuk mengurutkan (pakai `reorder_accounts`). Izin baru untuk `shell-*` seminimal mungkin. Tidak ada aksi hapus akun di menu. Ditolak saat terkunci. "Tidurkan akun" hanya bila sudah ada mekanismenya per akun; kalau tidak, lewati dan laporkan.

## C. Terjemahan Indonesia di halaman WhatsApp dan pemberitahuan fitur rusak
- Semua teks buatan Wastaw yang tampil di halaman WhatsApp (privacy.js, sidebar-resize.js, integration.js, dan lainnya) punya bahasa Indonesia; es dan ar ikut bila polanya sudah ada. Tes memastikan tidak ada teks yang tertinggal.
- Pemberitahuan di dalam halaman (tanpa IPC baru, tanpa data keluar): bila setelah WhatsApp termuat jangkar DOM yang dibutuhkan fitur yang sedang aktif tidak ditemukan pada dua pemeriksaan berjarak, tampilkan sekali per sesi "Sebagian fitur Wastaw mungkin tidak bekerja: <fitur>. WhatsApp Web kemungkinan berubah." dengan tombol tutup. Harus sangat konservatif (tanpa positif palsu pada layar QR, sedang memuat, kanal/chat tanpa kolom ketik). Tidak memakai MutationObserver berat atau polling terus-menerus. Jangan mengklaim fitur "dimatikan" bila kode tidak mematikannya. Catat di log hanya nama fitur, bila sudah ada jalur log.

## Di luar cakupan
Penandatanganan installer (perlu sertifikat berbayar) dan uji di perangkat Linux/macOS asli.
