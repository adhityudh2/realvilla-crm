[Indeks](README.md) · [Seller](02-seller.md) · [Transaksi](04-transactions.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](11-records.md)

# 03 — Buyer, assessment, matching dan viewing

## Purchase Opportunity

Dua alternatif untuk satu rumah tinggal memakai dua Search Profile di bawah satu Purchase. Pembelian rumah tinggal dan investasi paralel memakai dua Purchase. Pasangan membeli bersama memiliki satu Purchase, satu primary dan satu atau beberapa co-buyer. Data keuangan masing-masing pihak memiliki izin sendiri.

**Input.** Pihak dan wakil, tujuan, urgency, tanggal target, sumber asli, buyer agent, bahasa, budget, sumber dana, kebutuhan assessment dan next action. Kontak umum belum tentu menjadi Purchase. Enquiry properti atau offer langsung boleh memulai Purchase minimal dengan buyer yang teridentifikasi dan PIC. Lengkapi field saat tindakan berikutnya membutuhkannya.

### Dimensi stage

| Dimensi | Nilai serta perubahan |
|---|---|
| Qualification | New lead sampai kontak pertama, Pending qualification saat proses identifikasi, Qualified saat tujuan dan informasi inti dikonfirmasi |
| Search | Draft, Active, Paused, Fulfilled, Archived. Active minimal memiliki satu profile aktif layak dinilai |
| Financing | Cash, Not requested, Pending, Assessed, Approved, Declined atau Expired dari assessment berlaku |
| Progress | Negosiasi aktif, reservasi dan completion berasal dari record terkait Purchase yang sama |
| Outcome | Open, On hold dengan reviewAt, Purchased, Lost dengan alasan, Cancelled |

Urutan badge utama dari paling kuat adalah outcome tertutup, Reserved, Negotiating, On hold, Actively searching, Financially assessed, Qualified, Pending qualification, New lead. Tampilkan badge financing dan pekerjaan tertunda secara terpisah. Jangan mengizinkan Lost atau Hold menjadi cara melewatkan penyelesaian reservasi. Cash boleh mencari tanpa approval bank. Penolakan satu offer tidak mengakhiri Purchase bila tujuan masih aktif.

## Assessment

Financial Profile menyimpan data sumber seperti savings, income, uang muka, kewajiban, pekerjaan dan bukti pada pihak yang benar. Assessment merekam evaluasi bertanggal untuk satu tujuan. Setiap penilaian memiliki pihak, bank dan pilihan financing, desired dan approved budget, mortgage, validUntil, advisor, status, evidence dan ringkasan yang boleh dibagikan.

1. Agent meminta assessment untuk Purchase dan tujuan tertentu. Simpan bukti authorization per peserta. Selama `consent_pending`, advisor belum mendapat akses.
2. Setelah assignment yang sah, kirim pemberitahuan terbatas. Advisor dapat meminta dokumen, mengubah status `information_required / under_review` dan menyimpan draft.
3. Untuk `pre_approved / approved / declined` wajib simpan keputusan bertanggal dan ringkasan. Keputusan positif mencatat nominal, mata uang dan masa berlaku yang diketahui. Jangan menjumlahkan dua alternatif penawaran bank.
4. Tetapkan satu assessment acuan secara eksplisit. Koreksi membuat versi baru. Simpan perbedaan budget yang diinginkan, stretch dan batas yang dibuktikan. Tidak otomatis menaikkan preferensi pembeli.
5. Saat expired, withdrawn, atau authorization berakhir, hentikan penggunaan keputusan itu sebagai approval aktif dan cabut grant terkait. Tandai transaksi terdampak untuk review. Jangan membatalkan transaksi otomatis.

Hanya kesimpulan yang diizinkan masuk workflow agent. Profil finansial, lampiran dan status bank tidak masuk payload matching lintas tim atau Owner Report.

## Matching yang dapat dijelaskan

### Eligibility

