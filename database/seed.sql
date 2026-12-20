USE scopecguard_db;

-- Demo account email: demo@scopeguard.ai. Set credentials separately.
-- Import this seed once after schema.sql. All names and messages are fictional.
INSERT INTO users (id,name,email,password_hash,role) VALUES
(1,'Demo Owner','demo@scopeguard.ai','$2b$12$VXNexB/0MnWLJ/VFYLIyHe1UVYFxWyY2orZZ.ufYMCmREl9RehksK','owner');

INSERT INTO projects (id,user_id,name,client_name,description,contract_summary,budget,hourly_rate,start_date,deadline,status) VALUES
(1,1,'Website Company Profile','Nusantara Studio','Website company profile dengan area admin dan halaman profil layanan.','Kontrak awal: website 5 halaman, dashboard admin, 2 putaran revisi, durasi 30 hari. Integrasi pembayaran ditambahkan kemudian melalui persetujuan perubahan.',8600000,150000,'2026-11-20','2027-01-19','active'),
(2,1,'Aplikasi Booking Mobile','Langit Travel','Aplikasi mobile untuk melihat jadwal dan membuat pemesanan perjalanan.','Kontrak awal: autentikasi pengguna, daftar jadwal, alur booking, dan satu putaran revisi. Nilai awal Rp12.000.000.',12000000,180000,'2026-12-01','2027-02-28','active');

INSERT INTO contracts (id,project_id,uploaded_by,original_name,stored_name,mime_type,file_size,contract_text) VALUES
(1,1,1,'Ringkasan kontrak website',NULL,'text/plain',193,'Website 5 halaman, dashboard admin, 2 putaran revisi, durasi 30 hari. Integrasi pembayaran disetujui kemudian.'),
(2,2,1, 'Ringkasan kontrak aplikasi booking',NULL,'text/plain',144,'Aplikasi mobile dengan autentikasi pengguna, daftar jadwal, alur booking, dan satu putaran revisi.');

INSERT INTO baseline_scopes (id,project_id,title,description,quantity,estimated_hours,included_revisions,category) VALUES
(1,1,'Website 5 halaman','Desain responsif untuk Beranda, Tentang, Layanan, Portofolio, dan Kontak.',5,48,2,'Website'),
(2,1,'Dashboard admin','Dashboard admin untuk mengelola konten website.',1,30,2,'Development'),
(3,1,'Dua putaran revisi','Dua putaran revisi desain dan implementasi sesuai brief.',2,12,2,'Revision'),
(4,1,'Durasi pengerjaan 30 hari','Target pengerjaan sesuai jadwal kontrak awal.',1,0,0,'Schedule'),
(5,1,'Integrasi pembayaran kartu','Integrasi pembayaran kartu untuk proses checkout yang disetujui sebagai perubahan.',1,10,0,'Approved change'),
(6,2,'Autentikasi pengguna','Registrasi, login, dan profil akun pengguna aplikasi.',1,24,1,'Mobile'),
(7,2,'Daftar jadwal perjalanan','Daftar jadwal perjalanan dengan filter tanggal dan tujuan.',1,32,1,'Mobile'),
(8,2,'Alur booking','Pengguna dapat memilih jadwal dan mengirim detail pemesanan.',1,40,1,'Mobile');

INSERT INTO client_requests (id,project_id,created_by,title,description,client_message,source,status,revision,submitted_at) VALUES
(1,1,1,'Ekspor laporan bulanan','Buat ekspor spreadsheet berisi performa campaign dan ringkasan analytics.','Bisakah kami mendapatkan ekspor spreadsheet laporan performa setiap bulan?','email','analyzed',1,'2026-12-10 09:30:00'),
(2,1,1,'Integrasi pembayaran','Pembayaran kartu saat checkout.','Tambahkan integrasi pembayaran kartu untuk checkout.','email','approved',1,'2026-12-02 14:15:00'),
(3,1,1,'Perbarui halaman kontak','Perbaiki alamat dan nomor pada halaman kontak.','Mohon perbarui halaman kontak dengan alamat kantor terbaru.','manual','analyzed',1,'2026-12-13 11:20:00'),
(4,1,1,'Integrasi pembayaran','Pembayaran kartu saat checkout.','Tambahkan integrasi pembayaran kartu untuk checkout.','whatsapp','analyzed',1,'2026-12-14 16:10:00'),
(5,1,1,'Halaman baru untuk konten lain','Permintaan belum menjelaskan isi atau tujuan halaman.','Kami butuh halaman baru untuk konten lain, detail menyusul.','manual','needs_clarification',1,'2026-12-15 10:05:00'),
(6,2,1,'Tema gelap','Palet antarmuka malam dengan kontras pilihan di seluruh layar.','Bisakah ditambahkan dark theme?','whatsapp','analyzed',1,'2026-12-15 13:45:00');

