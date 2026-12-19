[Indeks](README.md) · [UI dan metrik](08-product.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](15-migration.md)

# 09 — Transisi v1 ke v2 dan verifikasi

Dokumen ini adalah rencana. Tidak ada perintah migrasi atau aktivasi produksi yang harus dijalankan pada Fase 1. Sebelum merancang DDL, cocokkan [entity v1](../../packages/server/src/entities/index.ts), [migration yang tersedia](../../packages/server/src/database/migrations), metadata yang benar-benar aktif dan sampel data berizin. Inventarisasi volume, null, duplikat, timezone, custom field, orphan dan versi data eksternal.

## Urutan pekerjaan

| Fase | Keluaran | Gerbang pemeriksaan |
|---|---|---|
| 1 | Arsitektur dan aturan bisnis | Review skenario dan keputusan agency terdokumentasi |
| 2 | ERD fisik, DDL, OpenAPI, policy, event schema, migration manifest | Simulasi constraint, pemetaan dan rollback |
| 3 | Application shell, registry, identity, permission, audit, outbox | Uji penolakan API, UI dan worker |
| 4 | Contact, organization, enquiry, delegation | Deduplikasi, merge, replay, SLA dan coverage |
| 5 | Property, ownership, seller opportunity, valuation | Satu orang, beberapa aset dan penilaian historis |
| 6 | Agreement, listing, integrasi website | Private listing, konflik, mandat dan publikasi dua bahasa |
| 7 | Buyer, search, assessment | Co-buyer, multiple purchase, advisor terbatas |
| 8 | Matching, collaboration, calendar, viewing | Uji lintas agent dan feedback terpisah |
| 9 | Negotiation, offer, closing | Race dua agent, cancellation dan completion |
| 10 | Commission, invoice, payment, payout | Rekonsiliasi sampai sen dan reversal |
| 11 | Documents lanjutan, Studio, reporting | Izin per versi dan hasil render |
| 12 | Automation, My Day, management | Replay, recovery, digest dan drill-down |
| 13 | Migrasi rehearsal, regresi, UAT | Selisih dijelaskan, rollback diuji dan sign-off |
| 14 | Cutover, monitoring dan stabilisasi | SLA, data, publikasi dan keuangan terverifikasi |

Permission, link dokumen, task minimal, event dan audit dibangun sebelum fitur pertama yang memakainya. Uji end-to-end setiap irisan, jangan menunggu Fase 13 untuk menguji integritas.

## Isolasi lingkungan

- Gunakan branch Git implementasi terpisah, database Neon terisolasi dan dataset Sanity untuk pengujian. Mulai dengan data sintetis atau salinan tersamarkan yang diizinkan. Pastikan tidak ada penulisan ke provider produksi dari dry-run. Nonaktifkan email, WhatsApp, e-signature, calendar, payout, social dan webhook keluar atau gunakan stub khusus.
- Periksa [build Vercel](../../scripts/vercel-build.sh). Baseline menjalankan migration yang pending saat build production dan dapat mengisi ulang database demo pada preview dengan DEMO_DATABASE. Jangan menghubungkan preview demo ke rehearsal data. Pisahkan migrasi besar dan cutover dari build otomatis sebelum menambahkan migration yang mengubah data.
- [CI saat ini](../../.github/workflows/ci.yml) menyertakan job Sanity live untuk dataset dev. Jalankan pengujian storage, webhook dan job dengan kredensial nonproduksi. Jangan merekam payload pribadi di fixture, screenshot, log atau artefak CI.
- Bedakan environment pada job lease, callback, file bucket, mapping Sanity, provider identity dan queue. Sediakan switch penghentian publikasi, dispatch, penerimaan mutasi dan consumer per integrasi.

## Pemetaan dan penanganan data ambigu

Setiap batch mencatat runId, versi transformasi, cut-off, sourceTable, sourceId, sourceRevision atau checksum, targetType, targetId, decision, confidence, evidence, actor dan status. Kunci unik per kombinasi sumber, tujuan dan fungsi mapping memungkinkan satu record menjadi beberapa target tanpa duplikasi saat replay. Simpan daftar pengecualian dengan PIC dan status. Jangan menyimpan credential mentah pada manifest.

