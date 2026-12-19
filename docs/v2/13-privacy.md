[Peta kode](10-code-map.md) · [Matriks izin](05-access.md) · [Verifikasi](15-migration.md)

# 13 — Mengubah jalur akses, appointment dan laporan eksternal

## 13.1 Batas izin sekarang dan penggantinya

V1 menggabungkan role, scope dan ownership. `DealAccessService.ownership` membangun konteks dari assignment yang ada sebelum memanggil canDo. Berada dalam assigned sendiri belum berarti pengguna mendapat akses penuh. Role dan field mask lain masih diperiksa.

[deal-access.service.ts L32–38](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deal-access.service.ts#L32-L38)

```ts
const assigned = [d.sellingAgentId, property?.responsibleUserId, buyer?.advisorUserId].filter((x): x is string => !!x);
// Derived membership expires on reassignment. It never creates a contact share.
const readers = shares.map(({ userId, access }) => ({ userId, access }));
for (const userId of [owner?.responsibleUserId, buyer?.responsibleUserId]) {
  if (userId && !readers.some((s) => s.userId === userId)) readers.push({ userId, access: 'view' });
}
return { responsibleUserId: d.responsibleUserId, assignedUserIds: [...new Set(assigned)], shares: readers };
```

[contacts.service.ts L200–242](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L200-L242) menambah akses tim dan melakukan shaping. [deal-access.service.ts L41–58](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deal-access.service.ts#L41-L58) memisahkan pengecekan satu record dan filter SQL. Perubahan v2 harus menjaga konsistensi kedua jalur tersebut termasuk export, pencarian dan dokumen.

### Port policy v2

```ts
// platform/grants.ts — tipe rancangan
type Permit = {
  kind: ResourceKindV2
  resourceId: string
  action: ActionV2
  allowedFields: readonly string[]
  purpose: string
  validUntil: Date | null
  policyVersion: number
}
function permitsWrite(req: Mutation, grants: Permit[], now: Date) {
  return grants.some(g =>
    g.kind === req.kind && g.resourceId === req.id &&
    g.action === req.action && g.purpose === req.purpose &&
    (!g.validUntil || g.validUntil > now) &&
    req.fieldPaths.every(path => g.allowedFields.includes(path)))
}
```

`grants` adalah hasil evaluasi server setelah filter principal, role ceiling, larangan, tim, period, grant, classification dan consent. `purpose` berasal dari handler. `fieldPaths` harus dihasilkan dari input tervalidasi termasuk nested, attachment dan custom. Fungsi ini hanya memeriksa satu keputusan tulis, bukan keseluruhan otorisasi. Jangan union grant edit umum dan grant baca bank untuk membentuk izin tulis bank.

| V1 | V2 |
|---|---|
| [access.ts L24–54](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/access.ts#L24-L54) ownership + [permissions.ts L9–22](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/permissions.ts#L9-L22) scope umum | Pertahankan evaluasi role sebagai batas atas. Tambah `compileScope(actor,kind,action,purpose,at)` yang menghasilkan predicate SQL dan filter field. Query detail menggunakan scope sama ditambah ID |
| [contacts.service.ts L961–988](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L961-L988) advisor pada Buyer | `purchases/assessment.ts` mengikat advisor ke assessment + pihak + tujuan + masa aktif. Tidak menambahkan advisor ke seluruh Deal milik orang tersebut |
| [deals.service.ts L445–486](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L445-L486) notifikasi dan collaborators Deal | `closing` menyimpan peran tim bertanggal. Notifikasi mengirim ID event dan summary terbatas, keputusan akses dievaluasi ulang ketika dibuka |
| [users.service.ts L265–274](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/users/users.service.ts#L265-L274) deactivate | Cabut sesi tetap wajib. Tambah event akun nonaktif, antrean pekerjaan tanpa PIC dan assignment review. Jangan ganti payout beneficiary |
| [work-links.service.ts L30–58](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/work-links.service.ts#L30-L58) check dan labels | Lookup dilakukan dalam scope jenis record dan konteks. Fallback referensi tersamarkan bila koordinasi diperlukan, tanpa ID Contact privat |

**Contoh serangan akses yang perlu ditolak dalam tes.** Advisor pernah menangani P1 kemudian consent dicabut. Simpan URL file test saat akses aktif. Coba ulang GET file, jadwal, export lama dan pencarian setelah pencabutan. Semua akses dari assessment itu harus berakhir walau halaman browser belum direfresh. Invalidate query cache berdasarkan principal dan revisi policy. Pakai data sintetis.

## 13.2 Document ACL sebelum dan sesudah

[entities/index.ts L830–849](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L830-L849) menyimpan satu objectKey/recordId. [documents.service.ts L77–118](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/documents/documents.service.ts#L77-L118) melakukan pemeriksaan parent, ownership dokumen dan kategori sensitif.

[documents.service.ts L103–111](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/documents/documents.service.ts#L103-L111)

```ts
// The record itself must be open to the user, except for roles that see every document.
const docOwn = this.docOwnership(doc, parent);
if (!canDo(ctx, 'document', 'view', docOwn)) return null;
const seesAll = ctx.role.key === SUPER_ADMIN_ROLE_KEY || scopeOf(ctx, 'document', 'view') === 'all';
if (!seesAll && !canDo(ctx, doc.objectKey, 'view', parent)) return null;
let sensitive: FieldAccess = 'edit';
if (isSensitiveCategory(doc.category)) {
  sensitive = fieldGroupAccess(ctx, 'document', group, docOwn);
  if (sensitive === 'none') return null;
```

V2 menyimpan Document dan DocumentVersion terpisah dari `document_link(document_id, target_kind, target_id, purpose, allows_discovery, allows_content)`. Dua flag terakhir default terbatas. Tambah link ke Property agar mudah ditemukan tidak otomatis memberi izin membuka kontrak atau identitas.

```ts
// operations/documents.ts — gunakan juga saat download, thumbnail dan ZIP
const doc = await docs.requireVisible(tx, actor, versionId)
await policy.requireClassification(tx, actor, doc.classification, purpose)
const links = await docs.contentLinks(tx, doc.id, purpose)
const permitted = await policy.permittedTargets(tx, actor, links, 'read_document')
if (!permitted.length) throw notFound()
await policy.requireSubjectRules(tx, actor, doc, purpose)
return storage.openVersion(doc.storageKey)
```

Jangan mengembalikan storageKey ke browser. Pisahkan pemeriksaan akses dan issuance tiket delivery singkat. Gunakan jalur yang sama untuk [documents.service.ts L219–241](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/documents/documents.service.ts#L219-L241) file/insert, [documents.service.ts L296–328](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/documents/documents.service.ts#L296-L328) signature/version dan [documents.service.ts L352–357](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/documents/documents.service.ts#L352-L357) category checklist. Checklist memerlukan link ke versi dan pihak yang diverifikasi. V1 dengan satu parent mendapat satu link hasil migrasi dan klasifikasi lama yang tetap terbatas.

## 13.3 Appointment sudah punya validasi, tetapi identitas yang dipakai perlu berubah

**V1.** [appointment-links.ts L18–50](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/work/appointment-links.ts#L18-L50) menyaring kedua arah dan menghindari inferensi dari subset owner tersembunyi. [shared.tsx L237–289](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/work/shared.tsx#L237-L289) EventModal mengirim payload CalendarEvent. [work.controller.ts L99–117](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/work.controller.ts#L99-L117) menerima create, patch, status dan report. Validasi server yang sudah ada berikut harus dipertahankan untuk jalur legacy.

[calendar.service.ts L187–194](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/calendar.service.ts#L187-L194)

```ts
// An old appointment can outlive the ownership link. Only validate new or changed pairs.
if (input.propertyId && input.ownerId && (existing?.propertyId !== input.propertyId || existing.ownerId !== input.ownerId)) {
  await requireOwnerProperty(this.db.manager, input.ownerId, input.propertyId);
}
for (const b of buyerIds) if (!existing || !existing.buyerIds.includes(b)) await this.links.check(auth, 'buyer', b);
if (input.type === VIEWING_EVENT_TYPE && (!input.propertyId || !buyerIds.length)) {
  throw new BadRequestException({ code: 'VIEWING_LINKS', message: 'A viewing needs a property and at least one buyer.' });
}
```

**V2.** Gunakan discriminated union agar request tidak dapat menyertakan field dari jenis lain. Pada `POST /v2/appointments` dan perubahan konteks, derive Property dari Listing, Deal atau Valuation menggunakan server.

```ts
type AppointmentContext =
  | { kind: 'viewing', listingId: string, interestIds: string[], ownerPartyId?: string }
  | { kind: 'valuation', valuationId: string }
  | { kind: 'owner_meeting', partyId: string, sellerOpportunityId?: string }
  | { kind: 'notary', dealId: string }
  | { kind: 'assessment', assessmentId: string }
  | { kind: 'internal' }
```

- Validasi runtime dengan schema strict sebagaimana pola controller v1. Viewing membutuhkan minimal satu interest unik. Setiap interest harus menunjuk listing yang sama dan akses koordinasi masih valid. Simpan partisipasi per Purchase, actual attendees per orang.
- Frontend mengganti query key menjadi `[principal, policyVersion, 'appointment-options', kind, contextId, scheduledAt]`. Ubah listing membatalkan fetch lama, membersihkan pilihan inkonsisten dan meminta konfirmasi untuk input yang akan hilang. Pertahankan perilaku auto-select hanya bila server mengonfirmasi tepat satu kandidat yang sah.
- Edit deskripsi jadwal historis tidak menulis ulang pihak lama. Reschedule, perubahan jenis, listing dan peserta wajib memeriksa lagi periode, kewenangan, coverage dan jam. Untuk viewing lama tanpa listing tunggal, simpan histori di review, jangan memilih listing aktif terbaru.

## 13.4 Kebocoran komentar melalui Owner Report

Telusuri dari input sampai output. Ini jalur kode yang teramati, bukan klaim ada data production yang terkirim.

| Tahap | Kode v1 dan dampak |
|---|---|
| Input | [shared.tsx L590–605](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/work/shared.tsx#L590-L605) memuat entries dan notes, [shared.tsx L642–650](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/work/shared.tsx#L642-L650) mencatat komentar per buyer |
| Persist | [calendar.service.ts L330–355](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/calendar.service.ts#L330-L355) menyimpan report sebagai JSON, menulis entry.comment ke activity Buyer, notes ke activity Property dan mengubah matching |
| Query | [owner-report.service.ts L103–130](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/owner-report.service.ts#L103-L130) memeriksa Owner dan kemampuan Deal secara umum, lalu mencari histori berdasarkan propertyId tanpa konteks periode Listing |
| Render | [owner-report.service.ts L188–209](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/owner-report.service.ts#L188-L209) mencetak komentar ke teks dan HTML. Escape HTML tidak menghilangkan informasi privat |
| Kirim | [OwnerReport.tsx L30–40](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/contacts/OwnerReport.tsx#L30-L40) → [owner-report.controller.ts L11–24](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/owner-report.controller.ts#L11-L24) → [owner-report.service.ts L165–178](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/owner-report.service.ts#L165-L178) |

[owner-report.service.ts L140–152](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/owner-report.service.ts#L140-L152)

```ts
viewings: viewings
  .filter((v) => v.status !== 'cancelled')
  .map((v) => {
    const report: ViewingReportEntry[] = v.report ?? [];
    const outcomes: Record<string, number> = {};
    for (const r of report) outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
    return {
      date: ymdInZone(v.startAt, agency.timeZone),
      visitors: report.length || v.buyerIds.length,
      outcomes,
      ratings: report.map((r) => r.rating).filter((x): x is number => typeof x === 'number'),
      comments: report.map((r) => r.comment?.trim() ?? '').filter(Boolean),
    };
```

Bahkan tes lama memeriksa komentar itu muncul di body walaupun nama pembeli dihilangkan.

[deals.e2e.spec.ts L258–264](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/deals.e2e.spec.ts#L258-L264)

```ts
const p = r.body.properties[0];
expect(p.reference).toBe('RV0701');
expect(p.viewings).toHaveLength(1);
expect(p.viewings[0]).toMatchObject({ visitors: 1, ratings: [4], comments: ['Loved the terrace'] });
expect(p.offers.map((o: any) => o.amount)).toEqual([450_000, 480_000]);
expect(r.body.html).not.toContain('Ana');
expect(r.body.html).not.toContain('Bob');
```

### Revisi alur

Pisahkan input mentah, teks untuk disetujui dan DTO publik. Jangan memanggil spread entity internal ke renderer.

```ts
type ParticipationFeedback = {
  participationId: string
  attendance: 'attended' | 'no_show'
  internalNotes?: string
  buyerConfidential?: string
  teamSummary?: string
  ownerDraft?: string
}
type OwnerFacingVisit = {
  date: string
  visitors: number
  comments: string[]
}
```

`POST /v2/viewings/:id/complete` menyimpan input berdasarkan field grant. `POST /v2/viewings/:id/approve-owner-feedback` menyimpan versi teks, reviewer, waktu, audience dan link partisipasi. Perubahan draft menghapus kelayakan approval lama untuk pengiriman berikutnya. Catatan migrasi comment dan reportNotes masuk area privat tanpa default ownerDraft.

```sql
-- reports/owner-report.ts. authorized_intervals adalah hasil cek pihak, izin
-- pembuat, listing, masa mandat dan periode permintaan, satu baris per interval
-- yang sudah disatukan agar tidak overlap.
SELECT v.id, v.actual_at, count(DISTINCT a.party_id) AS visitors
FROM authorized_intervals w
JOIN rv2_viewing v ON v.listing_id = w.listing_id
 AND v.actual_at >= w.start_at AND v.actual_at < w.end_at
JOIN rv2_viewing_attendee a ON a.viewing_id = v.id
WHERE v.state = 'completed' AND a.attendance = 'attended'
GROUP BY v.id, v.actual_at;
```

Ambil teks disetujui lewat query kedua untuk ID visit hasil query pertama, recipient, versi aktif dan approval valid. Jangan memilih kolom privat dari database untuk proyeksi ini. Pisahkan query agar jumlah komentar tidak menggandakan visitor. Gunakan interval tanggal lokal yang dikonversi ke UTC. Offer yang boleh ditampilkan memerlukan scope per negotiation dan listing, tanpa ID pribadi.

```ts
const visits: OwnerFacingVisit[] = rows.map(row => ({
  date: localDate(row.actualAt, agency.zone),
  visitors: Number(row.visitors),
  comments: approvedByVisit.get(row.id) ?? []
}))
return renderExternal({ reference, visits, approvedOffers, metrics })
```

Ganti renderer lama dan unduhan browser agar memakai DTO yang sama. Preview dan send terikat ke versi sumber dan penerima. Jika user mengganti email, ownership atau approval berubah setelah preview, batalkan delivery dan minta preview baru. Uji T19 dengan sentinel privat, dua periode owner, peserta no-show dan satu kunjungan masa depan. Periksa JSON, HTML, teks, hasil PDF, email dan agenda terjadwal.
