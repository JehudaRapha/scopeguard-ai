<<<<<<< HEAD
# scopeGuard-AI
ScopeGuard AI adalah software berbasis AI untuk membantu bisnis dan tim proyek mengelola alur kerja, mengendalikan perubahan ruang lingkup pekerjaan, serta menganalisis dampaknya terhadap biaya, waktu, dan profitabilitas proyek, baik pada produk digital maupun non-digital.
=======
# ScopeGuard AI

ScopeGuard AI membantu freelancer memeriksa permintaan klien terhadap kontrak, memperkirakan dampak perubahan, menyiapkan draft balasan, dan mencatat keputusan. Aplikasi memakai Node.js, Express, MySQL, dan OpenRouter. AI hanya memberi saran; pemilik proyek tetap memeriksa hasil dan mengonfirmasi setiap perubahan daftar pekerjaan.

## Kebutuhan

- Node.js 18 atau lebih baru.
- MySQL 8 atau MariaDB yang kompatibel dengan InnoDB dan JSON.
- Akun OpenRouter dan API key untuk AI sungguhan. Tanpa key, aplikasi tidak mengaku memakai AI. Mode simulasi harus dipilih secara eksplisit.

## Instalasi

1. Dari phpMyAdmin, pilih database `scopecguard_db` lalu impor `database/schema.sql`.
2. Impor `database/seed.sql` satu kali untuk membuat akun dan data demo fiktif. Jangan impor seed ke database yang sudah berisi data.
3. Salin `.env.example` menjadi `.env` di folder utama project, sejajar dengan `package.json`.
4. Isi akses MySQL dan secret sesi dalam `.env`.
5. Di terminal, dari folder utama project, jalankan:

   ```bash
   npm install
   npm start
   ```

6. Buka `http://localhost:3000`.

Untuk pengembangan dengan restart otomatis, jalankan `npm run dev`.

### Memperbarui database lama

Backup database terlebih dahulu. Untuk instalasi lama yang belum memakai kebijakan permintaan terbaru, jalankan migrasi yang belum pernah dipakai secara berurutan:

1. `database/migrations/001_request_policy.sql`
2. `database/migrations/002_ai_estimates.sql`
3. `database/migrations/003_contract_ai.sql`

Jalankan masing-masing migrasi satu kali melalui phpMyAdmin. Migrasi 003 menambahkan tabel pembacaan kontrak dan kolom metadata draft; migrasi ini tidak menghapus proyek atau data lama. Jika database dibuat dari `database/schema.sql` terbaru, jangan jalankan migrasi tersebut lagi.

## Menyalakan AI

Di OpenRouter, buat API key baru. Isi key hanya di `.env` pada folder utama project:

```dotenv
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=isi_key_baru_di_sini
OPENROUTER_MODEL=openrouter/free
```

Simpan file, hentikan server dengan `Ctrl+C`, lalu jalankan `npm start` lagi. Jangan masukkan key ke kode frontend, screenshot, ZIP, atau chat. Jika key pernah terbagikan, cabut key tersebut di OpenRouter dan buat yang baru.

Setelah masuk aplikasi, buka **Pengaturan → Uji sambungan AI**. Tombol itu mengirim pesan tes tanpa data proyek. Status “key tersedia” saja belum berarti koneksi berhasil.

