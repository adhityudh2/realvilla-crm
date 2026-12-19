[Indeks](README.md) · [Transaksi](04-transactions.md) · [Automation](06-automation.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](13-privacy.md)

# 05 — Otorisasi, privasi, sharing dan dokumen

## Cara menentukan akses

Setiap keputusan memiliki `actor, action, subject, context, now` dan menghasilkan `allowed, readableFields, writableFields, allowedActions, obligations, reasonCode`. Identitas actor berasal dari sesi atau service principal yang tervalidasi. Informasi scope dan role dari browser tidak pernah dipercaya.

1. Tolak akun, sesi, grant atau integrasi yang nonaktif. Tentukan role dan tim efektif sekarang. Cek kemampuan tindakan per jenis record serta flag khusus.
2. Batasi query ke scope yang sah sebelum menghitung, mengurutkan, mengelompokkan dan melakukan pagination. `own` berarti PIC aktif pada konteks ini. `assigned` berarti assignment yang memberi aksi tersebut. `team` berpatokan pada tim dan hierarki yang disetujui. `all` tetap memerlukan izin tindakan dan kategori informasi.
3. Evaluasi grant lengkap per jalur akses. Role menetapkan batas atas. Satu grant harus mencakup tindakan, target dan field yang diminta bersama. Jangan menggabungkan hak edit A dengan hak lihat data finansial B menjadi hak edit finansial. Restriksi eksplisit, tujuan, periode, consent dan status dokumen tetap berlaku.
4. Bentuk DTO berizin per field dan relasi. Untuk edit, tolak keseluruhan request bila ada field terlarang, termasuk nested, bulk dan custom field. Cek versi, aturan domain dan approval. Revalidasi pada commit untuk tindakan sensitif.
5. Catat tindakan sensitif, export, akses file, data identitas, assessment, grant dan keberhasilan atau penolakan approval. Log cukup memuat ID, kategori, alasan dan diff tersaring.
6. Worker, export dan delivery eksternal mengevaluasi ulang akses pada eksekusi. Approval lama, URL tersimpan, cache atau keterlibatan di masa lalu tidak memberi akses berkelanjutan.

Kembalikan 404 generik untuk record di luar jangkauan. Gunakan 403 untuk aksi yang dilarang pada record yang sudah boleh diketahui. Hindari bocornya nilai melalui field sort, filter, autocomplete, judul tab, badge jumlah, pencarian nomor telepon, mention, snippet, error dan nama file.

## Matriks default

`R` baca, `W` baca dan ubah dalam scope, `S` ringkasan yang diizinkan, `A` approval khusus, `–` tidak ada. `Team` mengikuti scope manager. Setiap izin tunduk pada konteks, sensitivitas dan klasifikasi. Download, export, delete, publish, assign, merge, refund dan approve adalah kemampuan terpisah.

| Subjek | Agent | Team Manager | Agency Manager | Coordinator | Marketing | Advisor | Finance | Assistant |
|---|---|---|---|---|---|---|---|---|
| Enquiry dan aktivitas | W own | W team | W | R assigned | – | – | – | W assigned |
| Informasi Contact biasa | W own | W team | W | S assigned | – | S assigned | S payer | S assigned |
| Identitas, dokumen pribadi | R grant | R grant | R grant | R grant | – | R grant | R grant | – |
| Seller / Valuation | W assigned | W team | W | S assigned | S approved | – | – | S assigned |
| Property dan listing aktif | R, W assigned | W team | W | R assigned | W content | S assigned | S linked | S assigned |
| Alamat presisi, instruksi kunci | R grant | R team | R | R assigned | – | – | – | R grant |
| Mandat, minimum price | R grant | W team | W/A | S assigned | – | – | S terms | – |
| Buyer requirement | W assigned | W team | W | S assigned | – | S assigned | – | S assigned |
| Financial profile mentah | – | – | R grant | – | – | W assigned | – | – |
| Assessment | S assigned | S team | S | S assigned | – | W assigned | – | – |
| Viewing | W assigned | W team | W | W assigned | – | – | – | W schedule |
| Negotiation | W participant | W team | W | S assigned | – | – | – | – |
| Deal | W permitted | W team | W/A | W assigned | – | S financing | R financial | S task |
| Template, campaign | W own | W team | W/A | – | W assigned | – | – | S assigned |
| Commission | S own | S grant | W/A | – | – | – | W scoped | – |
| Invoice, payment, payout | S own payout | – | R/A | – | – | – | W scoped | – |
| Team handover | – | W team | W/A | – | – | – | – | – |