INSERT INTO scope_versions (id,project_id,version_number,change_summary,request_id,changed_by,created_at) VALUES
(1,1,1,'Baseline kontrak awal',NULL,1,'2026-11-20 09:00:00'),
(2,1,2,'Approved request added to baseline: Integrasi pembayaran',2,1,'2026-12-03 10:00:00'),
(3,2,1,'Baseline kontrak awal',NULL,1,'2026-12-01 09:00:00');

INSERT INTO scope_version_items (id,version_id,source_scope_id,title,description,quantity,estimated_hours,included_revisions,category) VALUES
(1,1,1,'Website 5 halaman','Desain responsif untuk Beranda, Tentang, Layanan, Portofolio, dan Kontak.',5,48,2,'Website'),
(2,1,2,'Dashboard admin','Dashboard admin untuk mengelola konten website.',1,30,2,'Development'),
(3,1,3,'Dua putaran revisi','Dua putaran revisi desain dan implementasi sesuai brief.',2,12,2,'Revision'),
(4,1,4,'Durasi pengerjaan 30 hari','Target pengerjaan sesuai jadwal kontrak awal.',1,0,0,'Schedule'),
(5,2,1,'Website 5 halaman','Desain responsif untuk Beranda, Tentang, Layanan, Portofolio, dan Kontak.',5,48,2,'Website'),
(6,2,2,'Dashboard admin','Dashboard admin untuk mengelola konten website.',1,30,2,'Development'),
(7,2,3,'Dua putaran revisi','Dua putaran revisi desain dan implementasi sesuai brief.',2,12,2,'Revision'),
(8,2,4,'Durasi pengerjaan 30 hari','Target pengerjaan sesuai jadwal kontrak awal.',1,0,0,'Schedule'),
(9,2,5,'Integrasi pembayaran kartu','Integrasi pembayaran kartu untuk proses checkout yang disetujui sebagai perubahan.',1,10,0,'Approved change'),
(10,3,6,'Autentikasi pengguna','Registrasi, login, dan profil akun pengguna aplikasi.',1,24,1,'Mobile'),
(11,3,7,'Daftar jadwal perjalanan','Daftar jadwal perjalanan dengan filter tanggal dan tujuan.',1,32,1,'Mobile'),
(12,3,8,'Alur booking','Pengguna dapat memilih jadwal dan mengirim detail pemesanan.',1,40,1,'Mobile');

INSERT INTO contract_extractions (id,contract_id,status,provider_model,page_count,extracted_text,page_texts,contract_summary,limits_json,revision_terms_json,duration_terms_json,exceptions_json,confirmed_at) VALUES
(1,1,'confirmed','SIMULASI',0,'Website 5 halaman, dashboard admin, 2 putaran revisi, durasi 30 hari. Integrasi pembayaran disetujui kemudian.',JSON_ARRAY(JSON_OBJECT('page_number',NULL,'text','Website 5 halaman, dashboard admin, 2 putaran revisi, durasi 30 hari. Integrasi pembayaran disetujui kemudian.')),'Kontrak mencakup website lima halaman dan dashboard admin, dua putaran revisi, serta durasi 30 hari.',JSON_ARRAY(JSON_OBJECT('text','Website 5 halaman','page_number',NULL,'evidence_quote','Website 5 halaman')),JSON_ARRAY(JSON_OBJECT('text','Dua putaran revisi','page_number',NULL,'evidence_quote','2 putaran revisi')),JSON_ARRAY(JSON_OBJECT('text','Durasi 30 hari','page_number',NULL,'evidence_quote','durasi 30 hari')),JSON_ARRAY(JSON_OBJECT('text','Integrasi pembayaran disetujui kemudian','page_number',NULL,'evidence_quote','Integrasi pembayaran disetujui kemudian.')),'2026-11-20 09:02:00'),
(2,2,'confirmed','SIMULASI',0,'Aplikasi mobile dengan autentikasi pengguna, daftar jadwal perjalanan, alur booking, dan satu putaran revisi.',JSON_ARRAY(JSON_OBJECT('page_number',NULL,'text','Aplikasi mobile dengan autentikasi pengguna, daftar jadwal perjalanan, alur booking, dan satu putaran revisi.')),'Kontrak mencakup autentikasi pengguna, daftar jadwal perjalanan, alur booking, serta satu putaran revisi.',JSON_ARRAY(),JSON_ARRAY(JSON_OBJECT('text','Satu putaran revisi','page_number',NULL,'evidence_quote','satu putaran revisi')),JSON_ARRAY(),JSON_ARRAY(),'2026-12-01 09:02:00');