| Sumber v1 | Tujuan v2 | Rekonsiliasi dan aturan untuk data ambigu |
|---|---|---|
| user, role, record_share, app_setting | Account, capabilities, team, grants, policy | Pertahankan principal dan histori. Terjemahkan tiap permission secara eksplisit. Scope tak dikenal ditolak. Review grant eksternal, sesi dan akun nonaktif |
| metadata, pipeline, option_list, tag | Registry, definisi custom, template dan alias | Map stable key, label EN/ES dan unit. Simpan konfigurasi lama untuk histori. Jangan menyalin cascade global |
| buyer dan owner | Party, Contact, metode kontak, roles | Match terverifikasi dengan alias. Nama, email atau telepon keluarga yang ambigu masuk review. Pertahankan kedua relasi agent |
| consent_record | Consent history | Pelihara wording, waktu, tujuan dan withdrawal. Authorization tak diketahui tidak dianggap diberikan |
| buyer.searchCriteria, finance | Purchase, satu SearchProfile awal bila relevan, optional legacy assessment | Snapshot kuantitas yang diketahui. Status bank lama tanpa bukti tidak otomatis approved. Advisor assignment membutuhkan authorization valid |
| owner valuation fields dan submission | Property candidate, SellerOpportunity, Valuation | Gunakan bukti per alamat dan waktu. Bandingkan payload lama bila tersedia. Jangan menciptakan hasil inspeksi atau histori yang sudah hilang |
| owner fee, minimum, expiration, consent | Kandidat terms per aset | Untuk banyak aset, blokir aktivasi dan minta verifikasi per agreement. Bahkan satu aset tidak membuktikan kontrak signed |
| property, property_price_change, website_attribute | Property, periode Listing, Publication, price history, katalog | Pertahankan kode RV, alias, locale dan mapping. Cek unit, operasi dan duplikasi. Sold tanpa bukti Deal ditandai histori eksternal dan dikeluarkan dari pendapatan baru |
| owner_property | Ownership atau representative link | Role, share dan bukti. createdAt hanya menunjukkan waktu pencatatan. Cari bukti tanggal peralihan secara terpisah. Unknown period ditandai perlu review dan akses histori dibatasi |
| website_submission, website_event | Receipt, Enquiry, Attribution, Event | Simpan external ID agar replay aman. Kunjungan yang tidak direkam tetap unknown |
| buyer_property_match, collaboration_request | Interest, Recommendation dan Collaboration | Tentukan Purchase dan periode Listing yang benar. State terakhir tidak membuktikan seluruh rangkaian. Hitung ulang match aktif |
| portal_collection, portal_link | Collection, ExternalProperty, Item | Pertahankan urutan, sumber, status dan bukti pengiriman yang ada |
| deal, deal_offer | Negotiation, putaran, Deal bila penerimaan terkonfirmasi | Offer awal atau counter saja tidak membuat Deal v2. Reserved, completed atau failed perlu cek pihak, aset, periode, bukti dan duplikasi. Jangan merekayasa acceptance jika dokumen kurang |
| deal fee, splits, commissionStatus | Snapshot, saldo pembuka terverifikasi atau pengecualian | Hindari menghitung ulang kesepakatan lama dengan terms baru. Tahan Received tanpa bukti transaksi untuk konfirmasi sebelum mencatat payment. Laporkan selisih untuk finance |
| calendar_event, calendar_event_link | Appointment, Viewing, participation dan provider mapping | Periksa peserta, owner dan periode. Jangan menandai completed hanya karena tanggal lewat. Semua komentar lama privat sampai disetujui |
| task, activity, record_comment, notification | Task, Activity, Comment dan history | Pertahankan aktor dan audience. Jangan mengirim ulang notifikasi atau mengaktifkan ulang deadline lampau |
| document, document_version, signature_request, media_file, stored_blob | Version, Link, file metadata dan signing evidence | Verifikasi checksum, ukuran, akses, status dan tautan. Quarantine link yang tidak jelas |
| marketing_template, marketing_asset, social_post | Template, asset, scheduled intent | Pertahankan ownership dan output lama. Review jadwal dan receipt sebelum menghidupkan dispatch |
| integration, calendar_connection, whatsapp_message dan chat | Koneksi, mapping dan histori terbatas | Jangan menghubungkan ulang pihak yang salah atau mereplay pesan. Lakukan verifikasi provider terpisah |
| audit_log, import_job, auth/session | Histori read-only dan referensi sumber | Pertahankan integritas audit. Jangan menduplikasi token ke preview. Rencanakan re-auth bila semantik permission berubah |