**Super Admin** mengelola konfigurasi, role, audit dan pemulihan. Akses istimewa harus terlihat dalam audit. Tidak boleh menghilangkan bukti, melompati constraint integritas, memalsukan persetujuan atau membagikan konten privat secara otomatis. Role eksternal Advisor dibatasi ke assignment yang sah. Jangan memberikan role internal luas melalui kombinasi role eksternal. Pengguna dengan capability approval tidak otomatis dapat menyetujui pengajuannya sendiri. Tetapkan pemeriksa kedua untuk split, refund, payout dan perubahan sensitif menurut kebijakan. Jika tidak tersedia, antrekan permintaan.

## Skenario pengujian A–E

| Aktor dan tanggung jawab | Boleh | Harus ditolak |
|---|---|---|
| A menjaga Owner | Follow-up owner, mandat yang ditugaskan, feedback untuk seller | Budget maksimum rahasia buyer atau bank statements |
| B listing agent | Ubah konten listing sesuai grant, koordinasi match, lihat terms yang diizinkan | Mengambil seluruh nomor buyer dari daftar match |
| C buyer agent | Hubungi buyer, lihat summary financing, buat rekomendasi | Minimum harga rahasia seller tanpa hak eksplisit |
| D hadir menggantikan B | Jadwal, titik temu dan feedback dalam periode coverage | Mengambil hak commission, grant permanen atau membuka assessment |
| E advisor | Review pihak berizin untuk assessment yang ditunjuk | Membuka buyer lain, owner, revenue dan daftar listing privat |
| F Finance Officer | Payer, fee snapshot, invoice dan bukti penerimaan sesuai scope | Mengunduh dokumen pribadi yang tidak diperlukan untuk tugas |

Uji kelima jalur melalui UI, detail API, bulk/export, background delivery dan attachment dengan identitas yang sama. Contoh Contact yang sama adalah Buyer milik C dan Owner milik A. Tampilkan identitas inti sesuai izin tetapi batasi tab, badge, timeline dan angka hanya ke hubungan yang bisa dilihat. Koreksi telepon bersama memerlukan kewenangan memperbarui identitas utama dan histori. Perubahan tidak memberikan akses ke hubungan lainnya.

## Delegasi, sharing dan pencabutan

- Assignment ditulis dengan role kerja, aktor, alasan, waktu mulai dan akhir. Satu PIC utama aktif per fungsi. Agent akuisisi dan listing boleh berbeda. Jangan menyelaraskan otomatis saat link Owner.
- Explicit share menyimpan target, penerima, action list, field mask, tujuan, pemberi, waktu efektif dan expiry. Pemberi hanya dapat memberikan hak yang dapat didelegasikannya. Larang pemberian ulang bila grant tidak mengizinkan.
- Temporary coverage membatasi daftar pekerjaan dan periode, tanpa mengubah komisi, histori atau hubungan permanen. Reassignment permanen menutup masa PIC lama dan membuka yang baru. Detail di [handover](06-automation.md).
- Cabut grant pada akhir assignment, logout administratif, deactivation atau pencabutan consent sesuai dasar akses. Hapus cache terkait, batalkan export tertunda dan periksa ulang subscription. Jika ada dasar sah lain, evaluasi ulang masing-masing, jangan mempertahankan hak gabungan lama.
- Rule permission baru berlaku juga untuk data search index, saved view, dashboard cache dan report tersimpan. Partisi cache per principal dan revisi policy. Jangan menyalin data lintas akun di perangkat bersama.

## Document management

