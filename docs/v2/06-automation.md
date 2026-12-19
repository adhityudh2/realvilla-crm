[Indeks](README.md) · [Akses](05-access.md) · [Kontrak](07-contracts.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](14-runtime.md)

# 06 — Operasional, event dan automation

## Unit kerja dan waktu

Setiap Enquiry, opportunity, Valuation, Listing aktif, Negotiation, Deal dan kewajiban keuangan terbuka memiliki satu PIC utama atau antrean manager serta next action. Record fakta seperti Contact lama, Property arsip, receipt, offer historis dan dokumen final tidak memerlukan task buatan.

| Mode | Data minimal | Ketika kondisi berubah |
|---|---|---|
| Action required | taskId, PIC, dueAt, priority | Complete dengan outcome dan next step atau tutup proses |
| Scheduled | appointmentId atau milestone, startAt | Reschedule memindah pengingat. Cancel meminta langkah baru |
| Waiting | pihak, alasan, reviewAt | Respons menutup wait. Saat review jatuh tempo buat follow-up |
| On hold | alasan, reviewAt, pemilik | Saat review minta keputusan. Jangan aktifkan otomatis |

Task menyimpan konteks, dependency, origin manual atau rule, dueAt, outcome, recurrence dan actor. Tolak dependency cycle. Recurrence terikat seri dan occurrence lokal unik. Saat keputusan sumber berubah, cancel hanya task otomatis yang kehilangan relevansi. Manual task dan outstanding obligations harus direview. Pemeriksa berkala mendeteksi orphan atau proses tanpa rencana dan mengarahkan ke antrean.

### SLA per enquiry

Default usulan 15 menit reminder, 30 high, 60 manager, 120 review reassignment. Simpan kalender kerja, zona, hari libur dan versi aturan saat penerimaan. Hitung menit pada interval operasional, mulai dari waktu penerimaan terpercaya. Contoh fixture Senin–Jumat 09.00–18.00 lokal, tanpa libur. Diterima Jumat 17.55, reminder pertama Senin 09.10. Respons manusia terverifikasi Senin 09.06 menghasilkan 11 menit kerja, seluruh escalation berikutnya dibatalkan. Bot, email gagal, read receipt dan reassign tidak mereset timer. Untuk penugasan ulang, pertahankan SLA awal dan riwayat PIC.

Jangan menjanjikan presisi ini dari scheduler v1. [Workflow terjadwal](../../.github/workflows/scheduled-jobs.yml) dipicu dua kali per jam dan [cron Vercel](../../vercel.json) harian. Target v2 memerlukan polling worker independen dari tab pengguna atau delayed queue dengan waktu bangun sesuai SLA. Usulan awal evaluasi due tiap menit. Uji keterlambatan aktual dan alert jika antrean melewati toleransi sebelum mengaktifkan SLA.

## Reliabilitas

```text
Command → authorize → lock & validate → domain write + audit + outbox → commit
                                                                   ↓
  Read models ← consumer receipt ← dispatcher dengan lease → delayed task
                                                            ↓
                                             cek ulang → provider → receipt
```

- Event immutable memiliki `eventId, type, schemaVersion, occurredAt, aggregateType, aggregateId, aggregateVersion, correlationId, causationId, actorRef, data`. Isi data minimum, gunakan ID alih-alih PII. Simpan policy version pada keputusan yang membutuhkannya.
- Tulis fakta wajib, task kritis, audit dan outbox satu transaksi. Klaim batch kecil dengan lease dan locked-row skipping, commit klaim sebelum HTTP. Worker mati dapat diambil alih setelah lease habis. Handler domain melakukan perubahan dan receipt atomik.
- Transport minimal satu kali. Unique `consumer + eventId` untuk handler, `ruleVersion + subject + businessOccurrence + recipient + action` untuk efek. Trigger waktu menggunakan deadline revision. Rebuild projection dilarang mengirim komunikasi.
- Jangan asumsikan urutan global. Jika versi lebih lama dari proyeksi, abaikan setelah mencatat. Bila versi terlewat, baca ulang fakta. Sebelum bertindak cek status, periode, generation, permission, PIC, consent, channel dan apakah aksi masih diperlukan.
- Timeout ambigu pada provider memerlukan pencarian receipt dengan external idempotency key. Bila tidak tersedia, tandai unknown dan minta rekonsiliasi sebelum kirim ulang. Untuk kesalahan sementara yang aman dicoba ulang, default 1, 5, 15, 60 dan 240 menit dengan jitter. Ikuti batas provider. Kesalahan permanen, data invalid atau akses dicabut tidak diulang otomatis.
- Setelah batas percobaan, pindah ke antrean gagal, beri tahu pemilik integrasi dan tampilkan correlation ID, error tersaring, waktu dan tombol retry terotorisasi. Replay memakai kunci efek yang sama. Jangan menggandakan invoice, email, task atau posting.
- Ruleset bersifat versioned. Preview dampak sebelum aktivasi. Cek siklus antartrigger, abaikan no-op dan batasi rantai menggunakan causation. Job rekonsiliasi harian memeriksa operasi tertinggal, appointment terlewat dan projection lag.

