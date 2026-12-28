<div align="center">
  <img src="apps/web/public/icon-192.png" alt="Journalink Icon" width="96" height="96" />
  <h1>Journalink</h1>
  <p>
    Aplikasi <strong>jurnal harian dan pengingat berbasis kalender</strong> yang ringan, tenang, dan tetap bisa digunakan <strong>tanpa internet</strong> di Web maupun Android.
  </p>

  <p>
    <a href="https://github.com/machfudn/journalink/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/machfudn/journalink/ci.yml?branch=main&style=flat-square&label=CI&logo=githubactions&logoColor=white" alt="CI Status" /></a>
    <a href="https://github.com/machfudn/journalink/actions/workflows/deploy.yml"><img src="https://img.shields.io/github/actions/workflow/status/machfudn/journalink/deploy.yml?branch=main&style=flat-square&label=Deploy&logo=cloudflare&logoColor=white" alt="Deploy Web & API Status" /></a>
    <a href="https://github.com/machfudn/journalink/actions/workflows/release-android.yml"><img src="https://img.shields.io/github/actions/workflow/status/machfudn/journalink/release-android.yml?style=flat-square&label=Release%20Android&logo=android&logoColor=white" alt="Release Android Status" /></a>
  </p>

  <p>
    <a href="https://github.com/machfudn/journalink/releases/latest"><img src="https://img.shields.io/github/v/release/machfudn/journalink?style=flat-square&label=Release&color=8b6f4e" alt="Latest Release" /></a>
    <a href="https://github.com/machfudn/journalink/commits/main"><img src="https://img.shields.io/github/last-commit/machfudn/journalink?style=flat-square&label=Last%20Commit&color=555555" alt="Last Commit" /></a>
    <img src="https://img.shields.io/badge/Platform-Web%20%7C%20Android-2ea44f?style=flat-square" alt="Platform Web and Android" />
    <a href="https://journalink-web.pages.dev"><img src="https://img.shields.io/badge/Live%20Web-journalink--web.pages.dev-F38020?style=flat-square&logo=cloudflarepages&logoColor=white" alt="Live Web App" /></a>
    <a href="https://github.com/machfudn/journalink/releases/latest"><img src="https://img.shields.io/badge/Download-Android%20APK-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Download Android APK" /></a>
  </p>
</div>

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

---

## Tech Stack

<p>
  <img src="https://img.shields.io/badge/Svelte_5-FF3E00?style=for-the-badge&logo=svelte&logoColor=white" alt="Svelte 5" />
  <img src="https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Hono-E36002?style=for-the-badge&logo=hono&logoColor=white" alt="Hono" />
  <img src="https://img.shields.io/badge/Cloudflare_Workers-F38020?style=for-the-badge&logo=cloudflareworkers&logoColor=white" alt="Cloudflare Workers" />
  <img src="https://img.shields.io/badge/Cloudflare_D1-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare D1" />
  <img src="https://img.shields.io/badge/Capacitor-119EFF?style=for-the-badge&logo=capacitor&logoColor=white" alt="Capacitor" />
  <img src="https://img.shields.io/badge/Zod-3E67B1?style=for-the-badge&logo=zod&logoColor=white" alt="Zod" />
  <img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest" />
</p>