**Kategori.** Identity, ownership, property, valuation, mandate, marketing authorization, mortgage, offer, deposit, contract, completion, invoice, commission dan internal. Klasifikasi terpisah dari kategori. Misalnya foto untuk publikasi, internal agency, buyer confidential, financial restricted, identity restricted, owner-approved. Default file baru bersifat terbatas sampai diklasifikasikan.

**Lifecycle.** Requested → Uploaded → Under review → Verified atau Rejected. Expiring adalah indikator temporal. Expired, Superseded dan Archived mempertahankan histori. Versi baru memiliki file dan checksum sendiri. Checklist mengikat ID versi terverifikasi agar file bernama sama tidak lolos tanpa pemeriksaan. Perubahan versi dapat membuka review kembali.

**Evaluasi.** Butuh izin Document, izin klasifikasi dan setidaknya satu jalur link yang disahkan untuk tujuan itu. Link hanya untuk discovery secara default. Dokumen sensitif wajib memenuhi pembatasan pihak dan konteks walau juga ditautkan ke listing umum. Tampilkan hanya link yang dapat diakses. Preview, thumbnail, zip, hasil pencarian dan unduhan memakai pemeriksaan sama. Gunakan penyimpanan privat dan akses singkat yang dievaluasi server. Jangan memasukkan URL asli lampiran ke event atau log. File belum divalidasi tetap dikarantina.

**Signing.** Simpan provider, envelopeId, documentVersion, digest, signatories, role, urutan, waktu, state dan evidence. Callback dideduplikasi per provider dan event. Abaikan status mundur dan callback versi yang sudah dibatalkan. Declined atau expired memicu tindakan penanggung jawab. Signed lengkap mengunci versi terkait dan menjalankan pemeriksaan aktivasi terpisah.

## Owner Report dan export

1. Pilih owner, listing, interval, channel dan tujuan. Cek permission pembuat serta hubungan penerima pada periode tersebut. Potong interval ke irisan masa listing dan hak penerima. Aset sama pada periode berbeda memerlukan pemilihan eksplisit.
2. Query enquiry, perubahan harga, kunjungan aktual dan offer melalui listing dan periode relevan, dengan izin per record. Bila akses sebagian, tandai tidak lengkap atau tahan pengiriman sampai direview. Jangan menyamakan data tersembunyi dengan nilai nol.
3. Bangun DTO eksternal dengan allowlist untuk referensi publik, periode, metrik yang diizinkan, transaksi yang boleh disampaikan dan `ownerApprovedText`. Tanpa nama, kontak, catatan buyer, bank, budget, ID internal, metadata file atau fallback komentar bebas. Tinjau teks bebas untuk identitas sebelum approve.
4. Render preview HTML, PDF, email dan scheduled report dari DTO yang sama. Simpan reviewer, versi, penerima, checksum dan waktu. Pergantian penerima, data sumber material atau periode membatalkan approval lama.
5. Saat dispatch, cek ulang relationship, audience, izin channel dan status pengiriman. Jika tidak bisa dipastikan, tahan dan buat task. Audit hasilnya.

## Arsip, penghapusan dan audit

Gunakan archive untuk opportunity lama, agreement berakhir, listing lampau dan Contact nonaktif. Delete menjalankan preview dependensi dengan versi, jumlah dan dampak, termasuk dokumen, rule, filter tersimpan dan publikasi. Tampilkan hanya record yang diizinkan dan total aman untuk dependensi tersembunyi. Perubahan sejak preview memerlukan review ulang.

Untuk `CRM Custom / Plot`, tawarkan remap dengan tipe dan unit serupa atau hapus nilai aktif setelah persetujuan. Blokir penghapusan lintas sistem jika mapping website masih aktif. Simpan definisi historis untuk snapshot, perbarui pencarian dan template yang terdampak, lalu hitung ulang matching. Retensi dan penghapusan data pribadi memerlukan kebijakan terpisah per kategori, termasuk cadangan, file dan sistem eksternal. Hindari duplikasi identitas sensitif di audit. Catat penanganan permintaan, pengecualian yang disetujui, bukti hasil dan PIC review.
