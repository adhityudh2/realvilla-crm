# REALVILLA CRM v2 — Spesifikasi teknis

**Fase 1 · Rancangan target · Revisi 1.1**

Pembaca utama adalah tim produk, engineer, QA, dan pengelola operasional Realvilla. Dokumen ini menentukan perilaku yang hendak dibangun. Nama tabel, rute, contoh payload, dan event v2 adalah usulan kontrak. Belum ada migrasi, endpoint, ataupun perubahan aplikasi v2 yang diaktifkan oleh dokumentasi ini.

**Tujuan Luis.** Setiap agent dapat menangani klien, properti, dokumen, dan materi sendiri. Luis bisa melihat keputusan yang membutuhkan intervensinya tanpa membuka satu per satu profil. Website dan CRM harus menampilkan kondisi komersial yang konsisten.

## Panduan perubahan kode

**Mulai dari [peta kode v1 → v2](10-code-map.md).** Bab 10–15 menelusuri alur dari React ke controller NestJS, TypeORM, tabel, worker, dan assertion tes. Tautan baris mengacu ke revisi yang diaudit. Contoh target di sebelahnya menjelaskan apa yang harus diganti dan apa yang dipertahankan. Kode dalam Markdown belum menjadi fitur aplikasi.

| Panduan teknis | Contoh pertanyaan yang dijawab |
|---|---|
| [10 · Peta kode](10-code-map.md) | Di mana menambahkan modul v2, concurrency, idempotency, dan audit transaksi? |
| [11 · Identitas dan record](11-records.md) | Mengapa alamat diminta lagi? Bagaimana satu klik Prepare listing bergerak dari React sampai database? |
| [12 · Offer, transaksi, uang](12-closing.md) | Bagaimana memisahkan Deal dari offer masuk dan mencegah forecast ganda? |
| [13 · Akses dan laporan](13-privacy.md) | Di mana komentar buyer sampai ke email Owner dan di mana batas DTO baru? |
| [14 · Integrasi dan worker](14-runtime.md) | Siapa yang menulis status, kapan retry aman, serta bagaimana menyamakan KPI dan isi daftar? |
| [15 · Schema dan tes](15-migration.md) | Bagaimana membalik FK offer, mengonversi data lama, menghentikan writer lama dan mengganti assertion? |

## Spesifikasi produk dan aturan domain

| Bab | Keputusan dan keluaran |
|---|---|
| [01 · Arsitektur dan kamus data](01-model.md) | Batas modul, identitas, ERD, kardinalitas, tipe, sumber kebenaran dan constraint |
| [02 · Enquiry sampai publikasi](02-seller.md) | Deduplikasi, assignment, valuation, ownership, proposal, agreement, listing, perubahan harga |
| [03 · Buyer dan kolaborasi](03-buyer.md) | Purchase, assessment, scoring, interest, collection, appointment, viewing |
| [04 · Transaksi dan keuangan](04-transactions.md) | Offer, Deal, penguncian, pembatalan, completion, deposit, invoice, payout |
| [05 · Hak akses dan privasi](05-access.md) | Peran, keputusan akses tingkat record dan field, delegasi, dokumen, laporan eksternal |
| [06 · Operasional dan automation](06-automation.md) | Event, workflow, next action, jadwal, retry, handover, notifikasi |
| [07 · API dan integrasi](07-contracts.md) | REST, contoh request dan error, Sanity, website, provider, resolusi konflik |
| [08 · Pengalaman pengguna dan laporan](08-product.md) | Navigasi, komponen, layar, Marketing Studio, definisi KPI |
| [09 · Transisi dan verifikasi](09-delivery.md) | Pemetaan v1, migrasi, rekonsiliasi, rollback, pengujian dan kriteria rilis |

**Cara memakai spesifikasi.** Untuk membangun fitur, mulai dari alur di bab 02–04. Periksa data di 01, batas akses di 05, efek samping di 06, dan kontrak di 07. Cocokkan hasil di UI dan laporan dengan 08. Gunakan matriks uji 09 sebelum menutup pekerjaan. Setiap perubahan keputusan harus memperbarui bab terkait dan contoh uji pada revisi yang sama.

## Bahasa keputusan

