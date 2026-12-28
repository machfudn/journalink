# Journalink

Aplikasi **jurnal harian dan pengingat berbasis kalender** yang ringan, tenang, dan tetap bisa digunakan **tanpa internet** di Web maupun Android.

Catat aktivitas, perasaan, dan rencana penting per tanggal seperti membuka buku catatan fisik — lalu sinkronkan secara otomatis saat kamu kembali online tanpa takut tulisan saling menimpa atau hilang.

---

## Fitur Utama

- **Kalender Harian yang Jelas** — Lihat ringkasan aktivitas setiap tanggal dalam tampilan bulanan (Desktop) atau strip mingguan yang ringkas (Mobile). Titik penanda kecil memudahkan kamu melihat tanggal mana yang memiliki jurnal, pengingat, atau versi konflik tersimpan.
- **Jurnal Harian Fleksibel** — Tulis judul dan catatan untuk setiap tanggal, tambahkan pilihan suasana hati (*Tenang*, *Senang*, *Fokus*, *Bersyukur*, *Lelah*, *Penat*), serta tag agar catatan mudah dikelompokkan.
- **Pengingat Bertanggal & Berjam** — Buat pengingat kegiatan lengkap dengan jam dan catatan tambahan, lalu tandai selesai kapan saja.
  - **Android:** notifikasi muncul tepat waktu langsung dari perangkat meskipun tanpa koneksi internet.
  - **Web:** pengingat tampil sebagai notifikasi di dalam aplikasi dan notifikasi browser saat tab terbuka.
- **Offline-First** — Semua catatan dan pengingat langsung tersimpan di perangkatmu. Kamu bisa menulis, mengedit, menghapus, dan mengatur pengingat kapan saja tanpa menunggu sinyal.
- **Sinkronisasi Aman Tanpa Kehilangan Data** — Saat online, perubahan otomatis disinkronkan antara Web dan Android. Jika kamu mengedit tanggal yang sama secara bersamaan di dua perangkat saat offline, versi yang kalah **tetap disimpan sebagai Konflik** agar bisa kamu lihat dan pulihkan kapan saja.
- **Mode Terang & Gelap** — Nuansa kertas hangat (*light mode*) untuk membaca siang hari dan mode gelap (*dark mode*) yang nyaman di malam hari.

---

## Cara Mulai Menggunakan

### Di Web
1. Buka alamat web **Journalink**.
2. Kamu bisa langsung mulai menulis jurnal dan menambahkan pengingat secara lokal tanpa perlu login.
3. Untuk menyinkronkan catatan ke perangkat lain, klik status **`Lokal · Masuk untuk Sinkron`** di pojok kanan atas, lalu buat akun atau masuk dengan email dan password.

### Di Android
1. Unduh file `.apk` terbaru dari halaman **Releases** di repositori ini.
2. Buka file `.apk` tersebut untuk menginstal **Journalink** di ponsel Android kamu.
3. Saat pertama kali membuat pengingat, izinkan notifikasi agar pengingat lokal dapat muncul tepat waktu.
4. Masuk dengan akun yang sama seperti di Web jika ingin menyinkronkan catatan antar perangkat.

> [!TIP]
> Kamu bisa mulai menulis secara offline di Android kapan saja. Begitu koneksi internet aktif kembali, Journalink akan otomatis mengirim catatan yang tertunda dan menarik pembaruan terbaru dari Web.

---

## Memahami Status Sinkronisasi

Di bagian atas layar, terdapat indikator kecil yang menunjukkan kondisi penyimpanan catatanmu:

| Status | Arti |
|---|---|
| `Lokal · Masuk untuk Sinkron` | Catatan hanya tersimpan di perangkat ini. Masuk ke akun untuk menyinkronkan. |
| `Tersinkron` | Semua catatan di perangkat ini sudah sama dengan akun cloud-mu. |
| `Offline` | Tidak ada koneksi internet. Perubahan tetap tersimpan aman dan mengantre di perangkat. |
| `Menunggu` | Ada perubahan lokal yang sedang menunggu untuk dikirim ke server. |
| `Menyinkronkan…` | Proses kirim dan tarik pembaruan sedang berlangsung. |
| `Gagal sync · Coba lagi` | Sinkronisasi terganggu sementara. Klik tombol ini untuk mencoba ulang. |

### Jika Muncul Badge `konflik`
Badge berwarna amber akan muncul jika catatan di tanggal yang sama sempat diubah di dua perangkat berbeda saat keduanya offline.
1. Klik badge **`konflik`** di bagian atas layar.
2. Bandingkan teks yang tersimpan.
3. Pilih **`Pulihkan Versi Ini`** jika ingin mengembalikan tulisan tersebut, atau **`Abaikan`** jika versi saat ini sudah sesuai.

---

## Pintasan Keyboard (Web)

Saat tidak sedang mengetik di kolom judul/catatan, kamu bisa memakai pintasan berikut:

| Tombol | Fungsi |
|---|---|
| `←` | Pindah ke hari sebelumnya |
| `→` | Pindah ke hari berikutnya |
| `T` | Kembali ke hari ini |

---

## Privasi & Keamanan

> [!NOTE]
> Catatan jurnal dan pengingat milikmu hanya dapat diakses oleh akunmu sendiri. Password disimpan dalam bentuk terenkripsi (hashed) dengan garam unik, dan sesi login diperbarui secara otomatis untuk menjaga keamanan akun di setiap perangkat.

---

## Pertanyaan Umum (FAQ)

**Apakah catatan saya hilang jika aplikasi ditutup saat offline?**
Tidak. Semua catatan dan pengingat langsung disimpan di penyimpanan lokal perangkatmu sebelum dikirim ke server.

**Apakah pengingat di Android tetap berbunyi tanpa kuota/Wi-Fi?**
Ya. Pengingat Android dijadwalkan langsung oleh sistem perangkat sebagai notifikasi lokal.

**Bisakah saya memakai Journalink tanpa membuat akun?**
Bisa. Semua fitur menulis jurnal, mengatur mood/tag, dan pengingat tetap berjalan secara lokal di perangkat. Akun hanya diperlukan jika kamu ingin menyinkronkan data antara Web dan Android.
