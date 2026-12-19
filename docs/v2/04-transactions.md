[Indeks](README.md) · [Buyer](03-buyer.md) · [Akses](05-access.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](12-closing.md)

# 04 — Negosiasi, closing dan finance

## Penawaran dan penerimaan

Satu Negotiation mengikat satu Interest dengan seller dan buyer team yang terlibat. Beberapa pembeli boleh bernegosiasi paralel. Satu Purchase dapat bernegosiasi pada beberapa listing. Jangan menjumlahkan penawaran yang bersaing sebagai penjualan.

| Tindakan | Guard | Hasil |
|---|---|---|
| Record offer | Listing dan Purchase teridentifikasi, jumlah positif, pengusul, currency, kondisi, expiry yang valid jika diberikan | Buka sesi atau putaran, simpan bukti, nominal deposit yang diusulkan dan tenggat. Webhook mulai Received |
| Review / Present | Agent berwenang, lampiran dapat digunakan, pihak dan status diperiksa | Under review lalu Presented, waktu dan penerima tercatat |
| Counter | Pihak yang menanggapi berwenang, offer masih terbuka | Tutup putaran sebagai Countered, tambahkan versi baru yang merujuk sebelumnya |
| Revise / Withdraw | Identitas dan kewenangan pengusul terkonfirmasi | Superseded dan pengganti atomik, atau Withdrawn dengan alasan |
| Reject / Expire | Putaran terkini, respons sah atau jam server melewati batas | Rejected atau Expired. Hapus pointer aktif, lanjutkan pembahasan bertenggat atau tutup sesi |
| Accept | Versi benar, masih valid, bukti penerimaan pihak lawan, mandat serta otorisasi pihak terverifikasi | Accepted, tepat satu Deal utama. Offer lain menjadi backup atau ditutup melalui tindakan yang terlihat |

Bila offer dari website tidak lengkap atau listing tidak tersedia, pertahankan submission dan buat pekerjaan review tanpa mengubah status transaksi. Penolakan satu offer dapat dilanjutkan dengan putaran baru. Sesi yang ditutup tidak menghasilkan Deal. Penerimaan counteroffer seller memerlukan persetujuan pihak buyer yang sesuai.

### Protokol atomik untuk Accept

1. Autentikasi aktor, bentuk fingerprint request, cek idempotency dan akses konteks. Replay yang sah mengembalikan hasil asli yang masih boleh dilihat.
2. Dalam transaksi yang sama, kunci Property lalu Listing, mandat, Negotiation dan Offer sesuai urutan deterministik. Untuk beberapa ID dalam satu jenis, urutkan ID. Periksa ulang authorization, versi, expiry berdasarkan waktu server, status dan pihak setelah lock.
3. Pastikan listing masih pada periode ownership yang sesuai, belum sold, tidak ada Deal jual utama aktif yang bertentangan. Ambil semua pihak relevan. Jika dasar fee atau wakil ambigu, kembalikan review terarah tanpa memilih owner pertama.
4. Simpan respons accepted, tutup putaran, ikat Deal dengan acceptedOfferId, harga kesepakatan, bukti, agreementVersion, parties, coordinator, template dan snapshot terms. Set availability Under offer. Simpan pilihan backup. Buat milestone, tugas wajib, estimasi dan usulan alokasi. Tidak ada pencatatan uang masuk.
5. Tulis audit, hasil idempotency dan outbox dalam transaksi yang sama. Commit sekali. Jika gagal, seluruh perubahan dibatalkan. Konflik unique atau versi yang kalah menghasilkan 409 dan instruksi refresh.
6. Worker membuat proyeksi, notifikasi dan pekerjaan eksternal. Kesalahan delivery dapat diulang tanpa membuat Deal kedua.

**Pertahanan terakhir.** Unique pada acceptedOfferId. Indeks unik parsial di propertyId untuk transaksi jual utama terbuka, termasuk On hold dan cancellation review. Untuk reservation gunakan constraint eksklusif per Property dan periode aktif, termasuk rentang tanpa akhir. Jangan hanya mengunci offer, karena dua offer berbeda bisa menunjuk aset yang sama. Completion mengunci siklus penjualan dan menolak offer lain sampai periode berikutnya sah.

## Deal dan proses paralel

Stage utama `agreed → in_progress → ready_to_complete → completed`. `on_hold` menyimpan alasan dan reviewAt. `cancelled` dan `failed` adalah hasil terminal setelah review. Revisi syarat material mencatat amendment yang disetujui dan mengevaluasi ulang readiness.

