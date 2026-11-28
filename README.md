# TikTok Streak Manager (Chrome Extension Manifest V3)

Ekstensi Chrome berbasis Manifest V3 untuk mengotomatiskan pengiriman streak di **TikTok Web Messages** (`https://www.tiktok.com/messages`) secara aman, terjadwal dengan jeda acak (anti-banned), dan dilengkapi fitur auto-scrape daftar chat.

---

## 🚀 Fitur Utama

1. **Auto-Scrape Top 15 Chat:**
   - Tombol **"⚡ Scan Top 15 Chat"** otomatis mendeteksi dan mengambil minimal 15 kontak chat teratas dari sidebar TikTok.
   - Mendukung auto-scroll sidebar otomatis jika jumlah chat yang terlihat kurang dari 15.
   - Otomatis deduplikasi sehingga tidak ada kontak ganda.

2. **Manajemen Target & Checklist:**
   - Input manual username/nama kontak + tombol **"+ Add"** (atau tekan Enter).
   - Checkbox interaktif per item dengan badge penghitung target aktif `(X/Total)`.
   - Tombol cepat **"Centang Semua"**, **"Batal Centang"**, dan tombol hapus individual `×`.
   - Penyimpanan data persisten (`chrome.storage.local`) untuk daftar kontak, status centang, dan isi pesan.

3. **Pesan Default Streak:**
   - Default: `AUTO-STREAK 🔥 - Powered by zakz4y`.
   - Teks pesan tersimpan otomatis saat diedit.

4. **Eksekusi Aman & Anti Rate Limit:**
   - Tombol **▶ Kirim Sekarang** (hanya mengeksekusi kontak yang dicentang).
   - Tombol **⏹ Hentikan** (menghentikan perulangan seketika via flag state).
   - Indikator status & log real-time dengan animasi progress bar.
   - **Simulasi interaksi manusia & jeda acak:**
     - Jeda **2–4 detik** saat membuka chat.
     - Jeda **0.8–1.5 detik** sebelum menekan tombol kirim.
     - Jeda **3–6 detik** antar kontak.

5. **DOM Manipulation Tangguh:**
   - Multi-layer selectors untuk elemen TikTok Web (`[data-e2e="chat-list-item"]`, `[data-e2e="message-input-area"]`, `[data-e2e="message-send-button"]`, role ARIA, dan fallback slate/contenteditable).
   - Mendukung `document.execCommand("insertText")` serta dispatch `InputEvent` sintetis agar sinkronisasi state React/Draft.js TikTok membaca input teks dan mengaktifkan tombol kirim.

---

## 📁 Struktur File

```
├── manifest.json       # Konfigurasi Manifest V3
├── popup.html          # Antarmuka ekstensi (Modern Dark Theme)
├── popup.js            # Logika kontrol UI, storage, dan komunikasi tab
├── content.js          # Skrip manipulasi DOM & otomasi pesan di tab TikTok
├── styles.css          # Desain dark-mode TikTok (lebar 340px)
├── icons/              # Ikon ekstensi (16x16, 48x48, 128x128)
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md           # Dokumentasi penggunaan
```

---

## 🛠️ Cara Memasang (Install) di Chrome

1. Buka Google Chrome atau browser berbasis Chromium (Brave, Edge, Opera, dll).
2. Ketik `chrome://extensions` pada address bar dan tekan **Enter**.
3. Aktifkan **"Developer mode"** di pojok kanan atas.
4. Klik tombol **"Load unpacked"** (Muat yang belum dibongkar).
5. Pilih folder proyek ini: `/home/z4y/Documents/TikTok-Streak-Manager`.
6. Ekstensi **"TikTok Streak Manager"** kini telah aktif di browser Anda.

---

## 📖 Cara Penggunaan

1. Buka tab baru dan akses `https://www.tiktok.com/messages`.
2. Pastikan Anda sudah login ke akun TikTok Anda.
3. Klik ikon puzzle ekstensi di toolbar browser, lalu klik **TikTok Streak Manager**.
4. Klik tombol **"⚡ Scan Top 15 Chat"** untuk mengambil daftar obrolan teratas, atau tambahkan username secara manual.
5. Sesuaikan centang kontak dan teks pesan streak Anda.
6. Klik **"▶ Kirim Sekarang"** untuk memulai pengiriman otomatis. Anda dapat memantau status secara live melalui log dan progress bar.
7. Jika perlu menghentikan proses di tengah jalan, cukup klik **"⏹ Hentikan"**.
