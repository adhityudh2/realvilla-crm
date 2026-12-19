[Indeks](README.md) · [API](07-contracts.md) · [Transisi dan verifikasi](09-delivery.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](14-runtime.md)

# 08 — Produk, desain interaksi, marketing dan reporting

## Navigasi berbasis pekerjaan

Menu mengikuti role dan saved views. Contact, Property, Listing dan Opportunity tetap mempunyai ID serta deep link stabil meski user membukanya melalui tab berbeda. Hindari dua formulir independen untuk pekerjaan yang sama.

| Area | Tampilan penuh | Default agent |
|---|---|---|
| Workspace | My Day, Inbox, Calendar, Tasks | Semua |
| Clients | Contacts, Buyers, Owners | Buyers, Owners, akses Contact melalui profil |
| Seller business | Seller Pipeline, Valuations, Agreements | Pipeline dengan tab terkait |
| Inventory | Properties, Listings | Properties dengan filter Active, Draft, Reserved, Sold, Withdrawn dan All assets |
| Commercial | Matching, Viewings, Negotiations, Deals | Tab kontekstual dan Deals |
| Marketing | Studio, Campaigns, Templates | Marketing |
| Resources | Documents, signing, requests | Documents |
| Finance | Commissions, Invoices, Payments, Payouts | My Commissions bila berhak |
| Management | Dashboard, Team, Approvals, Reports | Sesuai permission |
| Settings | Agency, users, access, pipelines, attributes, rules, integrations, audit | Personal settings |

**Detail page.** Header menampilkan identitas, status dengan dimensi yang relevan, PIC, quick actions. Overview memprioritaskan next action, informasi penting dan aktivitas terkini. Sisi kanan memuat appointment, task dan komentar. Mobile menata ulang menjadi satu kolom dengan aksi utama mudah dijangkau. Akses langsung ke deep link mengevaluasi permission baru.

| Halaman | Informasi dan tindakan |
|---|---|
| Contact | Profil, role yang terlihat, komunikasi, hubungan, consent, dokumen dan histori. Satu tombol Start purchase atau Start seller opportunity |
| Owner | Portfolio per aset dan periode, seller opportunities, valuation, agreement, Deal, documents, reports. Tanpa dropdown Sold global |
| Buyer | Pemilih Purchase aktif, co-buyers, qualification, financing summary, Search Profiles, Matches, Collections, Visits, Offers, Documents |
| Seller Pipeline | Board atau table per opportunity. Kartu memuat properti, owner, agent, urgency, waktu tahap, next action. Drag menjalankan guard yang sama dengan command |
| Valuation | Request, inspection, comparable, price range, proposal, laporan, Revalue dan Prepare listing |
| Property | Data fisik, ownership history, units, Google Maps, records, valuation dan listing history |
| Listing | Harga, status per kanal, mandate, readiness, media, matching, appointments, reports, marketing, bandingkan offer |
| Negotiation | Timeline setiap round, expiry, counteroffer, rejection reason, review bukti dan acceptance |
| Deal | Parties, coordinator, milestone paralel, transaction team, deposit, dokumen, fee summary berizin, review pembatalan/penutupan |
| Finance | Tabel kewajiban, saldo, alokasi dan bukti. Preview dampak sebelum approval, reversal dan payout |
| Website Health | Sync pending dan failed per bahasa, konflik, missing mapping, izin, tracking coverage dan link ke tindakan perbaikan |

## Konvensi komponen