### Rehearsal dan cutover

1. **Inventory.** Tetapkan PIC engineering, QA, manager dan finance. Tentukan target waktu pemulihan dan kehilangan data yang diterima. Simpan backup sumber dan uji pemulihannya di lingkungan bersih. Dokumentasikan baseline per tabel, status, nilai uang dan provider.
2. **Expand.** Tambah struktur kompatibel di lingkungan terisolasi. Jangan menghapus kolom asal atau menyetel v2 menjadi writer. Pisahkan kredensial dan nonaktifkan efek eksternal.
3. **Backfill.** Urutkan principal dan policy, Party dan Property, ownership, opportunity, valuation, agreement dan listing, Purchase, aktivitas komersial, Deal dan finance, lalu dokumen, ACL, task, histori dan mapping. Gunakan batch dengan watermark stabil dan checkpoint. Proses ulang batch yang sama harus menghasilkan jumlah dan nilai sama.
4. **Shadow read.** Bandingkan halaman dan laporan tanpa menjalankan aksi atas nama user. Selisih karena definisi baru harus dijelaskan secara terukur, misalnya tiga offer menjadi satu Deal. Uji dengan principal berbeda termasuk yang ditolak.
5. **Final delta.** Pilih jendela perubahan. Tahan writer v1, worker pengirim dan scheduler. Tetap terima submission lewat inbox durable terpisah. Terapkan delta, termasuk deletion tombstone dan perubahan ACL, sampai watermark final. Pastikan tidak ada dua consumer yang mengirim efek sama.
6. **Switch.** Aktifkan satu router writer dan satu consumer berwenang per jalur. Uji deep link, sesi, ACL, enquiry tertahan, file, harga, konflik dan saldo. Buka bertahap untuk tim internal, kemudian aktifkan dispatch satu provider per waktu setelah bukti rekonsiliasi.
7. **Observe.** Bandingkan count, orphan, job lag, SLA, error, publikasi usang dan saldo selama periode yang disepakati. Pertahankan v1 read-only sampai gerbang rollback, retensi dan sign-off terpenuhi. Pembersihan schema lama adalah pekerjaan terpisah.

### Hentikan rilis bila

- Ada akses lintas agent yang tidak sah, data privat di Owner Report, orphan transaksi aktif, reservasi ganda atau kehilangan submission.
- Sisa saldo, allocation dan payout tidak dapat direkonsiliasi tepat hingga unit minor. Data ambigu memiliki disposition eksplisit. Blokir proses terdampak sampai review, jangan menyembunyikannya dari daftar pengecualian.
- Status website melanggar mandat atau tidak dapat dikendalikan. Provider tidak memiliki mekanisme dedupe, pause atau rekonsiliasi yang diperlukan.
- Backup, pemulihan, pencatatan perubahan setelah cutover atau owner insiden belum siap.

### Rollback