- **Wajib** berarti aturan integritas atau perilaku yang harus dipenuhi semua jalur, termasuk impor, bulk edit, webhook dan job.
- **Default** berarti kebijakan awal yang boleh diubah pengelola berwenang. Simpan versi, waktu efektif dan pelaku perubahan. Jangan hitung ulang histori diam-diam.
- **Usulan teknis** memberi acuan untuk Fase 2. Finalisasi nama fisik, DDL, OpenAPI, indeks, kapasitas dan target performa dilakukan setelah memeriksa data aktual.
- **Perlu keputusan agency** berarti fitur tetap dapat dirancang dan diuji dengan fixture. Fitur terkait tidak boleh mengambil keputusan komersial nyata berbasis contoh dalam dokumen.

## Perjalanan satu listing

Contoh berikut memakai data sintetis. Agent A menjaga hubungan dengan penjual, B menangani listing, C menangani pembeli, dan D menggantikan B saat kunjungan.

| Tindakan user | Yang dicatat sekali | Yang tidak boleh terjadi |
|---|---|---|
| Owner meminta penilaian apartemen | Enquiry, Property awal, Seller Opportunity, Valuation dan penugasan | Alamat pribadi berubah atau valuation villa milik orang yang sama tertimpa |
| B melakukan inspeksi kedua | Valuation baru dengan snapshot dan pembanding sendiri | Laporan sebelumnya ikut berubah |
| A memilih Prepare listing | Draft memakai aset dan foto yang diizinkan, checklist agreement | Membuat aset duplikat atau langsung memublikasikan |
| Agreement efektif dan review lulus | Listing dapat dipasarkan melalui kanal yang diizinkan | Izin untuk website dianggap izin semua kanal |
| C melihat kecocokan dan menjadwalkan D | Interest, Viewing dan akses koordinasi terbatas | D otomatis mendapat data bank atau hak komisi |
| Tiga pembeli mengirim penawaran | Tiga negosiasi terpisah, versi offer dan bukti | Tiga penjualan masuk forecast |
| Seller menerima satu offer | Satu Deal utama, terms snapshot dan tim | Dua reservasi bersamaan |
| Pembiayaan gagal | Review deposit dan availability, pertimbangkan backup | Mengaktifkan kembali listing setelah izin berakhir |
| Penjualan pengganti selesai | Listing ditutup, ownership diverifikasi, invoice tetap dapat ditagih | Semua pekerjaan seller dan buyer lain ditutup |
| Aset dipasarkan lagi | Listing dan periode akses baru pada aset lama | Laporan pemilik baru berisi catatan pemilik lama |

## Keputusan inti

1. **D01 — Identitas.** Orang atau organisasi dapat berperan sebagai beberapa pihak. Peran berasal dari hubungan bertanggal. Buyer dan Owner merupakan tampilan kerja.
2. **D02 — Unit pekerjaan.** Setiap permintaan masuk dihitung sebagai enquiry tersendiri. Setiap tujuan jual atau beli mempunyai opportunity dengan penanggung jawab dan langkah berikutnya.
3. **D03 — Inventaris.** Property bertahan selama riwayat aset. Ownership, Valuation, Agreement dan Listing memiliki periode dan identitas sendiri.
4. **D04 — Penawaran.** Negosiasi dapat paralel. Penerimaan yang dikonfirmasi melahirkan satu Deal utama. Verifikasi deposit dan reservasi merupakan keputusan terpisah.
5. **D05 — Keuangan.** Nilai kontrak, tagihan, uang masuk, alokasi dan pembayaran agent harus dapat direkonsiliasi secara terpisah.
6. **D06 — Delegasi.** Penugasan, kehadiran, cakupan baca/tulis dan hak komisi dinilai sendiri-sendiri.
7. **D07 — Konsistensi.** Satu tindakan bisnis mengubah fakta terkait secara atomik. Proyeksi, notifikasi dan sinkronisasi dapat diulang dengan aman.
8. **D08 — Operasional.** Record aktif memiliki PIC atau antrean yang dimonitor, berikut tindakan atau tanggal review. Dashboard mengarah ke record yang sama dengan hitungannya.
9. **D09 — Cakupan awal.** Satu agency dengan beberapa tim, proses jual beli, antarmuka EN/ES dan mata uang EUR. Pertahankan data rental yang ada. Blokir penggunaan aturan penjualan otomatis untuk rental sampai workflow rental disetujui. Portal client, aplikasi native dan AI adalah perluasan terpisah.

## Titik awal yang diperiksa

