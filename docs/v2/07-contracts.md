[Indeks](README.md) · [Automation](06-automation.md) · [UI dan metrik](08-product.md)

**Perbandingan implementasi** · [Kode v1 dan rancangan pengganti v2](10-code-map.md)

# 07 — Kontrak API dan integrasi

## Konvensi REST target

Awalan internal usulan `/api/v2`. Pertahankan prefix [NestJS](../../packages/server/src/bootstrap-app.ts) dan kompatibilitas sesi cookie serta header `X-Requested-With` dari [klien sekarang](../../packages/front/src/api.ts). Rute integrasi masuk tetap pada alamat publik yang terpisah. Nama endpoint berikut adalah kontrak desain untuk OpenAPI fase teknis.

- GET list menerima `cursor, limit, sort, q, filter, asOf` yang diizinkan per resource, default 25 dan batas awal 100. Urutan stabil dengan ID sebagai tie-break. Response `items, nextCursor, asOf`. Cursor terikat query dan scope. Frontend membuang cache ketika identitas atau policy berganti.
- GET detail mengembalikan DTO tersaring, versi dan `allowedActions` untuk UX. PATCH menyunting field deskriptif lewat allowlist dan `If-Match`. Aksi transisi, nominal, pihak kontrak, grant dan keputusan sensitif melalui POST command sendiri. Hindari endpoint ubah stage arbitrer.
- ID dalam payload internal berupa UUID. Path `:id` berarti ID record induk. Key JSON camelCase. Tanggal murni ISO, waktu instant ber-offset, currency eksplisit dan amountMinor sebagai string integer. Nilai kosong untuk edit harus eksplisit. Properti yang tidak disertakan tidak diubah.
- Semua mutasi memiliki request ID, session dan validasi ketat. Untuk create, command, retry file dan operasi massal gunakan `Idempotency-Key` unik per intent. Simpan principal, action, key, normalized request digest termasuk versi, target, status dan result ID. Request sama mengembalikan hasil sebelumnya setelah cek akses, key sama dengan payload berbeda menghasilkan 409. Replay sukses dicek sebelum precondition versi lama. Jika masih berjalan, kembalikan 202 dengan operation ID.
- Untuk update record yang ada gunakan strong ETag dari version. 428 bila versi wajib hilang, 412 bila usang. Approval, merge, handover, delete, cancel dan complete memakai preview terikat aktor, versi dependensi, validUntil serta hash keputusan. Preview tidak mengunci data selama user membaca.
- 201 untuk create selesai, 200 untuk keputusan sinkron, 202 saat pekerjaan tersimpan untuk eksekusi kemudian. 400 payload, 401 sesi, 403 akses aksi, 404 resource tak terlihat, 409 konflik bisnis, 422 syarat domain, 429 rate, 503 layanan tak tersedia. Sertakan code stabil, pesan yang dapat diterjemahkan, fieldErrors dan correlationId. Jangan ungkap ID pihak lain pada error.

## Katalog command

Semua path tabel relatif terhadap prefix v2. `{a,b}` menunjukkan pilihan nama command. GET list/detail dan POST create standar hanya tersedia pada resource yang mendukung operasi tersebut. Gunakan daftar ini untuk memetakan tindakan bisnis ke controller pada Fase 2.