- Kandidat normal adalah listing dengan marketing aktif, mandat dan izin distribusi yang sesuai, availability Available, Purchase terbuka dan profil aktif. Listing privat memerlukan izin internal yang sesuai. Under offer hanya tersedia untuk workflow backup yang dinyatakan eksplisit.
- Operation dan syarat keras harus cocok. Antaralternatif di dalam satu kriteria gunakan OR, antarkriteria wajib gunakan AND. Ambang minimum dan maksimum inklusif. Required gagal atau Excluded terbukti ada menghasilkan `ineligible`.
- Nilai atribut wajib atau larangan yang tidak diketahui menghasilkan `needs_verification`. Jangan menganggap data kosong sebagai false. Kelayakan yang pasti gagal mengalahkan status belum diketahui.
- Rentang stretch hanya dipakai bila pembeli menyatakan boleh. Tandai `stretch` di atas budget utama. Jangan melebihi batas keras yang disepakati. Approval yang menurun menimbulkan review kemampuan finansial, tanpa membocorkan alasannya ke listing agent.

### Skor awal yang diusulkan

| Kelompok | Bobot default | Fungsi awal 0–1 |
|---|---:|---|
| Lokasi | 25 | Sesuai wilayah pilihan 1, alternatif diterima 0,5, lainnya 0 |
| Budget | 25 | Dalam rentang 1, turun linear sampai 0 di batas stretch jika batas lebih tinggi |
| Jenis | 15 | Termasuk jenis pilihan 1, lainnya 0 |
| Bedrooms dan bathrooms | 10 | Proporsi target yang terpenuhi |
| Luas | 10 | Proporsi rentang area yang terpenuhi |
| Preferred features | 15 | Proporsi preferensi yang terpenuhi |

Gunakan `round(100 × sum(weight × score) / sum(activeWeights))`. Lewati kelompok tanpa preferensi. Data soft yang diminta tetapi kosong bernilai 0 dan ditampilkan sebagai unknown. Jika tidak ada bobot aktif, hasil Unscored dan tidak mengirim auto-alert. Contoh semua kelompok penuh kecuali satu dari tiga preferred features yang belum terpenuhi menghasilkan 95. Threshold notifikasi disimpan per versi ruleset. Nilai skor tidak pernah membatalkan hard fail.

**Recompute.** Trigger dari harga, status, karakteristik yang relevan, versi pencarian, batas terverifikasi atau Purchase diaktifkan kembali. Recompute subset yang terkena. Periksa ulang versi saat menulis dan saat mengirim. Gabungkan beberapa profile yang match ke satu baris per Purchase × Listing, tampilkan profile terbaik dan alasan dari tiap alternatif. Satu pemberitahuan per perubahan relevan dan agent, tanpa menghapus histori interest.

## Kolaborasi lintas agent

| Langkah | Agent B pada Listing | Agent C pada Purchase |
|---|---|---|
| Match lintas tim | Jumlah agregat dan tombol koordinasi, tanpa identitas buyer | Reference, harga, informasi pemasaran dan alasan cocok |
| Request | Pilih PIC yang boleh dihubungi atau routing melalui sistem | Review, accept, decline atau defer dengan waktu review |
| Rekomendasi | Melihat status koordinasi yang boleh dibagikan | Memilih versi materi, channel, waktu serta penerima |
| Buyer berminat | Jadwalkan viewing dan beri petunjuk sesuai kebutuhan | Konfirmasi peserta dan izin berbagi |
| Negosiasi | Akses syarat offer yang diperlukan | Kelola kontak buyer dan feedback rahasia |

Permintaan kolaborasi mempunyai state pending, accepted, declined, expired, revoked. Unik per pasangan dan periode aktif. Akses baru dibatasi ke aksi yang disetujui. Manager menyelesaikan konflik assignment. Penolakan atau expiry tidak mengubah siapa yang memiliki hubungan dengan Contact.

## Interest, rekomendasi dan collection

- Satu interest per Purchase × Listing, berisi sentiment terkini `unknown, suggested, sent, interested, considering, not_interested, waiting_price, closed`, alasan dan target price. Riwayat kunjungan, pengiriman dan offer terpisah. Direct offer dapat membuat Interest tanpa viewing.
- Alasan mencakup harga, lokasi, ukuran, kondisi, akses, layout, parkir, pembiayaan, kebisingan, purchased elsewhere atau other. Simpan waktu, asal dan catatan terbatas. Evaluasi ulang hanya bila alasan relevan berubah dan tujuan masih aktif.
- Contoh harga turun dari €250.000 ke €215.000 untuk target €220.000. Buat saran review bila alasan harga. Jangan menghubungi otomatis atau membatalkan alasan aksesibilitas.
- External Property menyimpan URL, sumber, reference, title, harga dan tanggal observasi, lokasi, media yang diizinkan, catatan dan feedback. Dukung Idealista, Fotocasa, Habitaclia, Milanuncios, agency lain dan URL manual. Tidak memublikasikan sebagai inventaris sendiri.
- Collection mengurutkan item internal dan eksternal. Simpan versi terkirim dengan harga, timestamp, channel, recipient, delivery dan feedback per item. Validasi availability, hak akses, preferensi komunikasi dan izin materi sebelum kirim. Saat data berubah, tampilkan preview revisi. Histori yang dikirim tetap utuh.

