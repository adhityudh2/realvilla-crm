[Peta kode](10-code-map.md) · [Rencana rilis dan T01–T38](09-delivery.md)

# 15 — Perubahan schema, data lama dan tes regresi

**Batas artefak.** SQL di bawah mencontohkan desain PostgreSQL untuk kontrak paling berisiko. Nama `rv2_*` memisahkan tabel calon dari v1 selama coexistence. Ini fragmen desain dengan prasyarat, tanpa migration file yang dijalankan. Jangan menyalin seluruh bab sebagai satu script. Definisi FK pendukung, indeks operasional lengkap, versi final dan migrasi balik ditetapkan pada Fase 2.

## 15.1 Bentuk data yang berubah

**V1.** FK wajib pada offer mengharuskan Deal sudah ada. Buyer, property dan owner melekat di Deal.

[entities/index.ts L754–759](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L754-L759)

```ts
@Index() @Column('uuid') buyerId: string;
@Index() @Column('uuid') propertyId: string;
@Index() @Column({ type: 'uuid', nullable: true }) ownerId: string | null;
@Index() @Column({ type: 'uuid', nullable: true }) responsibleUserId: string | null;
/** The agent who brought the buyer, when not the listing agent. */
@Column({ type: 'uuid', nullable: true }) sellingAgentId: string | null;
```

[entities/index.ts L813–821](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L813-L821)

```ts
@Entity('deal_offer')
export class DealOffer {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') dealId: string;
  @Column({ type: 'varchar' }) party: OfferParty;
  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numeric }) amount: number;
  @Column({ type: 'text', default: '' }) conditions: string;
  @Column({ type: 'timestamptz' }) offeredAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) expiresAt: Date | null;
```

**Target.** Balik arah ketergantungan. Satu Offer punya Negotiation. Satu Deal baru menunjuk Offer yang diterima. Jangan melakukan ALTER deal_offer untuk menghapus deal_id terlebih dahulu karena query lama masih membacanya. Buat tabel baru, salin dengan mapping, verifikasi, baru pindahkan pembaca.

### Urutan file baru