Sebelum write v2, kembalikan router ke v1 yang konsisten dan lanjutkan antrean terverifikasi. Sesudah write v2, hentikan mutasi dan delivery, pertahankan inbox, simpan delta dan receipt provider. Rekonsiliasi semua perubahan pascaswitch termasuk edit kontak, consent, reservasi, uang dan file. Jalankan reverse mapping yang sudah diuji hanya untuk representasi aman. Jika beberapa purchase atau mandate tidak bisa masuk v1 tanpa kehilangan makna, gunakan mode read-only terbatas dan forward fix. Jangan menimpa database baru dengan backup lama atau mengulang transfer eksternal. Verifikasi kembali izin, jumlah, saldo dan queue sebelum resume.

## Matriks penerimaan

Gunakan fixture sintetis dan clock terkendali. Setiap skenario memeriksa hasil API, fakta tersimpan, efek yang seharusnya tidak muncul, akses role lain dan audit. Bukti minimum meliputi ID uji, commit, lingkungan, versi policy, hasil, log tersaring dan pemilik tindak lanjut.

| ID | Kondisi dan tindakan | Hasil yang diwajibkan |
|---|---|---|
| T01 | Orang sama menjadi Owner dan Buyer dengan PIC berbeda | Satu Party, dua konteks, tab dan jumlah sesuai scope |
| T02 | Dua orang menggunakan nomor keluarga, merge diusulkan | Review tanpa auto-merge, alias dan consent terjaga |
| T03 | Enquiry sama dikirim ulang dan enquiry baru berikutnya | Satu receipt per occurrence, dua SLA independen |
| T04 | Jumat sore, auto-ack, libur dan assignment baru | Timer mengikuti kalender dan response manusia, tanpa reset |
| T05 | Owner dengan tiga properti dan fee berbeda meminta valuation keempat | Record baru, alamat pribadi dan fee lama utuh |
| T06 | Dua ownership overlap diinput paralel melebihi 100% | Hanya kombinasi valid yang commit |
| T07 | Dua valuation, proposal ditolak dan Owner kembali | Laporan lama tetap, episode baru terpisah |
| T08 | Klik Prepare listing dua kali, lalu mandat langsung pada aset kedua | Satu draft per intent, tidak wajib valuation |
| T09 | Dua penandatangan, callback duplikat dan start masa depan | Belum Active sampai lengkap dan efektif |
| T10 | Fee 5% berubah 4% saat Deal berjalan | Snapshot lama utuh, penyesuaian hanya lewat approval |
| T11 | Private listing dan import website tanpa owner | Tidak autopublish atau mengarang mandat |
| T12 | Buyer bersama punya dua alternatif dan satu investasi | Dedup match per tujuan, pembelian pertama tidak menutup investasi |
| T13 | Advisor ditugaskan lalu consent dicabut | Tolak API, file, export tertunda dan akses cache berikutnya |
| T14 | Required missing, excluded true, score semua kecuali satu fitur dari tiga | Needs verification, ineligible, dan score 95 pada fixture masing-masing |
| T15 | Penolakan karena harga vs lokasi lalu harga turun | Hanya calon relevan mendapat saran agent, tanpa pesan otomatis |
| T16 | A owner, B listing, C buyer, D viewing, E advisor | Uji matriks bab 05 termasuk query count, search dan notifikasi |
| T17 | Ganti owner pada appointment, manipulasi relasi saat submit | Pilihan tidak valid dibersihkan, server menolak pasangan tidak sah |
| T18 | Tour tiga stop, satu no-show, satu reschedule | Hanya kunjungan selesai masuk KPI, timer lama dibatalkan |
| T19 | Catatan privat berisi budget, PDF dan email ke owner | Teks privat tidak muncul di output mana pun, termasuk periode owner lama |
| T20 | Website offer langsung dengan bukti deposit | Offer dan dokumen tersimpan, tanpa Deal, receipt dana atau fee terkonfirmasi |
| T21 | Dua agent menerima offer berbeda serentak dan retry pemenang | Satu Deal utama, satu respons konflik, replay ID sama, satu forecast |
| T22 | Dua reservasi bersamaan pada satu aset | Maksimal satu commit, rollback tanpa task yatim |
| T23 | Mortgage gagal, ada backup, mandat aktif lalu skenario expired | Available hanya pada kasus sah, backup tidak menjaga Reserved, refund tetap ditindaklanjuti |
| T24 | Cash sale selesai ketika invoice belum dibayar | Mortgage dilewati, Sold dan outstanding berjalan independen |
| T25 | Buyer menjual kembali aset yang sama bertahun kemudian | Aset sama, periode dan listing baru, laporan terisolasi |
| T26 | Fee €15.000, partner €3.000, role ganda dan pecahan sen | Alokasi tepat €12.000, baris role tetap dan partner tidak dikurangi dua kali |
| T27 | Invoice €15.000, bayar €5.000 dan €4.000 lalu reverse kedua | Outstanding €6.000 kemudian €10.000, tanpa payout ganda |
| T28 | Sanity mengubah Reserved menjadi Available, ES sukses EN gagal | Konflik komersial, status CRM bertahan, retry per locale |
| T29 | Hapus Plot ketika ada template dan profile aktif | Preview lengkap, stale preview ditolak, snapshot lama utuh |
| T30 | Nama panjang EN/ES dan harga berganti sesaat sebelum posting | Render lengkap atau export diblokir dengan alasan, versi lama tidak dikirim |
| T31 | Worker mati setelah efek provider, callback terbalik | Rekonsiliasi receipt, tanpa kirim ulang ambigu atau status mundur |
| T32 | Coverage selesai setelah reassignment permanen | Routing terbaru bertahan, akses sementara berakhir, hak lama tidak berubah |
| T33 | Tracking view belum tersedia dan offer tanpa viewing | Tampilkan N/A dan hindari kunjungan fiktif pada funnel |
| T34 | Migrasi diulang, beberapa owner tidak punya terms terverifikasi | Tidak ada duplikat, unresolved masuk review tanpa aktivasi |
| T35 | Rollback setelah write v2 dan receipt eksternal | Delta terlindungi, tidak kehilangan perubahan atau menggandakan efek |
| T36 | Akses via role sempit pada UI mobile dan desktop | Picker, status, avatar dan filter konsisten, deep link tidak membocorkan data |
| T37 | Worker memproses listing expired tanpa browser aktif | Tidak ada distribusi baru, withdrawal tercatat dan kegagalan terlihat |
| T38 | Pembuatan Deal gagal sesudah offer diubah dalam transaksi | Atomic rollback, tidak ada acceptance parsial atau event palsu |