`openrouter/free` meminta model gratis yang tersedia saat permintaan dijalankan. Ketersediaan model dan batas pemakaian ditentukan OpenRouter dan dapat berubah. Lihat [model gratis OpenRouter](https://openrouter.ai/collections/free-models) dan [panduan API](https://openrouter.ai/docs/quickstart).

Untuk simulasi lokal tanpa layanan eksternal, atur `AI_PROVIDER=mock` secara eksplisit di `.env`, kemudian mulai ulang server. Semua hasilnya ditandai **SIMULASI**. Jika OpenRouter gagal atau key salah, aplikasi menampilkan error dan tidak beralih ke simulasi.

## Alur penggunaan

1. Buat proyek dengan nama proyek dan nama klien. Kontrak bisa ditambahkan saat membuat proyek atau setelahnya.
2. Unggah PDF yang memiliki teks atau tempel isi kontrak. Pembacaan PDF berlangsung di server.
3. Centang persetujuan jika ingin mengirim teks kontrak ke OpenRouter. Periksa nama pekerjaan, kutipan dan halaman, revisi, durasi, batasan, serta pengecualian yang disarankan AI.
4. Edit atau hilangkan butir yang tidak sesuai. Tekan **Konfirmasi & simpan pekerjaan** untuk menambahkan pilihan ke daftar pekerjaan proyek dan membuat versi riwayat baru.
5. Buka **Periksa permintaan klien**, pilih proyek, lalu tempel pesan klien apa adanya. Judul dibuat otomatis; tidak perlu mengisi kategori atau ringkasan.
6. Setujui pengiriman pesan dan bukti relevan ke OpenRouter saat menekan analisis. Periksa kesimpulan, alasan, kutipan, dan saran AI.
7. Jika hasilnya **Di luar kesepakatan**, tinjau jam/hari dan masukkan tarif proyek bila ingin menghitung biaya. Rumus biaya dijalankan backend: jam × tarif per jam + biaya tambahan yang kamu masukkan.
8. Buat, edit, lalu salin draft negosiasi. Draft tidak pernah dikirim otomatis.
9. Catat persetujuan atau penolakan. Hanya perubahan di luar kesepakatan yang disetujui bersama kalkulasi terkini yang memperbarui daftar pekerjaan.

Jika hasilnya **Perlu diperjelas**, AI menuliskan pertanyaan spesifik yang perlu dijawab klien. Catat jawaban itu pada pesan lalu analisis ulang; biaya tidak dapat dihitung sebelum klarifikasi selesai. **Permintaan yang sama** tidak memperoleh kalkulasi tambahan. **Termasuk kesepakatan** tidak menghasilkan biaya tambahan.

## AI, kontrak, dan privasi

- PDF hasil scan tanpa teks tidak bisa dibaca oleh ekstraktor teks. Tempel isi kontrak secara manual; OCR belum disertakan.
- Kutipan AI diperiksa kembali terhadap teks dan nomor halaman lokal. Kutipan yang tidak dapat diverifikasi tidak disimpan sebagai bukti.
- Isi kontrak, pesan klien, daftar pekerjaan, dan permintaan sebelumnya yang relevan dikirim ke OpenRouter hanya setelah persetujuan di layar. Jangan unggah informasi rahasia jika kebijakanmu tidak mengizinkan pemrosesan oleh penyedia eksternal.
- API key hanya dibaca backend dari `.env`. Frontend tidak menerima key.
- AI tidak memberi nasihat hukum, tidak mengirim pesan, tidak menghitung uang, dan tidak mengubah daftar pekerjaan tanpa konfirmasi.
- File kontrak berada di penyimpanan privat dan endpoint unduh memeriksa kepemilikan proyek.

## Akun demo

- Email: `demo@scopeguard.ai`
- Kata sandi demo tidak dicantumkan dalam arsip; gunakan kredensial yang diberikan terpisah.

Seed berisi dua proyek fiktif, kontrak ringkas, daftar pekerjaan hasil simulasi yang sudah dikonfirmasi, permintaan dengan empat kategori, contoh kalkulasi, draft negosiasi, approval, dan riwayat versi. Ganti kata sandi demo atau buat akun sendiri sebelum memasukkan data nyata.

## Konfigurasi `.env`

```dotenv
NODE_ENV=development
PORT=3000
SESSION_SECRET=ganti-dengan-random-secret-panjang
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=password-mysql-anda
DB_NAME=scopecguard_db
UPLOAD_DIR=uploads/contracts
MAX_UPLOAD_MB=10
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=
OPENROUTER_MODEL=openrouter/free
```

Gunakan user MySQL terbatas pada database aplikasi. Jangan commit `.env`. Dalam mode production, ganti secret sesi dan gunakan HTTPS.

## Testing

```bash
npm test
npm audit --omit=dev
node --check frontend/app.js
```

Tes mencakup API dan autentikasi, ownership, pembuatan permintaan hanya dari pesan klien, klasifikasi dan aturan bisnis, persetujuan pemrosesan AI, adapter OpenRouter dengan respons tiruan, validasi bukti kontrak, ekstraksi PDF, pembuatan draft, kalkulasi dampak, schema/migrasi, data demo, dan store sesi. Tes otomatis tidak menghubungi OpenRouter sungguhan atau mengubah database lokal.

## Troubleshooting

- **MySQL tidak aktif / `Access denied`**: mulai layanan MySQL dan periksa nilai `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, serta izin database.
- **Tabel belum ada**: impor `database/schema.sql` untuk instalasi baru atau migrasi yang belum dijalankan untuk instalasi lama.
- **AI meminta konfigurasi**: pastikan key ada di `.env` folder utama, `AI_PROVIDER=openrouter`, lalu restart backend.
- **Uji sambungan ditolak**: periksa key, model, koneksi internet, serta kuota di OpenRouter. Ganti key yang pernah terbagikan.
- **Analisis memberi error**: pesan tidak disimpan sebagai hasil simulasi; coba lagi setelah provider pulih atau pilih `AI_PROVIDER=mock` secara eksplisit.
- **PDF tidak terbaca**: file mungkin berupa scan atau dilindungi. Tempel teks kontrak secara manual.
- **File terlalu besar/ditolak**: hanya PDF dengan header yang valid yang diterima; ukuran dibatasi oleh `MAX_UPLOAD_MB`, maksimum 50 MB.
- **Port 3000 dipakai**: ubah `PORT` di `.env` dan buka port tersebut di browser.

## Struktur project

```text
backend/       API Express, autentikasi, integrasi AI, ekstraksi PDF, aturan bisnis
database/      schema MySQL, seed demo, migrasi upgrade
frontend/      aplikasi web Bahasa Indonesia
tests/         tes API, AI, PDF, bisnis, database, dan keamanan
uploads/       kontrak privat yang diunggah
```

ZIP rilis `ScopeGuard-AI.zip` berisi source, SQL, README, contoh environment, dan tes. ZIP tidak menyertakan `.env`, API key, `node_modules`, atau file upload pengguna.
>>>>>>> 79bed91 (Initial commit)