Tambahkan migration bertimestamp unik di `packages/server/src/database/migrations/`. Gunakan pola `MigrationInterface.up/down` [1797610000000-StageCascade.ts L3–14](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/database/migrations/1797610000000-StageCascade.ts#L3-L14) dan [snake case](../../packages/server/src/database/naming-strategy.ts). Setiap migration mengeksekusi DDL melalui QueryRunner. Jangan menjalankan backfill seluruh tenant pada bootstrap.

| Urutan logis | Tabel baru utama | Prasyarat / verifikasi |
|---|---|---|
| M01 Bridge | legacy_map, review_case, command_receipt, outbox, work_item | Kunci replay dan checkpoint, tanpa efek keluar |
| M02 Identity | party, contact, method, relationship, grant, assignment, consent, enquiry | Alias aman, source membership, principal dan receipt stabil |
| M03 Inventory | property, ownership, seller_opportunity, valuation, proposal, agreement_version, listing, listing_mandate, publication | Ownership bertanggal, kode lama unik, FK lintas aset ditolak |
| M04 Commercial | purchase, participant, profile, assessment, match_result, interest, viewing, feedback, negotiation, offer | Tidak ada Deal wajib untuk offer |
| M05 Closing | deal, deal_party, team, milestone, reservation, deposit_movement | Lock transaksi jual, price snapshot dan invariants |
| M06 Finance | commission, allocation, invoice, payment, payment_allocation, payout_line | Satu terms revision aktif per sumber. Saldo terverifikasi |
| M07 Operations | document_link, attachment, activity, task, notification_delivery, sync_mapping, report dan campaign revision | Periksa permission, storage, receipt dan histori sebelum expose |
| M08 Cutover | alias untuk rute lama, peralihan consumer, pencatatan watermark terakhir | Hanya sesudah ekspansi schema, shadow read dan acceptance lulus |

### Contoh constraint pada rantai listing sampai Deal

Prasyarat M03 dan M04 berupa `rv2_property(id)`, `rv2_listing(id, property_id)`, `rv2_purchase(id)`, `rv2_negotiation(id, listing_id, purchase_id)` serta `rv2_agreement_version(id, property_id)`. Semua id bertipe uuid dengan primary key. Tujuan FK majemuk ialah mencegah command menyisipkan listing benar dengan aset, purchase atau versi agreement lain.

```sql
ALTER TABLE rv2_listing ADD UNIQUE (id, property_id);
ALTER TABLE rv2_agreement_version ADD UNIQUE (id, property_id);
ALTER TABLE rv2_negotiation ADD UNIQUE (id, listing_id, purchase_id);

CREATE TABLE rv2_offer (
  id uuid PRIMARY KEY,
  negotiation_id uuid NOT NULL REFERENCES rv2_negotiation(id),
  round_no integer NOT NULL CHECK (round_no > 0),
  origin_submission_id uuid UNIQUE,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL CHECK (currency = 'EUR'),
  status text NOT NULL CHECK (status IN
    ('received','under_review','presented','accepted','rejected',
     'countered','withdrawn','expired','superseded')),
  expires_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  UNIQUE (negotiation_id, round_no),
  UNIQUE (id, negotiation_id)
);
CREATE UNIQUE INDEX rv2_one_open_round ON rv2_offer(negotiation_id)
  WHERE status IN ('received','under_review','presented');

CREATE TABLE rv2_deal (
  id uuid PRIMARY KEY,
  accepted_offer_id uuid NOT NULL UNIQUE,
  negotiation_id uuid NOT NULL,
  property_id uuid NOT NULL REFERENCES rv2_property(id),
  listing_id uuid NOT NULL,
  purchase_id uuid NOT NULL REFERENCES rv2_purchase(id),
  agreement_version_id uuid NOT NULL,
  agreed_minor bigint NOT NULL CHECK (agreed_minor > 0),
  final_minor bigint CHECK (final_minor > 0),
  operation text NOT NULL CHECK (operation = 'sale'),
  is_primary boolean NOT NULL DEFAULT true CHECK (is_primary),
  state text NOT NULL CHECK (state IN
    ('agreed','in_progress','ready_to_complete','on_hold',
     'cancellation_review','cancelled','failed','completed')),
  version integer NOT NULL DEFAULT 1,
  CHECK (state <> 'completed' OR final_minor IS NOT NULL),
  UNIQUE (id, property_id),
  FOREIGN KEY (accepted_offer_id, negotiation_id)
    REFERENCES rv2_offer(id, negotiation_id),
  FOREIGN KEY (negotiation_id, listing_id, purchase_id)
    REFERENCES rv2_negotiation(id, listing_id, purchase_id),
  FOREIGN KEY (listing_id, property_id)
    REFERENCES rv2_listing(id, property_id),
  FOREIGN KEY (agreement_version_id, property_id)
    REFERENCES rv2_agreement_version(id, property_id)
);
CREATE UNIQUE INDEX rv2_active_sale ON rv2_deal(property_id)
  WHERE operation = 'sale' AND is_primary
    AND state IN ('agreed','in_progress','ready_to_complete','on_hold','cancellation_review');
CREATE UNIQUE INDEX rv2_one_completion ON rv2_deal(listing_id) WHERE state='completed';
```

Fragmen hanya mencakup Sale. Backup tetap Negotiation, sehingga contoh membatasi is_primary menjadi true. Tabel lengkap juga menyimpan timestamps, actor, accepted evidence, term snapshot dan link submission sesuai [kamus data](01-model.md). FK tidak memeriksa apakah offer sudah accepted, apakah nilai agreed sesuai offer, atau apakah mandat masih aktif. Handler mengecek setelah lock. Pasang FK ke listing_mandate yang benar saat struktur periodenya final. Tambahkan penanda siklus ownership terverifikasi untuk mencegah relisting palsu dengan ID listing lain.

```sql
CREATE TABLE rv2_reservation (
  id uuid PRIMARY KEY,
  deal_id uuid NOT NULL,
  property_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  state text NOT NULL CHECK (state IN ('pending','confirmed','released','expired')),
  CHECK (ends_at IS NULL OR ends_at > starts_at),
  FOREIGN KEY (deal_id, property_id) REFERENCES rv2_deal(id, property_id)
);
CREATE UNIQUE INDEX rv2_one_confirmed_reservation
  ON rv2_reservation(property_id) WHERE state = 'confirmed';
```

Default konservatif ini mengizinkan satu confirmed sampai dilepas, termasuk untuk periode terbuka. Masa depan tetap pending sampai periode sebelumnya berakhir. Jika bisnis membutuhkan beberapa reservasi masa depan non-overlap, gunakan exclusion constraint rentang per aset setelah validasi dukungan environment. Hindari kondisi indeks yang tergantung now(). Saat berakhir, worker dan command yang memegang lock harus dapat menutup state lama terlebih dahulu. Map unique violation berdasarkan nama constraint ke `ACTIVE_SALE_EXISTS` atau `RESERVATION_CONFLICT` lewat exception yang diproses [error.filter.ts L20–34](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/common/error.filter.ts#L20-L34). Jangan memetakan semua kesalahan database ke 409.

## 15.2 Data profil dan metadata

`STANDARD_FIELDS` dan `DEFAULT_PIPELINES` bukan satu-satunya sumber pada instalasi berjalan. Seed melewatkan data yang sudah ada.

[seed.ts L51–54](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/database/seed.ts#L51-L54)

```ts
for (const [i, f] of STANDARD_FIELDS.entries()) {
  const repo = tx.getRepository(FieldMetadata);
  if (await repo.findOne({ where: { objectKey: f.object, name: f.name } })) continue;
  await repo.insert({
```

[seed.ts L68–72](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/database/seed.ts#L68-L72)

```ts
for (const [objectKey, stages] of Object.entries(DEFAULT_PIPELINES)) {
  const pipelines = tx.getRepository(Pipeline);
  let pipeline = await pipelines.findOne({ where: { objectKey: objectKey as Pipeline['objectKey'] } });
  if (pipeline) continue;
  const obj = OBJECTS.find((o) => o.key === objectKey)!;
```

Buat migration eksplisit untuk mendaftarkan jenis resource dan field baru, map field kustom ke target, simpan ID dan versi asal. Nonaktifkan editor cascade legacy saat cutover. Simpan tersendiri stage buatan user yang tidak mempunyai padanan. Jangan menghapus pipeline lama dahulu karena v1 membacanya saat rollback. Uji instalasi kosong dan upgrade database yang telah dipersonalisasi.

### Preflight read-only v1

Contoh untuk rehearsal atas snapshot berizin. Kembalikan ID dan kategori saja ke tim review. Hitungan links adalah jumlah asosiasi, bukan bukti kepemilikan.

```sql
WITH portfolio AS (
  SELECT o.id, count(DISTINCT op.property_id) AS n,
         o.fee_value IS NOT NULL AS has_fee,
         nullif(trim(o.valuation_address), '') IS NOT NULL AS has_valuation
  FROM owner o LEFT JOIN owner_property op ON op.owner_id = o.id
  GROUP BY o.id, o.fee_value, o.valuation_address
)
SELECT id, n, has_fee, has_valuation
FROM portfolio WHERE (has_fee OR has_valuation) AND n <> 1;
```

Untuk n=0 cari bukti dari enquiry atau sumber lain. Untuk n>1 jangan broadcast nilai. Untuk n=1 tetap konfirmasi bahwa alamat, period, authority dan fee merujuk aset tersebut. Jika salah, buat review_case. Jangan membentuk signed agreement dari boolean publishConsent.

```sql
SELECT d.id, d.property_id, d.stage, d.commission_status,
       count(o.id) AS rounds,
       count(o.id) FILTER (WHERE o.status = 'accepted') AS accepted
FROM deal d LEFT JOIN deal_offer o ON o.deal_id = d.id
GROUP BY d.id, d.property_id, d.stage, d.commission_status;
```

| Bukti v1 | Mapping v2 | Keputusan manual |
|---|---|---|
| Hanya offer atau counter, tidak ada acceptance maupun bukti transaksi | Negotiation + Offer untuk tiap putaran | Tautkan file ke offer yang asalnya jelas. Jangan membuat piutang |
| Satu accepted, nilai dan pihak konsisten, versi terms terkonfirmasi | Negotiation, accepted Offer, Deal sesuai state yang terverifikasi | Periksa duplicate open sale di level aset sebelum insert |
| Completed atau Reserved tanpa acceptance yang dapat dibuktikan | Record historis terbatas dan review, pertahankan blokir aset | Jangan mengarang offer atau mengaktifkan kembali listing |
| Beberapa accepted, nominal berbeda, scope tidak jelas, pembayaran lama | Review terotorisasi, simpan bukti dan saldo asal | Finance memutuskan adjustment. Tahan writer dan payout terkait |

Transformasi uang dilakukan dari numeric PostgreSQL mentah sebelum [entities/index.ts L330–334](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L330-L334) mengubahnya menjadi Number. Validasi currency dan presisi, ubah €240.000,00 menjadi `24000000` minor. Fixed fee dan percentage dibedakan. `4.00` persen menjadi 400 bps. Konversi mapping status harus menggunakan konfigurasi pipeline yang efektif, termasuk custom stages.

### Replay dan rekonsiliasi

Unik mapping `(source_kind,source_id,target_kind,relation_key)`. Satu id Deal lama bisa menghasilkan beberapa Offer dengan relation_key dari deal_offer.id. Simpan checksum sumber, targetId, versi transform dan state. Jika checksum sama, skip. Jika berbeda, terapkan hanya pada record yang belum diubah user v2. Bila target telah berubah, buat konflik. Pisahkan replay migrasi dari live events agar tidak mengirim email atau menagih ulang.

Contoh fixture verifikasi saldo dan arah link. Untuk D1 dan D2 dengan buyer berbeda pada aset sama, D1 hanya offer €240.000, D2 accepted €250.000 berfee 5%. Hasil wajib 2 Negotiation, 2 Offer, 1 Deal dan €12.500 forecast. Legacy alias D1 mengarah ke Negotiation. D2 mengarah ke Deal. Re-run memberi ID serta jumlah sama dan nol delivery.

## 15.3 Penulis alternatif yang harus dipindahkan

| V1 | Risiko jika tertinggal | Cutover |
|---|---|---|
| [imports.service.ts L125–178](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/imports/imports.service.ts#L125-L178) menyimpan hasil spreadsheet lewat Contact repo | Mengisi ulang field profil yang dipensiunkan | Map baris ke resolver Party dan command per tujuan. Tahan kolom ambigu sebelum commit |
| [properties.controller.ts L167–189](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/properties/properties.controller.ts#L167-L189) restore | Replay status/harga melewati guard v2 | Pisah diff fisik dan komersial, aksi harga lewat ChangePrice |
| [leads.service.ts L181–222](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L181-L222) WhatsApp dan [leads.service.ts L685–703](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L685-L703) retry submission | Jalur legacy masih membuat Buyer atau Deal | Masukkan melalui inbox dan kunci occurrence yang sama |
| [contacts.controller.ts L168–179](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.controller.ts#L168-L179) merge dan [contacts.service.ts L1058–1133](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L1058-L1133) reparent | ACL atau histori tertaut ke konteks salah | Plan merge per relasi, cek consent dan preview versions |
| [website.controller.ts L104–123](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/website/website.controller.ts#L104-L123) import dan webhook | Overwrite listing dari Sanity | Satu router ke reconciler, uji echo dan locale |
| [work.controller.ts L237–243](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/work.controller.ts#L237-L243) run automations, cron dan tick | Reminder dan efek finansial ganda | Registry consumer aktif per rule, shadow mode tanpa delivery |

Setelah domain aktif di v2, mutasi v1 yang tidak memiliki terjemahan aman mengembalikan `409 LEGACY_WRITE_DISABLED` dan URL review berizin. Jangan forward PATCH stage ke command yang membutuhkan bukti. Switch pada server juga berlaku untuk tab frontend lama. Lihat [rollback setelah write](09-delivery.md).

## 15.4 Tes lama yang sengaja berubah

Pertahankan suite v1 untuk mode lama selama coexistence. Berikut assertion yang tidak boleh dipindah apa adanya.

[deals.e2e.spec.ts L230–234](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/deals.e2e.spec.ts#L230-L234)

```ts
await http().post('/api/webhooks/website/leads').set('x-realvilla-signature', sign(data)).field('data', data).attach('receipt', PDF, 'receipt.pdf').expect(200);
const deal = await db.getRepository(Deal).findOneOrFail({ where: { propertyId: flat.id } });
expect(deal).toMatchObject({ source: 'website', offerAmount: 240_000, reservationDeposit: 500, conditions: 'Subject to survey', responsibleUserId: userId.agent2 });
const docs = await db.getRepository(RecordDocument).find({ where: { objectKey: 'deal', recordId: deal.id } });
expect(docs.map((d) => d.category)).toEqual(['deposit_receipt']);
```

[contacts.e2e.spec.ts L341–344](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/contacts.e2e.spec.ts#L341-L344)

```ts
expect(res.body.objectKey).toBe('owner');
const o = await db.getRepository(Owner).findOneByOrFail({ id: res.body.recordId });
expect(o).toMatchObject({ leadSource: 'website_valuation', valuationAddress: 'Calle Falsa 123', valuationMunicipality: 'adeje', valuationPropertyType: 'villa', valuationLatitude: 28.1 });
expect(await db.getRepository(ConsentRecord).count({ where: { recordId: o.id } })).toBe(2);
```

### Tes v2 yang dituju

Gunakan Jest dan supertest mengikuti [package.json L6–17](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/package.json#L6-L17). Helper bertanda fixture di bawah belum ada. Setiap test seed kondisi sendiri. Hindari menyimpan state dari test sebelumnya seperti dealId lintas test di suite lama.

```ts
it('T20: ingestion and replay never create a sale', async () => {
  const f = await fixture.publishedListing()
  const event = f.signedOffer({ amount: 240000, depositAmount: 500 })
  await f.submit(event)
  await f.submit(event)
  await f.drainIntake()
  expect(await f.counts()).toMatchObject({
    submissions: 1, offers: 1, negotiations: 1, deals: 0,
    verifiedDeposits: 0, commissions: 0, offerAttachments: 1
  })
  expect(await f.offer()).toMatchObject({ amountMinor: '24000000' })
})

it('T21: only one accepted sale survives', async () => {
  const f = await fixture.twoPresentedOffersOnOneProperty()
  const results = await Promise.all([f.accept(0, 'a'), f.accept(1, 'b')])
  expect(results.map(x => x.status).sort()).toEqual([201, 409])
  const i = results.findIndex(x => x.status === 201)
  expect((await f.accept(i, i === 0 ? 'a' : 'b')).body.dealId)
    .toBe(results[i].body.dealId)
  expect(await f.counts()).toMatchObject({ accepted: 1, primaryDeals: 1, dealCreated: 1 })
})

it('T19: no implicit disclosure in any rendered output', async () => {
  const f = await fixture.twoOwnerPeriods()
  await f.addFeedback({ buyerConfidential: 'PRIVATE-230K', ownerDraft: 'UNAPPROVED' })
  for (const text of await f.renderAllForCurrentOwner()) {
    expect(text).not.toMatch(/PRIVATE-230K|UNAPPROVED|PREVIOUS-OWNER/)
  }
  await f.approveNewOwnerText('Liked the terrace')
  expect(await f.previewText()).toContain('Liked the terrace')
})
```

T21 perlu dua koneksi PostgreSQL, dua actor sah dan barrier sebelum lock. Prioritaskan deteksi transaksi aktif milik request pesaing sebagai 409 sesudah re-authorize, sebelum generic precondition untuk listing yang ikut berubah. Request stale yang tidak berhadapan dengan penjualan aktif tetap 412. Untuk T38 suntik kegagalan tepat sesudah update offer. Assert status kembali presented, tanpa Deal, audit sukses dan outbox. Retry dengan key sama harus dapat berhasil.

| Suite saat ini | Yang dipertahankan | Assertion v2 tambahan |
|---|---|---|
| [contacts.e2e.spec.ts L199–214](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/contacts.e2e.spec.ts#L199-L214) | Guard saat bergerak | Jalur direct mandate tanpa valuation tidak meminta alamat personal |
| [contacts.e2e.spec.ts L311–346](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/contacts.e2e.spec.ts#L311-L346) | Consent dan assignment | Dua valuation berbeda pada satu Party, retry sama tidak menambah episode |
| [deals.e2e.spec.ts L102–130](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/deals.e2e.spec.ts#L102-L130) | Role Marketing ditolak dan expiry | Deal hanya setelah acceptance, fee berasal dari versi yang tepat |
| [deals.e2e.spec.ts L327–382](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/deals.e2e.spec.ts#L327-L382) | Kolaborasi lintas agent terbatas | Hilangkan tuntutan cascade pada v2, uji akses setelah reassignment dan coverage selesai |
| [work.e2e.spec.ts L122–175](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/work.e2e.spec.ts#L122-L175) | Validasi peserta dan konflik | Ganti listing saat edit, no-show tidak dihitung, feedback privat |
| [dashboard.e2e.spec.ts L205–235](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/dashboard.e2e.spec.ts#L205-L235) | Advisor consent dicabut | Periksa akses attachment, export dan grant per Purchase |
| [properties.e2e.spec.ts L237–285](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/properties.e2e.spec.ts#L237-L285) | Signature dan language mapping | Tahan konflik, local commit tetap valid saat provider gagal. Uji eventual receipt menggantikan ekspektasi synchronous publish |
| [jobs.e2e.spec.ts L48–65](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/jobs.e2e.spec.ts#L48-L65) | Otorisasi cron | Dua worker, lease usang, no browser, no duplicate delivery |
| [social.e2e.spec.ts L170–224](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/social.e2e.spec.ts#L170-L224) | Approved assets dan retry | Revisi harga tepat sebelum dispatch menahan posting |

Bukti selesai untuk perubahan kode mendatang mencakup migration dry-run dan replay, tes positif/negatif per jalur, dump hasil rekonsiliasi tanpa PII, serta observasi queue dan provider. Contoh dalam bab ini adalah rancangan tes.