## Strategi pengujian

- Unit dan property-based untuk komposisi izin, nilai uang, threshold, tanggal, overlap, scoring, rounding dan transition guards.
- Integration dengan PostgreSQL nyata dan dua koneksi untuk T06, T21, T22, T27 dan T38. Simulasikan retry, timeout dan restart. SQLite atau mock tunggal tidak memvalidasi lock PostgreSQL.
- Contract tests pada pengirim Web dan penerima CRM dengan fixture sintetik, file, callback signature, locale dan urutan revision. Gunakan provider palsu untuk simulasi hasil ambigu.
- Regresi dari [tes deals](../../packages/server/src/deals.e2e.spec.ts), [work](../../packages/server/src/work.e2e.spec.ts), [dashboard](../../packages/server/src/dashboard.e2e.spec.ts), [contacts](../../packages/server/src/contacts.e2e.spec.ts) dan [properties](../../packages/server/src/properties.e2e.spec.ts). Ganti assertion yang sengaja berubah dengan perilaku v2 dan dokumentasikan alasannya.
- UAT dengan agent, manager, advisor dan finance. Ukur jumlah input ulang, keberhasilan tindakan, keterlambatan dan kemampuan menemukan pekerjaan yang perlu perhatian. Uji hasil file asli dan seluruh jalur penolakan akses.

**Definition of done per fitur.** Relasi dan migrasi, guard, DTO, UI EN/ES, audit, automation, rollback, metrik dan test positif serta negatif sesuai bab ini. Skenario di atas adalah target verifikasi. Tidak ada pernyataan bahwa aplikasi v2 telah melewatinya.