INSERT INTO contract_scope_suggestions (id,extraction_id,title,description,category,quantity,estimated_hours,included_revisions,evidence_quote,page_number,selection_state,added_scope_id,sort_order) VALUES
(1,1,'Website 5 halaman','Desain responsif untuk Beranda, Tentang, Layanan, Portofolio, dan Kontak.','Website',5,48,2,'Website 5 halaman',NULL,'added',1,0),
(2,1,'Dashboard admin','Dashboard admin untuk mengelola konten website.','Development',1,30,2,'dashboard admin',NULL,'added',2,1),
(3,1,'Dua putaran revisi','Dua putaran revisi desain dan implementasi sesuai brief.','Revision',2,12,2,'2 putaran revisi',NULL,'added',3,2),
(4,1,'Durasi pengerjaan 30 hari','Target pengerjaan sesuai jadwal kontrak awal.','Schedule',1,0,0,'durasi 30 hari',NULL,'added',4,3),
(5,2,'Autentikasi pengguna','Registrasi, login, dan profil akun pengguna aplikasi.','Mobile',1,24,1,'autentikasi pengguna',NULL,'added',6,0),
(6,2,'Daftar jadwal perjalanan','Daftar jadwal perjalanan dengan filter tanggal dan tujuan.','Mobile',1,32,1,'daftar jadwal perjalanan',NULL,'added',7,1),
(7,2,'Alur booking','Pengguna dapat memilih jadwal dan mengirim detail pemesanan.','Mobile',1,40,1,'alur booking',NULL,'added',8,2);

INSERT INTO request_analyses (id,request_id,classification,confidence,explanation,request_revision,baseline_version_id,matched_scope_id,supporting_evidence,recommendation,model_label,analyzed_at) VALUES
(1,2,'OUT_OF_SCOPE',0.6800,'Simulasi classifier tidak menemukan kecocokan kata kunci yang berarti dengan baseline awal. Hasil ini adalah sinyal review, bukan kesimpulan kontraktual.',1,1,NULL,JSON_ARRAY('Permintaan menyebut integrasi pembayaran dan checkout','Baseline v1 mencatat website 5 halaman, dashboard admin, revisi, dan durasi 30 hari'), 'Konfirmasi estimasi biaya dan jadwal bersama klien sebelum menyetujui perubahan.','SIMULASI','2026-12-02 14:20:00'),
(2,1,'OUT_OF_SCOPE',0.6800,'Istilah ekspor laporan dan analytics tidak cocok dengan item baseline yang tercatat pada versi 2. Hasil mock ini perlu dibandingkan dengan kontrak.',1,2,NULL,JSON_ARRAY('Permintaan menyebut ekspor spreadsheet dan laporan analytics','Baseline v2: Website 5 halaman','Baseline v2: Dashboard admin','Baseline v2: Integrasi pembayaran kartu'), 'Tinjau kontrak dan sepakati biaya serta jadwal perubahan sebelum approval.','SIMULASI','2026-12-10 09:40:00'),
(3,3,'IN_SCOPE',0.7620,'Permintaan cocok secara kata kunci dengan halaman kontak pada baseline website. Cocokkan detail perubahan dan jumlah revisi dengan kontrak.',1,2,1,JSON_ARRAY('Istilah halaman dan kontak cocok dengan Website 5 halaman','Item baseline: Website 5 halaman'), 'Konfirmasi perubahan alamat dalam batas pekerjaan dan revisi yang telah disepakati.','SIMULASI','2026-12-13 11:25:00'),
(4,4,'DUPLICATE',0.9800,'Permintaan memiliki istilah yang sama dengan request #2 (Integrasi pembayaran).',1,2,NULL,JSON_ARRAY('Request sebelumnya #2: Integrasi pembayaran'), 'Lanjutkan pembahasan pada request sebelumnya; jangan membuat kalkulasi atau perubahan terpisah.','SIMULASI','2026-12-14 16:15:00'),
(5,5,'AMBIGUOUS',0.4800,'Ada tumpang tindih istilah halaman, tetapi classifier simulasi tidak dapat menentukan deliverable yang dimaksud.',1,2,1,JSON_ARRAY('Sebagian istilah cocok: halaman','Item baseline terdekat: Website 5 halaman'), 'Minta klien menjelaskan tujuan, konten, dan jumlah halaman sebelum menentukan status.','SIMULASI','2026-12-15 10:10:00'),
(6,6,'OUT_OF_SCOPE',0.6800,'Permintaan tema gelap tidak memiliki kecocokan kata kunci dengan item baseline aplikasi booking.',1,3,NULL,JSON_ARRAY('Permintaan menyebut tema gelap dan palet antarmuka','Baseline v1 mencatat autentikasi, daftar jadwal, dan alur booking'), 'Bandingkan dengan kontrak, lalu sepakati biaya dan jadwal sebelum approval.','SIMULASI','2026-12-15 13:50:00');

