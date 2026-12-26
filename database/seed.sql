-- Data contoh (fiktif), dipasang lewat: npm run seed
-- Login: demo@scopesentinel.test  |  Kata sandi: demo12345

INSERT INTO users (id,name,email,password_hash) VALUES
(1,'Akun Demo','demo@scopesentinel.test','0344c9721066753a6794da61180715e3:62279aa165e2ba54491a82c2e254c3aa3b40ce03bbb83d6c3e3a0962c646598e18b27abbc692cee245ec7e37317632b7d5cb37719b9454d1c188e92c03389b10');

INSERT INTO projects (id,user_id,name,client_name,contract_value,hourly_rate,duration_days,contract_filename,contract_text) VALUES
(1,1,'Situs Web Profil Perusahaan','PT Contoh Nusantara',8500000,150000,30,'kontrak-contoh.txt',
'PERJANJIAN PEMBUATAN SITUS WEB\nPasal 1 - Ruang lingkup: situs web profil perusahaan 5 halaman (Beranda, Tentang, Layanan, Portofolio, Kontak) dan dasbor admin untuk mengelola konten.\nPasal 2 - Revisi: maksimal 2 putaran revisi.\nPasal 3 - Durasi: 30 hari kalender.\nPasal 4 - Nilai: Rp8.500.000.\nPasal 5 - Tidak termasuk: integrasi pembayaran, aplikasi seluler, dan pembuatan konten.');

INSERT INTO activity_logs (project_id,user_id,message) VALUES (1,1,'Proyek dan kontrak contoh dibuat.');
