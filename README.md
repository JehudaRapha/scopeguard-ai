# ScopeSentinel AI

Aplikasi berbasis AI untuk mengawasi kesepakatan proyek agar terhindar dari *scope creep*.
Unggah kontrak, masukkan permintaan tambahan klien, lalu AI memeriksa kesesuaiannya, memperkirakan
jam, waktu, dan biaya tambahan, serta menyiapkan rekomendasi dan draf pesan. Perubahan baru
diterapkan setelah disetujui manusia.

Teknologi: Node.js, Express, MySQL/MariaDB, HTML/CSS/JS biasa.

## Menjalankan

Butuh Node.js 22.13 atau lebih baru dan MySQL/MariaDB (misalnya dari XAMPP).

### Linux (Ubuntu/Debian)

Butuh Node.js 22.13+. Di folder project, jalankan sekali (tanpa `sudo` di depannya):

    bash setup.sh --demo     # tanpa --demo jika tidak ingin data contoh
    npm start

Skrip memasang MariaDB bila belum ada, membuat database dan akun `scope` dengan sandi acak,
lalu menuliskannya ke `.env`. Anda tidak perlu membuat atau mengingat sandi database.
Sudo hanya diminta untuk bagian database (sandi login Linux Anda).

Buka http://localhost:3000

Akun contoh (dari `npm run seed`): `demo@scopesentinel.test` / `demo12345`. Jangan pakai akun ini di server publik.

## Migrasi database

Otomatis setiap `npm start`; bisa juga manual dengan `npm run migrate`.
Untuk mengubah struktur, **jangan edit file lama**. Buat file baru dengan nomor berikutnya, misalnya
`database/migrations/002_tambah_deadline.sql`:

    ALTER TABLE projects ADD COLUMN deadline DATE NULL;

File yang sudah dijalankan dicatat di tabel `schema_migrations` sehingga tidak diulang.
Isi satu perubahan per file, dan backup data sebelum mengubah struktur:

    mariadb-dump -u scope -p scopesentinel_db > backup.sql

## Memasang API AI

Isi di `.env`, lalu jalankan ulang server:

    AI_BASE_URL=alamat API penyedia (lihat contoh di .env.example)
    AI_API_KEY=key Anda
    AI_MODEL=nama model

Selama `AI_API_KEY` kosong dan `AI_DEMO=true`, hasil analisis hanyalah **SIMULASI**.
Format yang didukung adalah OpenAI-compatible (`/chat/completions`). Untuk format lain,
ubah fungsi `callProvider()` di `backend/services/ai.js`.

Catatan: saat analisis, isi kontrak (maksimal 60.000 karakter pertama) dan permintaan klien dikirim
ke penyedia AI. Biaya dihitung server (jam x tarif per jam), bukan oleh AI.

## Struktur

    backend/server.js            server
    backend/routes/              login, proyek, permintaan, persetujuan
    backend/services/ai.js       TEMPAT API AI
    backend/services/contract.js pembaca PDF/DOCX/TXT
    frontend/                    tampilan web
    database/                    migrations/ dan seed.sql

PDF hasil scan (gambar) tidak bisa dibaca; tempel teks kontraknya.
