[Indeks](README.md) · [Model data](01-model.md) · [Buyer](03-buyer.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](11-records.md)

# 02 — Dari enquiry ke listing aktif

**Tujuan.** Seorang agent dapat menangani satu permintaan valuation dengan satu formulir, melanjutkannya menjadi listing tanpa input ulang, dan membuka seluruh portfolio pemilik tanpa mencampur status beberapa rumah.

## Identifikasi dan Inbox

Terima contact form, property enquiry, valuation, mortgage, offer, telepon, walk-in, WhatsApp, referral, email, portal dan input manual. Simpan channel komunikasi terpisah dari sumber akuisisi asli dan campaign terbaru. Setiap permintaan baru memiliki SLA sendiri walaupun Contact sudah dikenal.

1. Validasi format dan identitas pengirim integrasi. Simpan submission, waktu terima tepercaya, versi consent, lampiran terbatas dan idempotency key. Retry identik menghasilkan ID semula.
2. Normalisasi telepon dengan kode negara yang diketahui, email dan nama. Utamakan mapping yang sudah diverifikasi. Jika telepon bersama, email ambigu, identitas bertentangan, atau calon Contact di luar scope, tampilkan kandidat tersamarkan dan jalur request access atau review. Jangan gabungkan orang berdasarkan kemiripan nama atau satu nomor.
3. Cari Property dari mapping Sanity per environment, alias listing, identifier terverifikasi atau alamat lengkap beserta unit. Pin Google Maps dipakai untuk saran. Satu gedung dapat berisi banyak unit. Konflik identitas masuk antrean.
4. Bila data tidak cukup, tahan pembuatan aset dan proses turunannya. Enquiry tetap memiliki PIC dan SLA. Jika cukup, tautkan Party yang sudah terkonfirmasi atau buat provisional Contact. Alamat rumah di form valuation hanya masuk konteks properti.
5. Pilih assignment. Saring akun aktif, scope, tim, jadwal, coverage, kapasitas dan bahasa. Dahulukan PIC proses yang sesuai, lalu relationship manager yang relevan, listing agent untuk calon buyer baru, area/spesialisasi, lalu round robin. Untuk kandidat setara, pilih beban aktif terendah dan giliran tertua secara atomik. Simpan kandidat terpilih dan alasan. Tanpa kandidat, gunakan antrean manager.
6. Catat respons manusia, hubungkan outcome dan resolusi. Tautkan ke opportunity yang sama hanya jika tujuan dan properti cocok. Auto-acknowledgement tidak menutup SLA.

| Enquiry | Tindakan default | Hasil yang perlu ditinjau |
|---|---|---|
| Contact umum | Minta klarifikasi dan catat kebutuhan | Identitas atau tujuan belum diketahui |
| Property enquiry | Hubungkan listing, purchase dan interest setelah identifikasi | Kode sudah dijual, unit ambigu, buyer lama dengan tujuan lain |
| Valuation | Property awal, seller opportunity, valuation requested | Aset sama dengan permintaan berjalan, wakil tanpa bukti, alamat belum lengkap |
| Mortgage | Task permintaan otorisasi assessment | Tanpa izin, tidak membuka financial profile ke advisor |
| Make an offer | Hubungkan purchase, listing, negotiation, offer dan lampiran | Penawaran terlambat, listing tertutup, bukti belum diverifikasi |

Enquiry bergerak dari `new → assigned → in_progress → resolved`. Resolusi membutuhkan outcome, waktu dan record tujuan atau alasan tanpa tindakan lanjut. `duplicate` menunjuk sumber, `spam/invalid/cancelled` membutuhkan alasan. Koreksi terotorisasi mempertahankan histori respons. Untuk SLA lihat [mesin aturan](06-automation.md).

### Merge Contact

Preview field yang bertentangan, dokumen, relasi, consent dan seluruh assignment. Pilih nilai kanonis per field, pertahankan provenance, redirect ID lama, tolak relasi yang bertentangan dan catat mapping sebelum/sesudah. Persetujuan atas satu tujuan tidak meluas ke tujuan lain. Evaluasi ulang sharing per konteks. Koreksi merge memerlukan histori pemetaan, review terhadap perubahan sejak merge dan tindakan kompensasi terotorisasi.

## Seller Opportunity

Satu peluang menangani satu aset pada satu periode pembicaraan. Tiga unit pada satu alamat berarti tiga opportunity, opsional satu portfolioGroup. Role pihak meliputi calon seller, owner terverifikasi, co-owner dan wakil. Bedakan pernyataan awal dengan bukti wewenang.