| Method dan path | Input penting | Hasil dan scope |
|---|---|---|
| POST `/contacts/resolve` | metode kontak dan konteks | Kandidat tersaring, request access atau create |
| POST `/contacts/:id/merge-{preview,confirm}` | otherId, resolutions, previewToken | Merge grant, alias, mapping dan audit |
| POST `/enquiries/:id/{assign,respond,resolve}` | target, responseRef atau outcome | Responsible, response SLA dan resolution |
| POST `/seller-opportunities` | parties, propertyId?, source, enquiryId? | Opportunity dan next action |
| POST `/properties/:id/ownerships` | partyId, shareBps, period, evidence | Verifikasi overlap dan role |
| POST `/valuations/:id/{schedule,inspect,complete,deliver}` | appointment, snapshot atau version | Status valuation dan task |
| POST `/valuations/:id/prepare-listing` | expectedPropertyVersion, selections, mandate? | Draft baru atau reuse |
| POST `/proposals/:id/{send,record-response}` | recipient, revision, evidence | Delivery atau outcome terkait versi |
| POST `/agreements/:id/{revise,send,activate,renew,terminate}` | version, terms, evidence, reason | Versi, periode dan izin |
| GET `/listings/:id/readiness` | channel, locale | Blockers, warnings dan permitted actions |
| POST `/listings/:id/{approve,activate,publish,change-price,pause,withdraw,relist}` | channel, money, reason, approval | Perubahan lokal dan intent eksternal |
| POST `/purchases/:id/{participants,profiles,hold,resume,close}` | role, criteria, reviewAt, outcome | Validasi satu primary dan outcome terkait |
| POST `/assessments/:id/{assign,submit,withdraw}` | consent, advisor, decision, validity | Grant terbatas dan summary |
| GET `/listings/:id/matches` atau `/purchases/:id/matches` | filter dan cursor | Agregat lintas agent atau daftar terotorisasi |
| POST `/collaborations/:id/{accept,decline,revoke}` | scope, reason, expiry | Keputusan dan share terbatas |
| POST `/interests/:id/feedback` dan `/collections/:id/send` | reason, revision, recipients | Histori dan delivery |
| POST `/appointments/:id/{confirm,reschedule,cancel,no-show}` | slot, attendees, reason | Pemeriksaan relasi, konflik dan reminder |
| POST `/viewings/:id/approve-owner-feedback` | participationId, sourceVersion, audience | Persetujuan teks eksternal |
| POST `/viewings/:id/complete` | attendance, actualTime, feedback per participation | Activity, task dan feedback terpisah |
| POST `/offers` | purchaseId, listingId, amount, evidence | Membuka sesi dan offer pertama tanpa Deal |
| POST `/negotiations/:id/offers` | amount, conditions, party, expiry | Putaran immutable |
| POST `/offers/:id/{present,counter,reject,accept,withdraw}` | evidence, terms, currentRound | Response, counter atau Deal atomik |
| POST `/deals/:id/{reserve,verify-milestone}` | period, documentVersion, evidence | Reservation atau readiness |
| POST `/deals/:id/{cancel,complete}-{preview,confirm}` | reason atau finalPrice, parties, checklist, previewToken | Dampak lalu commit |
| POST `/deposits/:id/movements` | type, amount, evidence, originalId? | Rekonsiliasi titipan |
| POST `/commissions/:id/{calculate,approve,adjust}` | termsVersion, split, reason | Allocation dan revision |
| POST `/invoices/:id/issue` dan `/payments/:id/{allocate,reverse}` | lines, invoice allocations, proof | Entri keuangan yang dapat diaudit |
| POST `/payouts/:id/{approve,confirm}` | eligible lines dan proof | Pembayaran agent |
| POST `/documents/:id/{versions,link,verify,request-signature}` | target, version, classification, parties | ACL, evidence dan signature |
| POST `/handovers/{preview,confirm}` dan `/approvals/:id/decide` | targets, period, scope, version, reason | Preview, batch atau keputusan |
| POST `/reports/owner/{preview,send}` | partyId, listingIds, range, approvedVersion | DTO aman dan receipt |
| GET `/dashboard` dan `/my-day` | timeRange, scope, asOf | KPI, filter drill-down dan task |
| GET `/operations/:id` dan POST `/sync-conflicts/:id/resolve` | resolution, baseVersion, revision | Progres dan audit konflik |

### Contoh Accept

`POST /api/v2/offers/aaaa1111-1111-4111-8111-111111111111/accept`, `If-Match: "7"`, `Idempotency-Key: acceptance-example-001`. User tidak mengirim fee, komisi, stage atau identitas approver buatan sendiri.

```json
{
  "evidenceVersionId": "bbbb2222-2222-4222-8222-222222222222",
  "expectedListingVersion": 12,
  "agreementVersionId": "cccc3333-3333-4333-8333-333333333333",
  "respondingPartyIds": ["dddd4444-4444-4444-8444-444444444444"],
  "otherNegotiations": "retain_as_backup"
}
```

Respons 201 untuk permintaan baru yang berhasil.

```json
{
  "dealId": "eeee5555-5555-4555-8555-555555555555",
  "stage": "agreed",
  "availability": "under_offer",
  "agreedPrice": {"currency": "EUR", "amountMinor": "22000000"},
  "version": 1,
  "correlationId": "accept-example-001"
}
```

Respons 409 untuk permintaan lain pada aset yang sudah terkunci.

```json
{
  "code": "ACTIVE_SALE_EXISTS",
  "message": "This property already has an active sale. Refresh the listing.",
  "correlationId": "accept-example-002",
  "retryable": false
}
```

Contoh event internal setelah commit, tanpa rincian rahasia.

```json
{
  "eventId": "ffff6666-6666-4666-8666-666666666666",
  "type": "DealCreated",
  "schemaVersion": 1,
  "aggregateType": "deal",
  "aggregateId": "eeee5555-5555-4555-8555-555555555555",
  "aggregateVersion": 1,
  "occurredAt": "2027-01-15T10:30:00Z",
  "actorRef": "user:fixture-b",
  "correlationId": "accept-example-001",
  "causationId": "acceptance-example-001",
  "data": {"source": "accepted_offer"}
}
```

## Website → CRM

Pertahankan adapter [controller website](../../packages/server/src/modules/leads/leads.controller.ts) dan kontrak [pengirim di Web](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/lib/crm.ts) selama cutover.

