[Peta kode](10-code-map.md) · [Kontrak API](07-contracts.md) · [Migrasi](15-migration.md)

# 14 — Integrasi, automation dan dashboard per jalur eksekusi

## 14.1 Realvilla Web → CRM

| Komponen sekarang | Perubahan di Web | Perubahan di CRM |
|---|---|---|
| [crm.ts L70–93](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/lib/crm.ts#L70-L93) membuat leadId dari input. [route.ts L122–149](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/app/api/offer/submit/route.ts#L122-L149) menyusun offer | Buat occurrenceId sekali saat submit diterima, pertahankan sepanjang retry. Dua submission sah yang kebetulan isinya sama harus punya ID berbeda | `intake/receive.ts` menyimpan kunci (source, occurrenceId), digest dan receipt. Terima payload v1 saat transisi dengan externalId lama |
| [crm.ts L126–144](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/lib/crm.ts#L126-L144) retry terbatas dan [crm.ts L146–172](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/lib/crm.ts#L146-L172) multipart | Pertahankan signature dan file digest. Tulis durable outbound record sebelum konfirmasi handoff, simpan referensi lampiran privat, worker mengirim ulang ID yang sama | [leads.service.ts L120–168](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L120-L168) pertahankan verifikasi. Acknowledge setelah payload dan lokasi file durable. Pulihkan crash sebelum processing melalui inbox |
| [crm.ts L54–65](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/lib/crm.ts#L54-L65) dan [route.ts L1–20](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/app/api/track/route.ts#L1-L20) jenis event klik | Tambah `listing_view`, `eventId`, `occurredAt`, locale dan listing reference pada page view yang memenuhi aturan | Update schema [leads.controller.ts L56–110](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.controller.ts#L56-L110) dan [leads.service.ts L703–710](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L703-L710), dedupe per event, coverage per kanal dan periode |
| [owner-report.service.ts L132–139](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/owner-report.service.ts#L132-L139) menghitung non-view sebagai klik | Tetapkan daftar event berbeda untuk view, klik dan campaign | Count klik hanya `whatsapp_click, phone_click, email_click`. Sebelum coverage aktif, tampilkan null untuk views |

Perubahan Web berada di repository terpisah. Konsumen menerima kontrak baru dulu, baru aktifkan produsen. Jika gagal rollback produsen, CRM tetap membaca bentuk lama. Simpan secret pada konfigurasi deployment masing-masing.

## 14.2 Sanity tidak boleh menulis langsung ke state penjualan

**V1.** `importAll` dan `handleChange` melalui [website-sync.service.ts L489–540](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website-sync.service.ts#L489-L540) serta [website-sync.service.ts L632–674](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website-sync.service.ts#L632-L674). `upsertFromWebsite` sudah menjaga kode, bahasa yang hilang dan Plot lokal, tetapi masih menerapkan sejumlah field ke row Property.

[website-sync.service.ts L586–595](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website-sync.service.ts#L586-L595)

```ts
const before = { ...existing };
const incoming: Partial<Property> = {};
for (const k of WEBSITE_FIELD_KEYS) {
  if (k === 'reference') continue; // the CRM's code wins
  (incoming as any)[k] = mapped[k];
}
// A listing without a Plot mapping cannot overwrite the CRM-only measurement.
if (!ctx.attributeMap.plotArea) delete incoming.plotArea;
// Keep the CRM status when the website cannot express it (draft, pending, withdrawn).
if (!published || WEBSITE_PLACEMENT[existing.status]?.mode !== 'publish') delete incoming.status;
```

[website-sync.service.ts L603–609](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website-sync.service.ts#L603-L609)

```ts
if (incoming.media) incoming.media = keepLocalFiles(existing.media, incoming.media);

Object.assign(existing, incoming, link);
if (incoming.status && incoming.status !== before.status) existing.statusChangedAt = new Date();
const changes = diff(before, existing);
const contentChanged = Object.keys(changes.after).some((k) => WEBSITE_FIELD_KEYS.includes(k as keyof WebsiteFields));
await this.db.transaction(async (tx) => {
```

Di arah keluar, [properties.controller.ts L156–189](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/properties/properties.controller.ts#L156-L189) dan [properties.controller.ts L215–254](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/properties/properties.controller.ts#L215-L254) melakukan save, restore, publish dan retry. [website-sync.service.ts L695–734](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website-sync.service.ts#L695-L734) menjadwalkan berdasarkan Property, [website-sync.service.ts L749–866](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website-sync.service.ts#L749-L866) mengirim perubahan. [properties.service.ts L540–556](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/properties/properties.service.ts#L540-L556) juga menulis status dan histori harga. Semua path perlu dialihkan agar tidak ada dua pemilik harga.

**Target `channels/sanity.ts`.** Pertahankan mapper bilingual, normalisasi draft, media dan transport. Pisahkan perintah baru, merge editorial dan acknowledgement provider.

```ts
type Merge = 'same' | 'import' | 'publish' | 'review' | 'ignore_missing'
function decide(key: Field, base: Value, local: Value, remote: Value): Merge {
  if (remote === undefined) return 'ignore_missing'
  if (equal(local, remote)) return 'same'
  if (isCommercial(key)) return equal(remote, base) ? 'publish' : 'review'
  if (isSanityOnly(key)) return 'import'
  if (!isEditorial(key)) return 'review'
  if (equal(remote, base)) return 'publish'
  if (equal(local, base)) return 'import'
  return 'review'
}
```

Gunakan hanya untuk mapping dengan base yang diketahui. Field privat dikeluarkan sebelum loop. `undefined` berarti absen, clear eksplisit diproses sebagai perubahan tersendiri. Publish di sini hanya membuat calon intent. Tetap verifikasi permission, revision, mandat dan desired state sebelum provider call.

| Kasus | V2 menulis | V2 dilarang menulis |
|---|---|---|
| Remote baru tanpa mapping | Property candidate, Listing draft/observed state, Publication per bahasa, review | Owner, approval, fee atau transaksi hasil tebakan |
| Remote Available, CRM Reserved, base Available | Desired status dari CRM, retry dengan precondition jika boleh | Update availability langsung ke Available |
| Harga CRM dan website berubah terhadap base | SyncConflict berisi tiga versi dan scope | Assignment langsung ke harga atau penghapusan price history |
| ES sukses, EN gagal | Sukses per ES, retry EN dan warning | Menandai semua sebagai synced |
| Dokumen remote dihapus | Observed absent, review atau republish sesuai kebijakan | Delete Property atau menghapus kontrak |
| Echo dari push CRM | Receipt, remote revision dan base | Event baru yang memicu push berulang |

Feed portal di [feeds.service.ts L23–58](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/integrations/feeds.service.ts#L23-L58) juga memakai Property. Gunakan query publik listing yang sama dengan channel readiness. Pastikan feed mengecualikan listing privat meski availability Available.

## 14.3 Scheduler v1 → worker berbasis occurrence

`JobsService.runDue` sudah mempunyai advisory lock dan interval per job. Penanda terakhir disimpan sebelum job dijalankan.

[jobs.service.ts L78–88](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/jobs/jobs.service.ts#L78-L88)

```ts
for (const job of this.jobs) {
  if (Date.now() - started > BUDGET_MS) break;
  const at = last[job.key] ? Date.parse(last[job.key]) : 0;
  if (now.getTime() - at < job.everyMinutes * 60_000 - 5_000) continue;
  last[job.key] = now.toISOString();
  await settings.save({ key: LAST_RUN_KEY, value: last, updatedById: null });
  try {
    await job.run();
    out.ran.push(job.key);
  } catch (e) {
    out.failed.push(job.key);
```

Interval satu atau lima menit di [jobs.service.ts L53–62](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/jobs/jobs.service.ts#L53-L62) tidak menjamin pemanggilan worker tiap menit. [Shell.tsx L130–145](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/Shell.tsx#L130-L145) memicu tick dari browser, [scheduled-jobs.yml L1–12](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/.github/workflows/scheduled-jobs.yml#L1-L12) dan [vercel.json L19–26](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/vercel.json#L19-L26) menentukan pemicu eksternal. `TasksService.createAuto` [tasks.service.ts L373–398](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/tasks.service.ts#L373-L398) sudah memanfaatkan automationKey, namun job-level last run belum dapat menggantikan receipt per aksi.

**Target.** `platform/outbox.ts` menyimpan kejadian bersama perubahan sumber. `operations/work.ts` menurunkan kejadian menjadi satu occurrence per rule, subject, version, deadline dan recipient. Gunakan klaim pendek untuk worker yang bisa restart.

```sql
WITH picked AS (
  SELECT id FROM rv2_work_item
  WHERE next_attempt_at <= clock_timestamp()
    AND (state = 'pending' OR
        (state = 'leased' AND lease_until <= clock_timestamp()))
  ORDER BY next_attempt_at, id
  FOR UPDATE SKIP LOCKED LIMIT $1
)
UPDATE rv2_work_item w
SET state = 'leased', lease_token = $2, attempts = attempts + 1,
    lease_until = clock_timestamp() + interval '60 seconds'
FROM picked WHERE w.id = picked.id
RETURNING w.id, w.lease_token, w.effect_key, w.payload_ref;
```

Commit claim sebelum HTTP. Selesaikan dengan `WHERE id=$1 AND state='leased' AND lease_token=$2`. Worker terlambat tidak boleh menimpa lease baru. Lease 60 detik adalah contoh. Gunakan heartbeat bila perlu. Cek receipt dan provider idempotency key sebelum pengiriman. Jika provider tidak mendukung dedupe, catat dispatching secara durable sebelum HTTP, arahkan hasil ambigu ke review dan jangan mengambilnya kembali seperti pending biasa.

| Fungsi v1 | Kunci evaluasi baru | Rule |
|---|---|---|
| [leads.service.ts L505–549](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L505-L549) escalate | enquiry.id + SLA threshold + calendarVersion, respons manusia per kejadian | R01–R03 |
| [leads.service.ts L550–584](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L550-L584) exclusivityReminders | agreementVersion.id + notice atau expiry threshold | R09–R11 |
| [automations.service.ts L93–129](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/automations.service.ts#L93-L129) buyerNoContact | purchase.id + review occurrence, bukan tanggal Contact tunggal | R20 |
| [automations.service.ts L130–189](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/automations.service.ts#L130-L189) viewingReport dan viewingFeedback | viewingParticipation.id + feedbackVersion, attendance aktual | R23–R25 |
| [automations.service.ts L285–335](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/automations.service.ts#L285-L335) propertyNoViewing dan newListingAlert | listing.id + periode + listingVersion | R13–R16 |
| [tasks.service.ts L292–340](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/tasks.service.ts#L292-L340) complete dan spawnNext | series.id + waktu lokal + zona, dependency dan next action | R38 |

Pindahkan rule satu per satu. Sebelum aktivasi, matikan trigger legacy yang setara, termasuk interval bootstrap, tick dan cron. Dry-run menghitung penerima tanpa mengirim pesan.

## 14.4 Marketing, custom attribute dan komponen bersama

**V1.** Studio dibuka dengan Property di [Studio.tsx L65–78](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/marketing/Studio.tsx#L65-L78). [marketing.service.ts L305–366](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/marketing/marketing.service.ts#L305-L366) membentuk marketing context dan [marketing.service.ts L483–544](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/marketing/marketing.service.ts#L483-L544) menyimpan asset. Saat dispatch, [social.service.ts L211–245](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/social/social.service.ts#L211-L245) sudah mencegah post tanpa approval.

[social.service.ts L232–237](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/social/social.service.ts#L232-L237)

```ts
const slides = await this.db.getRepository(MarketingAsset).find({ where: { setId: post.setId }, order: { position: 'ASC' } });
if (!slides.length) throw new Error('The picture was deleted from the marketing library.');
if (slides.some((s) => s.status !== 'ready')) throw new Error('The picture is no longer approved.');
if (slides.some((s) => s.mimeType !== 'image/jpeg')) throw new Error('Only pictures can be published.');
const input = { imageUrls: slides.map((s) => this.mediaUrl(s.id)), caption: post.caption, story: slides[0].format === 'story' };
const done = post.network === 'instagram' ? await client.publishInstagram(input) : await client.publishFacebook(input);
```

**V2.** Ubah input Studio menjadi union `{kind:'listing', listingId}` atau `{kind:'valuation', valuationId, reportVersion}`. Simpan dependency fingerprint atas konten yang benar-benar dipakai, harga, media, izin, locale, tipe kampanye dan versi template. `channels/dispatch.ts` menjalankan guard setelah klaim dan sebelum provider.

```ts
const current = await campaigns.loadAuthorizedSource(post)
if (!current.canPublish || current.fingerprint !== post.approvedFingerprint) {
  return campaigns.hold(post.id, 'SOURCE_CHANGED', current.changedKeys)
}
return delivery.sendWithReceipt(post.effectKey, current.safePayload)
```

| Kemampuan v1 yang tetap dipakai | Perubahan dan bukti selesai |
|---|---|
| [PropertyTitle.tsx L5–22](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/marketing/PropertyTitle.tsx#L5-L22) sudah melakukan binary search ukuran huruf. [exporter.ts L142–149](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/marketing/exporter.ts#L142-L149) memanggil fit sebelum export | Batas bawah sekarang 1 px. Tambah minFont per template dan return fits/overflow. Pilih layout alternatif jika gagal atau blokir export. Validasi sesudah font siap di preview dan file final, T30 |
| [attribute-removal.ts L21–55](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/attribute-removal.ts#L21-L55) review dan [attribute-removal.ts L81–106](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/attribute-removal.ts#L81-L106) remove | Tambah dependency SearchProfile, Listing, saved filters dan campaign. Konfirmasi berdasarkan token versi. Pertahankan tes Plot=0 [properties.e2e.spec.ts L425–435](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/properties.e2e.spec.ts#L425-L435) |
| [shared.tsx L467–478](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/work/shared.tsx#L467-L478) avatar peserta dan [Tabs.tsx L522–529](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/contacts/Tabs.tsx#L522-L529) avatar pengguna | Pusatkan lookup per actorId. Gunakan actor snapshot untuk akun lama dan ikon untuk system. Hindari inisial dari nama activity. Uji di timeline, report editor, picker dan list |
| [shared.tsx L83–105](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/deals/shared.tsx#L83-L105) status Deal | Resolver `status(domain,key,locale)` bersama untuk badge dan option. Allowed actions terpisah dari label. Jangan memakai label terjemahan sebagai key |

## 14.5 Dashboard yang dapat ditelusuri

[dashboard.service.ts L261–271](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/dashboard.service.ts#L261-L271)

```ts
const uncontacted = await count(
  `SELECT COUNT(*) n FROM (
     SELECT b.id FROM buyer b WHERE b.contacted_at IS NULL AND b.stage = 'new_lead' AND b.created_at < now() - interval '${num(hours)} hours'${mine('b')}
     UNION ALL
     SELECT o.id FROM owner o WHERE o.contacted_at IS NULL AND o.stage = 'new_lead' AND o.created_at < now() - interval '${num(hours)} hours'${mine('o')}
   ) x`,
);
const noViewings = await count(
  `SELECT COUNT(*) n FROM property p WHERE p.status = 'available' AND COALESCE(p.status_changed_at, p.created_at) < now() - interval '30 days'
     AND NOT EXISTS (SELECT 1 FROM calendar_event e WHERE e.property_id = p.id AND e.type = 'viewing' AND e.status <> 'cancelled' AND e.start_at > now() - interval '30 days')${mine('p')}`,
);
```

Di [Dashboard.tsx L79–85](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/reports/Dashboard.tsx#L79-L85) dan [MyDay.tsx L79–84](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/work/MyDay.tsx#L79-L84) tautan lead menuju Buyers. Query di atas mencakup Owner juga. Filter `status <> 'cancelled'` bisa menganggap appointment masa depan sebagai kunjungan aktual.

Ganti tautan buatan frontend dengan hasil yang berasal dari definisi query yang sama. Contoh DTO usulan.

```json
{
  "metric": "unanswered_enquiries",
  "count": 3,
  "asOf": "2027-01-15T10:30:00Z",
  "definitionVersion": 2,
  "drillDown": "/inbox?filter=unanswered&asOf=2027-01-15T10%3A30%3A00Z"
}
```

Handler /dashboard, /my-day, export [dashboard.service.ts L330–351](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/dashboard.service.ts#L330-L351) dan summary [dashboard.service.ts L408–434](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/dashboard.service.ts#L408-L434) memakai query builder identik per scope dan definitionVersion. Filter URL tidak memberi izin. Hitung viewing berdasarkan actualAt dalam periode, completed dan attendance positif. [dashboard.service.ts L213–233](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/dashboard.service.ts#L213-L233) menghitung funnel dari buyerId dan membatasi tahap lewat carry. Ganti dengan milestone per purchaseId dan irisan ID untuk jalur berurutan. Uji 1 owner + 2 buyer = 3 enquiry, klik membuka tepat tiga ID yang sama. Bila data berubah sejak snapshot, tampilkan waktu refresh dan perubahan hasil.