INSERT INTO impact_calculations (id,request_id,analysis_id,additional_hours,hourly_rate,additional_expenses,additional_days,available_capacity,labor_cost,total_additional_cost,estimated_new_project_value,projected_deadline,deadline_impact,capacity_impact,calculated_by,calculated_at) VALUES
(1,2,1,10,150000,300000,4,8,1500000,1800000,8600000,'2027-01-23','4_day_extension','over_capacity',1,'2026-12-03 09:30:00'),
(2,6,6,6,180000,0,2,12,1080000,1080000,13080000,'2027-03-02','2_day_extension','within_capacity',1,'2026-12-15 14:00:00');

INSERT INTO negotiation_drafts (id,request_id,created_by,body,model_label,created_at,updated_at) VALUES
(1,2,1,'Halo, terima kasih atas permintaan integrasi pembayaran. Setelah dibandingkan dengan baseline kontrak awal, integrasi ini merupakan perubahan ruang lingkup. Estimasi pekerjaan adalah 10 jam, biaya tambahan Rp1.800.000 termasuk biaya eksternal, dan jadwal bertambah 4 hari. Jika estimasi ini sesuai, mohon konfirmasi agar kami dapat mencatat perubahan pada baseline proyek. Draft ini perlu ditinjau sebelum dikirim.', 'SIMULASI','2026-12-03 09:40:00','2026-12-03 09:40:00');

INSERT INTO approvals (id,request_id,user_id,decision,reason,decided_at) VALUES
(1,2,1,'approved','Klien menyetujui estimasi tambahan Rp1.800.000 dan perpanjangan empat hari.','2026-12-03 10:00:00'),
(2,5,1,'needs_clarification','Mohon jelaskan tujuan halaman, konten yang diperlukan, dan jumlah halaman.','2026-12-15 10:15:00');

INSERT INTO audit_logs (user_id,project_id,action,object_type,object_id,details,created_at) VALUES
(1,NULL,'register','user',1,JSON_OBJECT('source','seed demo'),'2026-11-20 08:55:00'),
(1,1,'project_created','project',1,JSON_OBJECT('name','Website Company Profile'),'2026-11-20 09:00:00'),
(1,1,'contract_uploaded','contract',1,JSON_OBJECT('original_name','Ringkasan kontrak website','has_file',false),'2026-11-20 09:01:00'),
(1,1,'baseline_version_created','scope_version',1,JSON_OBJECT('version',1),'2026-11-20 09:02:00'),
(1,1,'request_classified','request',2,JSON_OBJECT('classification','OUT_OF_SCOPE','model_label','SIMULASI'),'2026-12-02 14:20:00'),
(1,1,'impact_calculated','request',2,JSON_OBJECT('additional_hours',10,'total_additional_cost',1800000),'2026-12-03 09:30:00'),
(1,1,'negotiation_draft_created','request',2,JSON_OBJECT('draft_id',1),'2026-12-03 09:40:00'),
(1,1,'request_approved','request',2,JSON_OBJECT('approval_id',1,'reason','Klien menyetujui estimasi','version',2,'classification','OUT_OF_SCOPE'),'2026-12-03 10:00:00'),
(1,2,'project_created','project',2,JSON_OBJECT('name','Aplikasi Booking Mobile'),'2026-12-01 09:00:00'),
(1,2,'contract_uploaded','contract',2,JSON_OBJECT('original_name','Ringkasan kontrak aplikasi booking','has_file',false),'2026-12-01 09:01:00'),
(1,2,'request_classified','request',5,JSON_OBJECT('classification','AMBIGUOUS','model_label','SIMULASI'),'2026-12-15 10:10:00'),
(1,2,'clarification_requested','request',5,JSON_OBJECT('approval_id',2,'reason','Minta detail halaman','version',null),'2026-12-15 10:15:00');