## Katalog aturan default

Setiap baris menentukan pemicu, efek, penerima dan kondisi akhir. Trigger internal menerbitkan fakta sesudah guard domain lulus. Aksi eksternal mengikuti approval. Nama event PascalCase ditambah schemaVersion terpisah.

| ID | Trigger | Efek dan penerima | Stop, guard atau pembatalan |
|---|---|---|---|
| R01 | EnquiryReceived | Assign PIC, catat SLA dan kirim immediate notification | Submission sama mengembalikan receipt |
| R02 | EnquiryResponseDue | 15/30 agent, 60/120 manager | Human response, resolved atau invalid |
| R03 | AgentUnavailable | Cek coverage lalu antrean manager | Hanya scope dan periode absensi |
| R04 | ValuationRequested | Hubungkan opportunity, buat task assessor | Jangan ganti valuation sebelumnya |
| R05 | InspectionScheduled | Buat atau update appointment, reminder | Appointment version berubah |
| R06 | InspectionCompleted | Task siapkan laporan ke assessor | Laporan final atau cancelled |
| R07 | ValuationDelivered / ProposalSent | Task keputusan ke acquisition agent | Jawaban, revisi aktif atau opportunity tutup |
| R08 | AgreementSigned | Verifikasi periode, pihak dan aktivasi | Versi berubah atau belum efektif |
| R09 | AgreementActivated | Checklist listing dan jadwal expiry | Jangan autopublish tanpa izin |
| R10 | AgreementExpiryDue | 30 hari task, 14 reminder, 7 high, 3 manager, evaluasi saat expiry | Renewal efektif mengganti timer. Hitung notice deadline terpisah bila lebih awal |
| R11 | AgreementExpired / Terminated | Hentikan distribusi tak berizin, withdrawal intent, review Deal | Periksa mandat pengganti dan kanal |
| R12 | ListingApproved | Persiapkan publication intent sesuai permintaan | Checklist dan hak publish diperiksa lagi |
| R13 | ListingAvailable | Matching, agent alert dan website | Hanya listing eligible dan Purchase aktif |
| R14 | ListingPriceChanged | Sync, tandai desain stale, recompute, review price objection bila turun | Abaikan versi lama, stop saat sold |
| R15 | ListingReviewDue | Evaluasi setelah default 30 hari aktif tanpa viewing selesai | Pause, completed viewing atau periode baru |
| R16 | ListingReserved / Withdrawn / Sold | Hentikan rekomendasi, evaluasi posting, eksternal dan jadwal | Reserved bisa tampil dengan badge jika diizinkan |
| R17 | PurchaseQualified / SearchProfileChanged | Minta kriteria belum lengkap, jalankan matching | Skip requirement tertutup |
| R18 | AssessmentRequested | Task authorization dan assignment | Tidak memberi grant dini |
| R19 | AssessmentCompleted / Expiring / Withdrawn | Summary, reminder, review kemampuan, evaluasi grant dan matching | Cek versi dan consent saat kirim |
| R20 | PurchaseInactive / ReviewDue | Follow-up ke buyer agent | Hanya aktivitas manusia relevan mereset inactivity |
| R21 | MatchEligible | Alert privat ke buyer agent | Gabung profile ganda per perubahan |
| R22 | CollaborationRequested | Route ke PIC dan beri jawaban terbatas | Expired, declined atau withdrawn |
| R23 | ViewingScheduled / Rescheduled | Cek slot, konfirmasi dan pindah reminder | No-show atau cancel menghentikan reminder |
| R24 | ViewingCompleted | Minta feedback, follow-up dan ringkasan berizin | Per peserta, hitung hanya attendance aktual |
| R25 | ViewingNoShow | Task reschedule | Jangan membuat feedback positif |
| R26 | OfferReceived / Countered | High priority ke pihak terkait, waktu review | Belum menciptakan forecast Deal |
| R27 | OfferExpiryDue | Reminder, expire versi yang masih open | Rejected, superseded atau accepted menghentikan |
| R28 | OfferAccepted / DealCreated | Checklist dan team tercatat atomik, kirim pemberitahuan | Satu accepted offer per Deal |
| R29 | ReservationConfirmed / DepositDue | Update availability, task verifikasi penerimaan | Dana harus diverifikasi terpisah dari upload |
| R30 | ArrasSigned / FinancingDue / NotaryScheduled | Deadline, agenda, review dokumen ke PIC masing-masing | Berlaku sesuai template dan versi |
| R31 | DealFailed / Cancelled | Release yang disetujui, refund follow-up, backup review | Jangan membuka kembali tanpa mandat |
| R32 | DealCompleted | Closing, website, post-sale dan kalkulasi final | Idempotent per completion |
| R33 | CommissionCalculated / SplitChanged | Review alokasi dan invalidate approval lama | Hitung ulang di server |
| R34 | InvoiceDue / PaymentApplied | Reminder dan saldo setelah alokasi | Paid, dispute atau reversal dievaluasi ulang |
| R35 | PayoutEligible / PayoutConfirmed | Finance queue dan notifikasi individual | Jangan tampilkan alokasi kolega |
| R36 | DocumentExpiring / SignatureReceived | Checklist, review, verifikasi versi | Abaikan callback lama |
| R37 | PublicationDue / ReportDue | Cek lisensi, harga, penerima dan approval ulang | Tahan stale, private atau konflik |
| R38 | DigestDue / NextActionMissing | Personal digest atau exception ke manager | Filter scope saat render dan dispatch |