| Tujuan | Guard dan catatan yang disimpan | Langkah berikut |
|---|---|---|
| `new` | Contact atau calon pihak dan sumber | Hubungi pemohon |
| `contacted` | Aktivitas manusia beserta outcome | Kualifikasi |
| `qualified` | Property teridentifikasi, tujuan, pihak dan kebutuhan penjualan | Inspeksi, proposal atau mandat langsung |
| `valuation` | Valuation terkait | Jadwalkan atau selesaikan laporan |
| `proposal_sent` | Versi proposal dan bukti pengiriman | Review keputusan |
| `negotiation` | Riwayat pembahasan terms dengan pemilik | Revisi atau draft agreement |
| `agreement_pending` | Draft sesuai aset dan pihak | Tanda tangan serta verifikasi efektivitas |
| `won` | Agreement yang efektif untuk akuisisi ini | Siapkan atau lanjutkan listing |
| `on_hold` | Alasan dan reviewAt | Evaluasi saat jatuh tempo |
| `lost / cancelled` | Waktu, alasan dan aktor | Tutup task proses ini, pertahankan historinya |

Jalur langsung dari Qualified ke Agreement Pending diperbolehkan dengan dasar yang tercatat. Persyaratan diperiksa per tindakan. Tidak meminta alamat valuation jika mandat langsung sudah memiliki Property. `won` berarti berhasil memperoleh mandat, tidak menyatakan penjualan selesai. Setelah `lost` pemilik yang kembali memulai episode baru dengan link ke episode sebelumnya. Alasan meliputi harga, fee, kompetitor, jual pribadi, batal menjual, tidak merespons, dokumen, mandat eksklusif lain, waktu dan lainnya.

Catat selling reason, urgency, occupancy, ekspektasi, estimasi waktu, kompetitor, mortgage dan charges dengan tanggal sumber. Batasi akses ke kondisi finansial seller. Nilai historis saat kualifikasi tidak otomatis menjadi minimum price atau fee.

## Valuation dan proposal

Valuation dapat dimulai dari website, Owner, Property, Seller Pipeline, kalender, Create atau Revalue. Penilaian lepas boleh tanpa opportunity. Valuation selesai tetap valid sebagai hasil pekerjaan meski proposal ditolak.

| Transisi | Prasyarat dan hasil |
|---|---|
| Requested → Scheduled | Aset, requester, assessor, jenis penilaian dan appointment yang tidak konflik |
| Scheduled → Inspected | Waktu aktual, temuan dan snapshot karakteristik. Koreksi aset permanen memerlukan konfirmasi |
| Inspected → Preparing report | Foto dan pembanding terpilih. Desktop valuation boleh langsung dari Requested dengan metode dan alasan |
| Preparing report → Completed | Minimum ≤ rekomendasi nilai pasar ≤ maksimum, satuan dan mata uang konsisten, rentang positif, penjelasan, waktu dan versi laporan |
| Completed → Delivered | Versi yang dikirim, penerima berhak, channel dan hasil delivery. Gagal kirim tetap Completed |
| On hold / Cancelled | Alasan, tanggal review jika ditunda, batalkan task dan appointment yang khusus terkait |

Pisahkan nilai pasar, rekomendasi asking price dan ekspektasi owner. Simpan pembanding dengan sumber, tanggal, luas, listing price, confirmed sale price jika tersedia, penyesuaian dan catatan. Hitung harga per m² hanya pada luas positif dengan dasar luas yang sama. Histori penilaian ulang membuat ID baru. Versi PDF lama dan data masukan tetap dapat direproduksi.

Proposal dapat menggunakan satu laporan valuation, strategi pemasaran, usulan fee, harga, expiry dan versi template. Simpan penerima serta tanggal. Respons accept/reject/revise terkait versi tertentu. Proposal yang disetujui mengarahkan ke agreement, tanpa menganggap tanda tangan sudah lengkap.

### Prepare listing

1. Temukan Property dari konteks. Jika ada draft untuk tujuan yang sama, tawarkan Continue draft. Klik ganda mengembalikan draft yang sama.
2. Tampilkan perbandingan antara snapshot inspeksi dan nilai Property sekarang. Pengguna berwenang memilih perubahan fisik yang masih valid. Tautkan media yang memiliki izin.
3. Isi saran harga dan agent berdasarkan proposal, tampilkan seluruh pihak, pilih PIC listing. Pertahankan owner agent. Pembagian peran yang berbeda diproses sesuai kebijakan assignment.
4. Tautkan versi agreement atau siapkan draft. Buat listing draft, reference serta task kelengkapan. Field privat, harga minimum, foto internal dan instruksi kunci tidak masuk materi website.
5. Tampilkan checklist yang belum lengkap serta tautan tindakan. User dapat menyimpan draft meski valuation tidak ada.

