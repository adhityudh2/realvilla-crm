[Peta kode](10-code-map.md) · [Transaksi](12-closing.md) · [Migrasi](15-migration.md)

# 11 — Mengganti model Contact, Seller dan Buyer

## 11.1 Mengapa Move Owner meminta alamat lagi

**Reproduksi dari kode.** Pilih Owner dengan satu Property beralamat lengkap, tetapi `owner.valuationAddress = null`. Pindahkan dari New lead ke On the market dengan pipeline default. Periksa bahwa field tambahan yang ditanyakan berasal dari profil tersebut.

1. [defaults.ts L87–100](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/defaults.ts#L87-L100) menjumlahkan requiredFields sepanjang pipeline. [defaults.ts L117–128](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/defaults.ts#L117-L128) mendefinisikan alamat pada valuation_scheduled dan fee pada agreement_signed.
2. [Detail.tsx L279–286](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/contacts/Detail.tsx#L279-L286) membuka StageModal jika ada field hilang. Pada tahap yang dikendalikan Deal, [Detail.tsx L481–487](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/contacts/Detail.tsx#L481-L487) membuka NewDealModal dengan default hanya untuk Buyer.
3. Modal Owner mengirim PATCH ke [contacts.controller.ts L104–119](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.controller.ts#L104-L119). Server memuat record melalui [contacts.service.ts L158–167](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L158-L167) dan menjalankan `applyStage` di [contacts.service.ts L587–628](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L587-L628). Berikut dua ujung jalurnya.

[Detail.tsx L522–532](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/contacts/Detail.tsx#L522-L532)

```tsx
// Everything the stages up to this one ask for, so skipping ahead still collects the details (B: stage requirements).
const needed = missingForStage(labels.stages, target, c);
const missing = (labels.meta?.fields ?? []).filter((f) => f.objectKey === object && needed.includes(f.name)).sort((x, y) => needed.indexOf(x.name) - needed.indexOf(y.name));
const save = useMutation({
  mutationFn: () => {
    const body: Draft = { stage: target, ...values };
    if (s?.requiresReason) body.stageReason = reason;
    if (note) body.stageNote = note;
    if (s?.kind === 'paused' && object === 'buyer') body.onHoldUntil = until || null;
    return api.patch<{ record: ContactDetail }>(`${OBJECTS[object].api}/${c.id}`, body);
  },
```

[contacts.service.ts L620–625](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L620-L625)

```ts
// Checked when the stage changes, with the fields the stages before it ask for too, so a stage cannot be skipped
// past its details. Editing a record that is already in a stage is never blocked by a rule added later.
const missing = changing ? stageRequiredFields(stages, key).filter((f) => isEmpty((r as any)[f] ?? r.custom?.[f])) : [];
if (missing.length) {
  throw new BadRequestException({ code: 'REQUIRED_FIELDS', message: `Fill in ${missing.join(', ')} before moving to ${stage.labelEn}.`, fields: missing });
}
```

Kedua cek membaca `c` atau `r` dan custom fields milik Contact. Relasi yang ditampilkan oleh [links.service.ts L48–68](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/links.service.ts#L48-L68) tidak ikut dalam fungsi ini. Mengisi alamat dari properti pertama akan salah saat ada beberapa unit. Menghapus field dari UI saja tetap ditolak server.

### Pengganti v2

Pisahkan halaman profil dari tindakan atas satu listing. Tab portfolio di `front/src/v2/parties/OwnerPortfolio.tsx` merender satu baris per aset berizin, dengan nested opportunity dan listing untuk tiap periode. Tidak ada command setStage pada Party.

```ts
type PortfolioRow = {
  propertyId: string
  addressLabel: string | null
  opportunities: { id: string, stage: string, version: number }[]
  listings: {
    id: string, version: number, reference: string,
    availability: string, allowedActions: string[]
  }[]
}
type Blocker = {
  code: 'ADDRESS_MISSING' | 'MANDATE_INACTIVE' | 'FEE_UNSET' | 'CHANNEL_DENIED'
  target: 'property' | 'agreement_version' | 'listing'
  id?: string        // hanya bila actor boleh membuka record tujuan
  field?: string
}
```

| Aksi lama | Command pengganti | Sumber dan tujuan |
|---|---|---|
| PATCH Owner ke valuation_scheduled | `POST /api/v2/valuations/:id/schedule` | Aset yang dipilih, appointment dan assessor. Simpan jadwal di Appointment |
| PATCH Owner ke agreement_signed | `POST /api/v2/agreements/:id/activate` sesudah verifikasi signature | Verifikasi versi dan pihak. Signed saja belum tentu efektif |
| PATCH Owner ke on_market | `GET /api/v2/listings/:id/readiness` → `POST /api/v2/listings/:id/activate` | Update marketing/availability pada listing terkait. Publish kanal adalah langkah terpisah |
| Owner → NewDealModal | Pilih listing, Purchase dan sesi → Record offer | Jangan menebak pihak dari urutan link. Confirmation membentuk Deal |
| PATCH Owner ke sold | `POST /api/v2/deals/:id/complete-confirm` setelah preview | Tutup satu transaksi dan pekerjaan terkait |

`activate` melengkapi daftar rute di [bab 07](07-contracts.md). Gunakan satu fungsi kebijakan dari GET dan POST agar UI dan server sepakat. Readiness untuk pemasaran privat tidak memerlukan izin website.

```ts
// inventory/listing.ts — pseudocode, sesudah lock dan cek versi untuk mutasi
const asset = await properties.require(tx, listing.propertyId)
const version = await mandates.effectiveFor(tx, listing.id, asset.id, now)
const blockers = checkBaseReadiness(asset, listing, version)
if (intent.kind === 'publish') {
  blockers.push(...checkChannel(version, listing, intent.channel, intent.locale))
}
if (blockers.length) throw domainError(422, 'NOT_READY', visible(actor, blockers))
if (intent.kind === 'activate') await listings.activate(tx, listing.id, expectedVersion)
```

`activate` hanya dipanggil oleh handler aktivasi. GET berhenti setelah menghitung blocker. Publish memakai handler intent sendiri dan tidak memanggil activate. Setelah commit, invalidate detail listing, daftar aktif, portfolio dan My Day berdasarkan scope user. Uji T05, T08, T11. Fixture Owner pribadi tanpa alamat, dua aset, satu mandat saja, aktivasi kedua harus gagal spesifik `MANDATE_INACTIVE`.

## 11.2 Intake valuation dan identitas

Di [leads.service.ts L138–168](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L138-L168) externalId menjadi kunci submission. [leads.service.ts L227–246](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L227-L246) memilih jenis record berdasarkan form. Dua baris berikut memisahkan identitas ketika seorang Buyer menjadi seller.

[leads.service.ts L244–245](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L244-L245)

```ts
const matches = await this.contacts.findDuplicates(null, { phone, email }, undefined, tx);
const match = matches.find((m) => m.objectKey === object);
```

Untuk Owner yang ditemukan, data penilaian masuk ke kolom tunggal.

[leads.service.ts L271–279](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L271-L279)

```ts
if (object === 'owner' && p.form === 'valuation') {
  const o = record as Owner;
  o.valuationAddress = p.address ?? o.valuationAddress;
  o.valuationMunicipality = municipality ?? o.valuationMunicipality;
  o.valuationPropertyType = propertyType ?? o.valuationPropertyType;
  o.valuationLatitude = p.latitude ?? o.valuationLatitude;
  o.valuationLongitude = p.longitude ?? o.valuationLongitude;
  changed = true;
}
```

**Perubahan di `intake/process.ts`.** Pertahankan normalisasi dan pemeriksaan lampiran, ganti routing berdasarkan jenis Contact dengan routing intent. Satu retry transport tidak boleh membuat dua valuation. Permintaan baru dari orang yang sama tidak boleh menimpa hasil lama.

```ts
// worker setelah receive.ts menyimpan receipt unik dan file tervalidasi
const submission = await inbox.lock(tx, id)
if (submission.outcomeRef) return submission.outcomeRef
const party = await identity.resolve(tx, submission.contactHints)
const enquiry = await enquiries.getOrCreate(tx, submission.id, assignment)
if (party.ambiguous) return review.linkParty(tx, enquiry.id)
if (submission.form === 'valuation') {
  const asset = await assets.resolveOrPropose(tx, submission.propertyHints)
  if (!asset.resolved) return review.linkAsset(tx, enquiry.id)
  const opportunity = await acquisition.resolveEpisode(tx, party.id, asset.id, enquiry.id)
  if (!opportunity.resolved) return review.chooseEpisode(tx, enquiry.id)
  const valuation = await valuations.request(tx, {
    propertyId: asset.id, requesterId: party.id, sourceEnquiryId: enquiry.id,
    opportunityId: opportunity.id, inspectionSnapshot: null
  })
  return inbox.complete(tx, id, valuation.id)
}
```

Review terdokumentasi dengan state dan kunci unik per submission + jenis kasus. Worker tidak membuat ulang task sampai reviewer memutuskan. Form valuation lama tidak menyatakan kepemilikan terverifikasi. `party.id` mewakili pemohon. Link calon seller disimpan terpisah dari Ownership terverifikasi.

### Pemindahan field, bukan rename tabel

| V1 yang dibaca | Target usulan dan konversi | Penulis v2 |
|---|---|---|
| [entities/index.ts L441–480](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L441-L480) identitas berulang pada dua subclass | `party` + `contact_method`, alias (kind,id) lama. Satu telepon keluarga boleh muncul di beberapa Party | `parties/identity.ts`, `merge.ts` |
| [entities/index.ts L508–530](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L508-L530) valuationAddress, Municipality, PropertyType, Latitude, Longitude | Petunjuk resolusi aset. Simpan versi asli sebagai legacy snapshot. Jangan ubah personal address | `intake/process.ts`, `acquisition/valuation.ts` |
| estimatedValue, sellingReason, urgency, outstandingMortgage, otherCharges | Estimated ke Valuation legacy dengan provenance. Sisanya ke SellerOpportunity dan catatan finansial bertanggal. Tahan bila aset tidak jelas | `acquisition/qualification.ts` |
| minimumPrice, feeType, feeValue, feeIncludesVat, agreementType, dates, publishConsent | `agreement_version` yang terikat ke aset dan pihak. Fee fixed ke sen, persen ke bps. Izin boolean lama tidak cukup untuk menebak kanal | `inventory/mandate.ts` |
| [entities/index.ts L336–391](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L336-L391) lokasi, luas, fitur, reference, status, price, media, Sanity | Fisik → Property, kode RV dan harga → Listing, locale, remoteRev dan desired/observed → Publication | `inventory/listing.ts`, `channels/sanity.ts` |
| [entities/index.ts L534–543](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L534-L543) OwnerProperty | Ownership bertanggal atau authority. Jangan menyamakan createdAt dengan awal hak | `inventory/ownership.ts` |
| [entities/index.ts L482–505](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L482-L505) maxBudget, savings, advisorUserId, searchCriteria | Purchase, profile finansial privat, assignment per assessment, search_profile. Simpan null sebagai unknown | `purchases/profile.ts`, `assessment.ts` |

### Mengganti Create property dan Link owner

[properties.service.ts L463–521](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/properties/properties.service.ts#L463-L521) membuat Property dan dapat menautkan Owner. [links.service.ts L96–124](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/links.service.ts#L96-L124) memiliki pola berikut.

[links.service.ts L101–106](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/links.service.ts#L101-L106)

```ts
const repo = this.db.getRepository(OwnerProperty);
if (await repo.exist({ where: { ownerId, propertyId: p.id } })) throw new ConflictException({ code: 'ALREADY_LINKED', message: 'This owner is already linked to the property.' });
await this.checkShares(p.id, input.sharePercent, null);
const row = await this.db.transaction(async (tx) => {
  const owner = await tx.getRepository(Owner).findOneOrFail({ where: { id: ownerId }, lock: { mode: 'pessimistic_write' } });
  const property = await tx.getRepository(Property).findOneOrFail({ where: { id: p.id }, lock: { mode: 'pessimistic_write' } });
```

`checkShares` berjalan sebelum lock. Dua penulis bisa membaca total lama yang sama. [links.service.ts L107–117](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/links.service.ts#L107-L117) juga bisa mengubah responsibleUserId saat link. Di v2 perintah kepemilikan dan alih tanggung jawab terpisah.

```ts
// inventory/ownership.ts. Semua insert, koreksi, akhir periode dan import lewat sini.
await propertyRepo.lockForUpdate(tx, propertyId)
const rows = await ownerships.forProperty(tx, propertyId)
const next = applyChange(rows, change)   // ganti versi lama, jangan hitung dua kali
for (const t of boundaries(next)) {
  const active = next.filter(o => o.from <= t && (!o.to || t < o.to))
  const total = active.reduce((sum, o) => sum + (o.shareBps ?? 0), 0)
  if (total > 10000) throw conflict('OWNERSHIP_OVERFLOW')
}
await ownerships.persist(tx, change)
```

Validasi sebelum loop menolak interval terbalik, angka negatif, persen di atas 100 dan periode tumpang tindih pihak yang sama pada role identik. Nilai unknown tetap unknown setelah penjumlahan. Migrasi tanpa tanggal pasti masuk review. T06 menguji dua operasi paralel masing-masing +30% pada aset dengan share lama 60%. Tepat satu berhasil.

**Prepare listing** mengunci Property dan episode, memeriksa `valuation.propertyId = opportunity.propertyId` dan versi aset. Jika draft episode yang sama ada, kembalikan ID-nya. Usulkan perbedaan snapshot untuk dipilih, jangan menyalin mentah metadata privat. Tambahkan unique parsial draft per episode dan operation, bukan unique pada property untuk seluruh histori.

### Satu contoh end-to-end untuk tombol Prepare listing

**V1** menggunakan form properti dan DTO berbasis Property. [properties.controller.ts L136–145](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/properties/properties.controller.ts#L136-L145) membuat entitas baru. V2 harus dapat membuat periode pemasaran dari aset yang sudah ada.

```tsx
// front/src/v2/acquisition/PrepareListing.tsx — potongan submit
const prepare = useMutation({
  mutationFn: (intent: Intent<PrepareInput>) =>
    send<PrepareInput, { listingId: string, propertyId: string, reused: boolean }>(intent),
  onSuccess: async result => {
    await queryClient.invalidateQueries({ queryKey: [principalId, 'portfolio', partyId] })
    navigate('/listings/' + result.listingId)
  }
})
// Pertahankan objek intent ini hingga berhasil atau user membuat keputusan baru.
const intent = {
  path: '/valuations/' + valuation.id + '/prepare-listing',
  key: crypto.randomUUID(), expectedVersion: valuation.version,
  body: { expectedPropertyVersion: asset.version, opportunityId, mediaVersionIds }
}
prepare.mutate(intent)
```

Buat intent di event handler saat submit, jangan membuatnya setiap render. Nonaktifkan tombol saat pending. Retry transport memakai instance intent yang sama. Ganti key hanya jika keputusan user berubah. Query key produksi juga menyertakan revisi policy.

```ts
// acquisition/valuations.controller.ts — adapter Nest, mengikuti pola ZodPipe lama
const prepareInput = z.object({
  expectedPropertyVersion: z.number().int().positive(),
  opportunityId: z.string().uuid(),
  mediaVersionIds: z.array(z.string().uuid())
}).strict()
type PrepareInput = z.infer<typeof prepareInput>

@Controller('v2/valuations')
export class ValuationsController {
  constructor(private readonly commands: CommandRunner) {}

  @Post(':id/prepare-listing')
  prepare(@Param('id', ParseUUIDPipe) id: string,
          @Auth() auth: AuthState,
          @Headers('if-match') etag: string,
          @Headers('idempotency-key') key: string,
          @Body(new ZodPipe(prepareInput)) body: PrepareInput) {
    return this.commands.run(auth, 'valuation.prepareListing', {
      id, expectedVersion: parseRequiredEtag(etag), key: requireKey(key), body
    })
  }
}
```

`CommandRunner` adalah dependency usulan di [bab 10](10-code-map.md). Resolve ID Property dari Valuation di server. Handler memeriksa ulang versi valuation dan property dalam transaksi, memeriksa wewenang agent dan memastikan seluruh media milik aset itu serta izin pemakaian valid. `201` membuat draft, `200` untuk reuse draft yang sudah ada. Adapter respons perlu mengatur status dinamis karena default POST Nest adalah 201. `412` bila aset berubah dan `409 OPPORTUNITY_PROPERTY_MISMATCH` bila opportunity pada aset lain. Test memeriksa jumlah Property tetap, jumlah Listing bertambah satu dan Publication tidak bertambah.

## 11.3 Buyer dan matching

[entities/index.ts L498–504](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L498-L504)

```ts
@Column({ type: 'text', default: '' }) financialNotes: string;
@Column({ type: 'jsonb', nullable: true }) searchCriteria: BuyerSearchCriteria | null;
@Column({ type: 'boolean', nullable: true }) advisorConsent: boolean | null;
/** Flagged by the mortgage form or by an agent for the financial advisor. */
@Column({ default: false }) needsFinancialAssessment: boolean;
/** The financial advisor working on this buyer. */
@Index() @Column({ type: 'uuid', nullable: true }) advisorUserId: string | null;
```

[entities/index.ts L733–739](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L733-L739)

```ts
@Entity('buyer_property_match')
@Index(['buyerId', 'propertyId'], { unique: true })
export class BuyerPropertyMatch {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column('uuid') buyerId: string;
  @Index() @Column('uuid') propertyId: string;
  @Column({ type: 'varchar' }) state: MatchState;
```

[matching.service.ts L234–241](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/matching/matching.service.ts#L234-L241)

```ts
async forBuyer(auth: AuthState, buyerId: string, opts: { includeRejected?: boolean } = {}) {
  const { r } = await this.contacts.authorize('buyer', auth, buyerId, 'view');
  const buyer = r as Buyer;
  const agency = await this.settings.getAgency();
  if (!hasSearch(buyer)) return { hasSearch: false, items: [] };
  const criteria = { ...(buyer.searchCriteria ?? this.emptyCriteria()) };
  const props = await this.db.getRepository(Property).find({ where: { status: 'available' } });
  const states = await this.states([buyer.id]);
```

Dengan key lama, penolakan pada satu siklus pemasaran dapat terbaca pada siklus berikutnya. `forProperty` juga memilih Buyer dari stage dan searchCriteria [matching.service.ts L292–304](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/matching/matching.service.ts#L292-L304). Penggantian harus mencakup pencarian dua arah, bukan hanya hasil di modal Buyer.

| Pemanggil lama | Perubahan |
|---|---|
| [Detail.tsx L752–771](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/contacts/Detail.tsx#L752-L771) SearchEditor dan `PATCH /contacts/buyers/:id` | Pilih Purchase dahulu, lalu buat/edit satu profil dengan versi. Jangan simpan array profil pada Contact |
| [work.controller.ts L203–229](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/work/work.controller.ts#L203-L229) matching buyers dan properties | GET `/v2/purchases/:id/matches` atau `/v2/listings/:id/matches` lewat query yang sama, beda scope |
| [matching.service.ts L50–89](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/matching/matching.service.ts#L50-L89) scoreMatch | Ekstrak perhitungan murni dari Buyer dan Property. Input berupa kriteria versi aktif, facts listing dan versi aset, policy serta permission. Pertahankan operasi sale/rental terpisah |
| [matching.service.ts L203–232](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/matching/matching.service.ts#L203-L232) states dan setState | Tulis sentiment pada Interest(purchaseId, listingId), histori tindakan pada Recommendation dan feedback. MatchResult adalah hasil hitung, boleh dibangun ulang |
| [links.service.ts L161–190](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/links.service.ts#L161-L190) dan [links.service.ts L284–305](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/links.service.ts#L284-L305) portal links | Pindah koleksi ke Purchase. Item berisi tepat satu listingId atau externalPropertyId. Freeze snapshot ketika mengirim |
| [contacts.service.ts L961–1004](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L961-L1004) setAdvisor / afterBuyerUpdate | Gunakan assessmentId, partyScopes dan expiresAt. Ubah versi summary dan recompute hanya Purchase terdampak |

```ts
// purchases/match.ts — bentuk pengganti loop per Buyer
const profiles = await scopedQueries.activeProfiles(tx, actor, purchaseId)
const candidates = await scopedQueries.marketableListings(tx, actor, profiles)
const results = []
for (const listing of candidates) {
  const hits = profiles.map(p => evaluate(p, listing, rules)).filter(isEligible)
  if (!hits.length) continue
  results.push({ listing: card(listing), best: maxScore(hits), reasons: explain(hits) })
}
return results
```

Rekomendasi per profil disatukan per pasangan Purchase × Listing. Sertakan versi Property saat fingerprint berubah walaupun harga tetap. Jalur listing agent lintas scope mengembalikan agregat dan token koordinasi tanpa ID buyer. T12–T16 harus menguji dua profil untuk satu kebutuhan, dua kebutuhan untuk satu orang, dua listing untuk satu aset dan penolakan berdasarkan alasan harga.