## Prioritas dan delivery

- Critical untuk deadline transaksi yang terancam, publikasi terlarang yang belum berhasil ditarik atau kegagalan operasional penting. High untuk SLA, offer dan expiry mendesak. Normal untuk tugas dan matching. Informational untuk aktivitas rutin.
- In-app menjadi sumber histori. Email dan browser mengikuti preferensi. WhatsApp ke pihak eksternal memerlukan konfigurasi, audience dan persetujuan komunikasi yang sesuai. Default komunikasi eksternal memerlukan tindakan user atau kebijakan yang disetujui.
- Deduplikasi ketika satu orang memegang banyak role. Gabungkan notifikasi serupa, hormati quiet hours menurut konfigurasi dan eskalasi jika perlu. Bedakan read, acknowledged, resolved dan delivery. Membaca notifikasi tidak menyelesaikan task.
- Catat runAt, ruleVersion, correlation, skippedReason, attempts, nextAttempt, lastSuccess dan result. Alert atas backlog, dead letter, missed SLA, missing receipt dan provider lag. Dashboard harus menyediakan cara review dan perbaikan.

## Agent handover

1. Pilih sumber, penerima, mode temporary atau permanent, rentang lokal dan scope. Preview enquiry, peluang, listing, negotiation, Deal, appointment, dokumen, tasks, SLA dan akses yang diperlukan. Tampilkan konflik kapasitas, tugas tanpa penerima dan perubahan yang dilarang.
2. Simpan preview dengan versi sumber dan approval. Cek ulang izin, penerima aktif, tim, bentrok kalender, perubahan status dan konflik assignment saat commit. Tolak versi usang.
3. Temporary menambah grant berbatas waktu dan jalur routing. Permanent menutup periode lama dan membuat periode PIC baru. Batch besar mempunyai checkpoint per konteks, audit serta antrean pengecualian. Jangan tandai selesai selama ada kasus tanpa PIC atau antrean.
4. Pindahkan tanggung jawab operasional terkait secara eksplisit. Verifikasi perubahan organizer terhadap provider. Jika tidak dapat dialihkan, buat tindakan review. Batalkan notifikasi atau grant yang tidak berlaku. Biarkan SLA, histori, actor asli dan alokasi komisi tetap.
5. Deactivation mencabut sesi segera walau transfer belum berhasil. Antrean manager menerima sisanya. Saat coverage selesai, cek PIC sekarang sebelum mengembalikan routing agar perubahan permanen selama cuti tidak tertimpa.