| Milestone | Bukti dan aturan |
|---|---|
| Parties | Buyer, co-buyer, semua seller atau wakil, dasar kewenangan dan versi agreement |
| Reservation | Tanggal, terms, bukti, periode dan status deposit yang dipersyaratkan. Konfirmasi eksplisit mengubah availability menjadi Reserved |
| Deposit | Expected, Evidence submitted, Partially received, Received, Refunded, Partially refunded, Disputed, Resolved. Verifikasi independen dari upload |
| Arras | Jika diterapkan, dokumen versi final, nilai, tanggal, deadline completion dan pihak |
| Financing | Jalur mortgage menyertakan bank, assessment, appraisal, keputusan dan tenggat. Cash melewati syarat mortgage dengan applicability tercatat |
| Documents | Checklist per template dan pihak, verified, expiry dan blocker. Override opsional menyimpan alasan, approver serta bukti |
| External partner | Partner, agreement, basis fee, persetujuan dan cara settlement bila ada |
| Notary / completion | Jadwal, PIC, penerima, bukti penutupan, harga final, tanggal, rencana penyerahan dan outstanding obligations |

Template dan versinya dikunci saat Deal dibuat. Tiap item memiliki `applicability, required, owner, dueAt, dependsOn, state, evidence`. Item yang berlaku berjalan paralel setelah dependensi terpenuhi. Ready hanya bila seluruh blocker benar-benar selesai. Dokumen kedaluwarsa atau perubahan terms menarik readiness dan membuka review. Menandai task selesai saja tidak menggantikan verifikasi bukti.

### Pencatatan deposit

Simpan nilai ekspektasi, payer, custodian, metode, receipt, tanggal aktual, verifikator dan keputusan refund. Pergerakan received, applied, returned dan reversal mengacu catatan asli. Saldo dikuasai = penerimaan terverifikasi dikurangi jumlah diterapkan dan dikembalikan, termasuk dampak reversal. Cegah pencairan ganda dan saldo negatif. Tahan alokasi yang disengketakan. Terapkan ke tagihan hanya melalui keputusan eksplisit dengan jejak pada kedua catatan. Pisahkan saldo titipan dari pendapatan dan komisi.

### Cancel atau Fail

- Tampilkan preview dampak berisi penyebab, deposit dan dispute, izin pemasaran saat ini, transaksi utama, calon backup, jadwal, dokumen, invoice dan komisi. Perubahan sejak preview membatalkan token review.
- Koordinator mengajukan, approver sesuai kebijakan mengonfirmasi. Simpan alasan dan rencana pekerjaan sisa. Pertahankan kewajiban refund atau dispute dengan PIC. Lepas reservasi dari Deal ini secara atomik saat diizinkan.
- Evaluasi ulang fakta saat ini. Jika ada reservasi lain yang sah, pertahankan blokir dan laporkan inkonsistensi. Offer biasa tidak mempertahankan Reserved. Listing Available hanya bila aset belum berpindah, izin dan mandat aktif, marketing diizinkan, readiness terpenuhi dan tidak ada lock lain. Tanpa kepastian, Paused dan Not available dengan review.
- Tawarkan review backup yang masih relevan dan belum kedaluwarsa. Jangan menerima otomatis. Tutup hanya task yang kehilangan tujuan. Pulihkan pencarian jika buyer menghendaki dan Purchase belum dipenuhi. Hitung ulang forecast. Invoice terbit atau pembayaran aktual memerlukan koreksi terpisah.

### Complete sale

**Preview** menampilkan versi data, pihak, harga, tanggal efektif, dokumen, settlement, estimasi fee, tindakan pada listing, open viewing, backup, dan syarat yang belum lengkap. Tampilkan konfirmasi eksplisit, pemeriksa, aktor dan alasan pengecualian yang diperbolehkan.

**Commit lokal** mengambil lock konsisten, memeriksa readiness ulang lalu menyimpan snapshot penutupan. Deal Completed, listing Sold dan Closed, reservasi terkait dilepas, matching dihentikan, Purchase terkait Purchased, profile terkait Fulfilled, backup dicatat tidak berhasil. Periksa mandat secara spesifik sebelum Fulfilled. Tutup periode ownership lama dan buka yang baru hanya bila peralihan dan komposisi sudah diverifikasi. Bila bukti belum lengkap namun completion diizinkan, tahan relisting dan akses pemilik baru dalam status ownership review. Jangan menutup peluang atau aset lain milik orang yang sama.

**Setelah commit** proses intent unpublish atau badge Sold, blokir posting dan pengiriman terjadwal yang kedaluwarsa, review appointment mendatang, sarankan alternatif untuk pembeli lain, buat task key handover, dokumen, invoice dan post-sale. Komisi mengikuti harga final dan versi terms yang sah. Payment dan payout tetap terpisah. Jika sync gagal, tampilkan risiko listing publik sampai dikonfirmasi. Koreksi completion adalah workflow terotorisasi dengan kompensasi dan rekonsiliasi, tanpa menghapus histori.

## Commission dan keuangan

### Kontrak perhitungan