1. Gunakan satu registry entity picker untuk semua form termasuk filter, modal, bulk assignment, task, share dan kalender. User menampilkan foto atau inisial dari nama user, nama dan role relevan. Party menampilkan avatar, organisasi dengan logo. Untuk listing gunakan thumbnail, reference, title, harga dan status. Agreement menampilkan reference, property, expiry dan status. Format pilihan aktif konsisten dengan daftar opsi.
2. Actor aktivitas berasal dari actorId atau snapshot nama aktor. Jika foto gagal, gunakan inisial nama. `Adhitya Yudha → AY` walaupun jenis kegiatannya Property linked. Gunakan icon sistem untuk automation dan label akun lama jika diperlukan. Jangan mengambil huruf dari judul aktivitas.
3. Registry status tunggal menyimpan domain, key, label EN/ES, icon, warna, tooltip dan urutan. Gunakan representasi sama di picker, filter, timeline, board, calendar dan detail. Jangan mengandalkan warna saja. Server menyuplai allowedActions untuk konteks aktual.
4. Date picker menghormati locale dan zona. Currency input menerima format lokal lalu menampilkan kembali tanpa kehilangan sen. Luas m² dan nilai boolean membedakan kosong dari nol. Label lokasi menerjemahkan kode katalog. Pisahkan alamat pribadi dan aset. Google Maps picker mendukung pencarian, klik pin, drag, edit koordinat serta fallback manual. Simpan presisi publik secara terpisah dari titik internal.
5. Global search `⌘K / Ctrl K` mencari nama, nomor, email, kode, alamat, mandate, Deal, dokumen, task dan appointment sesuai izin. Quick Create menerima konteks halaman, mendukung Contact, enquiry, buyer requirement, seller opportunity, valuation, property, appointment, task, offer, upload dan log activity.
6. Draft panjang memiliki autosave bertanda waktu, version check, discard dan peringatan unsaved changes. Tampilkan field relevan saja. Saat FK berubah, reset pilihan tak sah. Pada konflik tampilkan perubahan server tanpa membuang draft. Submit ganda menggunakan intent yang sama.
7. Uji keyboard, fokus modal, Escape, tab order, screen reader label, pesan inline, mode sempit dan dua bahasa. Bedakan empty, no access, failed, not configured, syncing, stale dan success. Tombol disabled menjelaskan syarat yang belum terpenuhi.

### Pengaturan katalog

Sediakan kelompok Details, Features dan **CRM Custom** dengan Plot serta atribut lokal lain. Atribut yang bersumber dari Sanity menyimpan mapping stabil. Saat penghapusan, tampilkan nama, tipe, unit, jumlah dan daftar record terdampak sesuai akses, termasuk property, search profile, filter, template dan kondisi automation. Beri pilihan batal, remap atau hapus nilai aktif dengan konfirmasi. Jangan menghapus dokumen Sanity melalui aksi hapus CRM Custom. Lihat [aturan dependensi](05-access.md).

## Marketing Studio

Template agency, team dan personal memiliki versi, audience, pemilik dan elemen brand terkunci. Buat Story, feed, carousel, Facebook, brochure, presentation, valuation pack, seller proposal, open house, just listed, price reduction, reserved, just sold dan agent intro dari sumber yang sah. Pisahkan versi internal proposal dari versi publik.

- Simpan listingId, sumber dan versi per field, foto yang dipilih, hak penggunaan, locale, layout, target dimension, crop, style, revision dan checksum hasil. Materi valuation memakai snapshot penilaian. Template personal tidak mengubah template rekan.
- **Nama lengkap wajib terbaca.** Ukur teks dengan font final, bungkus ke beberapa baris, geser blok yang diizinkan atau kecilkan font sampai batas readability template. Untuk kata panjang gunakan break yang aman. Jika masih tidak muat, sediakan layout alternatif atau blokir export dengan penjelasan. Tanpa ellipsis, clipping atau menimpa harga. Uji preview dan hasil PNG/PDF pada semua format termasuk EN/ES.
- Draft → Ready → Approved → Scheduled → Published. Outdated, Paused, Cancelled dan Archived menyimpan alasan. Perubahan harga, media rights, judul atau availability membatalkan approval turunan yang terdampak. Tampilkan diff, Update from listing dan preview untuk persetujuan ulang.
- Periksa ulang dependensi tepat sebelum dispatch. Hentikan iklan aktif untuk aset sold atau withdrawn, kecuali template status yang secara eksplisit diizinkan. Posting lintas provider mempunyai receipt masing-masing. Tampilkan kegagalan parsial. Tidak mengklaim published saat hanya masuk antrean.
- Hubungkan campaign dan enquiry berdasarkan attribution yang tersedia. Simpan unknown jika sumber tidak teridentifikasi.

## My Day dan pengawasan Luis

My Day menggabungkan pekerjaan milik user dan coverage aktif, menghilangkan duplikasi jika satu item berasal dari beberapa role. Urutan default critical deadlines, unanswered enquiries, agenda dekat, offer menunggu, overdue, follow-up, transaction tasks, matching dan administrasi. Sort dalam kelompok berdasarkan dueAt kemudian ID. Quick actions meliputi Call, WhatsApp, Email, Complete, Reschedule, Open dan Delegate. Mengklik tautan WhatsApp tidak membuktikan pesan terkirim.

