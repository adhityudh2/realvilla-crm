[Peta kode](10-code-map.md) · [Aturan bisnis](04-transactions.md) · [DDL dan tes](15-migration.md)

# 12 — Membongkar DealsService dan kalkulasi uang

## 12.1 Dua sumber, satu perilaku v1

| Jalur | Urutan panggilan |
|---|---|
| CRM manual | [shared.tsx L111–140](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/deals/shared.tsx#L111-L140) NewDealModal → POST `/api/deals` [deals.controller.ts L108–117](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.controller.ts#L108-L117) → [deals.service.ts L398–444](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L398-L444) create → insert |
| Website | [route.ts L122–155](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/app/api/offer/submit/route.ts#L122-L155) → [crm.ts L144–172](https://github.com/adhityudh2/realvilla-web/blob/521473a2a300f6d1d1df1748c6c3771d201c7c70/lib/crm.ts#L144-L172) → multipart `/api/webhooks/website/leads` di [leads.controller.ts L77–102](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.controller.ts#L77-L102) → intake → process → insert |
| Termasuk setelah create | [deals.service.ts L347–386](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L347-L386) menyimpan Deal, DealOffer, aktivitas dan cascade. [leads.service.ts L357–379](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L357-L379) menyimpan reservationDeposit dan menautkan dokumen ke Deal. [deals.service.ts L489–505](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L489-L505) menjalankan efek setelah perubahan |

**V1 di cabang website.** Submission cukup memiliki offer positif, buyer dan property yang ditemukan.

[leads.service.ts L340–356](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/leads/leads.service.ts#L340-L356)

```ts
// "Make an offer" on a listing starts a deal, with the form's files filed on it.
let deal: { deal: Deal; moved: string[] } | null = null;
if (p.offer && property && object === 'buyer' && Number(p.offer.amount) > 0) {
  const validUntil = p.offer.validUntil ? new Date(p.offer.validUntil) : null;
  deal = await this.deals.insert(
    tx,
    {
      buyerId: record.id,
      propertyId: property.id,
      offerAmount: Number(p.offer.amount),
      offerExpiresAt: validUntil && !Number.isNaN(validUntil.getTime()) ? validUntil : null,
      conditions: p.offer.conditions?.trim() ?? '',
      source: 'website',
      submissionId: sub.id,
    },
    null,
  );
```

**V1 di cabang manual.** Saat ownerId tidak ada, [deals.service.ts L352–358](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L352-L358) memilih owner dengan fungsi berikut. Pilihan ini menentukan ownerId sekaligus sumber seller fee.

[deals.service.ts L337–341](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L337-L341)

```ts
async ownerOf(propertyId: string, manager: EntityManager = this.db.manager) {
  const links = await manager.getRepository(OwnerProperty).find({ where: { propertyId }, order: { createdAt: 'ASC' } });
  const main = links.find((l) => l.role === 'owner') ?? links[0];
  return main ? manager.getRepository(Owner).findOne({ where: { id: main.ownerId } }) : null;
}
```

**Target.** Kedua adapter memanggil `commercial/record-offer.ts`. Manual memerlukan izin submit untuk konteks yang dipilih. Web hanya dapat menyatakan received dan sumber bukti dari submission tervalidasi, tanpa kemampuan accept atau confirm deposit.

```ts
type Money = { currency: 'EUR', amountMinor: string }
type OfferInput = {
  purchaseId: string
  listingId: string
  amount: Money
  proposedDeposit?: Money
  evidenceVersionIds: string[]
  conditions?: string
  expiresAt?: string
}
type Origin =
  | { kind: 'website', submissionId: string }
  | { kind: 'manual', actorId: string }

async function recordOffer(tx: EntityManager, actor: Principal, x: OfferInput, origin: Origin) {
  await access.requireOfferIntake(tx, actor, x, origin)
  const pair = await commercial.lockOrCreateInterest(tx, x.purchaseId, x.listingId)
  const session = await negotiations.openOrResume(tx, pair.id)
  const offer = await offers.recordRound(tx, session, x, origin)
  await documents.attachRestricted(tx, 'offer', offer.id, x.evidenceVersionIds)
  return change(offer, 'OfferReceived')
}
```

- `origin` berisi identitas yang ditetapkan adapter. Terjemahkan contract lama `offer.amount` dan `depositAmount` dari euro ke sen setelah validasi presisi, satu kali di boundary. Simpan ID submission unik. Bila identitas, duplikasi putaran atau listing ambigu, buat review. Jangan menimpa offer terbuka saat webhook kedua tidak jelas merupakan revisi.
- Satu langkah UI Record offer bisa membuka Negotiation dan membuat Offer pertama dalam satu transaksi. `POST /api/v2/negotiations/:id/offers` digunakan untuk putaran lanjutan. Usulan `POST /api/v2/offers` untuk langkah pertama mengembalikan `{interestId, negotiationId, offerId, status, version}`. Tanpa dealId hingga penerimaan.
- Ganti link setelah submit di NewDealModal ke halaman Negotiation. [Detail.tsx L522–535](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/deals/Detail.tsx#L522-L535) mengirim counter dan jawaban menggunakan ID Deal. Ganti menjadi ID Negotiation untuk offer atau ID Offer untuk answer. Invalidasi daftar negotiation, listing, purchase dan task, tanpa menambah forecast.

## 12.2 Acceptance harus satu transaksi

**V1.** [deals.controller.ts L118–127](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.controller.ts#L118-L127) meneruskan jawaban ke metode ini.

[deals.service.ts L829–838](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L829-L838)

```ts
async answerOffer(auth: AuthState, id: string, offerId: string, answer: 'accepted' | 'rejected', meta: RequestMeta) {
  const { d, own } = await this.access.authorize(auth, id, 'edit');
  await this.needOffer(auth, own);
  const offer = await this.db.getRepository(DealOffer).findOne({ where: { id: offerId, dealId: id } });
  if (!offer || offer.status !== 'open') throw new BadRequestException({ code: 'VALIDATION', message: 'Only the open offer can be answered.' });
  await this.db.getRepository(DealOffer).update({ id: offerId }, { status: answer });
  await this.audit.log({ userId: auth.user.id, action: `deal.offer_${answer}`, objectKey: 'deal', recordId: id, summary: `${offer.party} ${offer.amount}`, meta });
  if (answer === 'accepted') return this.update(auth, id, { agreedPrice: offer.amount, stage: d.stage === 'offer_made' || d.stage === 'counter_offer' ? 'accepted' : d.stage }, meta);
  await this.db.transaction((tx) => this.contacts.addActivity(tx, 'deal', id, 'offer', auth.user.id, `Rechazada: ${formatEur(Number(offer.amount))}`, { offerId, answer }));
  return this.get(auth, id);
```

Status offer ditulis sebelum `this.update` memvalidasi perubahan Deal. Bila update berikutnya gagal, jawaban yang sudah ditulis tidak ikut rollback. Dua request yang sama-sama membaca open juga belum dibedakan oleh kondisi update berdasarkan ID saja.

**V2.** Gunakan [command runner](10-code-map.md). Urutan lock selalu Property → Listing → versi mandat → Negotiation → Offer. Baca ulang relasi setelah mengambil lock. Query penentuan ID awal hanya petunjuk.

```ts
// commercial/accept-offer.ts — pseudocode
async function accept(ctx: CommandContext, id: string, input: AcceptInput) {
  const { tx, actor, expectedVersion } = ctx
  const g = await closing.lockOfferGraph(tx, id)
  await access.requireAcceptance(tx, actor, g, input.respondingPartyIds)
  checkVersion(g.offer, expectedVersion)
  await closing.assertSaleOpen(tx, g.property.id, g.listing.id)
  checkVersion(g.listing, input.expectedListingVersion)
  await verifyEvidenceAndMandate(tx, g, input)

  const updated = await tx.createQueryBuilder()
    .update(OfferV2)
    .set({ status: 'accepted', version: () => 'version + 1' })
    .where('id = :id AND version = :expectedVersion', { id, expectedVersion })
    .andWhere("status = 'presented'")
    .andWhere('(expires_at IS NULL OR expires_at > clock_timestamp())')
    .execute()
  if (updated.affected !== 1) throw conflict('OFFER_NO_LONGER_ACCEPTABLE')

  const deal = await closing.createFrom(tx, g, input.evidenceVersionId)
  await negotiations.recordAcceptance(tx, g, deal, input.otherNegotiations)
  await inventory.markUnderOffer(tx, g.listing)
  await closing.seedPartiesTeamAndTasks(tx, deal, g)
  await finance.estimateFromSnapshot(tx, deal, g.agreementVersion)
  return change(deal, 'OfferAccepted', 'DealCreated')
}
```

`OfferV2` memetakan tabel `rv2_offer` di [bab 15](15-migration.md). Guard menerima hanya putaran yang sudah dipresentasikan dengan bukti pihak yang sah. Simpan pihak seller dari versi mandat dan pihak buyer dari Purchase, lengkap dengan wakil. Nominal berasal dari offer yang dikunci. Jika penerimaan gagal setelah perubahan pertama, batalkan seluruh unit kerja. T21 dan T38 menguji jalur ini.

**Penolakan** menutup putaran, membersihkan currentOfferId dan menetapkan follow-up atau menutup Negotiation. Tidak ada Deal yang perlu ditutup untuk penolakan sebelum penerimaan. Jika penolakan menyangkut Deal yang telah disepakati, gunakan CancelSale dengan preview.

## 12.3 Menghapus cascade secara lengkap

**V1.** [deals.service.ts L633–661](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L633-L661) memilih aturan dari pipeline atau fallback. Contoh di bawah menulis stage pada satu Buyer dan Owner yang menyimpan semua proses.

[deals.service.ts L641–652](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L641-L652)

```ts
const target = row?.cascade ?? DEAL_CASCADE[stageKey];
if (!target) return [];
const moved: string[] = [];
for (const object of ['buyer', 'owner'] as const) {
  const to = target[object];
  const id = object === 'buyer' ? d.buyerId : d.ownerId;
  if (!to || !id) continue;
  const r = await this.contacts.repo(object, tx).findOne({ where: { id } });
  if (r && (await this.isForward(tx, object, r.stage, to))) {
    await this.contacts.repo(object, tx).update({ id }, { stage: to, stageChangedAt: new Date(), stageReason: null, stageNote: null } as any);
    await this.contacts.addActivity(tx, object, id, 'stage_changed', userId, d.title, { from: r.stage, to, dealId: d.id });
  }
```

Ketika Deal gagal, `releaseRecords` menganggap seluruh stage selain won/lost sebagai penahan. Lihat [deals.service.ts L691–719](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L691-L719).

[deals.service.ts L700–705](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L700-L705)

```ts
const moved: string[] = [];
const p = await tx.getRepository(Property).findOne({ where: { id: d.propertyId } });
if (p && p.status === 'reserved' && !(await otherOpen({ propertyId: d.propertyId }))) {
  await this.setPropertyStatus(tx, p, DEAL_FALLBACK.property, userId, d);
  moved.push(p.id);
}
```

| Pemanggil v1 | Pengganti | Perubahan yang diperbolehkan |
|---|---|---|
| `applyStage` [deals.service.ts L602–629](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L602-L629) dan PATCH stage di [Detail.tsx L113–115](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/deals/Detail.tsx#L113-L115) | `closing/reserve.ts` + VerifyMilestone | Bukti per milestone. Hanya reservation confirmed mengunci aset dan mengubah Reserved |
| `cascade` pada offer | `commercial/record-offer.ts` | Status Negotiation dan proyeksi buyer terkait. Tidak ada UPDATE ke Party |
| `cascade` pada completion | `closing/complete-sale.ts` | Lock siklus aset, tutup Deal, listing, Purchase terkait dan backup untuk listing itu. Buat ownership review bila bukti belum lengkap |
| `releaseRecords` | `closing/cancel-sale.ts` | Bersihkan reservasi Deal ini, tentukan kelayakan pemasaran dari mandat terkini. Tahan deposit dan invoice yang belum beres |
| `syncDeadlines / syncNotaryEvent` [deals.service.ts L724–789](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L724-L789) | `operations/work.ts` | Upsert occurrence berdasarkan milestone ID + jenis + versi deadline. Cancel hanya occurrence yang sudah tidak relevan |
| `depositReceived` [deals.service.ts L848–856](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L848-L856), tombol [Detail.tsx L396](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/front/src/pages/deals/Detail.tsx#L396) | `POST /v2/deposits/:id/movements` | Bukti, nominal aktual, custodian dan verification. Riwayat refund dan dispute tetap ada |

```ts
// closing/cancel-sale.ts, sesudah lock, otorisasi dan konfirmasi preview
await reservations.releaseForDeal(tx, deal.id)
const facts = await inventory.readAvailabilityFacts(tx, deal.listingId)
if (facts.sold || !facts.sameOwnershipCycle) throw conflict('COMPLETION_REVIEW')
if (facts.otherReservation) throw conflict('RECONCILE_RESERVATIONS')
const reopen = facts.activeMandate &&
  facts.authorized && facts.ready && !facts.otherSaleLock
await inventory.setAfterCancellation(tx, deal.listingId, reopen
  ? { marketing: 'active', availability: 'available' }
  : { marketing: 'paused', availability: 'not_available' })
await work.reconcileOutstanding(tx, deal.id)
```

Kode ini untuk jalur cancellation valid sebelum penjualan. Jika fakta ternyata menunjukkan Sold atau ownership sudah berganti, hentikan mutasi dan arahkan ke review koreksi completion. Jangan gunakan fallback Paused untuk menimpa Sold. T23 mengecek open backup tidak memblokir, dan mandat expired tidak otomatis membuka.

**Hapus pemicu di luar service.** [deals.ts L41–53](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/deals.ts#L41-L53), [metadata.service.ts L112–155](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/metadata/metadata.service.ts#L112-L155) dan [1797610000000-StageCascade.ts L3–12](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/database/migrations/1797610000000-StageCascade.ts#L3-L12) memungkinkan aturan cascade tersimpan. Bekukan pengaturan cascade v1 setelah cutover, pertahankan untuk audit, jangan mengedit migration historis. Hentikan juga `dealDrivenStages` [contacts.service.ts L576–599](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/contacts/contacts.service.ts#L576-L599) untuk UI dan API v2.

## 12.4 Perhitungan dan ledger

**V1.** `commissionDefaults` menggabungkan template dengan nilai pada Owner, termasuk perlakuan fee fixed yang sudah termasuk pajak.

[deals.service.ts L315–319](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L315-L319)

```ts
const sellerFeeType = owner?.feeType === 'fixed' ? 'fixed' : 'percentage';
// An agreement fee with tax included is stored without the tax, because tax is added on top.
const vat = commissions.vatPercent;
const sellerFeeValue =
  owner?.feeValue === null || owner?.feeValue === undefined ? null : owner.feeIncludesVat && sellerFeeType === 'fixed' ? Math.round((owner.feeValue / (1 + vat / 100)) * 100) / 100 : owner.feeValue;
```

[deals.ts L137–147](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/deals.ts#L137-L147)

```ts
export const commissionBreakdown = (c: CommissionInput): CommissionBreakdown => {
  const price = Number(c.price) || 0;
  const sellerFee = feeAmount(c.sellerFeeType, c.sellerFeeValue, price);
  const buyerFee = feeAmount(c.buyerFeeType, c.buyerFeeValue, price);
  const net = round2(sellerFee + buyerFee);
  const vat = round2((net * (Number(c.vatPercent) || 0)) / 100);
  const external = round2((net * (Number(c.externalAgencyPercent) || 0)) / 100);
  const distributable = round2(net - external);
  const lines = (c.splits ?? []).map((s) => ({ ...s, amount: round2((distributable * (Number(s.percent) || 0)) / 100) }));
  return { price, sellerFee, buyerFee, net, vat, gross: round2(net + vat), external, distributable, lines };
};
```

Pembulatan setiap baris terpisah tidak memastikan jumlah akhir tepat. Contoh pembagian 1 sen 50/50 memerlukan aturan siapa mendapat sisa. Gunakan uang integer, validasi rate, dan distribusi deterministik.

```ts
// shared/src/v2/money.ts — contoh fungsi murni untuk bagian persentase non-negatif
type Share = { id: string, bps: bigint }
function allocate(minor: bigint, shares: Share[]) {
  if (minor < 0n || new Set(shares.map(x => x.id)).size !== shares.length ||
      shares.some(x => x.bps < 0n) ||
      shares.reduce((s, x) => s + x.bps, 0n) !== 10000n) throw Error('INVALID_SPLIT')
  const rows = shares.map(({id, bps}) => ({
    id, value: minor * bps / 10000n, rest: minor * bps % 10000n
  }))
  const left = minor - rows.reduce((s, x) => s + x.value, 0n)
  rows.sort((a, b) => a.rest === b.rest ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
                                       : a.rest > b.rest ? -1 : 1)
  return rows.map((x, i) => ({id: x.id, amountMinor: String(x.value + (BigInt(i) < left ? 1n : 0n))}))
}
```

Terapkan setelah potongan dan bagian fixed sesuai snapshot. Tie-break berdasarkan ID line permanen. Jangan mengubah urutan penerima setiap retry. Periksa dukungan target BigInt di shared sebelum memilih implementasi. BigInt tidak dikirim sebagai nilai JSON langsung. Gunakan formatter finance yang menampilkan sen, terpisah dari harga promosi [money.ts L1–10](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/shared/src/money.ts#L1-L10).

| V1 | V2 dan titik validasi |
|---|---|
| Deal menyimpan fee seller/buyer dan split [entities/index.ts L747–811](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/entities/index.ts#L747-L811) | `finance/fees.ts` memakai AgreementVersion, dasar fee buyer sendiri dan template version. Buat revision terpisah saat final price berubah |
| Status expected/invoiced/received pada satu Deal | `finance/ledger.ts` menghitung status dari line invoice dan PaymentAllocation terverifikasi. Receipt unik per provider + reference. Lock payment dan invoice terurut sebelum alokasi |
| Pembayaran kepada agent tidak terwakili oleh receivedAt | `finance/payout.ts` menghitung eligible minus paid dan pending. Lock allocation sampai bukti atau release. Reversal sesudah payout masuk review |
| `commissions` [deals.service.ts L879–893](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/deals/deals.service.ts#L879-L893) dan `DashboardService.build` | Baca proyeksi finance yang sama dengan scope per penerima. Jangan memanggil kalkulator v1 pada record hasil migrasi |

**V1 pada dashboard.** Query mengambil Deal selain fallen_through, dengan harga fallback sampai offerAmount. Hasilnya dijumlah per status.

[dashboard.service.ts L185–196](https://github.com/adhityudh2/realvilla-crm/blob/dc0b4b90d2293015a4edc3b0f715f0ff61348095/packages/server/src/modules/reports/dashboard.service.ts#L185-L196)

```ts
if (view.showDeals) {
  const all = await this.db.getRepository(Deal).createQueryBuilder('d').where(`d.stage != 'fallen_through'`).getMany();
  const forView = (d: Deal) => {
    const b = commissionBreakdown({ ...d, price: d.finalPrice ?? d.agreedPrice ?? d.offerAmount });
    if (!A) return b.net;
    return b.lines.filter((l) => l.userId === A).reduce((s, l) => s + l.amount, 0);
  };
  const sum = (pick: (d: Deal) => boolean) => Math.round(all.filter(pick).reduce((s, d) => s + forView(d), 0));
  const between = (v: string | null, r: DateRange) => !!v && v >= r.from && v <= r.to;
  if (view.showCommissions) {
    commissions = {
      expected: sum((d) => d.commissionStatus === 'expected'),
```

**V2.** Contoh query forecast agency EUR. `authorized_deals` merupakan CTE atau subquery berizin dari query builder untuk actor, bukan view global. `net_fee_minor` di sini adalah fee bersih pajak sebelum alokasi, metric agency retained terpisah.

```sql
SELECT c.currency, SUM(c.net_fee_minor) AS forecast_minor
FROM authorized_deals d
JOIN rv2_commission c ON c.deal_id = d.id
WHERE d.operation = 'sale' AND d.is_primary
  AND d.state IN ('agreed','in_progress','ready_to_complete')
  AND c.is_current AND c.calculation_state = 'estimated'
  AND c.terms_verified AND c.currency = 'EUR'
GROUP BY c.currency;
```

Jamin satu revision current per sumber komisi. Jangan join raw payment dan allocation dalam SUM yang sama karena menghasilkan perkalian baris. Untuk agent, agregasikan line miliknya, bukan seluruh nominal. On hold dan cancellation review tetap memegang lock meski keluar dari forecast aktif. T26 dan T27 memeriksa unit, duplikasi line dan reversal.