Satu transaksi dapat memiliki fee seller, buyer, referral income dan jasa lain. Setiap komponen mencatat sumber, payer, terms, currency, fee fixed atau persentase, basis harga, pajak termasuk atau di luar fee, potongan eksternal, versi aturan dan waktu efektif. Fee buyer harus memiliki dasar sendiri. Pisahkan referral income dari biaya partner. Jangan mengasumsikan pajak atau rate saat konfigurasi belum terverifikasi.

1. Estimasi sebelum completion memakai agreed price. Perhitungan final memakai final price dan snapshot yang berlaku. Simpan jejak input, formula, hasil dan revision.
2. Untuk rate dalam bps, fee = basis × bps / 10.000. Untuk fixed gunakan nominal kontrak. Normalisasi komponen pajak berdasarkan kebijakan yang dipilih, catat net, tax dan gross terpisah.
3. Terapkan biaya partner pada basis dan urutan yang disepakati. Hanya kurangi satu kali. Base distributable tidak boleh negatif tanpa adjustment yang disetujui.
4. Terapkan alokasi fixed terlebih dahulu bila template gabungan menetapkannya. Jumlah persentase terhadap sisa harus 10.000 bps termasuk bagian agency. Tahan approval bila penerima belum jelas. Agent dengan dua role mendapat dua line yang dijumlahkan untuk tampilannya.
5. Hitung dengan decimal presisi penuh. Default usulan untuk fixture adalah pembulatan half-up ke sen per komponen fee, lalu metode sisa terbesar untuk membagi sen alokasi, tie-break berdasarkan ID line stabil. Total line harus tepat sama dengan base. Revisi setelah approval membuat versi dan delta, tanpa mengganti angka lama.

| Fixture tanpa komponen pajak | Nilai |
|---|---:|
| Harga akhir | €300.000 |
| Fee seller 500 bps | €15.000 |
| Biaya partner sekali | €3.000 |
| Dasar alokasi | €12.000 |
| Acquisition 10% | €1.200 |
| Listing 20% | €2.400 |
| Buyer agent 20% | €2.400 |
| Agency 50% | €6.000 |

### Lifecycle dan jurnal

Pisahkan status yang ditampilkan dari fakta independen. `estimated → confirmed → approved` mengatur hak perhitungan. `uninvoiced / partial / invoiced` dihitung dari line invoice. `unreceived / partial / received` dihitung dari jurnal penerimaan. `disputed, adjusted, cancelled, written_off` memerlukan keputusan dan bukti. Tanggal completion tidak menentukan tanggal receipt.

| Aktivitas | Guard dan efek |
|---|---|
| Approve split | Hitung ulang di server, cocokkan versi, dasar, penerima, approval dan total. Perubahan agent tidak mengganti snapshot |
| Issue invoice | Payer dan amount sah, nomor unik, currency dan jadwal. Tagih hanya saldo yang belum ditagihkan. Simpan tax breakdown |
| Record payment | Referensi eksternal unik per sumber, nilai positif, tanggal, bukti, verifikator. Uang belum teralokasi tetap pada saldo tersendiri |
| Apply payment | Lock payment dan semua invoice dalam urutan ID. Payer dan currency cocok, total aplikasi tidak melebihi penerimaan atau outstanding masing-masing invoice |
| Adjust / reverse | Baris koreksi merujuk transaksi awal, actor dan approver, alasan, tanggal efektif. Hitung ulang saldo dan tahan payout terdampak |
| Make eligible | Evaluasi kebijakan per versi, misalnya setelah pelunasan atau pro rata penerimaan. Jangan melebihi hak yang disetujui |
| Confirm payout | Lock allocation dan payout terkait. Cek saldo eligible dikurangi paid dan pending yang telah dipesan. Simpan bukti dan penerima. Koreksi setelah payout masuk adjustment review |

**Rekonsiliasi.** Invoice €15.000 dengan dua pembayaran teralokasi €5.000 dan €4.000 menghasilkan €9.000 diterima dan €6.000 outstanding. Reversal penuh pembayaran kedua menghasilkan €5.000 diterima dan €10.000 outstanding. Satu pembayaran yang mengisi dua invoice dihitung sekali saat kas masuk, kemudian diatribusikan berdasarkan alokasi. Overpayment tidak menjadi pendapatan ganda. Pisahkan penerimaan kas, pengurangan piutang, kewajiban partner, hak agent dan bagian agency.

**Forecast.** Tiga offer €210.000, €215.000 dan €220.000 tanpa penerimaan menghasilkan nol Deal terkonfirmasi. Jika hanya €220.000 diterima pada fee 5% tanpa komponen lain, forecast kotor €11.000. Saat batal, keluarkan estimasi itu kecuali ada hak lain yang diverifikasi. Jangan menghitung kembali forecast setelah beralih bucket pelaporan. Lihat [KPI](08-product.md).