Needs Attention adalah antrean pengecualian dengan severity, PIC, umur, deadline, alasan, tindakan dan escalation. Contoh filter lead mencakup buyer dan seller. Listing tanpa viewing membuka hanya listing yang memenuhi durasi tanpa viewing aktual. Approval queue memperlihatkan perubahan yang diminta, data pembanding, pengaju, dampak, expiry dan reviewer.

Daily digest mencakup hasil kemarin, jadwal hari ini, tunggakan dan keputusan manager. Gunakan bahasa, zona, scope serta preferensi penerima. Hindari detail yang tidak perlu dalam email. Link membuka query terotorisasi.

## Kontrak metrik

Gunakan rentang lokal `[start,end)` yang dikonversi ke UTC. Bedakan stok pada asOf, aktivitas dalam periode dan cohort yang masuk pada periode tertentu. Simpan timezone, filter, numerator, denominator, versi definisi dan waktu refresh. Rasio tanpa denominator tampil N/A. Drill-down memakai definisi identik dan scope yang sama. Snapshot yang sudah kedaluwarsa diberi stempel waktu.

| KPI | Unit dan formula | Pengecualian |
|---|---|---|
| Active buyers / owners | Count distinct party terkait Purchase aktif atau opportunity/mandat jual aktif | Pisahkan jumlah orang dari jumlah tujuan. Co-owner dihitung satu kali per orang |
| Open workload | Record aktif per PIC dan overdue, ditambah antrean belum ditugaskan | Peserta dan coverage tidak menduplikasi total agency |
| Response time | Menit kerja dari receipt ke respons manusia pertama, median dan p90 | Belum dijawab masuk antrean terpisah dan hitungan breach |
| SLA compliance | Enquiry eligible dijawab tepat waktu dibagi enquiry eligible yang dijawab atau sudah jatuh tempo | Abaikan retry, spam dan duplicate terkonfirmasi |
| Completed viewing | Distinct Viewing dengan completion dan attendance positif pada actualAt | Pisahkan jumlah visitor. Jangan menghitung scheduled, cancelled atau no-show |
| Active inventory | Listing unik sesuai marketing dan availability pada asOf | Bedakan aset draft, privatisasi dan publication. Bahasa tidak menambah unit |
| Pending offers | Current offer terbuka belum expiry per negotiation | Countered atau superseded tidak masuk |
| Sales / transaction value | Count distinct Deal completed dan jumlah final price menurut completionAt | Jangan menghitung perubahan label Property sebagai penjualan |
| Potential / forecast | Potensi listing eligible dipisah dari forecast satu Deal utama aktif per aset dengan terms terverifikasi | Fee tak diketahui ditandai missing. Jangan menambah kedua bucket |
| Invoiced / received / outstanding | Invoice issued bersih koreksi, kas terverifikasi menurut postedAt, saldo per asOf | Pisahkan unallocated, refund dan titipan |
| Agency retained / agent paid | Baris alokasi bagian agency dan payout aktual menurut waktu bayar | Hak komisi berbeda dari uang yang dibayarkan |
| Team performance | Peran dan PIC pada waktu peristiwa. Laporkan kontribusi dan hasil utama terpisah | Reassignment sekarang tidak menulis ulang kredit historis |

### Funnel dan atribusi

- Seller cohort mengikuti sellerOpportunityId dari Qualified, Valuation completed, Proposal sent, Agreement active hingga Listing activated. Ukur konversi mandat atas jumlah opportunity eligible. Tampilkan jalur langsung dan skip yang sah.
- Buyer cohort mengikuti purchaseId dari Qualified, Active Search, Viewing, Offer sampai Purchased. Gunakan peristiwa yang benar-benar terjadi. Direct offer tanpa viewing tetap terhitung sebagai offer.
- Listing cohort mengikuti listingId dan periode marketing untuk reach, enquiry, completed viewing, negotiation, reservation dan sale. Tampilkan jumlah listing yang mencapai tiap milestone dan volume kegiatan secara terpisah.
- Untuk konversi berurutan, intersect ID yang menempuh urutan sah. Jangan memaksa jumlah dengan minimum bar sebelumnya. Bandingkan sumber akuisisi Contact dan campaign enquiry secara terpisah. Tandai data migrasi yang milestone-nya tidak diketahui.

**Seller Performance Report.** Periode listing dan owner yang sah, harga, perubahan, views jika terukur, click, enquiry, completed viewing, jumlah minat yang boleh dibagikan, ringkasan offer, marketing, rekomendasi dan next action. Data tidak tersedia tampil Data unavailable. Gunakan pipeline privasi [bab 05](05-access.md) untuk setiap format dan pengiriman.