- `POST /api/webhooks/website/leads` menerima multipart dengan string JSON `data`, ID submission, form, submittedAt, locale, identifier listing, data Contact, consent dan field form. Bentuk v1 meliputi `contact, property_enquiry, valuation, mortgage, offer`. Maksimal dua lampiran pada kontrak kini, `receipt` dan `offerPdf`. Pertahankan verifikasi signature `x-realvilla-signature` atas string data asli dan verifikasi digest file, field, batas, waktu dan tipe sebelum digunakan.
- `POST /api/webhooks/website/events` menerima body JSON asli terverifikasi. Baseline Web mengirim `whatsapp_click, phone_click, email_click`. Penambahan `listing_view` membutuhkan perubahan di produsen dan konsumen, definisi trigger, filter traffic internal, coverage dan eventId stabil per kejadian. Jangan menganggap click sebagai view.
- ID harus stabil untuk retry satu kejadian dan berbeda untuk kejadian sah berikutnya, termasuk enquiry identik di hari berbeda. Pengirim lama dapat menghasilkan ID dari isi. Untuk kontrak baru gunakan occurrence ID sejak submit, teruskan saat retry. Catat keterbatasan deduplikasi untuk event lama yang belum membawa ID. Konflik payload dengan ID sama masuk review.
- Beri 2xx setelah receipt durable, termasuk replay identik. Signature invalid atau file tidak cocok ditolak. Bedakan invalid permanen dan storage sementara gagal. Setelah receipt, retry internal memakai kunci semula. Tampilkan submission tertahan ke manager tanpa menaruh PII di log.
- Web v1 melakukan percobaan terbatas. Untuk v2 simpan antrean outbound tahan restart pada sisi Web sebelum menyatakan handoff berhasil. Gunakan retry dengan receipt, dead letter dan rekonsiliasi. Uji CRM offline dan restart. Form publik tetap memberi status jujur tentang penerimaan oleh website.
- Satu router menentukan handler bisnis aktif untuk satu submission. Hindari jalur v1 yang langsung membuat Deal saat v2 juga membuat Offer.

## Sanity dan website publik

Gunakan [webhook Sanity](../../packages/server/src/modules/website/website.controller.ts) `POST /api/webhooks/sanity` dan rekonsiliasi berkala. Identifikasi dokumen dari project, dataset, normalized document ID, translation group, locale dan revision. Bedakan draft dan published. Satu listing dapat memiliki beberapa dokumen bahasa. Tahan mapping yang ambigu sampai identitas aset dan unit terkonfirmasi.

| Data | Authority | Kebijakan perubahan remote |
|---|---|---|
| Contact, ownership, minimum price, fee, dokumen, instruksi kunci | CRM privat | Tidak ikut payload publik |
| Kode, harga, availability, keputusan kontrak | CRM | Import awal sebagai observasi. Setelah terhubung, perubahan komersial dari Sanity memerlukan review lewat aksi domain |
| Karakteristik fisik | Property | Saran terkontrol lewat diff. Pertahankan CRM Custom yang tidak terpetakan |
| Judul, deskripsi, media per bahasa | Workflow editorial | Merge field yang tidak bertabrakan dan perlu review untuk konflik |
| SEO dan presentasi situs | Sanity | Baca jika perlu, jangan ditimpa update listing |
| Status publikasi aktual | Provider | Simpan observed state terpisah dari desired state |

### Algoritme rekonsiliasi

1. Verifikasi asal callback, simpan receipt dan baca revisi remote terbaru. Deduplikasi berdasarkan provider, dataset, document, revision dan jenis operasi. Echo dari penulisan sendiri hanya mengonfirmasi receipt terkait.
2. Resolve mapping. Impor baru membuat atau menautkan Property dan Listing, isi konten serta harga teramati, pertahankan bahasa dan draft, buka review untuk owner, agent, izin dan fee yang belum diketahui. Jangan menganggap uploader sebagai pemilik properti.
3. Bandingkan base terakhir tersinkron, versi CRM dan versi remote per field. Satu sisi berubah mengikuti authority. Jika dua sisi menuju nilai sama, converge. Jika berbeda dan keduanya berubah, simpan konflik dengan base, local, remote, waktu dan pemilik review. Bahasa yang absen tidak menghapus terjemahan lain.
4. Tindakan Keep CRM, Use remote atau edit memerlukan permission dan validasi versi. Untuk harga gunakan Change price. Tidak ada jalur import yang dapat membatalkan reservasi, mengaktifkan listing terjual atau menghapus riwayat kepemilikan.
5. Kirim perubahan minimum ke dokumen yang benar dengan precondition revisi. Periksa desired state lagi sebelum mengirim. Jika satu bahasa gagal, catat partial per locale dan retry hanya yang belum selesai. Simpan basis baru setelah diverifikasi provider.
6. Delete remote menandai publikasi hilang dan memicu review. Jangan menghapus aset CRM. Jika desired unpublished tetapi observed published, eskalasi sampai teratasi.

**Provider lain.** Adapter email, WhatsApp, social, calendar, e-signature dan object storage menyimpan credential reference per environment, mapping ID, receipt, health, batas retry dan mekanisme pause. Tanpa koneksi valid tampilkan Not configured. Status terkirim memerlukan bukti dari provider. Event eksternal tidak boleh mengubah keputusan bisnis di luar hak adapter. Jangan menyimpan key, URL database, isi dokumen atau token dalam dokumentasi, sample data, analytics maupun log.
