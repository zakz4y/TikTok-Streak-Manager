# TikTok Streak Manager (Chrome Extension Manifest V3)

Ekstensi Chrome berbasis Manifest V3 untuk mengotomatiskan pengiriman streak di **TikTok Web Messages** (`https://www.tiktok.com/messages`) secara aman dengan jeda acak (anti-banned), auto-scrape daftar chat, serta dukungan backup daftar kontak.

---

## 📋 Panduan Lengkap Instalasi & Penggunaan

Ikuti langkah-langkah berikut secara berurutan:

### Langkah 1: Download & Ekstrak dari GitHub
1. Buka repository GitHub: **`https://github.com/zakz4y/TikTok-Streak-Manager`**
2. Klik tombol **`<> Code`** (berwarna hijau), lalu pilih **`Download ZIP`**.
3. **Ekstrak (*unzip*)** file `.zip` yang sudah selesai diunduh menjadi sebuah folder biasa.
   > 💡 **Penting:** Pastikan di dalam folder hasil ekstrak tersebut langsung terdapat file `manifest.json` (bukan folder di dalam folder lagi).

### Langkah 2: Buka TikTok Web Messages
1. Buka browser **Google Chrome** (atau browser berbasis Chromium seperti Edge, Brave, Opera).
2. Buka halaman **`https://www.tiktok.com/messages`**.
3. Pastikan Anda sudah **login** ke akun TikTok Anda dan halaman pesan sudah terbuka dengan normal.

### Langkah 3: Pasang Ekstensi di Chrome
1. Buka tab baru di Chrome, ketik **`chrome://extensions`** pada address bar, lalu tekan **Enter**.
2. Aktifkan sakelar **Developer mode** yang ada di **pojok kanan atas**.
3. Klik tombol **Load unpacked** (atau *Muat yang belum dibongkar*) di pojok kiri atas.
4. Pilih **folder hasil ekstrak** dari Langkah 1 (folder yang berisi `manifest.json`).
5. Ekstensi **TikTok Streak Manager** kini sudah terpasang dan aktif.
   > 📌 **Tips:** Klik ikon **puzzle (Extensions)** di pojok kanan atas toolbar Chrome, lalu klik ikon **Pin** di samping *TikTok Streak Manager* agar ikon ekstensi mudah diakses.

### Langkah 4: Mulai Mengirim Streak
1. Kembali ke tab **`https://www.tiktok.com/messages`** yang sudah Anda buka di Langkah 2.
2. Klik ikon ekstensi **TikTok Streak Manager** di toolbar Chrome.
3. Ambil daftar kontak tujuan:
   - **Otomatis:** Atur jumlah chat yang ingin dipindai (default `27`, rentang `1–200`), lalu klik **"⚡ Scan Top 27 Chat"**.
   - **Manual:** Ketik username/nama kontak pada kolom input, lalu klik **"+ Add"** (atau tekan **Enter**).
4. Centang kontak yang ingin dikirimi pesan (tersedia tombol cepat **"Centang Semua"**, **"Batal Centang"**, dan **"Hapus"**).
5. Ubah isi pesan pada kolom **Pesan Default Streak** jika diperlukan (perubahan tersimpan otomatis).
6. Klik **"▶ Kirim Sekarang"** untuk memulai pengiriman otomatis. Anda dapat memantau prosesnya melalui progress bar dan log **Status Eksekusi**.
7. Jika ingin membatalkan proses di tengah jalan, klik **"⏹ Hentikan"**.

---

## 🚀 Fitur Utama

1. **Auto-Scrape Top Chat (1–200 Chat):**
   - Tombol **"⚡ Scan Top Chat"** otomatis mendeteksi dan mengambil daftar kontak chat teratas dari sidebar TikTok sesuai jumlah yang diatur (default `27`).
   - Mendukung auto-scroll sidebar otomatis dan deduplikasi sehingga tidak ada kontak ganda.

2. **Manajemen Target & Checklist:**
   - Tambah username/nama kontak secara manual via **"+ Add"** (atau tekan Enter).
   - Checkbox interaktif per kontak dengan penghitung target aktif.
   - Tombol cepat **"Centang Semua"**, **"Batal Centang"**, **"Hapus"**, serta hapus per item.
   - Penyimpanan data lokal otomatis (`chrome.storage.local`) untuk daftar kontak, status centang, dan isi pesan.

3. **Pesan Default Streak:**
   - Default: `AUTO-STREAK 🔥 - Powered by zakz4y`.
   - Teks pesan tersimpan otomatis setiap kali diedit.

4. **Eksekusi Aman & Anti Rate Limit:**
   - Tombol **▶ Kirim Sekarang** (hanya memproses kontak yang dicentang) dan **⏹ Hentikan** untuk menghentikan proses seketika.
   - Jeda acak otomatis antar kontak (**5–9 detik**) serta jeda istirahat (**15–25 detik**) setiap 10 chat untuk meminimalkan risiko rate limit.

5. **Backup & Restore (JSON):**
   - Tombol **⬇ Export JSON** dan **⬆ Import JSON** untuk menyimpan atau memulihkan daftar kontak dan pengaturan pesan.

---

## 📁 Struktur File

```
├── manifest.json       # Konfigurasi Manifest V3
├── popup.html          # Antarmuka ekstensi (Dark Theme)
├── popup.js            # Logika kontrol UI, storage, dan komunikasi tab
├── content.js          # Skrip manipulasi DOM & otomasi pesan di tab TikTok
├── styles.css          # Styling tampilan popup ekstensi
├── icons/              # Ikon ekstensi (16x16, 48x48, 128x128)
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md           # Dokumentasi penggunaan
```

---

## ❓ Troubleshooting Singkat

- **Muncul error *"Manifest file is missing or unreadable"* saat Load unpacked:**
  Pastikan Anda sudah **mengekstrak** file `.zip` terlebih dahulu, dan memilih folder yang langsung berisi `manifest.json` (bukan file `.zip`-nya dan bukan folder pembungkus di luarnya).
- **Ekstensi menampilkan peringatan *"Buka tab tiktok.com/messages agar ekstensi aktif"*:**
  Pastikan tab yang sedang aktif adalah `https://www.tiktok.com/messages`, lalu buka kembali popup ekstensi.
- **Jangan menutup tab TikTok Messages** selama proses pengiriman sedang berlangsung.