## Ownership dan mandat

**Ownership.** Catat siapa memiliki aset, periode, persentase jika diketahui, role, verifikasi dan bukti. Perwakilan tanpa kepemilikan memiliki hubungan authority tersendiri. Satu pihak dapat menandatangani mewakili pihak lain hanya bila bukti kewenangan sesuai kepentingan yang diwakili. Perubahan pihak setelah kontrak aktif memicu review, tidak mengganti pihak kontrak historis.

**Agreement.** Simpan type, exclusivity, fee seller, tax mode, partner terms, asking price disetujui, batas negosiasi, tanggal efektif, expiry, notice, renewal, penandatangan, dokumen dan izin per website, portal, sosial, foto, video serta presisi alamat.

| State | Guard |
|---|---|
| Draft → Under review | Aset, pihak, kondisi ekonomi, tanggal dan dokumen |
| Under review → Sent for signature | Reviewer berizin, versi terkunci dan penerima diverifikasi |
| Partially signed → Signed | Semua penandatangan wajib dari versi yang sama sudah lengkap. Satu pihak dapat langsung Signed |
| Signed → Active | Periode efektif, kewenangan, izin dan konflik eksklusivitas diperiksa. Jangan aktifkan lebih awal |
| Renewed | Kaitkan penerus dan akhir periode lama secara atomik. Hindari dua dasar fee aktif yang ambigu |
| Expired / Terminated / Fulfilled | Waktu, alasan, bukti dan evaluasi izin listing serta transaksi |
| Cancelled | Draft atau proses praaktivasi yang dibatalkan. Abaikan callback tanda tangan lama dan catat alasannya |

Amendment mempunyai versi dan effective range baru. Kontrak 5% yang diganti 4% tidak mengubah Deal lama yang sudah memakai snapshot 5%. Perubahan material pada transaksi berjalan memerlukan persetujuan serta penyesuaian eksplisit.

## State listing dan publikasi

| Dimensi | Nilai dan sumber perubahan |
|---|---|
| Preparation | `draft, incomplete, ready_for_review, approved` dari checklist dan keputusan reviewer |
| Marketing | `pending, active, paused, withdrawn, closed` dari mandat dan tindakan komersial |
| Availability | `not_available, available, under_offer, reserved, sold` dari pembukaan pasar dan proses transaksi |
| Desired publication | `published, unpublished` per channel dan locale, sesuai izin |
| Observed publication | `unknown, published, unpublished` dari konfirmasi provider |
| Sync | `pending, synced, failed, conflict` dari perbandingan versi dan hasil delivery |

UI menggunakan Publication pending atau Unpublish pending jika desired dan observed berbeda. Private listing bisa aktif dan available dengan website unpublished. Reserved dapat tetap tampak sebagai Reserved jika diizinkan. Di luar otorisasi, hentikan distribusi baru dan jadwalkan penarikan. Jika belum berhasil, tampilkan risiko publikasi lama ke manager.

### Checklist keputusan

- **Aktifkan pemasaran.** Property, mandat efektif, kewenangan atas pihak, harga, agent, operation dan batas marketing terpenuhi. Untuk import tanpa bukti, perlihatkan kondisi eksternal yang diamati dan buka review.
- **Publish.** Periksa izin kanal pada versi sekarang, persetujuan listing, foto, bahasa, atribut, kategori website, privasi lokasi, dokumen wajib, harga dan konflik yang memblokir. Recommended memunculkan warning. Not applicable membutuhkan alasan. Pengecualian hanya pada syarat yang dinyatakan dapat diabaikan kebijakan.
- **Ubah harga.** Cek versi, otorisasi, batas harga dan approval. Simpan before, after dan reason, buat event untuk sync, matching, evaluasi penolakan karena harga dan desain kedaluwarsa. Offer yang sudah dikirim mempertahankan nominal asal.
- **Pause / withdraw.** Hentikan rekomendasi dan posting baru. Review reservasi, viewing mendatang dan izin. Withdrawal tidak menghapus history.
- **Relist.** Buat listing baru pada Property yang sama, evaluasi ulang ownership, mandat, pihak, harga, foto dan izin. Simpan kode lama sebagai histori. Akses dan feedback periode lama tidak otomatis terbawa.

Lihat [transaksi](04-transactions.md) untuk penutupan dan pembatalan, serta [kontrak integrasi](07-contracts.md) untuk mapping dua arah.