## Calendar dan formulir kontekstual

| Tipe | Sumber konteks | Aturan pilihan |
|---|---|---|
| Viewing | Listing, Purchase dan peserta | Tampilkan owner terkait bila perlu. Pemilik yang tidak relevan tidak dapat dipilih |
| Valuation inspection | Valuation, Property, Seller Opportunity | Usulkan pemohon dan assessor. Jangan meminta alamat pribadi |
| Owner meeting | Party dan aset atau opportunity opsional | Dari owner batasi daftar ke aset terkait periode yang benar |
| Buyer consultation / financial | Purchase, pihak terkait dan advisor | Validasi assignment sebelum menampilkan advisor dan subjek |
| Negotiation / signing | Negotiation, Agreement atau Deal | Isi pihak sesuai peran dan versi dokumen |
| Reservation / Arras / notary / keys | Milestone Deal | Kaitkan transaksi dan daftar peserta yang boleh dilihat |
| Internal, call, other | Organizer, attendees, context opsional | Tidak memaksa Property atau Owner |

**Validasi dua arah.** Bila satu sisi dipilih, saring sisi lain. Jika hanya satu kandidat yang dapat diakses, boleh sarankan dan tampilkan. Jika beberapa, jangan memilih orang pertama. Saat konteks berubah, bersihkan field yang sudah tidak valid, minta konfirmasi untuk input yang akan hilang dan hitung ulang timezone, peserta dan kemungkinan konflik. Backend memeriksa semua hubungan termasuk pada edit, reschedule dan impor. Untuk viewing lintas agent, gunakan token referensi koordinasi terbatas saat nama peserta disembunyikan.

**Jadwal.** Simpan organizer, calendar owner, attendees, all-day, start/end, zona, lokasi yang aman, resource, confirmation dan reminder. End harus sesudah start. All-day memakai tanggal lokal dan end eksklusif. Waktu lokal ambigu akibat perubahan offset harus dipilih eksplisit. Bentrok resource wajib, ketidaktersediaan dan akses ditolak. Bentrok ringan atau buffer perjalanan menghasilkan warning dengan alasan override yang tercatat.

**Lifecycle.** Draft → Scheduled → Confirmation pending → Confirmed → Completed. No-show, Cancelled dan Rescheduled memiliki alasan. Reschedule mempertahankan jejak jadwal lama dan memindahkan reminder tanpa membuat duplikat. External calendar hanya menerima detail sesuai tingkat visibilitas.

### Tour dan laporan kunjungan

Tour mengelompokkan beberapa Viewing dengan urutan, waktu perjalanan dan agenda. Setiap stop memiliki slot, listing, PIC, outcome dan laporan independen. Batalkan satu stop tanpa menutup seluruh tour. Viewing bersama beberapa Purchase mencatat attendance dan feedback per partisipasi terpisah.

Pada completion catat waktu aktual, outcome, rating, likes, concerns, potensi penawaran dan next action. Pisahkan empat bidang berikut.

| Field | Pemakaian |
|---|---|
| Internal notes | Catatan internal sesuai audience |
| Buyer confidential | Batas anggaran, taktik negosiasi dan catatan buyer team |
| Team summary | Fakta operasional yang diizinkan untuk peserta transaksi |
| Owner approved text | Ditulis khusus untuk owner, dengan approver, waktu dan versi |

Field terakhir kosong berarti tidak ada komentar untuk owner. Jangan menyalin field lainnya sebagai fallback. Buat reminder jika feedback tertunda. No-show hanya membuat tugas reschedule, tidak dihitung sebagai viewing selesai. Lihat [akses laporan](05-access.md) dan [definisi metrik](08-product.md).