Baseline [CRM 1559688](https://github.com/adhityudh2/realvilla-crm/tree/1559688b912dcb6338a90ff7312344c39cd196d9) dan [Web 521473a](https://github.com/adhityudh2/realvilla-web/tree/521473a2a300f6d1d1df1748c6c3771d201c7c70). [Fase lama](../PHASES.md) mendeskripsikan v1. Perbandingan ini berdasarkan kode, tanpa asumsi tentang isi database produksi.

| Fakta v1 | Perubahan yang harus dapat diuji |
|---|---|
| [Buyer, Owner, Property dan Deal](../../packages/server/src/entities/index.ts) menyatukan beberapa lifecycle | Migrasi ke identitas bersama dan riwayat per proses |
| [Website lead](../../packages/server/src/modules/leads/leads.service.ts) dapat membuat Deal saat offer masuk | Webhook menghasilkan Offer untuk direview |
| [Cascade Deal](../../packages/shared/src/deals.ts) menulis stage global | Hitung badge dari konteks opportunity dan listing yang benar |
| [Dashboard](../../packages/server/src/modules/reports/dashboard.service.ts) memakai Deal sebagai sumber beberapa metrik | Pisahkan offer, transaksi, ledger dan cohort |
| [Owner Report](../../packages/server/src/modules/reports/owner-report.service.ts) dapat membawa komentar bebas | Buat proyeksi eksternal per penerima dengan allowlist |
| [Sinkronisasi Sanity](../../packages/server/src/modules/website/website-sync.service.ts) memetakan status masuk | Pisahkan status publikasi dari keputusan transaksi |

## Keputusan sebelum aktivasi nyata

| Pemilik keputusan | Yang harus disetujui | Perilaku selama belum disetujui |
|---|---|---|
| Luis / Manager | Jam kerja, kalender libur, zona, kapasitas agent, SLA, cakupan tim, handover | Gunakan fixture terisolasi, tampilkan antrean tanpa reassignment otomatis |
| Manager / pihak yang diberi wewenang | Bukti mandat, syarat tanda tangan, publikasi, masa izin, reservasi, penutupan, refund | Tahan aksi terkait dan minta review |
| Kepala finance | Basis fee, pajak, pembulatan, mitra, kapan fee timbul, payout dan approval | Estimasi berlabel, tanpa invoice atau payout otomatis |
| Penanggung jawab privasi | Tujuan akses, retensi per kategori, consent, penghapusan dan export | Akses minimum, distribusi eksternal dinonaktifkan sampai disetujui |
| Produk dan engineering | Konflik data, rental, referensi lama, target pemulihan, scheduler dan kapasitas | Data ambigu masuk review, rilis bertahap di lingkungan terisolasi |

Contoh harga, tanggal, durasi, dan persentase di seluruh bab adalah data pengujian atau default usulan. Ketentuan kontrak dan keuangan aktual harus direkam sebagai kebijakan agency yang berlaku.

## Peta kebutuhan Luis ke verifikasi

Gunakan ID aturan [R01–R38](06-automation.md) dan skenario penerimaan [T01–T38](09-delivery.md) saat menulis tiket dan memeriksa perubahan lintas modul.

| Kebutuhan | Titik masuk spesifikasi | Automation | Contoh skenario |
|---|---|---|---|
| Informasi buyer, kriteria, riwayat dan properti eksternal | [Purchase dan koleksi](03-buyer.md) | R17–R22 | T01, T12, T14–T16 |
| Pemilik, nilai, beban, dokumen, fee dan eksklusivitas | [Seller dan mandat](02-seller.md) | R04–R11 | T05–T11, T25 |
| Properti, foto, sinkronisasi website dan matching | [Integrasi](07-contracts.md) | R12–R16, R21 | T08, T11, T14, T28, T37 |
| Marketing, template dan brochure personal | [Produk](08-product.md) | R14, R16, R37 | T29–T31 |
| Calendar, viewing report, follow-up dan deadline | [Agenda](03-buyer.md), [operasional](06-automation.md) | R01–R03, R23–R32 | T03–T04, T17–T24 |
| Advisor terbatas dan data tiap agent | [Matriks izin](05-access.md) | R18–R19, R22 | T01, T13, T16, T19 |
| Dashboard, penjualan dan komisi | [Transaksi](04-transactions.md), [KPI](08-product.md) | R28–R35, R38 | T21–T27, T33 |
| Kemandirian tim dan pengawasan Luis | [Handover dan digest](06-automation.md) | R02–R03, R36–R38 | T04, T16, T32, T36–T37 |
| Perlindungan data ketika beralih dari v1 | [Rencana transisi](09-delivery.md) | R01, R31–R38 | T28, T31, T34–T35, T38 |
